import * as THREE from 'three';
import { assetById } from '../data/assets';
import type { InstanceBatch, ModelHandle, RenderPort, Transform } from '../engine/ports/RenderPort';
import type { ColliderKind, CollisionSystem } from '../systems/CollisionSystem';

/** Side of a spatial chunk for instanced batches: each chunk is frustum-culled as a unit. */
const CHUNK = 100;

export { TINTS, PAINTS } from './layout/palettes';

interface Pending {
  id: string;
  xf: Transform[];
}

/**
 * World-side helper around RenderPort: queues static repeats per (asset, 100 m chunk), flushes them as
 * instanced batches (re-enabling frustum culling per chunk), spawns tinted singles and derives
 * colliders from the manifest AABB. Everything visible goes through the port; when an asset is
 * missing the port draws its fallback box and the caller's procedural alternative is not used,
 * so callers gate on `has()` first.
 */
export class AssetKit {
  private readonly pending = new Map<string, Pending>();
  private readonly batches: InstanceBatch[] = [];
  private readonly recs: { id: string; root: THREE.Object3D; x0: number; x1: number; z0: number; z1: number; armed: boolean }[] = [];
  /** Chunks whose bounds are further than this from the camera are hidden (props are small; haze hides them). */
  viewRadius = 120;
  /** Every asset id requested so far (for preload lists / tests). */
  readonly used = new Set<string>();
  /** Tinted singles placed so far (debug / tests / screenshot targets). */
  readonly placed: { id: string; x: number; z: number }[] = [];

  constructor(
    readonly port: RenderPort,
    private readonly collision: CollisionSystem,
    private readonly groundAt: (x: number, z: number) => number,
  ) {}

  /** True when the manifest knows the id (so a spawn will not warn). */
  has(id: string): boolean {
    return this.port.has(id);
  }

  /** Ground height under (x, z): the kerb slab or 0. */
  ground(x: number, z: number): number {
    return this.groundAt(x, z);
  }

  /** Queue one static instance (flushed by `flush()`); y defaults to the ground height. */
  add(id: string, x: number, z: number, yaw = 0, scale = 1, y?: number): void {
    if (!this.has(id)) return;
    this.used.add(id);
    const key = `${id}|${Math.floor((x + 200) / CHUNK)},${Math.floor((z + 200) / CHUNK)}`;
    let p = this.pending.get(key);
    if (!p) this.pending.set(key, (p = { id, xf: [] }));
    p.xf.push({ pos: { x, y: y ?? this.groundAt(x, z), z }, yaw, scale });
  }

  /** Spawn one non-instanced model (tintable). */
  one(id: string, x: number, z: number, yaw = 0, tint?: number, scale = 1, y?: number): ModelHandle | null {
    if (!this.has(id)) return null;
    this.used.add(id);
    this.placed.push({ id, x, z });
    const h = this.port.spawn(id, { pos: { x, y: y ?? this.groundAt(x, z), z }, yaw, scale });
    if (tint !== undefined) h.setTint?.(tint);
    return h;
  }

  /** Footprint (half extents on x, z) of an asset at the given yaw and scale, or null. */
  half(id: string, yaw = 0, scale = 1): { hx: number; hz: number; h: number } | null {
    const b = assetById(id)?.box;
    if (!b) return null;
    const c = Math.abs(Math.cos(yaw));
    const s = Math.abs(Math.sin(yaw));
    const ex = Math.max(Math.abs(b[0]), Math.abs(b[3]));
    const ez = Math.max(Math.abs(b[2]), Math.abs(b[5]));
    return { hx: (ex * c + ez * s) * scale, hz: (ex * s + ez * c) * scale, h: b[4] * scale };
  }

  /** Collider from the manifest box (box/cylinder colliders only; cylinders become a slim trunk box). */
  collide(id: string, x: number, z: number, yaw = 0, scale = 1, kind: ColliderKind = 'furniture', y0 = 0): void {
    const def = assetById(id);
    const f = this.half(id, yaw, scale);
    if (!def || !f || def.collider === 'none') return;
    let { hx, hz } = f;
    if (def.collider === 'cylinder') hx = hz = Math.max(0.25, Math.min(hx, hz) * 0.18);
    this.collision.add({ x: x - hx, y: y0, z: z - hz }, { x: x + hx, y: y0 + f.h, z: z + hz }, kind, { blocksSight: kind === 'building' });
  }

  /** Build the queued instanced batches (call once, after the whole world has queued). */
  flush(): void {
    for (const p of this.pending.values()) {
      const b = this.port.spawnInstanced(p.id, p.xf);
      this.batches.push(b);
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const t of p.xf) { x0 = Math.min(x0, t.pos.x); x1 = Math.max(x1, t.pos.x); z0 = Math.min(z0, t.pos.z); z1 = Math.max(z1, t.pos.z); }
      this.recs.push({ id: p.id, root: (b as unknown as { root: THREE.Object3D }).root, x0: x0 - 6, x1: x1 + 6, z0: z0 - 6, z1: z1 + 6, armed: false });
    }
    this.pending.clear();
  }

  /**
   * Instanced meshes appear asynchronously (after the GLB loads) and the port creates them with
   * frustum culling off. Re-enable it per chunk so off-screen chunks cost no draw calls, and hide
   * chunks beyond `viewRadius` of the camera. Call a few times per second.
   */
  tick(cam: { x: number; z: number }): void {
    const r2 = this.viewRadius * this.viewRadius;
    for (const rec of this.recs) {
      const dx = Math.max(rec.x0 - cam.x, 0, cam.x - rec.x1);
      const dz = Math.max(rec.z0 - cam.z, 0, cam.z - rec.z1);
      rec.root.visible = dx * dx + dz * dz < r2;
      if (rec.armed || !rec.root.children.length) continue;
      // small props (< 3 m) skip the shadow pass: invisible there, and it halves their draw cost
      const small = (assetById(rec.id)?.box?.[4] ?? 9) < 3;
      for (const m of rec.root.children) {
        m.frustumCulled = true;
        if (small) m.traverse((o) => { o.castShadow = false; });
      }
      rec.armed = true;
    }
  }
}
