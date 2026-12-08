import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { BoxBuilder } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CapsuleBuilder } from '@babylonjs/core/Meshes/Builders/capsuleBuilder';
import { CylinderBuilder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { SphereBuilder } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { TorusBuilder } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { Vec3 } from '../../core/math';
import type { ActorPose, CatView, CatViewState, WeaponView } from '../ports/ViewPort';
import type { BabylonRenderPort, MeshHook } from './BabylonRenderPort';
import { FurPlugin, FUR_RULES } from './FurPlugin';
import { srgb } from './color';

type V3 = [number, number, number];

/** Weapons were modelled for a ~0.7 m cat; held in the paw they are scaled to this fraction (same as three). */
export const HELD_SCALE = 0.35;
const CAT_HEIGHT = 1.0; // feet to ear tips
export const WEAPON_K = CAT_HEIGHT / 0.7;

interface Leg {
  pivot: TransformNode;
  front: boolean;
  side: 1 | -1;
}

/** Shared view context (scene + shadow/glow hook + render port for glTF weapons). */
export interface ViewContext {
  scene: Scene;
  port: BabylonRenderPort;
  hook: MeshHook | null;
}

function pbr(scene: Scene, name: string, hex: number, rough = 0.6, metal = 0, emissive = 0): PBRMaterial {
  const m = new PBRMaterial(name, scene);
  m.albedoColor = srgb(hex);
  m.roughness = rough;
  m.metallic = metal;
  m.environmentIntensity = 0.8;
  if (emissive) m.emissiveColor = srgb(emissive).scale(0.25);
  return m;
}

/** Procedural weapon meshes (used until the round-2 `wpn.*` glTFs are in the manifest). */
/** Builds the procedural weapon node for an id (null when unknown). */
export function buildWeapon(scene: Scene, id: string, hook: MeshHook | null): TransformNode | null {
  const g = new TransformNode(`weapon:${id}`, scene);
  const mats = new Map<number, PBRMaterial>();
  const mat = (hex: number): PBRMaterial => {
    let m = mats.get(hex);
    if (!m) mats.set(hex, (m = pbr(scene, `w${hex}`, hex, 0.55, 0.2)));
    return m;
  };
  const part = (w: number, h: number, d: number, color: number, p: V3, rx = 0): void => {
    const m = BoxBuilder.CreateBox('wp', { width: w, height: h, depth: d }, scene);
    m.material = mat(color);
    m.position.set(p[0], p[1], p[2]);
    m.rotation.x = rx;
    m.parent = g;
    m.isPickable = false;
    hook?.(m, false);
  };
  switch (id) {
    case 'pistol':
      part(0.05, 0.08, 0.26, 0x55606e, [0, 0, 0.13]);
      part(0.045, 0.12, 0.06, 0x3a2f2a, [0, -0.08, 0.04], 0.2);
      part(0.03, 0.03, 0.05, 0xffc040, [0, 0.05, 0.26]);
      return g;
    case 'smg':
      part(0.07, 0.1, 0.4, 0x3d4350, [0, 0, 0.2]);
      part(0.05, 0.18, 0.07, 0x2a2a2e, [0, -0.13, 0.15]);
      part(0.045, 0.12, 0.06, 0x3a2f2a, [0, -0.09, 0.02], 0.2);
      part(0.035, 0.035, 0.12, 0x8a8f99, [0, 0.02, 0.46]);
      return g;
    case 'shotgun':
      part(0.05, 0.05, 0.62, 0x6c7078, [0.02, 0.02, 0.31]);
      part(0.05, 0.05, 0.62, 0x6c7078, [-0.02, 0.02, 0.31]);
      part(0.08, 0.09, 0.28, 0x8a5a34, [0, -0.01, -0.1]);
      part(0.07, 0.06, 0.2, 0x8a5a34, [0, -0.03, 0.34]);
      return g;
    case 'bomb': {
      const b = SphereBuilder.CreateSphere('bomb', { diameter: 0.2, segments: 10 }, scene);
      b.material = pbr(scene, 'bombmat', 0x4cc46a, 0.6);
      b.parent = g;
      hook?.(b, false);
      part(0.02, 0.07, 0.02, 0xffb830, [0, 0.12, 0]);
      return g;
    }
    default:
      g.dispose();
      return null;
  }
}

/** Weapon held in the right fore-paw (same mount as three: leg pivot, counter-rotated to stay level). */
class PawWeapon implements WeaponView {
  private readonly holder: TransformNode;
  private readonly built = new Map<string, TransformNode>();
  private shown = '';

  constructor(
    private readonly ctx: ViewContext,
    private readonly mount: TransformNode,
  ) {
    this.holder = new TransformNode('weapon-holder', ctx.scene);
    this.holder.parent = mount;
    this.holder.scaling.setAll(HELD_SCALE * WEAPON_K);
    this.holder.position.set(0, -0.4, 0.06);
    this.holder.setEnabled(false);
  }

  show(id: string | null, visible: boolean): void {
    const want = id && id !== 'claws' ? id : '';
    if (want !== this.shown) {
      for (const n of this.built.values()) n.setEnabled(false);
      if (want) {
        let n = this.built.get(want) ?? null;
        if (!n) {
          n = buildWeapon(this.ctx.scene, want, this.ctx.hook);
          if (n) {
            n.parent = this.holder;
            this.built.set(want, n);
          }
        }
        n?.setEnabled(true);
      }
      this.shown = want;
    }
    this.holder.setEnabled(visible && want !== '' && this.built.has(want));
    // keep the barrel pointing straight ahead while the fore-leg swings with the gait
    this.holder.rotation.x = -this.mount.rotation.x;
  }

  muzzle(out: Vec3): Vec3 {
    this.holder.computeWorldMatrix(true);
    const v = Vector3.TransformCoordinates(_m0.set(0, 0.02, 0.4), this.holder.getWorldMatrix());
    out.x = v.x;
    out.y = v.y;
    out.z = v.z;
    return out;
  }

  dispose(): void {
    this.holder.dispose(false, false);
  }
}
const _m0 = new Vector3();

/**
 * Tim Tim on foot: the procedural CatModel look rebuilt for Babylon (tan tabby fur with object-space stripes, white
 * blaze/chest/socks, huge yellow-green eyes, lime collar + gold bell, tail up with a dark tip). Isolated behind
 * CatView so the rigged glTF can replace it with one line in BabylonViews.cat().
 */
export class BabylonCatView implements CatView {
  readonly weapon: PawWeapon;
  private readonly root: TransformNode;
  private readonly body: TransformNode;
  private readonly head: TransformNode;
  private readonly legs: Leg[] = [];
  private readonly tail: TransformNode[] = [];
  private readonly earL: TransformNode;
  private readonly earR: TransformNode;
  private readonly box: TransformNode;
  private yaw = 0;
  private phase = 0;
  private landSquash = 0;
  private twitchT = 2;
  private shown = true;
  private readonly allMeshes: Mesh[] = [];

  constructor(ctx: ViewContext) {
    const scene = ctx.scene;
    const furMat = (name: keyof typeof FUR_RULES): PBRMaterial => {
      const m = pbr(scene, `fur:${name}`, 0xb8a283, 0.82);
      new FurPlugin(m, name);
      return m;
    };
    const M = {
      torso: furMat('torso'), head: furMat('head'), cheek: furMat('cheek'), leg: furMat('leg'), thigh: furMat('thigh'), tail: furMat('tail'),
      tailTip: pbr(scene, 'tailTip', 0x514134, 0.85),
      white: pbr(scene, 'white', 0xf6f1e6, 0.85),
      earPink: pbr(scene, 'earPink', 0xd78a86, 0.7),
      iris: pbr(scene, 'iris', 0xc7cb61, 0.25, 0, 0xc7cb61),
      pupil: pbr(scene, 'pupil', 0x151410, 0.15),
      shine: pbr(scene, 'shine', 0xffffff, 0.2, 0, 0xffffff),
      nose: pbr(scene, 'nose', 0xc8765f, 0.5),
      line: pbr(scene, 'line', 0x3a2a20, 0.6),
      collar: pbr(scene, 'collar', 0xa4ca33, 0.45, 0, 0xa4ca33),
      bell: pbr(scene, 'bell', 0xeabc62, 0.3, 0.85),
    };
    M.shine.emissiveColor = new Color3(1, 1, 1);
    this.root = new TransformNode('timtim', scene);
    this.body = new TransformNode('body', scene);
    this.body.parent = this.root;
    this.head = new TransformNode('head', scene);
    this.earL = new TransformNode('earL', scene);
    this.earR = new TransformNode('earR', scene);

    const finish = (m: Mesh, parent: TransformNode, mat: PBRMaterial): Mesh => {
      m.material = mat;
      m.parent = parent;
      m.isPickable = false;
      m.receiveShadows = true;
      this.allMeshes.push(m);
      return m;
    };
    const place = (m: Mesh, p: V3, s: V3, r: V3): void => {
      m.position.set(p[0], p[1], p[2]);
      m.scaling.set(s[0], s[1], s[2]);
      m.rotation.set(r[0], r[1], r[2]);
    };
    const add = (parent: TransformNode, m: Mesh, mat: PBRMaterial, p: V3, s: V3 = [1, 1, 1], r: V3 = [0, 0, 0]): Mesh => {
      place(m, p, s, r);
      return finish(m, parent, mat);
    };
    /** Fur parts bake their transform into the geometry so the marking rules use one coordinate space. */
    const bake = (parent: TransformNode, m: Mesh, mat: PBRMaterial, p: V3, s: V3 = [1, 1, 1], r: V3 = [0, 0, 0]): Mesh => {
      place(m, p, s, r);
      m.bakeCurrentTransformIntoVertices();
      return finish(m, parent, mat);
    };
    const sphere = (d: number, seg = 14): Mesh => SphereBuilder.CreateSphere('s', { diameter: d, segments: seg }, scene);
    const capsule = (r: number, len: number): Mesh => CapsuleBuilder.CreateCapsule('c', { radius: r, height: len + 2 * r, tessellation: 12, subdivisions: 2, capSubdivisions: 6 }, scene);
    const torus = (r: number, tube: number): Mesh => TorusBuilder.CreateTorus('t', { diameter: r * 2, thickness: tube * 2, tessellation: 22 }, scene);
    const cone = (r: number, h: number, tess: number): Mesh => CylinderBuilder.CreateCylinder('k', { diameterTop: 0, diameterBottom: r * 2, height: h, tessellation: tess }, scene);

    // ---- torso: slim and long, chest a little fuller than the hips
    bake(this.body, capsule(0.165, 0.5), M.torso, [0, 0.47, -0.02], [1, 1, 1.05], [Math.PI / 2, 0, 0]);
    bake(this.body, sphere(0.37, 16), M.torso, [0, 0.49, 0.22], [0.98, 1.05, 1]);
    bake(this.body, sphere(0.36, 16), M.torso, [0, 0.48, -0.27], [1.02, 1.0, 1]);
    add(this.body, sphere(0.24, 12), M.white, [0, 0.47, 0.37], [0.95, 1.55, 0.55]); // white chest bib

    // ---- collar + gold bell
    add(this.body, torus(0.125, 0.028), M.collar, [0, 0.64, 0.4], [1, 1, 1], [Math.PI / 2 - 0.85, 0, 0]);
    add(this.body, BoxBuilder.CreateBox('b', { width: 0.06, height: 0.05, depth: 0.03 }, scene), M.collar, [0, 0.57, 0.51], [1, 1, 1], [-0.7, 0, 0]);
    add(this.body, sphere(0.076, 12), M.bell, [0, 0.53, 0.52]);

    // ---- head
    this.head.position.set(0, 0.8, 0.47);
    this.head.parent = this.body;
    add(this.head, sphere(0.4, 22), M.head, [0, 0, 0], [1.08, 0.97, 0.95]);
    for (const sx of [1, -1] as const) bake(this.head, sphere(0.22, 14), M.cheek, [0.11 * sx, -0.07, 0.04], [1.05, 0.85, 1]);
    for (const sx of [1, -1] as const) add(this.head, sphere(0.104, 12), M.white, [0.036 * sx, -0.075, 0.165], [1.1, 0.9, 0.85]);
    add(this.head, sphere(0.09, 10), M.white, [0, -0.115, 0.14], [1.2, 0.7, 0.9]);
    add(this.head, cone(0.026, 0.03, 3), M.nose, [0, -0.045, 0.205], [1.3, 1, 0.7], [Math.PI, 0, 0]);
    for (const sx of [1, -1] as const) {
      // smile ":3" (half torus)
      add(this.head, torus(0.022, 0.005), M.line, [0.02 * sx, -0.088, 0.208], [1, 1, 0.3], [Math.PI / 2, 0, 0]);
      // huge yellow-green eyes with big pupils and a highlight
      add(this.head, sphere(0.136, 18), M.line, [0.085 * sx, 0.02, 0.135], [1, 1.04, 0.5]);
      add(this.head, sphere(0.124, 18), M.iris, [0.085 * sx, 0.02, 0.145], [1, 1.04, 0.5]);
      add(this.head, sphere(0.084, 16), M.pupil, [0.085 * sx, 0.018, 0.162], [1, 1.1, 0.45]);
      add(this.head, sphere(0.028, 8), M.shine, [0.085 * sx + 0.016, 0.042, 0.181]);
      add(this.head, sphere(0.014, 6), M.shine, [0.085 * sx - 0.014, 0.0, 0.181]);
      for (const [dy, rz] of [[-0.075, 0.06], [-0.09, -0.04], [-0.105, -0.14]] as const) {
        add(this.head, CylinderBuilder.CreateCylinder('w', { diameter: 0.0044, height: 0.26, tessellation: 3 }, scene), M.white, [0.15 * sx, dy, 0.16], [1, 1, 1], [0, -0.35 * sx, Math.PI / 2 + rz * sx]);
      }
    }
    for (const [ear, sx] of [[this.earL, 1], [this.earR, -1]] as const) {
      ear.position.set(0.12 * sx, 0.13, -0.015);
      ear.rotation.set(-0.08, 0, -0.32 * sx);
      ear.parent = this.head;
      add(ear, cone(0.085, 0.2, 4), M.head, [0, 0.09, 0], [1, 1, 0.55], [0, Math.PI / 4, 0]);
      add(ear, cone(0.055, 0.14, 4), M.earPink, [0, 0.075, 0.025], [1, 1, 0.35], [0, Math.PI / 4, 0]);
    }

    // ---- legs: long and slim, white socks; hind legs get a thigh
    for (const [front, z] of [[true, 0.26], [false, -0.29]] as const) {
      for (const side of [1, -1] as const) {
        const pivot = new TransformNode(`leg${front ? 'F' : 'H'}${side}`, scene);
        pivot.position.set(0.1 * side, 0.42, z);
        pivot.parent = this.root;
        if (!front) bake(pivot, sphere(0.2, 12), M.thigh, [0, -0.02, -0.01], [0.8, 1.2, 1.1]);
        const leg = capsule(0.048, 0.32);
        leg.bakeTransformIntoVertices(Matrix.Translation(0, -0.2, 0));
        add(pivot, leg, M.leg, [0, 0, 0]);
        add(pivot, sphere(0.12, 10), M.white, [0, -0.4, 0.02], [1, 0.62, 1.3]);
        this.legs.push({ pivot, front, side });
      }
    }

    // ---- tail: rises from the rump in a soft S, dark tip
    let parent: TransformNode = this.body;
    const segLen = 0.12;
    const n = 8;
    for (let i = 0; i < n; i++) {
      const seg = new TransformNode(`tail${i}`, scene);
      seg.position.set(0, i === 0 ? 0.56 : segLen, i === 0 ? -0.44 : 0);
      const r = 0.045 - i * 0.0025;
      const cap = capsule(r, segLen);
      cap.bakeTransformIntoVertices(Matrix.Translation(0, segLen / 2, 0));
      add(seg, cap, i >= n - 2 ? M.tailTip : M.tail, [0, 0, 0]);
      seg.parent = parent;
      this.tail.push(seg);
      parent = seg;
    }

    // ---- stealth cardboard box
    this.box = new TransformNode('box', scene);
    this.box.parent = this.root;
    const cb = pbr(scene, 'cardboard', 0xc99a62, 0.95);
    const bp = (w: number, h: number, d: number, p: V3, rx = 0): void => {
      add(this.box, BoxBuilder.CreateBox('cb', { width: w, height: h, depth: d }, scene), cb, p, [1, 1, 1], [rx, 0, 0]);
    };
    bp(0.95, 0.66, 1.2, [0, 0.33, 0]);
    bp(0.95, 0.03, 0.45, [0, 0.72, 0.62], -0.9);
    bp(0.95, 0.03, 0.45, [0, 0.68, -0.64], 0.6);
    this.box.setEnabled(false);

    // register shadow casters (tiny details are not worth a shadow draw each)
    for (const m of this.allMeshes) {
      m.computeWorldMatrix(true);
      const r = m.getBoundingInfo().boundingSphere.radius * Math.max(m.scaling.x, m.scaling.y, m.scaling.z);
      ctx.hook?.(m, r >= 0.08);
    }
    const frontRight = this.legs.find((l) => l.front && l.side === -1) as Leg;
    this.weapon = new PawWeapon(ctx, frontRight.pivot);
  }

  get visible(): boolean {
    return this.shown;
  }

  update(s: CatViewState, dt: number, time: number): void {
    const pose: ActorPose = s.state === 'drive' ? 'idle' : s.state;
    this.animate(dt, time, pose, s.facingYaw, s.speed, s.vy, s.swipeT, s.landed);
    this.root.position.set(s.pos.x, s.pos.y, s.pos.z);
    this.shown = s.visible;
    this.root.setEnabled(s.visible);
  }

  private animate(dt: number, time: number, pose: ActorPose, facingYaw: number, speed: number, vy: number, swipe: number, landed: boolean): void {
    let d = facingYaw - this.yaw;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    this.yaw += d * Math.min(1, dt * 14);
    this.root.rotation.y = this.yaw;

    const boxed = pose === 'box';
    this.box.setEnabled(boxed);
    if (landed) this.landSquash = 1;
    this.landSquash = Math.max(0, this.landSquash - dt * 5);

    const gallop = pose === 'sprint';
    this.phase += dt * (gallop ? 2.4 : 1.8) * Math.max(0.25, speed / (gallop ? 5 : 2.4));
    const s = Math.sin(this.phase * Math.PI * 2);
    const c = Math.cos(this.phase * Math.PI * 2);
    const moving = (pose === 'walk' || gallop || boxed) && speed > 0.3;

    for (const leg of this.legs) {
      let a = 0;
      if (pose === 'jump') a = leg.front ? -0.85 + Math.max(-0.4, Math.min(0.4, vy * 0.05)) : 0.75;
      else if (gallop && moving) a = (leg.front ? s : -s) * 0.9 + (leg.side > 0 ? 0.08 : -0.08);
      else if (moving) a = s * 0.5 * (leg.front ? 1 : -1) * leg.side;
      if (pose === 'swipe' && leg.front && leg.side < 0) a = -2.3 * Math.sin(Math.min(1, swipe) * Math.PI);
      leg.pivot.rotation.x += (a - leg.pivot.rotation.x) * Math.min(1, dt * 20);
      leg.pivot.setEnabled(!boxed);
    }

    let bob = 0;
    let pitch = 0;
    if (gallop && moving) {
      bob = Math.abs(c) * 0.07;
      pitch = s * 0.12;
    } else if (moving) bob = Math.abs(s) * 0.02;
    else if (pose === 'jump') pitch = Math.max(-0.35, Math.min(0.35, -vy * 0.035));
    const breathe = pose === 'idle' ? Math.sin(time * 2.4) * 0.01 : 0;
    this.body.position.y = bob - this.landSquash * 0.05;
    this.body.rotation.x = pitch;
    this.body.scaling.set(1 + this.landSquash * 0.07, 1 - this.landSquash * 0.16 + breathe, 1 + this.landSquash * 0.04);
    if (boxed) {
      this.body.position.y = -0.2;
      this.body.rotation.x = 0;
      this.body.scaling.set(1, 0.85, 0.9);
    }

    this.head.rotation.x = moving ? Math.sin(this.phase * Math.PI * 4) * 0.04 : Math.sin(time * 0.9) * 0.04;
    this.head.rotation.y = pose === 'idle' ? Math.sin(time * 0.6) * 0.3 : 0;
    this.head.rotation.z = pose === 'swipe' ? -0.2 * Math.sin(Math.min(1, swipe) * Math.PI) : 0;

    this.twitchT -= dt;
    const twitch = this.twitchT < 0.15 ? Math.sin((this.twitchT / 0.15) * Math.PI) * 0.35 : 0;
    if (this.twitchT <= 0) this.twitchT = 2 + Math.random() * 3;
    this.earL.rotation.z = -0.32 - twitch;

    this.tail.forEach((seg, i) => {
      const sway = Math.sin(time * (moving ? 5.5 : 1.5) - i * 0.55) * (moving ? 0.1 : 0.16);
      if (i === 0) seg.rotation.x = gallop ? -1.25 : pose === 'jump' ? -1.5 : boxed ? -0.1 : -0.35;
      else seg.rotation.x = i < 4 ? -0.05 : 0.2 + (i - 4) * 0.07;
      seg.rotation.z = sway * (i === 0 ? 0.4 : 1);
    });
  }

  dispose(): void {
    this.weapon.dispose();
    this.root.dispose(false, false);
  }
}
