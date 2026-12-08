import type { District } from '../../core/events';
import { NPC_LIST, type NpcArchetype, type NpcId } from '../../data/npcs';

/** Spawn ring and despawn radius (SPEC F5), metres. */
export const SPAWN_MIN = 30;
export const SPAWN_MAX = 90;
export const DESPAWN_DIST = 120;
/** Beyond this distance an NPC ticks its AI at 10 Hz and skips animation. */
export const FAR_DIST = 60;
export const FAR_TICK = 0.1;
/** Citizens flee from gunfire / explosions within this radius. */
export const SCARE_RADIUS = 25;
export const FLEE_TIME = 6;
/** Bilge Rats aggro range, and the distance beyond which they calm down again. */
export const RAT_AGGRO = 18;
export const RAT_LEASH = 36;
export const RAT_MEMORY = 8;
/** Gloomites notice Tim Tim from this far. */
export const GLOOM_SENSE = 40;
/** Lumo's light: full cone angle 50 degrees, range 9 m. */
export const LIGHT_RANGE = 9;
export const LIGHT_HALF_ANGLE = (25 * Math.PI) / 180;
/** Approximate number of 20x20 tiles in the spawn ring (area / 400). */
export const RING_TILES = Math.PI * (SPAWN_MAX * SPAWN_MAX - SPAWN_MIN * SPAWN_MIN) / 400;

/** Night = 20:00 to 05:00 (SPEC F5). */
export function isNightHour(hour: number): boolean {
  return hour >= 20 || hour < 5;
}

/** Is `hour` inside [from, to) with midnight wrap? An absent window is always open; an unknown hour counts as day (12). */
export function hourInWindow(window: [number, number] | undefined, hour: number | undefined): boolean {
  if (!window) return true;
  const h = hour ?? 12;
  const [a, b] = window;
  return a <= b ? h >= a && h < b : h >= a || h < b;
}

/** District + hour filter for one archetype. */
export function archetypeAllowed(a: NpcArchetype, district: District, hour: number | undefined): boolean {
  if (a.districts !== 'any' && !a.districts.includes(district)) return false;
  return hourInWindow(a.hours, hour);
}

/** Per-archetype population ceilings for a quality tier's npcCap (the global cap still applies on top). */
export function budgetsFor(npcCap: number): Record<NpcId, number> {
  const k = npcCap >= 32 ? 2 : npcCap >= 22 ? 1 : 0;
  return {
    citizen: [3, 5, 8][k] as number,
    tinker: [2, 3, 4][k] as number,
    bilge_rat: [4, 6, 8][k] as number,
    gloomite: [8, 12, 16][k] as number,
  };
}

/** How many of an archetype the ring should hold: density times ring area, bounded by its budget. */
export function targetCount(a: NpcArchetype, budget: number): number {
  return Math.min(budget, Math.ceil(a.density * RING_TILES));
}

/**
 * Choose what to spawn at a candidate point: weighted by density among archetypes allowed here whose
 * live count is below target and that fit under the global cap. Null when nothing qualifies.
 */
export function pickArchetype(
  district: District,
  hour: number | undefined,
  live: Readonly<Record<NpcId, number>>,
  budgets: Readonly<Record<NpcId, number>>,
  total: number,
  cap: number,
  rnd: () => number,
): NpcArchetype | null {
  let sum = 0;
  for (const a of NPC_LIST) {
    if (!archetypeAllowed(a, district, hour)) continue;
    const room = Math.min(targetCount(a, budgets[a.id]) - live[a.id], cap - total);
    if (room < a.groupSize[0]) continue;
    sum += a.density;
  }
  if (sum <= 0) return null;
  let r = rnd() * sum;
  for (const a of NPC_LIST) {
    if (!archetypeAllowed(a, district, hour)) continue;
    const room = Math.min(targetCount(a, budgets[a.id]) - live[a.id], cap - total);
    if (room < a.groupSize[0]) continue;
    r -= a.density;
    if (r <= 0) return a;
  }
  return null;
}

/** Group size rolled in the archetype's range, clamped to the room left. */
export function rollGroupSize(a: NpcArchetype, room: number, rnd: () => number): number {
  const [lo, hi] = a.groupSize;
  return Math.max(0, Math.min(room, lo + Math.floor(rnd() * (hi - lo + 1))));
}

/** Uniform-by-area point in the ring around (cx, cz). */
export function ringPoint(cx: number, cz: number, rnd: () => number, out: { x: number; z: number }): { x: number; z: number } {
  const r = Math.sqrt(SPAWN_MIN * SPAWN_MIN + rnd() * (SPAWN_MAX * SPAWN_MAX - SPAWN_MIN * SPAWN_MIN));
  const a = rnd() * Math.PI * 2;
  out.x = cx + Math.cos(a) * r;
  out.z = cz + Math.sin(a) * r;
  return out;
}

/** True when an NPC this far from the player should be removed. */
export function shouldDespawn(dist: number): boolean {
  return dist > DESPAWN_DIST;
}

/** Gloomites vanish with the dawn (unless they are close enough to be seen dissolving). */
export function gloomiteExpired(hour: number | undefined, dist: number): boolean {
  return hour !== undefined && !isNightHour(hour) && dist > 20;
}

/** Is (px, pz) inside the lamp's cone? `dir` of length ~0 means all around. */
export function inLightCone(lx: number, lz: number, dx: number, dz: number, px: number, pz: number, range = LIGHT_RANGE, halfAngle = LIGHT_HALF_ANGLE): boolean {
  const ox = px - lx;
  const oz = pz - lz;
  const d = Math.hypot(ox, oz);
  if (d > range) return false;
  const dl = Math.hypot(dx, dz);
  if (dl < 1e-3 || d < 0.5) return true;
  return (ox * dx + oz * dz) / (d * dl) >= Math.cos(halfAngle);
}

/** Rat pistol accuracy: 0.8 point blank, falling to 0.3 at range. */
export function hitChance(dist: number): number {
  return Math.max(0.3, 0.8 - dist * 0.02);
}

/** Loot roll for a knocked-out NPC. */
export function rollLoot(a: NpcArchetype, rnd: () => number): { fish: number; ammo: { weapon: string; n: number } | null } {
  if (!a.loot) return { fish: 0, ammo: null };
  const [lo, hi] = a.loot.fish;
  const fish = lo + Math.floor(rnd() * (hi - lo + 1));
  return { fish, ammo: a.loot.ammo ?? null };
}

// ------------------------------------------------------------------------------ brain
export type NpcState = 'wander' | 'flee' | 'guard' | 'attack' | 'swarm' | 'ko';

/** The slice of an Npc the brain reads and writes. */
export interface BrainSlot {
  archetype: NpcId;
  state: NpcState;
  /** Remaining time in a timed state (flee, rat memory). */
  timer: number;
}

/** What the NPC perceives this tick. */
export interface Senses {
  playerDist: number;
  playerAlive: boolean;
  /** Gunfire / explosion within SCARE_RADIUS since the last tick. */
  scared: boolean;
  /** Took damage from the player recently (or a gang mate did). */
  shot: boolean;
  /** Standing in Lumo's light. */
  lit: boolean;
}

/** State transitions (movement is done by the system). Mutates `b`. */
export function stepBrain(b: BrainSlot, s: Senses, dt: number): void {
  if (b.state === 'ko') return;
  switch (b.archetype) {
    case 'citizen':
    case 'tinker':
      if (s.scared || s.shot) {
        b.state = 'flee';
        b.timer = FLEE_TIME;
      } else if (b.state === 'flee') {
        b.timer -= dt;
        if (b.timer <= 0) b.state = 'wander';
      }
      return;
    case 'bilge_rat':
      if (!s.playerAlive) {
        b.state = 'guard';
        b.timer = 0;
      } else if (b.state === 'guard') {
        if (s.playerDist <= RAT_AGGRO || s.shot) {
          b.state = 'attack';
          b.timer = RAT_MEMORY;
        }
      } else {
        if (s.shot || s.playerDist <= RAT_AGGRO) b.timer = RAT_MEMORY;
        else b.timer -= dt;
        if (b.timer <= 0 && s.playerDist > RAT_LEASH) b.state = 'guard';
      }
      return;
    case 'gloomite':
      if (s.lit) {
        b.state = 'flee';
        b.timer = 1.5;
      } else if (b.state === 'flee') {
        b.timer -= dt;
        if (b.timer <= 0) b.state = 'swarm';
      } else if (b.state !== 'swarm') b.state = 'swarm';
      return;
  }
}

/** Initial brain state for an archetype. */
export function initialState(id: NpcId): NpcState {
  return id === 'bilge_rat' ? 'guard' : id === 'gloomite' ? 'swarm' : 'wander';
}
