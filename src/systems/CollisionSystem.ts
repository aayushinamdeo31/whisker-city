import { clamp } from '../core/util';
import { V3, Aabb, Vec3 } from '../core/math';

export type ColliderKind = 'building' | 'storefront' | 'wall' | 'crate' | 'prop' | 'kiosk' | 'vehicle' | 'palm' | 'furniture';

export interface Collider {
  readonly box: Aabb;
  readonly kind: ColliderKind;
  /** Blocks line-of-sight (police vision) when the sight line passes below its top. */
  readonly blocksSight: boolean;
  active: boolean;
  /** Anything the gameplay layer wants to hang on the collider (a crate record, ...). */
  ref?: unknown;
  /** Internal: de-dupes colliders that span several grid cells within one query. */
  stamp: number;
}

export interface MoveResult {
  hit: boolean;
  /** Accumulated push-out normal (XZ), not normalised. */
  nx: number;
  nz: number;
}

const STEP_UP = 0.18; // anything lower than this is walked over without jumping

/**
 * Lightweight uniform spatial hash over the XZ plane holding Aabb AABBs, plus the
 * circle-vs-AABB sweep used by the cat, cars and cops. Colliders have a vertical extent:
 * a body whose feet are above a collider's top walks over/lands on it, which is what lets
 * Tim Tim hop onto low rooftops and crates.
 */
export class CollisionSystem {
  private readonly cells = new Map<number, Collider[]>();
  /** Every collider ever added (used to mirror the static city into the Rapier world). */
  readonly all: Collider[] = [];
  private stampCounter = 1;
  private readonly tmp: Collider[] = [];

  constructor(private readonly cellSize = 10) {}

  private key(ix: number, iz: number): number {
    return (ix + 4096) * 16384 + (iz + 4096);
  }

  add(
    min: Vec3,
    max: Vec3,
    kind: ColliderKind,
    opts: { blocksSight?: boolean; ref?: unknown } = {},
  ): Collider {
    const c: Collider = {
      box: new Aabb(new V3(min.x, min.y, min.z), new V3(max.x, max.y, max.z)),
      kind,
      blocksSight: opts.blocksSight ?? (kind === 'building' || kind === 'storefront' || kind === 'wall'),
      active: true,
      ref: opts.ref,
      stamp: 0,
    };
    this.forCells(c.box, (list) => list.push(c));
    this.all.push(c);
    return c;
  }

  private readonly moveScratch: MoveResult = { hit: false, nx: 0, nz: 0 };

  /** Re-index a collider whose box changed (e.g. a parked car that got shoved). */
  moveBox(c: Collider, min: Vec3, max: Vec3): void {
    const wasActive = c.active;
    if (wasActive) this.remove(c);
    c.box.min.set(min.x, min.y, min.z);
    c.box.max.set(max.x, max.y, max.z);
    if (wasActive) this.restore(c);
  }

  remove(c: Collider): void {
    if (!c.active) return;
    c.active = false;
    this.forCells(c.box, (list) => {
      const i = list.indexOf(c);
      if (i >= 0) list.splice(i, 1);
    });
  }

  restore(c: Collider): void {
    if (c.active) return;
    c.active = true;
    this.forCells(c.box, (list) => list.push(c));
  }

  private forCells(box: Aabb, fn: (list: Collider[]) => void): void {
    const cs = this.cellSize;
    const x0 = Math.floor(box.min.x / cs);
    const x1 = Math.floor(box.max.x / cs);
    const z0 = Math.floor(box.min.z / cs);
    const z1 = Math.floor(box.max.z / cs);
    for (let ix = x0; ix <= x1; ix++) {
      for (let iz = z0; iz <= z1; iz++) {
        const k = this.key(ix, iz);
        let list = this.cells.get(k);
        if (!list) {
          list = [];
          this.cells.set(k, list);
        }
        fn(list);
      }
    }
  }

  /** Collect unique colliders overlapping the XZ rectangle. The returned array is reused. */
  query(minX: number, minZ: number, maxX: number, maxZ: number): Collider[] {
    const out = this.tmp;
    out.length = 0;
    const stamp = ++this.stampCounter;
    const cs = this.cellSize;
    const x0 = Math.floor(minX / cs);
    const x1 = Math.floor(maxX / cs);
    const z0 = Math.floor(minZ / cs);
    const z1 = Math.floor(maxZ / cs);
    for (let ix = x0; ix <= x1; ix++) {
      for (let iz = z0; iz <= z1; iz++) {
        const list = this.cells.get(this.key(ix, iz));
        if (!list) continue;
        for (const c of list) {
          if (c.stamp === stamp) continue;
          c.stamp = stamp;
          out.push(c);
        }
      }
    }
    return out;
  }

  /** Height of the highest surface under (x,z) that a body standing at `feetY` can step/land onto. */
  groundHeight(x: number, z: number, feetY: number, reach = STEP_UP): number {
    let best = 0;
    for (const c of this.query(x - 0.3, z - 0.3, x + 0.3, z + 0.3)) {
      const b = c.box;
      if (x < b.min.x || x > b.max.x || z < b.min.z || z > b.max.z) continue;
      const top = b.max.y;
      if (top <= feetY + reach && top > best) best = top;
    }
    return best;
  }

  /**
   * Move a circle by (dx,dz) in sub-steps no longer than its radius, pushing it out of every
   * solid AABB whose top is above the body's feet. Returns the accumulated contact normal in `out`
   * (default: a shared scratch object that is overwritten by the next call, so read it immediately; no allocation).
   */
  moveCircle(pos: V3, dx: number, dz: number, radius: number, feetY: number, ignore?: (c: Collider) => boolean, out: MoveResult = this.moveScratch): MoveResult {
    const dist = Math.hypot(dx, dz);
    const steps = Math.max(1, Math.ceil(dist / (radius * 0.9)));
    const sx = dx / steps;
    const sz = dz / steps;
    const res = out;
    res.hit = false;
    res.nx = 0;
    res.nz = 0;
    for (let s = 0; s < steps; s++) {
      pos.x += sx;
      pos.z += sz;
      const near = this.query(pos.x - radius, pos.z - radius, pos.x + radius, pos.z + radius);
      for (const c of near) {
        if (c.box.max.y <= feetY + STEP_UP) continue;
        if (c.box.min.y > feetY + 2.4) continue; // overhead geometry
        if (ignore?.(c)) continue;
        const b = c.box;
        const cx = clamp(pos.x, b.min.x, b.max.x);
        const cz = clamp(pos.z, b.min.z, b.max.z);
        let ox = pos.x - cx;
        let oz = pos.z - cz;
        const d2 = ox * ox + oz * oz;
        if (d2 >= radius * radius) continue;
        if (d2 < 1e-8) {
          // centre is inside the box: eject through the nearest face
          const l = pos.x - b.min.x;
          const r = b.max.x - pos.x;
          const t = pos.z - b.min.z;
          const bt = b.max.z - pos.z;
          const m = Math.min(l, r, t, bt);
          ox = m === l ? -1 : m === r ? 1 : 0;
          oz = m === t ? -1 : m === bt ? 1 : 0;
          pos.x += ox * (m + radius);
          pos.z += oz * (m + radius);
        } else {
          const d = Math.sqrt(d2);
          const push = radius - d;
          ox /= d;
          oz /= d;
          pos.x += ox * push;
          pos.z += oz * push;
        }
        res.hit = true;
        res.nx += ox;
        res.nz += oz;
      }
    }
    return res;
  }

  /** True if a sight line from A to B passes through a sight-blocking collider taller than `minTop`. */
  sightBlocked(ax: number, az: number, bx: number, bz: number, minTop = 2.5): boolean {
    const d = Math.hypot(bx - ax, bz - az);
    const n = Math.max(2, Math.ceil(d / 1.4));
    for (let i = 1; i < n; i++) {
      const t = i / n;
      const x = ax + (bx - ax) * t;
      const z = az + (bz - az) * t;
      for (const c of this.query(x - 0.1, z - 0.1, x + 0.1, z + 0.1)) {
        if (!c.blocksSight || c.box.max.y < minTop) continue;
        if (x >= c.box.min.x && x <= c.box.max.x && z >= c.box.min.z && z <= c.box.max.z) return true;
      }
    }
    return false;
  }

  /** Is this XZ point inside any solid collider taller than `minTop`? (spawn validation) */
  pointBlocked(x: number, z: number, radius = 0.6, minTop = 0.2): boolean {
    for (const c of this.query(x - radius, z - radius, x + radius, z + radius)) {
      if (c.box.max.y < minTop) continue;
      if (x + radius > c.box.min.x && x - radius < c.box.max.x && z + radius > c.box.min.z && z - radius < c.box.max.z) return true;
    }
    return false;
  }
}
