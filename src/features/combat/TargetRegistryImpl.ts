import type { Damageable, HitResult, TargetRegistry } from '../../core/combat';
import type { EventBus } from '../../core/EventBus';
import type { GameEvents, Team } from '../../core/events';
import type { Vec3 } from '../../core/math';

/** Engine hooks the registry needs (injected so the rules stay testable without a renderer / Rapier). */
export interface RegistryDeps {
  bus: EventBus<GameEvents>;
  /** True when a sight-blocking collider lies between two ground points. */
  sightBlocked(ax: number, az: number, bx: number, bz: number): boolean;
  /** Distance along the ray to the first static blocker (Infinity if none within maxDist). */
  blockerDistance(origin: Vec3, dir: Vec3, maxDist: number): number;
}

const CELL = 8;
const key = (cx: number, cz: number): number => (cx + 512) * 1024 + (cz + 512);

/**
 * Ray vs. vertical cylinder (axis through cx,cz, y0..y1). Returns the entry distance along the
 * (normalised) ray, or -1 on a miss / beyond maxT.
 */
export function rayCylinder(o: Vec3, d: Vec3, cx: number, cz: number, r: number, y0: number, y1: number, maxT: number): number {
  const ox = o.x - cx;
  const oz = o.z - cz;
  const a = d.x * d.x + d.z * d.z;
  let t0: number;
  let t1: number;
  if (a < 1e-9) {
    if (ox * ox + oz * oz > r * r) return -1;
    t0 = 0;
    t1 = maxT;
  } else {
    const b = ox * d.x + oz * d.z;
    const c = ox * ox + oz * oz - r * r;
    const disc = b * b - a * c;
    if (disc < 0) return -1;
    const s = Math.sqrt(disc);
    t0 = (-b - s) / a;
    t1 = (-b + s) / a;
  }
  if (t1 < 0 || t0 > maxT) return -1;
  // clip to the y slab
  if (Math.abs(d.y) < 1e-9) {
    if (o.y < y0 || o.y > y1) return -1;
  } else {
    const ya = (y0 - o.y) / d.y;
    const yb = (y1 - o.y) / d.y;
    t0 = Math.max(t0, Math.min(ya, yb));
    t1 = Math.min(t1, Math.max(ya, yb));
  }
  if (t0 > t1 || t1 < 0) return -1;
  const t = Math.max(0, t0);
  return t <= maxT ? t : -1;
}

/** Spatial registry of damageables (8 m bucket grid) + hit queries. Token TARGETS. */
export class TargetRegistryImpl implements TargetRegistry {
  private readonly all: Damageable[] = [];
  private grid = new Map<number, Damageable[]>();
  private dirty = true;

  constructor(private readonly deps: RegistryDeps) {}

  add(d: Damageable): () => void {
    this.all.push(d);
    this.dirty = true;
    return () => {
      const i = this.all.indexOf(d);
      if (i >= 0) {
        this.all.splice(i, 1);
        this.dirty = true;
      }
    };
  }

  /** Every registered damageable (debug / tests). */
  list(): readonly Damageable[] {
    return this.all;
  }

  /** Re-bucket after movement. Called once per frame; queries also refresh when add/remove dirtied the grid. */
  refresh(): void {
    this.grid.clear();
    for (const d of this.all) {
      const k = key(Math.floor(d.pos.x / CELL), Math.floor(d.pos.z / CELL));
      const b = this.grid.get(k);
      if (b) b.push(d);
      else this.grid.set(k, [d]);
    }
    this.dirty = false;
  }

  private near(x: number, z: number, r: number, cb: (d: Damageable) => void): void {
    if (this.dirty) this.refresh();
    const x0 = Math.floor((x - r) / CELL);
    const x1 = Math.floor((x + r) / CELL);
    const z0 = Math.floor((z - r) / CELL);
    const z1 = Math.floor((z + r) / CELL);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const b = this.grid.get(key(cx, cz));
        if (b) for (const d of b) cb(d);
      }
    }
  }

  acquire(origin: Vec3, forward: Vec3, maxDist: number, halfAngle: number, exclude: Team): Damageable | null {
    const fl = Math.hypot(forward.x, forward.z) || 1;
    const fx = forward.x / fl;
    const fz = forward.z / fl;
    const cosMin = Math.cos(halfAngle);
    let best: Damageable | null = null;
    let bestD = Infinity;
    this.near(origin.x, origin.z, maxDist, (d) => {
      if (!d.alive || d.team === exclude) return;
      const dx = d.pos.x - origin.x;
      const dz = d.pos.z - origin.z;
      const dist = Math.hypot(dx, dz);
      if (dist - d.radius > maxDist) return;
      if (dist > 0.3 && (dx * fx + dz * fz) / dist < cosMin) return;
      if (dist >= bestD) return;
      if (this.deps.sightBlocked(origin.x, origin.z, d.pos.x, d.pos.z)) return;
      best = d;
      bestD = dist;
    });
    return best;
  }

  hitscan(origin: Vec3, dir: Vec3, maxDist: number, exclude: Team, out: HitResult): HitResult {
    const wall = Math.min(maxDist, this.deps.blockerDistance(origin, dir, maxDist));
    let bestT = wall;
    let hit: Damageable | null = null;
    // the ray can travel in any direction, so scan the cells around its midpoint with the full radius
    const mx = origin.x + dir.x * wall * 0.5;
    const mz = origin.z + dir.z * wall * 0.5;
    this.near(mx, mz, wall * 0.5 + 2, (d) => {
      if (!d.alive || d.team === exclude) return;
      const t = rayCylinder(origin, dir, d.pos.x, d.pos.z, d.radius, d.pos.y, d.pos.y + d.height, bestT);
      if (t >= 0 && t <= bestT) {
        bestT = t;
        hit = d;
      }
    });
    out.target = hit;
    out.distance = bestT;
    out.point.x = origin.x + dir.x * bestT;
    out.point.y = origin.y + dir.y * bestT;
    out.point.z = origin.z + dir.z * bestT;
    return out;
  }

  inRadius(center: Vec3, r: number, cb: (d: Damageable) => void): void {
    const r2 = r * r;
    this.near(center.x, center.z, r, (d) => {
      if (!d.alive) return;
      const dx = d.pos.x - center.x;
      const dz = d.pos.z - center.z;
      const dy = Math.max(0, d.pos.y - center.y, center.y - (d.pos.y + d.height));
      const edge = Math.max(0, Math.hypot(dx, dz) - d.radius);
      if (edge * edge + dy * dy <= r2) cb(d);
    });
  }

  damage(target: Damageable, amount: number, by: Team, dir: Vec3): void {
    if (!target.alive || amount <= 0) return;
    const bus = this.deps.bus;
    target.takeDamage(amount, by, dir);
    bus.emit('entity:damaged', { targetId: target.id, team: target.team, amount, by });
    const killed = !target.alive;
    if (killed) bus.emit('entity:killed', { targetId: target.id, team: target.team, archetype: target.archetype, pos: { x: target.pos.x, y: target.pos.y, z: target.pos.z }, by });
    if (by !== 'player') return;
    // SPEC F3 crimes (witness rules are applied by the WantedBridge)
    if (target.team === 'police') bus.emit('crime', { kind: killed ? 'ko_cop' : 'assault_cop', pos: { x: target.pos.x, y: target.pos.y, z: target.pos.z }, witnessed: false });
    else if (target.team === 'citizen') bus.emit('crime', { kind: 'assault_citizen', pos: { x: target.pos.x, y: target.pos.y, z: target.pos.z }, witnessed: false });
  }
}
