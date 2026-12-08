import { POLICE, SIDEWALK_OFFSET } from '../core/constants';
import { V2, V3, type Vec3 } from '../core/math';
import { clamp, pick, rightOf } from '../core/util';
import type { FxPort } from '../engine/ports/FxPort';
import type { CopView, CopViewState, ViewPort } from '../engine/ports/ViewPort';
import type { GameWorld } from '../world/GameWorld';
import { Car } from './Car';
import type { PlayerCar } from './PlayerCar';

export type PoliceState = 'patrol' | 'chase' | 'search' | 'retire';

export interface PoliceUnit {
  kind: 'cruiser' | 'foot';
  state: PoliceState;
  pos: V3;
  car: Car | null;
  /** Engine-drawn foot cop (glb or sprite); null for cruisers (their body is `car.view`). */
  view: CopView | null;
  path: number[];
  pathIdx: number;
  repathIn: number;
  node: number;
  prevNode: number;
  lastKnown: V3;
  loseTimer: number;
  waitTimer: number;
  stuckTimer: number;
  reverseTimer: number;
  stunned: number;
  attackCd: number;
  walkPhase: number;
  side: 1 | -1;
  reinforcement: boolean;
  retireTimer: number;
  canSeePlayer: boolean;
  facing: V2;
  lastPos: V3;
  immobileFor: number;
  /** Hit points (foot cops are damageable; cruisers keep full hp). */
  hp: number;
  maxHp: number;
  /** Seconds left lying KO'd (> 0 = down: no chasing, no damage); the unit despawns at 0. */
  ko: number;
  /** Cooldown between ranged shots (>= 2 stars). */
  shootCd: number;
}

export interface PoliceContext {
  playerPos: V3;
  playerVel: number;
  inCar: PlayerCar | null;
  boxed: boolean;
  stars: number;
  camYaw: number;
  time: number;
}

export interface PoliceReport {
  /** Any cop currently has the player in view. */
  seen: boolean;
  /** Distance to the closest cop that is actively chasing (Infinity if none). */
  nearestChase: number;
  /** Damage to apply to the player this frame (already rate limited). */
  damage: number;
  /** A patrol saw the player speeding. */
  speeding: boolean;
}

/** SPEC F3: cops have 60 hp, lie KO'd for 8 s, shoot (6 dmg, 1 shot/s) from 2 stars. */
export const COP_HP = 60;
export const COP_KO_SECONDS = 8;
const COP_SHOT = { damage: 6, interval: 1, range: 30, minStars: 2 } as const;

/**
 * Bulldog police: cruisers on the road graph, foot patrols on the sidewalks.
 *  - patrol: random walk along the graph (cruisers in the right lane, foot cops on the pavement)
 *  - chase: A* over the road graph to the player's road tile, then direct pursuit with line of sight
 *  - search: investigate the last known position, then give up and return to patrol
 * Line of sight is real (sight rays are blocked by buildings), so box stealth genuinely loses them.
 */
export class PoliceAI {
  readonly units: PoliceUnit[] = [];
  private popTimer = 0;
  private speedingCooldown = 0;
  private readonly report: PoliceReport = { seen: false, nearestChase: Infinity, damage: 0, speeding: false };
  /** Combat feature hooks: unit lifecycle + ranged shots (hit = the bullet connected; its damage is already in the report). */
  onUnitAdded: ((u: PoliceUnit) => void) | null = null;
  onUnitRemoved: ((u: PoliceUnit) => void) | null = null;
  onShot: ((u: PoliceUnit, hit: boolean) => void) | null = null;
  /** When true (combat installed) claw hits on cops are scored by combat, so swipe() only stuns/knocks back. */
  combatManaged = false;

  constructor(
    private readonly views: ViewPort,
    private readonly world: GameWorld,
    private readonly fx: FxPort,
  ) {}

  /** Initial patrols spread across the map, away from the spawn point. */
  populate(avoid: V3): void {
    for (let i = 0; i < POLICE.baseCruisers; i++) this.spawn('cruiser', avoid, false, 40);
    for (let i = 0; i < POLICE.baseFoot; i++) this.spawn('foot', avoid, false, 25);
  }

  // ------------------------------------------------------------------------------ spawning
  private spawn(kind: 'cruiser' | 'foot', playerPos: V3, reinforcement: boolean, minDist: number, chase = false): PoliceUnit | null {
    const roads = this.world.roads;
    let node = -1;
    for (let tries = 0; tries < 25; tries++) {
      const n = roads.randomNode();
      const p = roads.pos(n);
      const d = Math.hypot(p.x - playerPos.x, p.z - playerPos.z);
      if (d >= minDist && (!reinforcement || d < 110)) {
        node = n;
        break;
      }
    }
    if (node < 0) return null;
    const p = roads.pos(node);
    const unit: PoliceUnit = {
      kind,
      state: chase ? 'chase' : 'patrol',
      pos: new V3(p.x, 0, p.z),
      car: null,
      view: null,
      path: [],
      pathIdx: 0,
      repathIn: 0,
      node,
      prevNode: -1,
      lastKnown: playerPos.clone(),
      loseTimer: 0,
      waitTimer: 0,
      stuckTimer: 0,
      reverseTimer: 0,
      stunned: 0,
      attackCd: 0,
      walkPhase: Math.random() * 6,
      side: Math.random() < 0.5 ? 1 : -1,
      reinforcement,
      retireTimer: 0,
      canSeePlayer: false,
      facing: new V2(0, 1),
      lastPos: new V3(p.x, 0, p.z),
      immobileFor: 0,
      hp: COP_HP,
      maxHp: COP_HP,
      ko: 0,
      shootCd: 0.5 + Math.random() * 0.5,
    };
    unit.facing.set(Math.random() - 0.5, Math.random() - 0.5).normalize();
    unit.prevNode = node;
    unit.node = roads.randomNeighbor(node);

    if (kind === 'cruiser') {
      const car = new Car({
        view: this.views.car('cruiser'),
        maxSpeed: POLICE.cruiserPatrolSpeed,
        x: p.x,
        z: p.z,
      });
      const to = roads.pos(unit.node);
      car.heading = Math.atan2(to.x - p.x, to.z - p.z);
      unit.car = car;
    } else {
      unit.view = this.views.cop();
    }
    this.units.push(unit);
    this.onUnitAdded?.(unit);
    return unit;
  }

  private despawn(u: PoliceUnit): void {
    this.onUnitRemoved?.(u);
    u.car?.dispose();
    u.view?.dispose();
    const i = this.units.indexOf(u);
    if (i >= 0) this.units.splice(i, 1);
  }

  /** Crime committed: everyone nearby notices. */
  alert(playerPos: Vec3, radius = 45): void {
    for (const u of this.units) {
      if (u.state === 'retire' || u.ko > 0) continue;
      if (Math.hypot(u.pos.x - playerPos.x, u.pos.z - playerPos.z) < radius) {
        u.state = 'chase';
        u.lastKnown.set(playerPos.x, playerPos.y, playerPos.z);
        u.loseTimer = 0;
        u.path = [];
      }
    }
  }

  /** Apply damage to a unit (foot cops only). Returns true when this hit put it down (KO). */
  hurtUnit(u: PoliceUnit, amount: number): boolean {
    if (u.kind !== 'foot' || u.hp <= 0) return false;
    u.hp = Math.max(0, u.hp - amount);
    u.stunned = Math.max(u.stunned, 0.25);
    if (u.hp <= 0) {
      u.ko = COP_KO_SECONDS;
      u.state = 'search';
      u.path = [];
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------------------ player attacks
  /** Claw swipe against cops. Returns what was hit so the caller can raise the wanted level. */
  swipe(origin: V3, facing: V2, reach: number): { cop: boolean; car: boolean } {
    const hit = { cop: false, car: false };
    for (const u of this.units) {
      if (u.ko > 0) continue;
      const dx = u.pos.x - origin.x;
      const dz = u.pos.z - origin.z;
      const d = Math.hypot(dx, dz);
      const range = u.kind === 'foot' ? reach + 0.4 : reach + 1.8;
      if (d > range) continue;
      if (d > 1.6 && (dx * facing.x + dz * facing.y) / d < 0.0) continue;
      if (u.kind === 'foot') {
        hit.cop = !this.combatManaged;
        u.stunned = 0.8;
        // with combat installed the claw damage is applied right after this (same frame), so no knockback here
        // or the cop would already be out of reach
        const k = this.combatManaged ? 0 : 3.2 / (d || 1);
        if (k > 0) this.world.collision.moveCircle(u.pos, dx * k, dz * k, 0.5, 0);
        this.fx.burst({ x: u.pos.x, y: 1.1, z: u.pos.z }, 6, 0xffe9a8, 3, true, 6);
      } else if (u.car) {
        hit.car = true;
        u.car.vel.x += (dx / (d || 1)) * 3;
        u.car.vel.y += (dz / (d || 1)) * 3;
        this.fx.burst({ x: u.pos.x, y: 1.2, z: u.pos.z }, 8, 0xffffff, 3, true, 6);
      }
    }
    return hit;
  }

  // -------------------------------------------------------------------------------- update
  update(dt: number, ctx: PoliceContext): PoliceReport {
    const rep = this.report;
    rep.seen = false;
    rep.nearestChase = Infinity;
    rep.damage = 0;
    rep.speeding = false;
    this.speedingCooldown = Math.max(0, this.speedingCooldown - dt);

    this.managePopulation(dt, ctx);
    const px = ctx.playerPos.x;
    const pz = ctx.playerPos.z;
    const sightRange = ctx.boxed ? POLICE.boxSightRange : ctx.inCar ? POLICE.sightRange + 6 : POLICE.sightRange;
    const r = rightOf(ctx.camYaw);

    for (const u of [...this.units]) {
      u.attackCd = Math.max(0, u.attackCd - dt);
      u.stunned = Math.max(0, u.stunned - dt);
      u.shootCd = Math.max(0, u.shootCd - dt);
      const dist = Math.hypot(u.pos.x - px, u.pos.z - pz);

      // knocked out: lies on the pavement, then despawns
      if (u.ko > 0) {
        u.ko -= dt;
        u.canSeePlayer = false;
        if (u.ko <= 0) {
          this.despawn(u);
          continue;
        }
        this.syncVisual(u, ctx, r, dt);
        continue;
      }

      // vision: range + unobstructed sight line (buildings block it, the cardboard box shrinks the range)
      const sees = dist < sightRange && !this.world.collision.sightBlocked(u.pos.x, u.pos.z, px, pz);
      u.canSeePlayer = sees;
      if (sees) rep.seen = true;

      // a patrol that watches the player speed past raises the wanted level
      if (sees && ctx.inCar && ctx.playerVel > 14 && dist < 16 && u.state === 'patrol' && this.speedingCooldown <= 0) {
        rep.speeding = true;
        this.speedingCooldown = 8;
      }

      this.think(u, dt, ctx, sees, dist);
      if (u.state === 'chase') rep.nearestChase = Math.min(rep.nearestChase, dist);

      // foot cops shoot from 2 stars; accuracy falls with distance and the player's speed
      if (u.kind === 'foot' && u.state === 'chase' && sees && ctx.stars >= COP_SHOT.minStars && dist <= COP_SHOT.range && u.shootCd <= 0 && u.stunned <= 0) {
        u.shootCd = COP_SHOT.interval;
        const acc = clamp(0.8 - dist * 0.015 - ctx.playerVel * 0.025, 0.1, 0.8);
        const hit = Math.random() < acc;
        if (hit) rep.damage += COP_SHOT.damage;
        this.onShot?.(u, hit);
      }

      // contact damage
      const contact = u.kind === 'cruiser' ? (ctx.inCar ? 2.9 : 2.2) : 1.55;
      if (u.state === 'chase' && dist < contact && u.attackCd <= 0 && u.stunned <= 0) {
        u.attackCd = u.kind === 'cruiser' ? 1.1 : 0.9;
        rep.damage += u.kind === 'cruiser' ? 8 : 6;
        if (u.car && ctx.inCar) {
          const dx = px - u.pos.x;
          const dz = pz - u.pos.z;
          const d = Math.hypot(dx, dz) || 1;
          ctx.inCar.applyImpulse((dx / d) * 5, (dz / d) * 5);
        }
      }
      this.syncVisual(u, ctx, r, dt);
    }
    this.separate();
    return rep;
  }

  /** Keeps the force sized to the wanted level; extra units retire once the stars are gone. */
  private managePopulation(dt: number, ctx: PoliceContext): void {
    this.popTimer -= dt;
    if (this.popTimer > 0) return;
    this.popTimer = 1;
    const cruisers = this.units.filter((u) => u.kind === 'cruiser' && u.state !== 'retire');
    const foot = this.units.filter((u) => u.kind === 'foot' && u.state !== 'retire' && u.ko <= 0);
    // SPEC F3: from 4 stars the spawn caps double
    const mult = ctx.stars >= 4 ? 2 : 1;
    const wantCruisers = Math.min(9, POLICE.baseCruisers + (ctx.stars > 0 ? ctx.stars + 1 : 0)) * mult;
    const wantFoot = Math.min(10, POLICE.baseFoot + (ctx.stars > 0 ? ctx.stars * 1 : 0)) * mult;
    const chasing = ctx.stars > 0;
    if (cruisers.length < wantCruisers) this.spawn('cruiser', ctx.playerPos, true, 55, chasing);
    if (foot.length < wantFoot) this.spawn('foot', ctx.playerPos, true, 38, chasing);

    if (ctx.stars === 0) {
      for (const u of this.units) {
        if (u.reinforcement && u.state !== 'retire') {
          u.state = 'retire';
          u.retireTimer = 0;
          u.path = [];
        }
      }
    }
    for (const u of [...this.units]) {
      if (u.state !== 'retire' || u.ko > 0) continue;
      u.retireTimer += 1;
      const d = Math.hypot(u.pos.x - ctx.playerPos.x, u.pos.z - ctx.playerPos.z);
      if (d > 75 || u.retireTimer > 22) this.despawn(u);
    }
  }

  private think(u: PoliceUnit, dt: number, ctx: PoliceContext, sees: boolean, dist: number): void {
    const roads = this.world.roads;
    const stars = ctx.stars;

    // ---- state transitions
    if (u.state === 'patrol' && stars > 0 && sees) {
      u.state = 'chase';
      u.path = [];
    }
    if (u.state === 'chase') {
      if (stars === 0) {
        u.state = u.reinforcement ? 'retire' : 'patrol';
        u.path = [];
      } else if (sees) {
        u.lastKnown.copy(ctx.playerPos);
        u.loseTimer = 0;
      } else {
        u.loseTimer += dt;
        // a hidden cat in a box is forgotten quickly; otherwise cops keep looking for a few seconds
        if (u.loseTimer > (ctx.boxed ? 1.4 : 5)) {
          u.state = 'search';
          u.waitTimer = 0;
          u.path = [];
        }
      }
    } else if (u.state === 'search') {
      if (sees && stars > 0 && !ctx.boxed) {
        u.state = 'chase';
        u.loseTimer = 0;
      }
    }

    // ---- locomotion
    const cruiser = u.kind === 'cruiser';
    let speed = 0;
    let target: V3 | null = null;
    let direct = false;

    if (u.state === 'chase' || u.state === 'search') {
      const goal = u.state === 'chase' && sees ? ctx.playerPos : u.lastKnown;
      const gd = Math.hypot(goal.x - u.pos.x, goal.z - u.pos.z);
      direct = sees && !this.world.collision.sightBlocked(u.pos.x, u.pos.z, goal.x, goal.z) && gd < (cruiser ? 26 : 30);
      if (u.state === 'search' && gd < 3) {
        u.waitTimer += dt;
        if (u.waitTimer > 2.2) {
          u.state = 'patrol';
          u.node = roads.nearestNode(u.pos.x, u.pos.z);
          u.prevNode = -1;
          u.path = [];
        }
        speed = 0;
        target = null;
      } else if (direct) {
        target = goal;
        speed = cruiser ? POLICE.cruiserChaseSpeed + stars * 1.1 : POLICE.footChaseSpeed + stars * 0.25;
      } else {
        u.repathIn -= dt;
        if (u.repathIn <= 0 || u.pathIdx >= u.path.length) {
          u.repathIn = 1.2;
          u.path = roads.findPath(roads.nearestNode(u.pos.x, u.pos.z), roads.nearestNode(goal.x, goal.z));
          u.pathIdx = u.path.length > 1 ? 1 : 0;
        }
        const nodeId = u.path[u.pathIdx];
        if (nodeId !== undefined) {
          target = roads.pos(nodeId);
          if (Math.hypot(target.x - u.pos.x, target.z - u.pos.z) < (cruiser ? 5 : 2.2)) u.pathIdx++;
        } else {
          target = goal;
        }
        speed = cruiser ? POLICE.cruiserChaseSpeed + stars * 1.1 : POLICE.footChaseSpeed + stars * 0.25;
      }
    } else {
      // patrol / retire: wander along the graph
      const nodePos = roads.pos(u.node);
      const prevPos = roads.pos(u.prevNode >= 0 ? u.prevNode : u.node);
      const dirx = nodePos.x - prevPos.x;
      const dirz = nodePos.z - prevPos.z;
      const dl = Math.hypot(dirx, dirz) || 1;
      // keep to the right-hand lane (cruisers) or the pavement (foot cops)
      const lat = cruiser ? 1.5 : SIDEWALK_OFFSET * u.side;
      _t.set(nodePos.x + (-dirz / dl) * lat, 0, nodePos.z + (dirx / dl) * lat);
      target = _t;
      if (Math.hypot(_t.x - u.pos.x, _t.z - u.pos.z) < (cruiser ? 5.5 : 2.5)) {
        const next = u.state === 'retire' ? roads.randomNeighbor(u.node, u.prevNode) : roads.randomNeighbor(u.node, u.prevNode);
        u.prevNode = u.node;
        u.node = next;
      }
      speed = cruiser ? POLICE.cruiserPatrolSpeed : POLICE.footPatrolSpeed;
      if (u.state === 'retire') speed *= 1.4;
    }

    if (u.stunned > 0) speed = 0;

    // ---- apply motion
    if (cruiser && u.car) {
      const car = u.car;
      car.maxSpeed = Math.max(4, speed);
      let steer = 0;
      let throttle = 0;
      if (target && speed > 0) {
        const desired = Math.atan2(target.x - car.pos.x, target.z - car.pos.z);
        steer = car.steerToward(desired);
        const err = Math.abs(Math.atan2(Math.sin(desired - car.heading), Math.cos(desired - car.heading)));
        throttle = clamp(1 - err / 1.6, 0.18, 1);
        if (err > 1.9 && car.speed > 6) throttle = -0.5; // sharp turn: brake
      } else {
        throttle = -0.6; // hold position
      }
      if (u.reverseTimer > 0) {
        u.reverseTimer -= dt;
        throttle = -1;
        steer = -steer;
      } else if (speed > 0 && car.speed < 1.2) {
        u.stuckTimer += dt;
        if (u.stuckTimer > 1.3) {
          u.stuckTimer = 0;
          u.reverseTimer = 0.9;
        }
      } else {
        u.stuckTimer = 0;
      }
      car.update(dt, throttle, steer, false, this.world.collision, ctx.camYaw, this.fx);
      u.pos.set(car.pos.x, 0, car.pos.z);
      u.facing.set(Math.sin(car.heading), Math.cos(car.heading));
    } else {
      if (target && speed > 0) {
        const dx = target.x - u.pos.x;
        const dz = target.z - u.pos.z;
        const d = Math.hypot(dx, dz) || 1;
        u.facing.lerp(_v.set(dx / d, dz / d), clamp(dt * 10, 0, 1));
        this.world.collision.moveCircle(u.pos, (dx / d) * speed * dt, (dz / d) * speed * dt, 0.5, 0);
        u.walkPhase += dt * (speed > 4 ? 3.1 : 1.6);
      }
    }

    // ---- teleport units that got hopelessly stuck so the force never clogs up
    if (Math.hypot(u.pos.x - u.lastPos.x, u.pos.z - u.lastPos.z) < 0.02 * dt * 60 && speed > 0 && u.state !== 'search') u.immobileFor += dt;
    else {
      u.immobileFor = 0;
      u.lastPos.copy(u.pos);
    }
    if (u.immobileFor > 8 && dist > 40) {
      const n = roads.nearestNode(u.pos.x, u.pos.z);
      const p = roads.pos(n);
      if (u.car) u.car.pos.set(p.x, 0, p.z);
      u.pos.set(p.x, 0, p.z);
      u.immobileFor = 0;
      u.lastPos.copy(u.pos);
    }
  }

  private separate(): void {
    const us = this.units;
    for (let i = 0; i < us.length; i++) {
      const a = us[i] as PoliceUnit;
      if (a.ko > 0) continue;
      for (let j = i + 1; j < us.length; j++) {
        const b = us[j] as PoliceUnit;
        if (b.ko > 0) continue;
        const min = a.kind === 'cruiser' && b.kind === 'cruiser' ? 3 : a.kind === b.kind ? 1.0 : 1.8;
        const dx = b.pos.x - a.pos.x;
        const dz = b.pos.z - a.pos.z;
        const d = Math.hypot(dx, dz);
        if (d >= min || d < 1e-4) continue;
        const push = (min - d) * 0.5;
        const nx = dx / d;
        const nz = dz / d;
        this.world.collision.moveCircle(a.pos, -nx * push, -nz * push, 0.5, 0);
        this.world.collision.moveCircle(b.pos, nx * push, nz * push, 0.5, 0);
        if (a.car) a.car.pos.set(a.pos.x, 0, a.pos.z);
        if (b.car) b.car.pos.set(b.pos.x, 0, b.pos.z);
      }
    }
  }

  private syncVisual(u: PoliceUnit, ctx: PoliceContext, right: V2, dt: number): void {
    const flashing = u.state === 'chase' && ctx.stars > 0;
    if (u.car) {
      u.car.view.setSiren(flashing, Math.floor(ctx.time * 7) % 2 === 0);
    } else if (u.view) {
      const st = _cop;
      st.x = u.pos.x;
      st.z = u.pos.z;
      st.groundY = this.world.groundAtXZ(u.pos.x, u.pos.z); // raised sidewalks (WP9)
      st.facingX = u.facing.x;
      st.facingZ = u.facing.y;
      st.camRightX = right.x;
      st.camRightZ = right.y;
      st.ko = u.ko > 0;
      st.stunned = u.stunned > 0;
      st.chasing = u.state === 'chase';
      st.searching = u.state === 'search';
      st.moved = Math.hypot(u.pos.x - u.lastPos.x, u.pos.z - u.lastPos.z) > 0.001;
      st.walkPhase = u.walkPhase;
      st.flashing = flashing;
      st.time = ctx.time;
      u.view.update(st, dt);
    }
  }

  /** For the minimap: position plus whether the unit is flashing. */
  forEachUnit(fn: (u: PoliceUnit) => void): void {
    this.units.forEach(fn);
  }

  /** Nearest cop of any kind (used for hints). */
  nearest(p: V3): number {
    let best = Infinity;
    for (const u of this.units) best = Math.min(best, Math.hypot(u.pos.x - p.x, u.pos.z - p.z));
    return best;
  }

  /** Randomly relocate a unit (used when the player respawns after being busted). */
  scatter(avoid: Vec3): void {
    for (const u of this.units) {
      const n = this.world.roads.randomNode();
      const p = this.world.roads.pos(n);
      if (Math.hypot(p.x - avoid.x, p.z - avoid.z) < 40) continue;
      u.pos.set(p.x, 0, p.z);
      if (u.car) {
        u.car.pos.set(p.x, 0, p.z);
        u.car.vel.set(0, 0);
      }
      u.state = pick(['patrol'] as const);
      u.node = n;
      u.prevNode = -1;
      u.path = [];
    }
  }
}

const _t = new V3();
const _cop: CopViewState = { x: 0, groundY: 0, z: 0, facingX: 0, facingZ: 1, camRightX: 1, camRightZ: 0, ko: false, stunned: false, chasing: false, searching: false, moved: false, walkPhase: 0, flashing: false, time: 0 };
const _v = new V2();
