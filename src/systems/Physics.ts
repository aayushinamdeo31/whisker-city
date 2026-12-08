import RAPIER from '@dimforge/rapier3d-compat';
import type { Aabb } from '../core/math';
import type { PoseTarget } from '../engine/ports/ViewPort';

export { RAPIER };
export type Body = InstanceType<typeof RAPIER.RigidBody>;
export type World = InstanceType<typeof RAPIER.World>;

/** Receives the interpolated pose of a rigid body each frame (an engine view, a mesh adapter, a test spy). */
export type SyncTarget = PoseTarget;

interface Synced {
  body: Body;
  target: SyncTarget;
  /** [x, y, z, qx, qy, qz, qw] previous / current physics state. */
  prev: number[];
  curr: number[];
}

function readState(body: Body, out: number[]): void {
  const t = body.translation();
  const r = body.rotation();
  out[0] = t.x; out[1] = t.y; out[2] = t.z; out[3] = r.x; out[4] = r.y; out[5] = r.z; out[6] = r.w;
}

/** Quaternion slerp of two [x,y,z,w] slices (shortest path), written through `target`. */
function slerpPose(s: Synced, a: number): void {
  const p = s.prev, c = s.curr;
  let cos = p[3]! * c[3]! + p[4]! * c[4]! + p[5]! * c[5]! + p[6]! * c[6]!;
  const sign = cos < 0 ? -1 : 1;
  cos *= sign;
  let k0 = 1 - a, k1 = a;
  if (cos < 0.9995) {
    const om = Math.acos(cos);
    const sn = Math.sin(om);
    k0 = Math.sin((1 - a) * om) / sn;
    k1 = Math.sin(a * om) / sn;
  }
  k1 *= sign;
  let qx = p[3]! * k0 + c[3]! * k1, qy = p[4]! * k0 + c[4]! * k1, qz = p[5]! * k0 + c[5]! * k1, qw = p[6]! * k0 + c[6]! * k1;
  const l = Math.hypot(qx, qy, qz, qw) || 1;
  qx /= l; qy /= l; qz /= l; qw /= l;
  s.target.setPose(p[0]! + (c[0]! - p[0]!) * a, p[1]! + (c[1]! - p[1]!) * a, p[2]! + (c[2]! - p[2]!) * a, qx, qy, qz, qw);
}

/** Physics runs at a fixed rate; every frame we interpolate between the last two states so motion is smooth at any refresh rate. */
export const STEP = 1 / 60;

/**
 * Thin wrapper around a Rapier world: fixed timestep, render interpolation, and contact-force events
 * (so collisions can make sounds whose loudness matches how hard things hit).
 */
export class Physics {
  readonly world: World;
  readonly events = new RAPIER.EventQueue(true);
  private readonly synced: Synced[] = [];
  /** Handle -> callback so the game can react to impacts on specific colliders. */
  onImpact: ((force: number, x: number, y: number, z: number, h1: number, h2: number) => void) | null = null;

  /** RAPIER.init() must have resolved first (the AssetLoader does it under the loading bar). */
  constructor() {
    this.world = new RAPIER.World({ x: 0, y: -9.81 * 1.6, z: 0 }); // slightly heavier gravity reads as "toy-like" and snappy
    this.world.timestep = STEP;
  }

  /** Ground slab plus a fixed cuboid for every static collider of the city (buildings, storefronts, terraces, palms, walls). */
  mirrorStatic(colliders: readonly { box: Aabb; kind: string }[]): void {
    this.world.createCollider(RAPIER.ColliderDesc.cuboid(500, 0.5, 500).setTranslation(0, -0.5, 0).setFriction(1));
    const keep = new Set(['building', 'storefront', 'wall', 'kiosk', 'palm', 'furniture']);
    for (const c of colliders) {
      if (!keep.has(c.kind)) continue;
      const b = c.box;
      this.world.createCollider(
        RAPIER.ColliderDesc.cuboid((b.max.x - b.min.x) / 2, (b.max.y - b.min.y) / 2, (b.max.z - b.min.z) / 2)
          .setTranslation((b.max.x + b.min.x) / 2, (b.max.y + b.min.y) / 2, (b.max.z + b.min.z) / 2)
          .setFriction(0.6)
          .setRestitution(0.1),
      );
    }
  }

  /** Keep a target (view/mesh adapter) glued, with interpolation, to a rigid body. */
  sync(body: Body, target: SyncTarget): void {
    const curr: number[] = [];
    readState(body, curr);
    target.setPose(curr[0]!, curr[1]!, curr[2]!, curr[3]!, curr[4]!, curr[5]!, curr[6]!);
    this.synced.push({ body, target, prev: curr.slice(), curr });
  }

  step(): void {
    for (const s of this.synced) {
      for (let i = 0; i < 7; i++) s.prev[i] = s.curr[i]!;
    }
    this.world.step(this.events);
    for (const s of this.synced) {
      if (s.body.isSleeping()) continue;
      readState(s.body, s.curr);
    }
    this.events.drainContactForceEvents((e) => {
      const f = e.totalForceMagnitude();
      const c = this.world.getCollider(e.collider1());
      const p = c ? c.translation() : { x: 0, y: 0, z: 0 };
      this.onImpact?.(f, p.x, p.y, p.z, e.collider1(), e.collider2());
    });
  }

  /** alpha in [0,1): how far we are between the previous and the current physics state. */
  interpolate(alpha: number): void {
    for (const s of this.synced) slerpPose(s, alpha);
  }

  /** Teleports must also reset the interpolation history, or the object visibly streaks across the map. */
  snap(body: Body): void {
    const s = this.synced.find((x) => x.body === body);
    if (!s) return;
    readState(body, s.curr);
    for (let i = 0; i < 7; i++) s.prev[i] = s.curr[i]!;
  }
}
