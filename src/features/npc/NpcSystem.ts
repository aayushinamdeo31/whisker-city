import { V3 } from '../../core/math';
import type { NpcView, NpcViews, SwarmView } from '../../engine/ports/ViewPort';
import type { Damageable, TargetRegistry, WeaponService } from '../../core/combat';
import type { Team } from '../../core/events';
import type { GameContext } from '../../core/GameContext';
import type { GameSystem } from '../../core/System';
import type { MinimapBlip } from '../../ui/HUDManager';
import { CLOCK, LIGHT_SOURCES, PLAYER_HEALTH, TARGETS, WEAPONS, type ClockService, type LightSourceService, type NpcService } from '../../core/tokens';
import { ISLAND_HALF } from '../../core/constants';
import { wrapAngle } from '../../core/util';
import { CAT_PALETTES, NPC_ARCHETYPES, TINKER_PAINTS, type NpcArchetype, type NpcId } from '../../data/npcs';
import {
  budgetsFor, FAR_DIST, FAR_TICK, GLOOM_SENSE, gloomiteExpired, hitChance, initialState, inLightCone, pickArchetype, ringPoint,
  rollGroupSize, rollLoot, SCARE_RADIUS, shouldDespawn, stepBrain, targetCount, type BrainSlot, type NpcState, type Senses,
} from './NpcRules';

const SPAWN_EVERY = 0.4;
const KO_SECONDS = 6;
const FADE_SECONDS = 1;
const VISIBLE_DIST = 85;
const TRACER_COLOR = 0xff7a55;
const MAX_LOOT = 40;
const LOOT_TTL = 90;

const _dir = new V3();
const _a = new V3();
const _b = new V3();
const _pt = { x: 0, z: 0 };

/** One live NPC (pooled). Implements Damageable so combat can hit it. */
export class Npc implements Damageable, BrainSlot {
  id = '';
  team: Team = 'citizen';
  archetype: NpcId = 'citizen';
  arch: NpcArchetype = NPC_ARCHETYPES.citizen;
  readonly pos = new V3();
  radius = 0.35;
  height = 0.8;
  hp = 1;
  maxHp = 1;
  state: NpcState = 'wander';
  timer = 0;
  active = false;
  group = 0;
  yaw = 0;
  heading = 0;
  turnT = 0;
  idleT = 0;
  bias = 0;
  biasT = 0;
  aiAcc = 0;
  cd = 0;
  koT = 0;
  scared = false;
  shot = false;
  threatX = 0;
  threatZ = 0;
  homeX = 0;
  homeZ = 0;
  offset = 0;
  variant = 0;
  speedNow = 0;
  visual: NpcView | null = null;
  visualKey = '';
  hero = false;
  unregister: (() => void) | null = null;
  constructor(private readonly sys: NpcSystem) {}
  get alive(): boolean {
    return this.active && this.state !== 'ko';
  }
  takeDamage(amount: number, by: Team, _dir: V3): void {
    this.sys.damaged(this, amount, by);
  }
}

interface LootDrop {
  p: ReturnType<GameContext['world']['pickups']['add']>;
  ttl: number;
  weapon: string | null;
  n: number;
}

/**
 * Citizens, Tinkers, Bilge Rats and Gloomites (SPEC F5, LLD §6). Order 200. Provides NPCS.
 * Rules live in NpcRules.ts (pure, tested); this class is the adapter: spawning on valid ground,
 * movement, shooting, KO + loot, rendering.
 */
export class NpcSystem implements GameSystem, NpcService {
  readonly id = 'npc';
  readonly order = 200;
  private ctx!: GameContext;
  private targets: TargetRegistry | undefined;
  private weapons: WeaponService | undefined;
  private clock: ClockService | undefined;
  private light: LightSourceService | undefined;
  private visuals!: NpcViews;
  private gloom!: SwarmView;
  private readonly active: Npc[] = [];
  private readonly freeList: Npc[] = [];
  private readonly live: Record<NpcId, number> = { citizen: 0, tinker: 0, bilge_rat: 0, gloomite: 0 };
  private budgets = budgetsFor(12);
  private heroes = 0;
  private heroMax = 1;
  private seq = 0;
  private groupSeq = 0;
  private spawnT = 0;
  private lootT = 0;
  private readonly drops: LootDrop[] = [];
  private offs: (() => void)[] = [];
  private enabled = true;
  private rnd: () => number = Math.random;

  init(ctx: GameContext): void {
    this.ctx = ctx;
    this.targets = ctx.services.tryGet(TARGETS);
    this.weapons = ctx.services.tryGet(WEAPONS);
    this.clock = ctx.services.tryGet(CLOCK);
    this.light = ctx.services.tryGet(LIGHT_SOURCES);
    this.budgets = budgetsFor(ctx.quality.npcCap);
    this.heroMax = ctx.quality.tier === 'high' ? 1 : 0; // one full CatModel citizen only on high: it costs ~37 draw calls (WP9)
    ctx.hud.addBlipProvider((out) => this.blips(out));
    this.visuals = ctx.engine.views.npcs;
    this.gloom = this.visuals.swarm(Math.max(8, this.budgets.gloomite));

    this.offs.push(
      ctx.bus.on('weapon:fired', (e) => this.scare(e.origin.x, e.origin.z)),
      ctx.bus.on('explosion', (e) => this.scare(e.pos.x, e.pos.z)),
      ctx.bus.on('player:respawned', () => {
        for (const n of this.active) if (n.archetype === 'bilge_rat' && n.state === 'attack') n.state = 'guard';
      }),
    );

    const d = ctx.debug;
    d.register('spawnNpc', ((id: NpcId, x: number, z: number) => {
      const a = NPC_ARCHETYPES[id];
      if (!a) throw new Error(`unknown npc archetype ${String(id)}`);
      return this.spawn(a, x, z, ++this.groupSeq)?.id ?? null;
    }) as (...a: never[]) => unknown);
    d.register('npcs', (() =>
      this.active.map((n) => ({ id: n.id, archetype: n.archetype, hp: n.hp, state: n.state, pos: [n.pos.x, n.pos.y, n.pos.z] }))) as (...a: never[]) => unknown);
    d.register('killAllNpcs', (() => {
      for (const n of [...this.active]) if (n.alive) this.kill(n);
    }) as (...a: never[]) => unknown);
    d.register('npcSpawning', ((on: boolean) => {
      this.enabled = !!on;
    }) as (...a: never[]) => unknown);
    d.register('npcLight', ((on: boolean, x?: number, z?: number) => {
      const p = new V3(x ?? ctx.cat.pos.x, 1.5, z ?? ctx.cat.pos.z);
      this.light = { lit: !!on, pos: p, dir: new V3() };
    }) as (...a: never[]) => unknown);
  }

  dispose(): void {
    for (const o of this.offs) o();
    this.offs = [];
    this.despawnAll();
  }

  // ------------------------------------------------------------------ NpcService
  count(): number {
    return this.active.length;
  }

  despawnAll(): void {
    for (let i = this.active.length - 1; i >= 0; i--) this.despawn(this.active[i] as Npc);
  }

  witnessesNear(pos: V3, r: number): number {
    const col = this.ctx.world.collision;
    const r2 = r * r;
    let n = 0;
    for (const npc of this.active) {
      if (!npc.alive || npc.team !== 'citizen') continue;
      const dx = npc.pos.x - pos.x;
      const dz = npc.pos.z - pos.z;
      if (dx * dx + dz * dz > r2) continue;
      if (!col.sightBlocked(npc.pos.x, npc.pos.z, pos.x, pos.z)) n++;
    }
    return n;
  }

  /** Minimap feed (registered with `hud.addBlipProvider` in init): appends npc/hostile blips. */
  blips(out: MinimapBlip[]): void {
    for (const n of this.active) if (n.alive) out.push({ x: n.pos.x, z: n.pos.z, kind: n.team === 'citizen' ? 'npc' : 'hostile' });
  }

  // ------------------------------------------------------------------ events
  private scare(x: number, z: number): void {
    const r2 = SCARE_RADIUS * SCARE_RADIUS;
    for (const n of this.active) {
      if (n.team !== 'citizen') continue;
      const dx = n.pos.x - x;
      const dz = n.pos.z - z;
      if (dx * dx + dz * dz <= r2) {
        n.scared = true;
        n.threatX = x;
        n.threatZ = z;
      }
    }
  }

  /** Called by Npc.takeDamage. */
  damaged(n: Npc, amount: number, by: Team): void {
    if (!n.alive) return;
    n.hp = Math.max(0, n.hp - amount);
    n.shot = true;
    if (by === 'player') {
      n.threatX = this.ctx.cat.pos.x;
      n.threatZ = this.ctx.cat.pos.z;
      if (n.archetype === 'bilge_rat') {
        // the whole gang notices
        for (const o of this.active) if (o.archetype === 'bilge_rat' && o.group === n.group) o.shot = true;
      }
    }
    if (n.hp <= 0) this.kill(n);
  }

  private kill(n: Npc): void {
    n.hp = 0;
    n.state = 'ko';
    n.koT = 0;
    this.dropLoot(n);
  }

  private dropLoot(n: Npc): void {
    const w = this.ctx.world;
    const loot = rollLoot(n.arch, this.rnd);
    let fish = loot.fish;
    if (loot.ammo && fish === 0) fish = 1;
    for (let i = 0; i < fish; i++) {
      const p = w.pickups.add('fish', n.pos.x + (this.rnd() - 0.5) * 1.2, n.pos.z + (this.rnd() - 0.5) * 1.2, 'loot', n.pos.y);
      this.drops.push({ p, ttl: LOOT_TTL, weapon: i === 0 && loot.ammo ? loot.ammo.weapon : null, n: i === 0 && loot.ammo ? loot.ammo.n : 0 });
    }
    while (this.drops.length > MAX_LOOT) this.expire(this.drops.shift() as LootDrop);
  }

  private expire(d: LootDrop): void {
    if (this.ctx.world.pickups.list.includes(d.p)) this.ctx.world.pickups.remove(d.p);
  }

  private updateLoot(dt: number): void {
    this.lootT += dt;
    if (this.lootT < 0.25) return;
    const step = this.lootT;
    this.lootT = 0;
    const list = this.ctx.world.pickups.list;
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i] as LootDrop;
      d.ttl -= step;
      if (!list.includes(d.p)) {
        // picked up (Game removes non-ambient pickups on collect)
        if (d.weapon && d.n > 0) {
          this.weapons?.addAmmo(d.weapon, d.n);
          this.ctx.hud.toast(`+${d.n} AMMO`, 1200);
        }
        this.drops.splice(i, 1);
      } else if (d.ttl <= 0) {
        this.expire(d);
        this.drops.splice(i, 1);
      }
    }
  }

  // ------------------------------------------------------------------ spawning
  private spawn(a: NpcArchetype, x: number, z: number, group: number): Npc | null {
    const n = this.freeList.pop() ?? new Npc(this);
    n.id = `npc${++this.seq}`;
    n.team = a.team;
    n.archetype = a.id;
    n.arch = a;
    n.radius = a.radius;
    n.height = a.height;
    n.hp = n.maxHp = a.hp;
    n.state = initialState(a.id);
    n.timer = 0;
    n.group = group;
    n.pos.set(x, this.ctx.world.collision.groundHeight(x, z, 3, 0.5), z);
    n.heading = n.yaw = this.rnd() * Math.PI * 2;
    n.turnT = 1 + this.rnd() * 3;
    n.idleT = 0;
    n.bias = n.biasT = 0;
    n.aiAcc = this.rnd() * FAR_TICK;
    n.cd = a.attack && !a.attack.ranged ? this.rnd() * 0.3 : 0.4 + this.rnd() * 0.8;
    n.koT = 0;
    n.scared = n.shot = false;
    n.homeX = x;
    n.homeZ = z;
    n.offset = (this.rnd() - 0.5) * 1.2;
    n.speedNow = 0;
    n.active = true;
    n.variant = a.id === 'citizen' ? Math.floor(this.rnd() * CAT_PALETTES.length) : a.id === 'tinker' ? Math.floor(this.rnd() * TINKER_PAINTS.length) : 0;
    if (a.id !== 'gloomite') {
      const v = this.visuals.acquire(a.id, n.variant, false);
      n.visual = v.view;
      n.visualKey = v.key;
      v.view.setPose(n.pos.x, n.pos.y, n.pos.z, 0, 1);
    }
    n.unregister = this.targets ? this.targets.add(n) : null;
    this.active.push(n);
    this.live[a.id]++;
    return n;
  }

  private despawn(n: Npc): void {
    n.unregister?.();
    n.unregister = null;
    if (n.hero) {
      this.heroes--;
      n.hero = false;
    }
    if (n.visual) {
      this.visuals.release(n.visualKey, n.visual);
      n.visual = null;
    }
    n.active = false;
    this.live[n.archetype]--;
    const i = this.active.indexOf(n);
    if (i >= 0) {
      this.active[i] = this.active[this.active.length - 1] as Npc;
      this.active.pop();
    }
    this.freeList.push(n);
  }

  private validSpot(x: number, z: number): boolean {
    const w = this.ctx.world;
    if (Math.abs(x) > ISLAND_HALF - 6 || Math.abs(z) > ISLAND_HALF - 6) return false;
    return !w.roads.onAsphalt(x, z) && !w.collision.pointBlocked(x, z, 0.6, 0.3);
  }

  private trySpawnGroup(px: number, pz: number, hour: number | undefined): void {
    const w = this.ctx.world;
    for (let tries = 0; tries < 8; tries++) {
      const p = ringPoint(px, pz, this.rnd, _pt);
      if (!this.validSpot(p.x, p.z)) continue;
      const a = pickArchetype(w.districtAt(p.x, p.z), hour, this.live, this.budgets, this.active.length, this.ctx.quality.npcCap, this.rnd);
      if (!a) continue;
      const room = Math.min(targetCount(a, this.budgets[a.id]) - this.live[a.id], this.ctx.quality.npcCap - this.active.length);
      const size = rollGroupSize(a, room, this.rnd);
      const gid = ++this.groupSeq;
      const cx = p.x;
      const cz = p.z;
      for (let i = 0; i < size; i++) {
        for (let k = 0; k < 4; k++) {
          const x = i === 0 ? cx : cx + (this.rnd() - 0.5) * 6;
          const z = i === 0 ? cz : cz + (this.rnd() - 0.5) * 6;
          if (i > 0 && !this.validSpot(x, z)) continue;
          this.spawn(a, x, z, gid);
          break;
        }
      }
      return;
    }
  }

  // ------------------------------------------------------------------ frame
  update(dt: number, ctx: GameContext): void {
    const cat = ctx.cat;
    const px = cat.pos.x;
    const pz = cat.pos.z;
    const hour = this.clock?.hour;
    const playerAlive = cat.health > 0;
    const time = ctx.time;

    this.spawnT -= dt;
    if (this.spawnT <= 0 && this.enabled) {
      this.spawnT = SPAWN_EVERY;
      for (let g = 0; g < 2 && this.active.length < ctx.quality.npcCap; g++) this.trySpawnGroup(px, pz, hour);
    }

    this.gloom.begin();
    const light = this.light && this.light.lit ? this.light : undefined;
    for (let i = this.active.length - 1; i >= 0; i--) {
      const n = this.active[i] as Npc;
      const dx = px - n.pos.x;
      const dz = pz - n.pos.z;
      const dist = Math.hypot(dx, dz);
      if (shouldDespawn(dist) || (n.archetype === 'gloomite' && n.state !== 'ko' && gloomiteExpired(hour, dist))) {
        this.despawn(n);
        continue;
      }
      if (n.state === 'ko') {
        this.tickKo(n, dt);
        if (n.koT > KO_SECONDS) {
          this.despawn(n);
          continue;
        }
      } else {
        n.aiAcc += dt;
        const far = dist > FAR_DIST;
        if (!far || n.aiAcc >= FAR_TICK) {
          const step = n.aiAcc;
          n.aiAcc = 0;
          this.think(n, step, dist, dx, dz, playerAlive, light);
        }
      }
      this.render(n, dt, time, dist);
    }
    this.gloom.end();
    this.updateLoot(dt);
  }

  private tickKo(n: Npc, dt: number): void {
    n.koT += dt;
    if (n.unregister) {
      n.unregister();
      n.unregister = null;
    }
  }

  private think(n: Npc, dt: number, dist: number, dx: number, dz: number, playerAlive: boolean, light: LightSourceService | undefined): void {
    const lit = n.archetype === 'gloomite' && !!light && inLightCone(light.pos.x, light.pos.z, light.dir.x, light.dir.z, n.pos.x, n.pos.z);
    const s = _senses;
    s.playerDist = dist;
    s.playerAlive = playerAlive;
    s.scared = n.scared;
    s.shot = n.shot;
    s.lit = lit;
    const before = n.state;
    stepBrain(n, s, dt);
    if (lit && light) {
      n.threatX = light.pos.x;
      n.threatZ = light.pos.z;
    }
    if (n.state === 'attack' && before === 'guard') n.cd = 0.3 + this.rnd() * 0.6;
    n.scared = false;
    n.shot = false;

    const a = n.arch;
    n.biasT -= dt;
    if (n.biasT <= 0) n.bias = 0;
    let speed = 0;
    let allowAsphalt = false;
    switch (n.state) {
      case 'wander':
        speed = this.wander(n, dt, a.speed);
        break;
      case 'flee':
        n.heading = Math.atan2(n.pos.x - n.threatX, n.pos.z - n.threatZ) + n.bias;
        speed = a.runSpeed;
        allowAsphalt = n.archetype === 'gloomite';
        break;
      case 'guard': {
        // loiter around the post, watching the player when close
        if (dist < 30 && playerAlive) n.heading = Math.atan2(dx, dz);
        else speed = this.wander(n, dt, 0.5);
        if (Math.hypot(n.pos.x - n.homeX, n.pos.z - n.homeZ) > 4) {
          n.heading = Math.atan2(n.homeX - n.pos.x, n.homeZ - n.pos.z);
          speed = 0.8;
        }
        break;
      }
      case 'attack': {
        n.heading = Math.atan2(dx, dz);
        if (dist > 10) speed = a.runSpeed;
        else if (dist < 5) {
          speed = -1.6;
        }
        this.shoot(n, dt, dist);
        break;
      }
      case 'swarm':
        allowAsphalt = true;
        if (dist < GLOOM_SENSE && playerAlive) {
          n.heading = Math.atan2(dx, dz) + n.offset * 0.6 + Math.sin(this.ctx.time * 5 + n.offset * 9) * 0.25;
          const reach = a.attack ? a.attack.range * 0.8 : 1;
          if (dist > reach * 0.7) speed = a.runSpeed;
          this.nibble(n, dt, dist, dx, dz);
        } else speed = this.wander(n, dt, a.speed * 0.6);
        break;
      default:
        break;
    }
    n.speedNow = speed;
    if (speed !== 0) this.move(n, Math.sin(n.heading), Math.cos(n.heading), speed, dt, allowAsphalt);
    n.yaw += wrapAngle(n.heading - n.yaw) * Math.min(1, dt * (n.state === 'flee' ? 12 : 7));
  }

  /** Random strolling with pauses; returns the speed to use this step. */
  private wander(n: Npc, dt: number, speed: number): number {
    n.turnT -= dt;
    if (n.turnT <= 0) {
      n.heading += (this.rnd() - 0.5) * 2.4;
      n.turnT = 2 + this.rnd() * 4;
      n.idleT = this.rnd() < 0.25 ? 1 + this.rnd() * 2 : 0;
    }
    if (n.idleT > 0) {
      n.idleT -= dt;
      return 0;
    }
    return speed;
  }

  /** Step with collision; wanderers refuse asphalt. Blocked -> turn away. */
  private move(n: Npc, fx: number, fz: number, speed: number, dt: number, allowAsphalt: boolean): void {
    const w = this.ctx.world;
    const ox = n.pos.x;
    const oz = n.pos.z;
    const res = w.collision.moveCircle(n.pos, fx * speed * dt, fz * speed * dt, n.radius, n.pos.y);
    let blocked = res.hit;
    if (!allowAsphalt && w.roads.onAsphalt(n.pos.x, n.pos.z)) {
      n.pos.x = ox;
      n.pos.z = oz;
      blocked = true;
    }
    if (Math.abs(n.pos.x) > ISLAND_HALF - 4 || Math.abs(n.pos.z) > ISLAND_HALF - 4) {
      n.pos.x = ox;
      n.pos.z = oz;
      blocked = true;
    }
    n.pos.y = w.collision.groundHeight(n.pos.x, n.pos.z, n.pos.y, 0.4);
    if (blocked) {
      if (n.state === 'wander' || n.state === 'guard' || n.state === 'swarm') {
        n.heading += (this.rnd() < 0.5 ? -1 : 1) * (1.4 + this.rnd() * 1.5);
        n.turnT = 1.5 + this.rnd() * 2;
      } else {
        n.bias = (this.rnd() < 0.5 ? -1 : 1) * (0.9 + this.rnd() * 0.8);
        n.biasT = 0.7;
      }
    }
  }

  private shoot(n: Npc, dt: number, dist: number): void {
    const atk = n.arch.attack;
    if (!atk) return;
    n.cd -= dt;
    if (n.cd > 0 || dist > atk.range) return;
    const ctx = this.ctx;
    const cat = ctx.cat;
    if (ctx.world.collision.sightBlocked(n.pos.x, n.pos.z, cat.pos.x, cat.pos.z)) return;
    n.cd = atk.interval;
    _a.set(n.pos.x + Math.sin(n.yaw) * 0.55, n.pos.y + 0.78, n.pos.z + Math.cos(n.yaw) * 0.55);
    _b.set(cat.pos.x, cat.pos.y + 0.45, cat.pos.z);
    _dir.subVectors(_b, _a).normalize();
    const hit = this.rnd() < hitChance(dist);
    if (!hit) {
      // miss: the bullet flies past
      _b.x += (this.rnd() - 0.5) * 2.2;
      _b.y += (this.rnd() - 0.5) * 1.0;
      _b.z += (this.rnd() - 0.5) * 2.2;
    }
    this.tracer(_a, _b);
    if (dist < 45) ctx.audio.blip(260 + this.rnd() * 60, 0.07, 'square', 0.06, 110);
    if (hit) {
      const health = ctx.services.tryGet(PLAYER_HEALTH);
      if (health) health.hurt(atk.damage, 'gang', _dir);
    }
  }

  private nibble(n: Npc, dt: number, dist: number, dx: number, dz: number): void {
    const atk = n.arch.attack;
    if (!atk) return;
    n.cd -= dt;
    const cat = this.ctx.cat;
    if (n.cd > 0 || dist > atk.range || Math.abs(cat.pos.y - n.pos.y) > 1.4) return;
    n.cd = atk.interval;
    const health = this.ctx.services.tryGet(PLAYER_HEALTH);
    if (health) health.hurt(atk.damage, 'swarm', _dir.set(dx, 0, dz).normalize());
  }

  // ------------------------------------------------------------------ rendering
  private render(n: Npc, dt: number, time: number, dist: number): void {
    const ko = n.state === 'ko';
    let scale = 1;
    if (ko) scale = Math.max(0, Math.min(1, (KO_SECONDS - n.koT) / FADE_SECONDS));
    if (n.archetype === 'gloomite') {
      if (dist < VISIBLE_DIST) {
        const fall = ko ? Math.min(1, n.koT * 4) : 0;
        const bob = ko ? 0 : Math.abs(Math.sin(time * 9 + n.offset * 17)) * (n.speedNow > 0.3 ? 0.07 : 0.01);
        this.gloom.push(n.pos.x, n.pos.y, n.pos.z, n.yaw, ko ? Math.max(0.01, (1 - fall) * scale) : 1, bob);
      }
      return;
    }
    if (!n.visual) return;
    if (n.archetype === 'citizen' && !ko) this.lod(n, dist);
    const view = n.visual;
    const visible = dist < VISIBLE_DIST;
    view.setVisible(visible);
    if (!visible) return;
    if (ko) {
      const f = Math.min(1, n.koT / 0.4);
      view.setPose(n.pos.x, n.pos.y + f * 0.12, n.pos.z, f * 1.5, Math.max(0.001, scale));
      return;
    }
    view.setPose(n.pos.x, n.pos.y, n.pos.z, 0, 1);
    if (dist < FAR_DIST) view.animate(dt, time, n.speedNow < 0 ? 1 : n.speedNow, n.state === 'attack' || n.state === 'guard' ? n.heading : n.yaw);
  }

  /** Swap a citizen between the cheap SimpleCat and the full CatModel as it nears / leaves the camera. */
  private lod(n: Npc, dist: number): void {
    const want = n.hero ? dist < 24 : dist < 16 && this.heroes < this.heroMax;
    if (want === n.hero || !n.visual) return;
    this.visuals.release(n.visualKey, n.visual);
    const v = this.visuals.acquire('citizen', n.variant, want);
    n.visual = v.view;
    n.visualKey = v.key;
    n.hero = want;
    this.heroes += want ? 1 : -1;
  }

  // ------------------------------------------------------------------ tracers
  private tracer(a: V3, b: V3): void {
    this.ctx.engine.fx.tracer(a, b, TRACER_COLOR);
  }
}

const _senses: Senses = { playerDist: 99, playerAlive: true, scared: false, shot: false, lit: false };
