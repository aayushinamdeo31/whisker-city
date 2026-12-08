import type { GameContext } from '../../core/GameContext';
import { V3 } from '../../core/math';
import type { GameSystem } from '../../core/System';
import { NPCS, type CarjackService } from '../../core/tokens';
import { CAT } from '../../core/constants';
import { RAPIER, type Body } from '../../systems/Physics';
import type { Obstacle, TrafficHandle, TrafficUnit } from '../../world/TrafficFleet';
import { CAR_HALF, CARJACK_CITIZEN_RANGE, carjackWitnessed, pushOutOfCar } from './TrafficRules';

/** How far from Tim Tim a car can be carjacked (parked cars use 4.4 in Game.toggleCar). */
const CARJACK_REACH = 4.2;

/** Seconds a traffic car stays stopped after a player car hit it. */
const BUMP_STOP = 1.6;
/** Player car footprint radius used for the bump test. */
const PLAYER_CAR_R = 1.2;
/** Cat feet above this are on top of the car: no push. */
const CAR_TOP = 1.3;
const _push = { x: 0, z: 0 };

/**
 * Ambient traffic (SPEC F5) + the CARJACK service Game.toggleCar falls back to when no parked
 * player car is in reach. Cap follows `quality.trafficCap`.
 */
export class TrafficSystem implements GameSystem, CarjackService {
  readonly id = 'traffic';
  readonly order = 430;
  private ctx!: GameContext;
  private traffic: TrafficHandle | null = null;
  private lastCap = -1;
  private readonly obstacles: Obstacle[] = [];
  /** Kinematic Rapier body per traffic car: player cars physically bump into it (WP9). */
  private readonly bodies = new Map<TrafficUnit, Body>();
  /** Seconds left for which a bumped unit is held still. */
  private readonly bumped = new Map<TrafficUnit, number>();

  init(ctx: GameContext): void {
    this.ctx = ctx;
    const traffic = ctx.engine.createTraffic(ctx.world);
    this.traffic = traffic;
    this.syncCap();
    ctx.hud.addBlipProvider((out) => {
      for (const u of traffic.units) if (u.active) out.push({ x: u.car.pos.x, z: u.car.pos.z, kind: 'car' });
    });
    ctx.debug.register('trafficCount', () => traffic.units.filter((u) => u.active).length);
    ctx.debug.register('trafficCars', () => traffic.units.map((u) => ({ x: u.car.pos.x, z: u.car.pos.z, speed: u.car.speed, active: u.active })));
    /** Test hook: park a traffic car `ahead` metres in front of Tim Tim. */
    ctx.debug.register('trafficNear', (ahead: number = 3) => {
      const u = traffic.units[0];
      if (!u) return false;
      const f = ctx.cat.facing;
      u.car.pos.set(ctx.cat.pos.x + f.x * ahead, 0, ctx.cat.pos.z + f.y * ahead);
      u.car.vel.set(0, 0);
      u.ignore = 6;
      u.car.syncVisual(0);
      return true;
    });
  }

  onStart(ctx: GameContext): void {
    this.traffic?.scatter(ctx.cat.pos);
  }

  private syncCap(): void {
    const t = this.traffic;
    if (!t) return;
    const cap = this.ctx.quality.trafficCap;
    if (cap !== this.lastCap || t.units.length < cap) {
      this.lastCap = cap;
      t.setCap(cap, this.ctx.cat.pos);
    }
  }

  update(dt: number, ctx: GameContext): void {
    const t = this.traffic;
    if (!t) return;
    this.syncCap();
    const obs = this.obstacles;
    obs.length = 0;
    obs.push(ctx.cat.pos);
    for (const c of ctx.cars) if (!c.occupied) obs.push(c.pos);
    t.update(dt, ctx.cat.pos, obs);
    this.collide(t, dt, ctx);
  }

  /** Mirror cars into Rapier, hold bumped cars still and keep the cat out of car bodies. */
  private collide(t: TrafficHandle, dt: number, ctx: GameContext): void {
    if (this.bodies.size > t.units.length) {
      for (const [u, b] of this.bodies) {
        if (t.units.includes(u)) continue;
        ctx.physics.world.removeRigidBody(b);
        this.bodies.delete(u);
        this.bumped.delete(u);
      }
    }
    const { cat, cars } = ctx;
    for (const u of t.units) {
      let body = this.bodies.get(u);
      if (!body) {
        body = ctx.physics.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(u.car.pos.x, 0.6, u.car.pos.z));
        ctx.physics.world.createCollider(RAPIER.ColliderDesc.cuboid(CAR_HALF.w, 0.55, CAR_HALF.l).setFriction(0.3), body);
        this.bodies.set(u, body);
      }
      if (body.isEnabled() !== u.active) body.setEnabled(u.active);
      if (!u.active) continue;
      const p = u.car.pos;
      const h = u.car.heading;
      const c = body.translation();
      if (Math.hypot(c.x - p.x, c.z - p.z) > 3) body.setTranslation({ x: p.x, y: 0.6, z: p.z }, true);
      else body.setNextKinematicTranslation({ x: p.x, y: 0.6, z: p.z });
      body.setNextKinematicRotation({ x: 0, y: Math.sin(h / 2), z: 0, w: Math.cos(h / 2) });

      // a player car touching it stops it for a moment
      let timer = this.bumped.get(u) ?? 0;
      for (const pc of cars) {
        if (Math.hypot(pc.vel.x, pc.vel.y) < 0.8) continue;
        if (pushOutOfCar(pc.pos.x, pc.pos.z, PLAYER_CAR_R, p.x, p.z, h, CAR_HALF.w, CAR_HALF.l, _push)) timer = BUMP_STOP;
      }
      if (timer > 0) {
        u.car.vel.set(0, 0);
        this.bumped.set(u, timer - dt);
      } else if (this.bumped.has(u)) this.bumped.delete(u);

      // the cat on foot cannot walk through the car
      if (!cat.car && cat.pos.y < CAR_TOP && pushOutOfCar(cat.pos.x, cat.pos.z, CAT.radius, p.x, p.z, h, CAR_HALF.w, CAR_HALF.l, _push)) {
        cat.pos.x += _push.x;
        cat.pos.z += _push.z;
      }
    }
  }

  tryCarjack(pos: V3): boolean {
    const t = this.traffic;
    const ctx = this.ctx;
    if (!t || !ctx || ctx.cat.car) return false;
    const u = t.nearest(pos.x, pos.z, CARJACK_REACH);
    if (!u) return false;
    const { x, z } = u.car.pos;
    const heading = u.car.heading;
    const vx = u.car.vel.x;
    const vz = u.car.vel.y;
    const paint = u.paint;
    t.remove(u);

    const car = ctx.addPlayerCar(x, z, heading, paint);
    car.body.setLinvel({ x: vx, y: 0, z: vz }, true);
    car.setParked(false, ctx.world.collision);
    car.setDriver(true);
    ctx.cat.enterCar(car);
    ctx.audio.setDriving(true);
    const witnessed = carjackWitnessed(ctx.police.nearest(pos), ctx.services.tryGet(NPCS)?.witnessesNear(pos, CARJACK_CITIZEN_RANGE) ?? 0);
    ctx.bus.emit('crime', { kind: 'carjack', pos: pos.clone(), witnessed });
    ctx.bus.emit('vehicle:entered', { carjacked: true });
    ctx.hud.toast('Carjacked!', 1200);
    return true;
  }
}
