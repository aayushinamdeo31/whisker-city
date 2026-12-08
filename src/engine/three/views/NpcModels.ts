import * as THREE from 'three';
import { CatModel, type FurTint } from './CatModel';
import { CAT_PALETTES, TINKER_PAINTS } from '../../../data/npcs';
import { GeoBuilder, mergeByMaterial } from './GeoBuilder';
import { detectTier } from '../../../core/Quality';
import type { ModelHandle, Transform } from '../../ports/RenderPort';
import { sharedRender } from '../../../world/RenderHub';

/** A poolable NPC visual. `root` sits at the NPC's feet; the system rolls it for the KO fall. */
export interface NpcVisual {
  readonly root: THREE.Group;
  /** speed in m/s, yaw = facing (forward = (sin, cos)). */
  animate(dt: number, time: number, speed: number, yaw: number): void;
  /** Called when the visual is pulled from the pool. */
  reset(): void;
}

let toonMat: THREE.MeshToonMaterial | null = null;
/** Shared vertex-coloured toon material for the procedural NPCs. */
function toon(): THREE.MeshToonMaterial {
  return (toonMat ??= new THREE.MeshToonMaterial({ vertexColors: true }));
}

const bulbMats = new Map<number, THREE.MeshBasicMaterial>();
const glow = (color: number): THREE.MeshBasicMaterial => {
  let m = bulbMats.get(color);
  if (!m) bulbMats.set(color, (m = new THREE.MeshBasicMaterial({ color, toneMapped: false })));
  return m;
};

function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, shadow: boolean): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = shadow;
  return m;
}

/** Walk-cycle helper shared by the biped visuals. */
class Biped implements NpcVisual {
  readonly root = new THREE.Group();
  protected readonly inner = new THREE.Group();
  protected readonly legL = new THREE.Group();
  protected readonly legR = new THREE.Group();
  protected readonly body: THREE.Mesh;
  private phase = Math.random() * 6.28;

  constructor(bodyGeo: THREE.BufferGeometry, legGeo: THREE.BufferGeometry, hipY: number, hipX: number, shadow: boolean) {
    this.body = mesh(bodyGeo, toon(), shadow);
    this.inner.add(this.body);
    for (const [leg, sx] of [[this.legL, 1], [this.legR, -1]] as const) {
      leg.position.set(hipX * sx, hipY, 0);
      leg.add(mesh(legGeo, toon(), false)); // legs skip the shadow pass (draw-call budget)
      this.inner.add(leg);
    }
    this.root.add(this.inner);
  }

  reset(): void {
    this.root.rotation.set(0, 0, 0);
    this.root.scale.setScalar(1);
  }

  animate(dt: number, time: number, speed: number, yaw: number): void {
    this.inner.rotation.y = yaw;
    const moving = speed > 0.2;
    if (moving) this.phase += dt * (3.2 + speed * 1.6);
    const s = moving ? Math.sin(this.phase) * Math.min(0.9, 0.35 + speed * 0.12) : 0;
    this.legL.rotation.x += (s - this.legL.rotation.x) * Math.min(1, dt * 18);
    this.legR.rotation.x += (-s - this.legR.rotation.x) * Math.min(1, dt * 18);
    this.body.position.y = moving ? Math.abs(Math.sin(this.phase)) * 0.045 : Math.sin(time * 2 + this.phase) * 0.008;
    this.extra(dt, time, speed, moving);
  }

  protected extra(_dt: number, _time: number, _speed: number, _moving: boolean): void {}
}

class Tinker extends Biped {
  private readonly bulb: THREE.Mesh;
  constructor(paint: (typeof TINKER_PAINTS)[number], shadow: boolean) {
    const dark = 0x2b2d38;
    const b = new GeoBuilder();
    b.box(0.5, 0.5, 0.34, paint.body, [0, 0.66, 0]); // torso
    b.box(0.3, 0.2, 0.04, paint.trim, [0, 0.66, 0.19]); // chest plate
    b.box(0.06, 0.06, 0.03, paint.light, [0, 0.68, 0.215]); // chest lamp
    b.box(0.1, 0.4, 0.12, paint.trim, [0.32, 0.66, 0]); // arms
    b.box(0.1, 0.4, 0.12, paint.trim, [-0.32, 0.66, 0]);
    b.box(0.4, 0.3, 0.32, paint.body, [0, 1.06, 0]); // head
    b.box(0.32, 0.1, 0.04, dark, [0, 1.08, 0.17]); // visor
    b.box(0.07, 0.05, 0.03, paint.light, [0.07, 1.08, 0.19]); // eyes
    b.box(0.07, 0.05, 0.03, paint.light, [-0.07, 1.08, 0.19]);
    b.cyl(0.015, 0.015, 0.2, dark, [0, 1.3, 0]); // antenna
    b.box(0.5, 0.06, 0.34, dark, [0, 0.4, 0]); // hips
    const leg = new GeoBuilder().box(0.14, 0.4, 0.16, paint.trim, [0, -0.2, 0]).box(0.16, 0.06, 0.24, dark, [0, -0.38, 0.04]).build();
    super(b.build(), leg, 0.38, 0.13, shadow);
    this.bulb = mesh(new THREE.SphereGeometry(0.045, 8, 6), glow(paint.light), false);
    this.bulb.position.y = 1.42;
    this.inner.add(this.bulb);
  }
  protected override extra(_dt: number, time: number): void {
    this.bulb.scale.setScalar(0.85 + 0.35 * Math.max(0, Math.sin(time * 3.1 + this.root.id)));
  }
}

const _xf: Transform = { pos: { x: 0, y: 0, z: 0 }, yaw: 0, scale: 0.9 };
/** The animated char.robot asset (Idle / Walking / Running) tinted with the Tinker paint. */
class RobotTinker implements NpcVisual {
  readonly root = new THREE.Group();
  private readonly handle: ModelHandle;
  private state = '';
  constructor(paint: (typeof TINKER_PAINTS)[number]) {
    const port = sharedRender() as NonNullable<ReturnType<typeof sharedRender>>;
    this.handle = port.spawn('char.robot', { pos: { x: 0, y: 0, z: 0 }, scale: 0.9 });
    this.handle.setTint?.(paint.body);
    // Reparent the port's model root under ours so the system's position / KO roll carry over.
    const r = (this.handle as unknown as { root?: THREE.Object3D }).root;
    if (r) this.root.add(r);
  }
  reset(): void {
    this.root.rotation.set(0, 0, 0);
    this.root.scale.setScalar(1);
    this.state = '';
  }
  animate(_dt: number, _time: number, speed: number, yaw: number): void {
    _xf.yaw = yaw;
    this.handle.setTransform(_xf);
    const next = speed > 3 ? 'Running' : speed > 0.3 ? 'Walking' : 'Idle';
    if (next !== this.state) {
      this.state = next;
      this.handle.playAnim(next, true, 0.2);
    }
  }
}

/** Robots cost ~44 draw calls each (unmerged skinned parts): keep only a couple alive, none on the low tier. */
let robotsMade = 0;
const maxRobots = (): number => (detectTier() === 'high' ? 2 : detectTier() === 'medium' ? 1 : 0);

class Rat extends Biped {
  private readonly tail: THREE.Mesh;
  constructor(shadow: boolean) {
    const fur = 0x726660;
    const belly = 0xa89a8e;
    const pink = 0xe49aa0;
    const band = 0xc2402f;
    const steel = 0x3a3f4a;
    const b = new GeoBuilder();
    b.capsule(0.2, 0.3, fur, [0, 0.66, 0], [1, 1, 0.9]); // body
    b.sphere(0.15, belly, [0, 0.62, 0.1], [0.9, 1.3, 0.6]);
    b.sphere(0.17, fur, [0, 1.0, 0.1], [1, 0.95, 1.1]); // head
    b.cone(0.09, 0.3, fur, [0, 0.97, 0.36], [Math.PI / 2, 0, 0]); // snout
    b.sphere(0.03, pink, [0, 0.97, 0.52]); // nose
    b.sphere(0.025, 0x16110f, [0.07, 1.06, 0.24]); // eyes
    b.sphere(0.025, 0x16110f, [-0.07, 1.06, 0.24]);
    b.sphere(0.1, fur, [0.14, 1.17, 0.0], [1, 1, 0.3]); // ears
    b.sphere(0.1, fur, [-0.14, 1.17, 0.0], [1, 1, 0.3]);
    b.sphere(0.06, pink, [0.14, 1.17, 0.02], [1, 1, 0.3]);
    b.sphere(0.06, pink, [-0.14, 1.17, 0.02], [1, 1, 0.3]);
    b.cyl(0.19, 0.22, 0.09, band, [0, 0.86, 0.04]); // bandana
    b.box(0.09, 0.09, 0.03, band, [0, 0.86, 0.27], [0, 0, Math.PI / 4]);
    b.cone(0.07, 0.14, band, [0, 0.76, 0.27], [Math.PI, 0, 0]);
    b.capsule(0.05, 0.28, fur, [0.25, 0.64, 0.02], [1, 1, 1], [0, 0, 0.12]); // left arm
    b.capsule(0.05, 0.3, fur, [-0.22, 0.7, 0.22], [1, 1, 1], [-1.35, 0, -0.1]); // right arm, aimed
    b.box(0.05, 0.08, 0.2, steel, [-0.24, 0.76, 0.46]); // pistol
    b.box(0.045, 0.1, 0.05, 0x5a3f2e, [-0.24, 0.69, 0.4], [0.2, 0, 0]);
    b.sphere(0.04, 0x9aa0ac, [-0.24, 0.78, 0.57], [1, 1, 1.4]);
    const leg = new GeoBuilder().capsule(0.065, 0.28, fur, [0, -0.2, 0]).box(0.12, 0.05, 0.2, pink, [0, -0.38, 0.05]).build();
    super(b.build(), leg, 0.4, 0.11, shadow);
    // pink tail: its own mesh so it can swish
    const tg = new GeoBuilder();
    tg.capsule(0.03, 0.25, pink, [0, 0, -0.14], [1, 1, 1], [Math.PI / 2, 0, 0]);
    tg.capsule(0.022, 0.25, pink, [0, 0.07, -0.4], [1, 1, 1], [Math.PI / 2 - 0.5, 0, 0]);
    this.tail = mesh(tg.build(), toon(), false);
    this.tail.position.set(0, 0.45, -0.16);
    this.inner.add(this.tail);
  }
  protected override extra(_dt: number, time: number, speed: number): void {
    this.tail.rotation.y = Math.sin(time * 4 + this.root.id) * (0.25 + speed * 0.1);
  }
}

/** Cheap far-LOD cat: 3 draw calls (body, two diagonal leg pairs), same palette as the full CatModel citizen. */
class SimpleCat implements NpcVisual {
  readonly root = new THREE.Group();
  private readonly inner = new THREE.Group();
  private readonly pairA = new THREE.Group();
  private readonly pairB = new THREE.Group();
  private readonly body: THREE.Mesh;
  private phase = Math.random() * 6.28;
  constructor(tint: FurTint, shadow: boolean) {
    const white = 0xf3eee2;
    const pink = 0xd98c88;
    const b = new GeoBuilder();
    b.capsule(0.165, 0.5, tint.fur, [0, 0.47, -0.02], [1, 1, 1.05], [Math.PI / 2, 0, 0]);
    b.sphere(0.12, white, [0, 0.46, 0.3], [0.9, 1.1, 0.6]);
    b.sphere(0.2, tint.fur, [0, 0.8, 0.47], [1.08, 0.97, 0.95]);
    b.sphere(0.07, white, [0, 0.72, 0.62], [1.2, 0.8, 0.8]);
    b.sphere(0.04, 0xc7cb61, [0.085, 0.82, 0.63], [1, 1, 0.5]);
    b.sphere(0.04, 0xc7cb61, [-0.085, 0.82, 0.63], [1, 1, 0.5]);
    b.cone(0.085, 0.2, tint.furDark, [0.12, 1.02, 0.46], [-0.08, 0, -0.3]);
    b.cone(0.085, 0.2, tint.furDark, [-0.12, 1.02, 0.46], [-0.08, 0, 0.3]);
    b.sphere(0.05, pink, [0, 0.7, 0.66], [0.6, 0.5, 0.5]);
    b.capsule(0.045, 0.34, tint.stripe, [0, 0.82, -0.5], [1, 1, 1], [-0.25, 0, 0]);
    b.capsule(0.04, 0.3, tint.fur, [0, 1.1, -0.6], [1, 1, 1], [0.15, 0, 0]);
    b.box(0.34, 0.05, 0.22, tint.stripe, [0, 0.62, -0.02]); // back stripe
    this.body = mesh(b.build(), toon(), shadow);
    const leg = (x: number, z: number, g: GeoBuilder): void => {
      g.capsule(0.05, 0.3, tint.fur, [x, -0.2, z]).sphere(0.06, white, [x, -0.4, z + 0.02], [1, 0.6, 1.3]);
    };
    const ga = new GeoBuilder();
    leg(0.1, 0.26, ga);
    leg(-0.1, -0.29, ga);
    const gb = new GeoBuilder();
    leg(-0.1, 0.26, gb);
    leg(0.1, -0.29, gb);
    this.pairA.add(mesh(ga.build(), toon(), false));
    this.pairB.add(mesh(gb.build(), toon(), false));
    this.pairA.position.y = this.pairB.position.y = 0.42;
    this.inner.add(this.body, this.pairA, this.pairB);
    this.inner.scale.setScalar(0.92);
    this.root.add(this.inner);
  }
  reset(): void {
    this.root.rotation.set(0, 0, 0);
    this.root.scale.setScalar(1);
  }
  animate(dt: number, time: number, speed: number, yaw: number): void {
    this.inner.rotation.y = yaw;
    const moving = speed > 0.3;
    if (moving) this.phase += dt * (speed > 3 ? 11 : 6.5);
    const s = moving ? Math.sin(this.phase) * (speed > 3 ? 0.9 : 0.5) : 0;
    this.pairA.rotation.x += (s - this.pairA.rotation.x) * Math.min(1, dt * 18);
    this.pairB.rotation.x += (-s - this.pairB.rotation.x) * Math.min(1, dt * 18);
    this.body.position.y = moving ? Math.abs(Math.sin(this.phase)) * (speed > 3 ? 0.07 : 0.02) : Math.sin(time * 2.4) * 0.008;
  }
}

class Citizen implements NpcVisual {
  readonly root = new THREE.Group();
  private readonly model: CatModel;
  constructor(tint: FurTint) {
    this.model = new CatModel(false, tint);
    mergeByMaterial(this.model.root);
    this.model.root.scale.setScalar(0.92);
    this.model.root.traverse((o) => ((o as THREE.Mesh).isMesh ? ((o as THREE.Mesh).castShadow = false) : undefined)); // close-up only: skip the shadow pass
    this.root.add(this.model.root);
  }
  reset(): void {
    this.root.rotation.set(0, 0, 0);
    this.root.scale.setScalar(1);
  }
  animate(dt: number, time: number, speed: number, yaw: number): void {
    const pose = speed > 3 ? 'sprint' : speed > 0.3 ? 'walk' : 'idle';
    this.model.update(dt, time, pose, yaw, speed, 0, 0, false);
  }
}

/** Pooled visuals per variant key. */
export class VisualPool {
  private readonly free = new Map<string, NpcVisual[]>();
  constructor(private readonly shadows: boolean) {}

  /** `hero`: citizens only. true = full CatModel (close up), false = the cheap SimpleCat. */
  acquire(kind: 'citizen' | 'tinker' | 'bilge_rat', variant: number, hero = false): { key: string; visual: NpcVisual } {
    const key = `${kind}:${kind === 'bilge_rat' ? 0 : variant}${kind === 'citizen' && hero ? ':hero' : ''}`;
    let v = this.free.get(key)?.pop();
    if (!v) {
      if (kind === 'citizen') {
        const tint = CAT_PALETTES[variant % CAT_PALETTES.length] as FurTint;
        v = hero ? new Citizen(tint) : new SimpleCat(tint, this.shadows);
      }
      else if (kind === 'tinker') {
        const paint = TINKER_PAINTS[variant % TINKER_PAINTS.length] as (typeof TINKER_PAINTS)[number];
        const port = sharedRender();
        if (port?.has('char.robot') && robotsMade < maxRobots()) {
          robotsMade++;
          v = new RobotTinker(paint);
        } else v = new Tinker(paint, this.shadows);
      }
      else v = new Rat(this.shadows);
    }
    v.reset();
    return { key, visual: v };
  }

  release(key: string, v: NpcVisual): void {
    const list = this.free.get(key);
    if (list) list.push(v);
    else this.free.set(key, [v]);
  }
}

const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _scl = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/** All Gloomites as two InstancedMeshes (dark body, glowing eyes): 2 draw calls for the whole swarm. */
export class GloomiteField {
  private readonly bodies: THREE.InstancedMesh;
  private readonly eyes: THREE.InstancedMesh;
  private n = 0;

  constructor(scene: THREE.Scene, readonly capacity: number) {
    const body = new GeoBuilder().sphere(0.22, 0x2a1d3e, [0, 0.25, 0], [1, 0.95, 1]).cone(0.05, 0.12, 0x2a1d3e, [0.1, 0.5, 0.0], [0, 0, -0.4]).cone(0.05, 0.12, 0x2a1d3e, [-0.1, 0.5, 0.0], [0, 0, 0.4]).build();
    const eyes = new GeoBuilder().sphere(0.055, 0xffffff, [0.09, 0.3, 0.17], [1, 1.2, 0.6]).sphere(0.055, 0xffffff, [-0.09, 0.3, 0.17], [1, 1.2, 0.6]).build();
    this.bodies = new THREE.InstancedMesh(body, toon(), capacity);
    this.eyes = new THREE.InstancedMesh(eyes, new THREE.MeshBasicMaterial({ color: 0x9dffc2, toneMapped: false, vertexColors: false }), capacity);
    for (const m of [this.bodies, this.eyes]) {
      m.frustumCulled = false;
      m.count = 0;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(m);
    }
  }

  begin(): void {
    this.n = 0;
  }

  /** Append one swarmling (scale 0..1 for the pop-out, bob = vertical hop in metres). */
  push(x: number, y: number, z: number, yaw: number, scale: number, bob: number): void {
    if (this.n >= this.capacity) return;
    _q.setFromAxisAngle(UP, yaw);
    _m.compose(_pos.set(x, y + bob, z), _q, _scl.set(scale, scale * (1 + bob * 1.5), scale));
    this.bodies.setMatrixAt(this.n, _m);
    this.eyes.setMatrixAt(this.n, _m);
    this.n++;
  }

  end(): void {
    this.bodies.count = this.eyes.count = this.n;
    this.bodies.instanceMatrix.needsUpdate = true;
    this.eyes.instanceMatrix.needsUpdate = true;
  }
}
