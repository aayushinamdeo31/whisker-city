import type { Vec3 } from '../core/math';
import { angleDiff, clamp, mulberry32, pick } from '../core/util';
import { TRAFFIC_PAINTS } from '../data/shops';
import { Car } from '../entities/Car';
import type { CarView } from '../engine/ports/ViewPort';
import { gapAhead, laneTarget, speedFactorForGap } from '../features/traffic/TrafficRules';
import type { CollisionSystem } from '../systems/CollisionSystem';
import type { RoadGraph } from './RoadGraph';

/** Obstacle seen by traffic (the player, parked player cars). */
export interface Obstacle {
  readonly x: number;
  readonly z: number;
}

/** One ambient car. */
export interface TrafficUnit {
  readonly car: Car;
  node: number;
  prevNode: number;
  /** Cruise speed, m/s. */
  cruise: number;
  /** Body paint (hex). */
  paint: number;
  active: boolean;
  /** Seconds spent stopped by something ahead. */
  blocked: number;
  /** While > 0 the unit ignores blockers (breaks gridlock). */
  ignore: number;
}

/** The traffic surface the TrafficSystem feature drives (satisfied by AmbientTraffic and TrafficFleet). */
export interface TrafficHandle {
  readonly units: TrafficUnit[];
  setCap(n: number, around: Vec3): void;
  scatter(around: Vec3): void;
  nearest(x: number, z: number, reach: number): TrafficUnit | null;
  remove(u: TrafficUnit): void;
  update(dt: number, player: Vec3, obstacles: readonly Obstacle[]): void;
}

const STOP_GAP = 5.2;
const FREE_GAP = 13;
const LOOK_AHEAD = 16;
const HALF_WIDTH = 1.9;
const RECYCLE_DIST = 135;
const SPAWN_MIN = 30;
const SPAWN_MAX = 105;
const MAX_UNITS = 14;

const _t = { x: 0, z: 0 };
const _p = { x: 0, z: 0 };

/** Creates the engine view of one traffic car (model id from the fleet's list, already tinted by `setPaint`). */
export type TrafficViewFactory = (modelId: string, paint: number) => CarView;

/**
 * Engine-neutral ambient traffic (ADR-002 M3b): the driving logic of AmbientTraffic (right-hand lane, slows for corners,
 * stops for anything ahead, recycles around the player) with the visuals injected as a CarView factory. The three
 * AmbientTraffic keeps its procedural meshes; Babylon builds this with tinted veh.* glTFs.
 */
export class TrafficFleet implements TrafficHandle {
  readonly units: TrafficUnit[] = [];
  private readonly rnd = mulberry32(0x7a11c);

  constructor(
    private readonly roads: RoadGraph,
    private readonly collision: CollisionSystem,
    private readonly makeView: TrafficViewFactory,
    private readonly models: readonly string[],
  ) {}

  /** Keep exactly `n` cars alive (spawning around `around` when growing) and the rest hidden. */
  setCap(n: number, around: Vec3): void {
    const target = Math.min(MAX_UNITS, Math.max(0, Math.round(n)));
    while (this.units.length < target) {
      if (!this.addUnit(around)) break;
    }
    this.units.forEach((u, i) => {
      u.active = i < target;
      u.car.view.setVisible(u.active);
    });
  }

  private addUnit(around: Vec3): boolean {
    const paint = pick(TRAFFIC_PAINTS);
    const cruise = 6 + this.rnd() * 5;
    const modelId = this.models[Math.floor(this.rnd() * this.models.length)] as string;
    const car = new Car({ view: this.makeView(modelId, paint), maxSpeed: cruise });
    const u: TrafficUnit = { car, node: 0, prevNode: -1, cruise, paint, active: true, blocked: 0, ignore: 0 };
    this.units.push(u);
    if (!this.place(u, around, SPAWN_MIN, SPAWN_MAX)) {
      this.units.pop();
      car.view.dispose();
      return false;
    }
    return true;
  }

  /** Put a unit on a random road in the ring [min, max] around `around`, in its lane, facing along it. */
  private place(u: TrafficUnit, around: Vec3, min: number, max: number): boolean {
    for (let tries = 0; tries < 40; tries++) {
      const node = this.roads.randomNode();
      const p = this.roads.pos(node);
      const d = Math.hypot(p.x - around.x, p.z - around.z);
      if (d < min || d > max) continue;
      const nbs = this.roads.neighbors(node);
      if (nbs.length === 0) continue;
      const next = nbs[Math.floor(this.rnd() * nbs.length)] as number;
      const np = this.roads.pos(next);
      laneTarget(p.x, p.z, p.x - (np.x - p.x), p.z - (np.z - p.z), _p);
      if (this.units.some((o) => o !== u && Math.hypot(o.car.pos.x - _p.x, o.car.pos.z - _p.z) < 7)) continue;
      u.car.pos.set(_p.x, 0, _p.z);
      u.car.vel.set(0, 0);
      u.car.heading = Math.atan2(np.x - p.x, np.z - p.z);
      u.node = next;
      u.prevNode = node;
      u.blocked = 0;
      u.ignore = 0;
      u.car.syncVisual(0);
      return true;
    }
    return false;
  }

  /** Move every car to a fresh spot around a position (game start, respawn). */
  scatter(around: Vec3): void {
    for (const u of this.units) this.place(u, around, SPAWN_MIN, SPAWN_MAX);
  }

  /** Nearest active car within `reach` of (x, z). */
  nearest(x: number, z: number, reach: number): TrafficUnit | null {
    let best: TrafficUnit | null = null;
    let bd = reach * reach;
    for (const u of this.units) {
      if (!u.active) continue;
      const d2 = (u.car.pos.x - x) ** 2 + (u.car.pos.z - z) ** 2;
      if (d2 <= bd) {
        bd = d2;
        best = u;
      }
    }
    return best;
  }

  /** Take a car out of the city (carjacked); the cap refills it elsewhere. */
  remove(u: TrafficUnit): void {
    const i = this.units.indexOf(u);
    if (i < 0) return;
    this.units.splice(i, 1);
    u.car.view.dispose();
  }

  update(dt: number, player: Vec3, obstacles: readonly Obstacle[]): void {
    const roads = this.roads;
    for (const u of this.units) {
      if (!u.active) continue;
      const car = u.car;
      if (Math.hypot(car.pos.x - player.x, car.pos.z - player.z) > RECYCLE_DIST && this.place(u, player, 60, SPAWN_MAX)) continue;

      let np = roads.pos(u.node);
      let pp = roads.pos(u.prevNode >= 0 ? u.prevNode : u.node);
      laneTarget(np.x, np.z, pp.x, pp.z, _t);
      if (Math.hypot(_t.x - car.pos.x, _t.z - car.pos.z) < 4.5) {
        const next = roads.randomNeighbor(u.node, u.prevNode);
        u.prevNode = u.node;
        u.node = next;
        np = roads.pos(u.node);
        pp = roads.pos(u.prevNode);
        laneTarget(np.x, np.z, pp.x, pp.z, _t);
      }
      const desired = Math.atan2(_t.x - car.pos.x, _t.z - car.pos.z);
      const err = Math.abs(angleDiff(car.heading, desired));
      let target = u.cruise * clamp(1 - err / 1.5, 0.35, 1);

      // stop for whatever is in front
      u.ignore = Math.max(0, u.ignore - dt);
      let gap = Infinity;
      if (u.ignore <= 0) {
        for (const o of obstacles) gap = Math.min(gap, gapAhead(car.pos.x, car.pos.z, car.heading, o.x, o.z, LOOK_AHEAD, HALF_WIDTH));
        for (const v of this.units) {
          if (v !== u && v.active) gap = Math.min(gap, gapAhead(car.pos.x, car.pos.z, car.heading, v.car.pos.x, v.car.pos.z, LOOK_AHEAD, HALF_WIDTH));
        }
      }
      const f = speedFactorForGap(gap, STOP_GAP, FREE_GAP);
      target *= f;
      const speed = car.speed;
      u.blocked = f === 0 && Math.abs(speed) < 0.6 ? u.blocked + dt : 0;
      if (u.blocked > 6) {
        u.ignore = 3.5;
        u.blocked = 0;
      }

      const throttle = clamp((target - speed) * 0.4, -0.9, 0.9);
      car.maxSpeed = Math.max(3, u.cruise);
      car.update(dt, throttle, car.steerToward(desired), false, this.collision, 0);
    }
  }
}
