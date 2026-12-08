import { TRAFFIC_PAINTS } from '../../../data/shops';
import type { CollisionSystem } from '../../../systems/CollisionSystem';
import type { RoadGraph } from '../../../world/RoadGraph';
import { TrafficFleet } from '../../../world/TrafficFleet';
import type { CarView } from '../../ports/ViewPort';
import type { BabylonBatch, BabylonRenderPort } from '../BabylonRenderPort';

/** Round-2 vehicles that cruise the streets (duplicates weight the common cars). */
export const TRAFFIC_MODELS = [
  'veh.taxi_q', 'veh.car_q', 'veh.car_q', 'veh.car_q2', 'veh.sports_a', 'veh.sports_b', 'veh.suv_q', 'veh.suv_q',
  'veh.pickup', 'veh.truck_q', 'veh.food_truck',
] as const;
/** Models whose body is a texture atlas or a fixed livery: not recoloured. */
const UNTINTED = new Set(['veh.taxi_q', 'veh.pickup', 'veh.truck_q', 'veh.food_truck']);
const SLOTS = 14;
const HIDDEN = { pos: { x: 0, y: -50, z: 0 }, scale: 0 };

/** One thin-instanced batch per vehicle model; slot i has a fixed body tint (TRAFFIC_PAINTS cycled). */
class ModelPool {
  readonly batch: BabylonBatch;
  private readonly free: number[] = [];
  private readonly tints: (number | undefined)[] = [];
  dirty = false;

  constructor(port: BabylonRenderPort, readonly assetId: string) {
    const hidden = Array.from({ length: SLOTS }, () => ({ ...HIDDEN, pos: { ...HIDDEN.pos } }));
    for (let i = 0; i < SLOTS; i++) {
      this.tints.push(UNTINTED.has(assetId) ? undefined : TRAFFIC_PAINTS[i % TRAFFIC_PAINTS.length]);
      this.free.push(i);
    }
    this.batch = port.spawnInstancedTinted(assetId, hidden, this.tints);
    // instance bounds are not tracked per move: always submit
    for (const m of this.batch.meshes) m.alwaysSelectAsActiveMesh = true;
  }

  /** Body colour of a slot (taxi / atlas vehicles keep their livery: yellow). */
  tintOf(slot: number): number {
    return this.tints[slot] ?? 0xffc21a;
  }

  claim(paint: number): number {
    if (this.free.length === 0) return -1;
    let k = this.free.findIndex((i) => this.tints[i] === paint);
    if (k < 0) k = 0;
    return this.free.splice(k, 1)[0] as number;
  }

  release(slot: number): void {
    this.batch.setTransformDeferred(slot, HIDDEN);
    this.dirty = true;
    this.free.push(slot);
  }
}

/** A traffic car as one slot of a model pool: the CarView port with no body animation. */
class SlotCarView implements CarView {
  x = 0;
  y = 0;
  z = 0;
  heading = 0;
  private visible = true;
  private readonly xf = { pos: { x: 0, y: 0, z: 0 }, yaw: 0 };

  constructor(private readonly pool: ModelPool, private readonly slot: number) {}

  /** The colour this car really is (a carjacked car gets the same paint). */
  get tint(): number {
    return this.slot >= 0 ? this.pool.tintOf(this.slot) : 0xffc21a;
  }

  setPose(px: number, py: number, pz: number): void {
    this.setArcadePose(px, py, pz, this.heading);
  }

  setArcadePose(x: number, y: number, z: number, heading: number): void {
    this.x = x;
    this.y = y;
    this.z = z;
    this.heading = heading;
    if (!this.visible || this.slot < 0) return;
    this.xf.pos.x = x;
    this.xf.pos.y = y;
    this.xf.pos.z = z;
    this.xf.yaw = heading;
    this.pool.batch.setTransformDeferred(this.slot, this.xf);
    this.pool.dirty = true;
  }

  setWheelsArcade(): void {}
  setWheel(): void {}

  setVisible(v: boolean): void {
    if (v === this.visible) return;
    this.visible = v;
    if (v) this.setArcadePose(this.x, this.y, this.z, this.heading);
    else if (this.slot >= 0) {
      this.pool.batch.setTransformDeferred(this.slot, HIDDEN);
      this.pool.dirty = true;
    }
  }

  setDriverVisible(): void {}
  setPaint(): void {}
  setSiren(): void {}
  update(): void {}

  dispose(): void {
    if (this.slot >= 0) this.pool.release(this.slot);
  }
}

/** Pools of vehicle batches keyed by model id. */
class TrafficPools {
  private readonly pools = new Map<string, ModelPool>();

  constructor(private readonly port: BabylonRenderPort) {}

  view(modelId: string, paint: number): CarView {
    let pool = this.pools.get(modelId);
    if (!pool) this.pools.set(modelId, (pool = new ModelPool(this.port, modelId)));
    return new SlotCarView(pool, pool.claim(paint));
  }

  commit(): void {
    for (const p of this.pools.values()) {
      if (!p.dirty) continue;
      p.dirty = false;
      p.batch.commit();
    }
  }
}

/**
 * Ambient traffic on Babylon: the engine-neutral TrafficFleet driving logic with each car a slot of a thin-instanced
 * vehicle batch (one draw per primitive per model instead of per car; no shadow-pass cost).
 */
export class BabylonTraffic extends TrafficFleet {
  private constructor(roads: RoadGraph, collision: CollisionSystem, private readonly pools: TrafficPools, models: readonly string[]) {
    super(roads, collision, (id, paint) => pools.view(id, paint), models);
  }

  /** Builds the fleet for the manifest vehicles that exist. */
  static create(port: BabylonRenderPort, roads: RoadGraph, collision: CollisionSystem): BabylonTraffic {
    const models = TRAFFIC_MODELS.filter((id) => port.has(id));
    return new BabylonTraffic(roads, collision, new TrafficPools(port), models.length ? models : ['veh.sedan']);
  }

  override setCap(n: number, around: Parameters<TrafficFleet['setCap']>[1]): void {
    super.setCap(n, around);
    for (const u of this.units) if (u.car.view instanceof SlotCarView) u.paint = u.car.view.tint;
  }

  override update(dt: number, player: Parameters<TrafficFleet['update']>[1], obstacles: Parameters<TrafficFleet['update']>[2]): void {
    super.update(dt, player, obstacles);
    this.pools.commit();
  }
}
