import type { Vec2, Vec3 } from '../core/math';
import { object3dTarget } from '../engine/three/physicsSync';
import * as THREE from 'three';
import type { TexKey } from '../assets/AssetLoader';
import type { ThreeAssets } from '../engine/three/ThreeAssets';
import { BlobShadow } from '../engine/three/views/BlobShadow';
import { makeCanvas, pick } from '../core/util';
import type { Collider, CollisionSystem } from '../systems/CollisionSystem';
import type { Particles } from '../engine/three/Particles';
import { RAPIER, type Body, type Physics } from '../systems/Physics';
import { instantiate } from '../engine/three/Models';
import type { ModelKey } from '../assets/modelManifest';

// ------------------------------------------------------------------------------ pickups
export type PickupKind = 'fish' | 'milk' | 'yarn';
export type PickupTag = 'ambient' | 'frenzy' | 'loot';

export interface Pickup {
  kind: PickupKind;
  tag: PickupTag;
  /** Sprite card, or the drop-in 3D model when item_*.glb exists. */
  obj: THREE.Object3D;
  shadow: BlobShadow;
  /** Rest position (y = hover height). */
  base: THREE.Vector3;
  active: boolean;
  respawnIn: number;
  attracted: boolean;
  phase: number;
}

const PICKUP_TEX: Record<PickupKind, TexKey> = { fish: 'goldenFish', milk: 'milk', yarn: 'yarn' };
const PICKUP_HEIGHT: Record<PickupKind, number> = { fish: 1.05, milk: 1.25, yarn: 1.0 };
const PICKUP_MODEL: Record<PickupKind, ModelKey> = { fish: 'goldenFish', milk: 'milk', yarn: 'yarn' };

export class PickupField {
  readonly list: Pickup[] = [];

  constructor(
    private readonly scene: THREE.Scene,
    private readonly assets: ThreeAssets,
    private readonly collision: CollisionSystem,
    private readonly particles: Particles,
  ) {}

  add(kind: PickupKind, x: number, z: number, tag: PickupTag = 'ambient', groundOverride?: number): Pickup {
    const key = PICKUP_TEX[kind];
    const gltf = this.assets.models[PICKUP_MODEL[kind]];
    let obj: THREE.Object3D;
    if (gltf) {
      const inst = instantiate(gltf, PICKUP_MODEL[kind]);
      const box = new THREE.Box3().setFromObject(inst.root);
      inst.inner.position.y -= (box.max.y - box.min.y) / 2; // centre it on the hover point
      obj = inst.root;
    } else {
      const mat = new THREE.SpriteMaterial({ map: this.assets.tex[key], alphaTest: 0.35 });
      const sprite = new THREE.Sprite(mat);
      const h = PICKUP_HEIGHT[kind];
      sprite.scale.set(h * this.assets.aspect[key], h, 1);
      sprite.center.set(0.5, 0.5);
      obj = sprite;
    }
    const ground = groundOverride ?? this.collision.groundHeight(x, z, 99, 0);
    const shadow = new BlobShadow(this.scene, 1.0);
    const p: Pickup = {
      kind,
      tag,
      obj,
      shadow,
      base: new THREE.Vector3(x, ground + 0.95, z),
      active: true,
      respawnIn: 0,
      attracted: false,
      phase: Math.random() * 6.28,
    };
    obj.position.copy(p.base);
    this.scene.add(obj);
    this.list.push(p);
    return p;
  }

  update(dt: number, t: number, target: Vec3 | null): void {
    for (const p of this.list) {
      if (!p.active) {
        if (p.tag === 'ambient' && p.respawnIn > 0) {
          p.respawnIn -= dt;
          if (p.respawnIn <= 0) this.setActive(p, true);
        }
        continue;
      }
      if (target && !p.attracted) {
        // far pickups cost two draw calls each (sprite + blob shadow): only draw the ones near the player
        const far = (p.base.x - target.x) ** 2 + (p.base.z - target.z) ** 2 > 85 * 85;
        if (far === p.obj.visible) {
          p.obj.visible = !far;
          p.shadow.setVisible(!far);
        }
        if (far) continue;
      }
      if (p.attracted && target) {
        // "swatted" by the cat's claws: fly toward Tim Tim
        const dx = target.x - p.base.x;
        const dz = target.z - p.base.z;
        const dy = target.y + 0.8 - p.base.y;
        const d = Math.hypot(dx, dy, dz) || 1;
        const s = Math.min(d, 16 * dt);
        p.base.x += (dx / d) * s;
        p.base.y += (dy / d) * s;
        p.base.z += (dz / d) * s;
      }
      const bob = p.attracted ? 0 : Math.sin(t * 2.6 + p.phase) * 0.14;
      p.obj.position.set(p.base.x, p.base.y + bob, p.base.z);
      p.shadow.set(p.base.x, Math.max(0, p.base.y - 0.95), p.base.z, 0.8 + bob);
      if ((p.obj as THREE.Sprite).isSprite) {
        if (p.kind === 'fish') (p.obj as THREE.Sprite).material.rotation = Math.sin(t * 2 + p.phase) * 0.12;
      } else p.obj.rotation.y = t * 1.6 + p.phase; // 3D collectibles spin
    }
  }

  private setActive(p: Pickup, on: boolean): void {
    p.active = on;
    p.obj.visible = on;
    p.shadow.setVisible(on);
    p.attracted = false;
  }

  /** Everything within `radius` (XZ) whose height matches the body's feet. */
  collect(pos: Vec3, radius = 1.35): Pickup[] {
    const got: Pickup[] = [];
    for (const p of this.list) {
      if (!p.active) continue;
      const near = Math.hypot(p.base.x - pos.x, p.base.z - pos.z) <= (p.attracted ? 1.6 : radius);
      const dy = Math.abs(p.base.y - (pos.y + 0.9));
      if (near && (dy < 1.9 || p.attracted)) {
        this.setActive(p, false);
        p.respawnIn = 55;
        this.particles.burst({ x: p.base.x, y: p.base.y, z: p.base.z }, 9, p.kind === 'fish' ? 0xffd34a : p.kind === 'milk' ? 0x9ad8ff : 0xff6fc4, 3, true, 4);
        got.push(p);
      }
    }
    return got;
  }

  /** Claw swipe: items in the swat cone get flicked toward the cat. */
  swat(origin: Vec3, facing: Vec2, reach: number): number {
    let n = 0;
    for (const p of this.list) {
      if (!p.active || p.attracted) continue;
      const dx = p.base.x - origin.x;
      const dz = p.base.z - origin.z;
      const d = Math.hypot(dx, dz);
      if (d > reach * 1.6 || Math.abs(p.base.y - origin.y - 0.9) > 2.2) continue;
      if (d < 1.2 || (dx * facing.x + dz * facing.y) / (d || 1) > 0.2) {
        p.attracted = true;
        n++;
      }
    }
    return n;
  }

  remove(p: Pickup): void {
    this.scene.remove(p.obj);
    this.scene.remove(p.shadow.mesh);
    if ((p.obj as THREE.Sprite).isSprite) (p.obj as THREE.Sprite).material.dispose();
    const i = this.list.indexOf(p);
    if (i >= 0) this.list.splice(i, 1);
  }

  removeByTag(tag: PickupTag): void {
    for (const p of [...this.list]) if (p.tag === tag) this.remove(p);
  }

  count(tag: PickupTag): number {
    return this.list.reduce((n, p) => n + (p.tag === tag && p.active ? 1 : 0), 0);
  }
}

// -------------------------------------------------------------------------------- props
export type PropKind = 'crate' | 'can' | 'cone';

export interface Prop {
  kind: PropKind;
  mesh: THREE.Object3D;
  body: Body;
  colliderHandle: number;
  /** AABB in the gameplay grid so the cat and the cops bump into it; follows the body. */
  collider: Collider;
  home: THREE.Vector3;
  homeYaw: number;
  broken: boolean;
  respawnIn: number;
}

let crateTex: THREE.CanvasTexture | null = null;
function woodTexture(): THREE.CanvasTexture {
  if (crateTex) return crateTex;
  const [c, g] = makeCanvas(128, 128);
  g.fillStyle = '#c98f4f';
  g.fillRect(0, 0, 128, 128);
  g.strokeStyle = '#7a4a22';
  g.lineWidth = 6;
  g.strokeRect(3, 3, 122, 122);
  g.lineWidth = 3;
  for (let y = 32; y < 128; y += 32) {
    g.beginPath();
    g.moveTo(6, y);
    g.lineTo(122, y);
    g.stroke();
  }
  g.lineWidth = 7;
  g.beginPath();
  g.moveTo(8, 8);
  g.lineTo(120, 120);
  g.moveTo(120, 8);
  g.lineTo(8, 120);
  g.stroke();
  crateTex = new THREE.CanvasTexture(c);
  crateTex.colorSpace = THREE.SRGBColorSpace;
  return crateTex;
}

const PROP_SPEC: Record<PropKind, { half: number; h: number; mass: number }> = {
  crate: { half: 0.55, h: 1.1, mass: 14 },
  can: { half: 0.36, h: 0.95, mass: 5 },
  cone: { half: 0.28, h: 0.75, mass: 2 },
};
/** Contact force (N) that smashes a crate: a car at roughly 9 m/s or more (measured: ~9.4 kN at 10 m/s); slower just shoves it. */
const CRATE_BREAK_FORCE = 8000;

/**
 * Crates, trash cans and cones are Rapier rigid bodies: the car ploughs through them, they tumble and
 * roll, the claw swipe flicks them, and a hard enough hit smashes crates (dropping loot).
 */
export class PropField {
  readonly list: Prop[] = [];
  private readonly byHandle = new Map<number, Prop>();
  private readonly crateGeo = new THREE.BoxGeometry(1.1, 1.1, 1.1);
  private readonly canGeo = new THREE.CylinderGeometry(0.36, 0.3, 0.95, 14);
  private readonly coneGeo = new THREE.ConeGeometry(0.28, 0.75, 12);
  private readonly crateMat = new THREE.MeshToonMaterial({ map: woodTexture() });
  private readonly canMat = new THREE.MeshToonMaterial({ color: 0x4fb8b0 });
  private readonly coneMat = new THREE.MeshToonMaterial({ color: 0xff7a2e });
  /** Crates smashed by physics this frame (the game turns them into loot). */
  readonly smashed: THREE.Vector3[] = [];

  constructor(
    private readonly scene: THREE.Scene,
    private readonly collision: CollisionSystem,
    private readonly particles: Particles,
    private readonly physics: Physics,
    gradient: THREE.Texture,
  ) {
    for (const m of [this.crateMat, this.canMat, this.coneMat]) m.gradientMap = gradient;
  }

  add(kind: PropKind, x: number, z: number): Prop {
    const spec = PROP_SPEC[kind];
    const geo = kind === 'crate' ? this.crateGeo : kind === 'can' ? this.canGeo : this.coneGeo;
    const mat = kind === 'crate' ? this.crateMat : kind === 'can' ? this.canMat : this.coneMat;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.scene.add(mesh);
    const yaw = kind === 'crate' ? Math.random() * 0.6 : 0;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    const gy = this.collision.groundHeight(x, z, 99, 0); // raised sidewalk slabs
    const body = this.physics.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(x, gy + spec.h / 2, z)
        .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
        .setLinearDamping(0.25)
        .setAngularDamping(0.35),
    );
    const desc =
      kind === 'crate'
        ? RAPIER.ColliderDesc.cuboid(spec.half, spec.half, spec.half)
        : kind === 'can'
          ? RAPIER.ColliderDesc.cylinder(spec.h / 2, spec.half)
          : RAPIER.ColliderDesc.cone(spec.h / 2, spec.half);
    const col = this.physics.world.createCollider(
      desc
        .setMass(spec.mass)
        .setFriction(0.7)
        .setRestitution(kind === 'can' ? 0.35 : 0.15)
        .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
        .setContactForceEventThreshold(kind === 'crate' ? 4000 : 1500),
      body,
    );
    this.physics.sync(body, object3dTarget(mesh));
    const collider = this.collision.add(
      { x: x - spec.half, y: 0, z: z - spec.half },
      { x: x + spec.half, y: spec.h, z: z + spec.half },
      kind === 'crate' ? 'crate' : 'prop',
      { blocksSight: false },
    );
    const prop: Prop = { kind, mesh, body, colliderHandle: col.handle, collider, home: new THREE.Vector3(x, gy + spec.h / 2, z), homeYaw: yaw, broken: false, respawnIn: 0 };
    collider.ref = prop;
    this.byHandle.set(col.handle, prop);
    this.list.push(prop);
    return prop;
  }

  /** Contact-force event from the physics world. Returns true if it smashed a crate. */
  onImpact(h1: number, h2: number, force: number): boolean {
    for (const h of [h1, h2]) {
      const p = this.byHandle.get(h);
      if (p && p.kind === 'crate' && !p.broken && force > CRATE_BREAK_FORCE) {
        this.smash(p);
        return true;
      }
    }
    return false;
  }

  private smash(p: Prop): void {
    p.broken = true;
    p.respawnIn = 40;
    const t = p.body.translation();
    p.body.setEnabled(false);
    p.mesh.visible = false;
    this.collision.remove(p.collider);
    this.smashed.push(new THREE.Vector3(t.x, 0, t.z));
    this.particles.burst({ x: t.x, y: t.y, z: t.z }, 16, 0xc98f4f, 4.5, false, 14);
  }

  /**
   * Claw swipe: crates in reach shatter, cans and cones get flicked away.
   */
  swipe(origin: Vec3, facing: Vec2, reach: number): { broken: THREE.Vector3[]; tipped: number } {
    let tipped = 0;
    this.smashed.length = 0;
    for (const p of this.list) {
      if (p.broken) continue;
      const t = p.body.translation();
      const dx = t.x - origin.x;
      const dz = t.z - origin.z;
      const d = Math.hypot(dx, dz);
      if (d > reach + 0.6 || Math.abs(origin.y - (t.y - 0.5)) > 2.2) continue;
      if (d > 1.4 && (dx * facing.x + dz * facing.y) / d < 0.15) continue;
      if (p.kind === 'crate') {
        this.smash(p);
      } else {
        const m = PROP_SPEC[p.kind].mass;
        p.body.applyImpulse({ x: facing.x * 6 * m, y: 3.2 * m, z: facing.y * 6 * m }, true);
        p.body.applyTorqueImpulse({ x: (Math.random() - 0.5) * m, y: (Math.random() - 0.5) * m, z: (Math.random() - 0.5) * m }, true);
        p.respawnIn = 30;
        tipped++;
      }
    }
    const broken = [...this.smashed];
    this.smashed.length = 0;
    return { broken, tipped };
  }

  /** Keep gameplay AABBs on the moving bodies; quietly put props back home when the player is not looking. */
  update(dt: number, player: Vec3 | null): void {
    for (const p of this.list) {
      if (player && !p.broken) p.mesh.visible = (p.home.x - player.x) ** 2 + (p.home.z - player.z) ** 2 < 80 * 80 || !p.body.isSleeping();
      if (!p.broken && !p.body.isSleeping()) {
        const t = p.body.translation();
        const r = p.body.rotation();
        const upright = 1 - 2 * (r.x * r.x + r.z * r.z) > 0.7;
        const spec = PROP_SPEC[p.kind];
        const top = upright ? t.y + spec.h / 2 : t.y + spec.half;
        this.collision.moveBox(p.collider, { x: t.x - spec.half, y: 0, z: t.z - spec.half }, { x: t.x + spec.half, y: Math.max(0.3, top), z: t.z + spec.half });
        if (Math.hypot(t.x - p.home.x, t.z - p.home.z) > 1.5 && p.respawnIn <= 0) p.respawnIn = 35;
      }
      if (p.respawnIn > 0) {
        p.respawnIn -= dt;
        const far = !player || Math.hypot(player.x - p.home.x, player.z - p.home.z) > 28;
        if (p.respawnIn <= 0 && !far) p.respawnIn = 3; // wait until it would not pop in on screen
        else if (p.respawnIn <= 0) this.reset(p);
      }
    }
  }

  private reset(p: Prop): void {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.homeYaw);
    p.body.setEnabled(true);
    p.body.setTranslation({ x: p.home.x, y: p.home.y, z: p.home.z }, true);
    p.body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
    p.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    p.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    p.body.sleep();
    this.physics.snap(p.body);
    p.mesh.visible = true;
    if (p.broken) this.collision.restore(p.collider);
    p.broken = false;
    const s = PROP_SPEC[p.kind];
    this.collision.moveBox(p.collider, { x: p.home.x - s.half, y: 0, z: p.home.z - s.half }, { x: p.home.x + s.half, y: s.h, z: p.home.z + s.half });
  }

  randomKind(): PropKind {
    return pick(['crate', 'crate', 'can', 'cone'] as const);
  }
}
