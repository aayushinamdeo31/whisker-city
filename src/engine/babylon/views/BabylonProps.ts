import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CylinderBuilder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { V3, type Vec2, type Vec3 } from '../../../core/math';
import { pick } from '../../../core/util';
import type { Collider, CollisionSystem } from '../../../systems/CollisionSystem';
import { RAPIER, type Body, type Physics } from '../../../systems/Physics';
import type { GameProps, PropRecord } from '../../../world/GameWorld';
import type { FxPort } from '../../ports/FxPort';
import type { BabylonModelHandle, BabylonRenderPort, MeshHook } from '../BabylonRenderPort';

type PropKind = PropRecord['kind'];

interface Prop extends PropRecord {
  node: TransformNode;
  model: BabylonModelHandle | null;
  collider: Collider;
  home: V3;
  homeYaw: number;
  respawnIn: number;
}

const SPEC: Record<PropKind, { half: number; h: number; mass: number }> = {
  crate: { half: 0.55, h: 1.1, mass: 14 },
  can: { half: 0.36, h: 0.95, mass: 5 },
  cone: { half: 0.28, h: 0.75, mass: 2 },
};
/** glTF used per kind and its spawn scale (cone is a procedural mesh: no glTF in the manifest). */
const MODEL: Record<PropKind, { id: string; k: number } | null> = {
  crate: { id: 'prop.kk_box_a', k: 1.05 },
  can: { id: 'dock.barrel', k: 0.72 },
  cone: null,
};
/** Contact force (N) that smashes a crate (a car at ~9 m/s or more). */
const CRATE_BREAK_FORCE = 8000;
const NEAR2 = 70 * 70;

/**
 * Knockable crates / cans / cones on Babylon: the PropField rules (Rapier dynamic bodies, claw flicks, crate smashing,
 * quiet respawn) with glTF visuals (KayKit box, Kenney barrel, procedural cone) driven by Physics.sync.
 */
export class BabylonProps implements GameProps {
  readonly list: Prop[] = [];
  readonly smashed: V3[] = [];
  private readonly byHandle = new Map<number, Prop>();
  private coneMesh: Mesh | null = null;
  private serial = 0;

  constructor(
    private readonly scene: Scene,
    private readonly port: BabylonRenderPort,
    private readonly hook: MeshHook | null,
    private readonly collision: CollisionSystem,
    private readonly fx: FxPort,
    private readonly physics: Physics,
  ) {}

  private cone(): Mesh {
    if (!this.coneMesh) {
      const m = CylinderBuilder.CreateCylinder('coneProto', { diameterTop: 0.04, diameterBottom: 0.56, height: 0.75, tessellation: 14 }, this.scene);
      const mat = new StandardMaterial('cone', this.scene);
      mat.diffuseColor = new Color3(1, 0.42, 0.12).toLinearSpace();
      mat.specularColor = Color3.Black();
      m.material = mat;
      m.setEnabled(false);
      m.isPickable = false;
      this.coneMesh = m;
    }
    return this.coneMesh;
  }

  add(kind: PropKind, x: number, z: number): Prop {
    const spec = SPEC[kind];
    const node = new TransformNode(`prop:${kind}:${this.serial++}`, this.scene);
    node.rotationQuaternion = Quaternion.Identity();
    let model: BabylonModelHandle | null = null;
    const m = MODEL[kind];
    if (m && this.port.has(m.id)) {
      model = this.port.spawn(m.id, { pos: { x: 0, y: -spec.h / 2, z: 0 }, scale: m.k }) as BabylonModelHandle;
      model.root.parent = node;
    } else {
      const inst = this.cone().createInstance(`cone:${this.serial}`);
      inst.parent = node;
      inst.position.y = 0;
      inst.isPickable = false;
      this.hook?.(inst, false);
    }
    const yaw = kind === 'crate' ? Math.random() * 0.6 : 0;
    const q = Quaternion.RotationAxis(Vector3.Up(), yaw);
    const gy = this.collision.groundHeight(x, z, 99, 0);
    const body = this.physics.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(x, gy + spec.h / 2, z).setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }).setLinearDamping(0.25).setAngularDamping(0.35),
    );
    const desc =
      kind === 'crate' ? RAPIER.ColliderDesc.cuboid(spec.half, spec.half, spec.half) : kind === 'can' ? RAPIER.ColliderDesc.cylinder(spec.h / 2, spec.half) : RAPIER.ColliderDesc.cone(spec.h / 2, spec.half);
    const col = this.physics.world.createCollider(
      desc
        .setMass(spec.mass)
        .setFriction(0.7)
        .setRestitution(kind === 'can' ? 0.35 : 0.15)
        .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
        .setContactForceEventThreshold(kind === 'crate' ? 4000 : 1500),
      body,
    );
    this.physics.sync(body, {
      setPose: (px, py, pz, qx, qy, qz, qw) => {
        node.position.set(px, py, pz);
        (node.rotationQuaternion as Quaternion).set(qx, qy, qz, qw);
      },
    });
    const collider = this.collision.add(
      { x: x - spec.half, y: 0, z: z - spec.half },
      { x: x + spec.half, y: spec.h, z: z + spec.half },
      kind === 'crate' ? 'crate' : 'prop',
      { blocksSight: false },
    );
    const prop: Prop = { kind, node, model, body: body as Body, colliderHandle: col.handle, collider, home: new V3(x, gy + spec.h / 2, z), homeYaw: yaw, broken: false, respawnIn: 0 };
    collider.ref = prop;
    node.position.set(x, gy + spec.h / 2, z);
    this.byHandle.set(col.handle, prop);
    this.list.push(prop);
    return prop;
  }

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
    p.node.setEnabled(false);
    this.collision.remove(p.collider);
    this.smashed.push(new V3(t.x, 0, t.z));
    this.fx.burst({ x: t.x, y: t.y, z: t.z }, 16, 0xc98f4f, 4.5, false, 14);
  }

  swipe(origin: Vec3, facing: Vec2, reach: number): { broken: V3[]; tipped: number } {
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
      if (p.kind === 'crate') this.smash(p);
      else {
        const m = SPEC[p.kind].mass;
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

  update(dt: number, player: Vec3 | null): void {
    for (const p of this.list) {
      if (player && !p.broken) p.node.setEnabled((p.home.x - player.x) ** 2 + (p.home.z - player.z) ** 2 < NEAR2 || !p.body.isSleeping());
      if (!p.broken && !p.body.isSleeping()) {
        const t = p.body.translation();
        const r = p.body.rotation();
        const upright = 1 - 2 * (r.x * r.x + r.z * r.z) > 0.7;
        const spec = SPEC[p.kind];
        const top = upright ? t.y + spec.h / 2 : t.y + spec.half;
        this.collision.moveBox(p.collider, { x: t.x - spec.half, y: 0, z: t.z - spec.half }, { x: t.x + spec.half, y: Math.max(0.3, top), z: t.z + spec.half });
        if (Math.hypot(t.x - p.home.x, t.z - p.home.z) > 1.5 && p.respawnIn <= 0) p.respawnIn = 35;
      }
      if (p.respawnIn > 0) {
        p.respawnIn -= dt;
        const far = !player || Math.hypot(player.x - p.home.x, player.z - p.home.z) > 28;
        if (p.respawnIn <= 0 && !far) p.respawnIn = 3;
        else if (p.respawnIn <= 0) this.reset(p);
      }
    }
  }

  private reset(p: Prop): void {
    const s = Math.sin(p.homeYaw / 2);
    const c = Math.cos(p.homeYaw / 2);
    p.body.setEnabled(true);
    p.body.setTranslation({ x: p.home.x, y: p.home.y, z: p.home.z }, true);
    p.body.setRotation({ x: 0, y: s, z: 0, w: c }, true);
    p.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    p.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    p.body.sleep();
    this.physics.snap(p.body);
    p.node.setEnabled(true);
    if (p.broken) this.collision.restore(p.collider);
    p.broken = false;
    const sp = SPEC[p.kind];
    this.collision.moveBox(p.collider, { x: p.home.x - sp.half, y: 0, z: p.home.z - sp.half }, { x: p.home.x + sp.half, y: sp.h, z: p.home.z + sp.half });
  }

  randomKind(): PropKind {
    return pick(['crate', 'crate', 'can', 'cone'] as const);
  }
}
