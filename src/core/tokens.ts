import type { Vec2, Vec3 } from './math';
import type { PlayerHealthService, TargetRegistry, WeaponService } from './combat';
import type { InteractionService } from './interact';
import type { SaveService } from './Persistable';
import { token } from './Services';

/** Clock API (token CLOCK, provided by time). */
export interface ClockService {
  /** 0..24 */
  readonly hour: number;
  /** 0 = full day .. 1 = deep night. */
  readonly night: number;
  setHour(h: number): void;
}

/** NPC API (token NPCS, provided by npc). */
export interface NpcService {
  count(): number;
  despawnAll(): void;
  /** Living citizens/tinkers within r with line of sight to pos. */
  witnessesNear(pos: Vec3, r: number): number;
}

export const TARGETS = token<TargetRegistry>('targets');
export const WEAPONS = token<WeaponService>('weapons');
export const PLAYER_HEALTH = token<PlayerHealthService>('playerHealth');
export const INTERACT = token<InteractionService>('interact');
export const CLOCK = token<ClockService>('clock');
export const SAVE = token<SaveService>('save');
export const NPCS = token<NpcService>('npcs');

/** Carjack hook (token CARJACK, provided by traffic): Game.toggleCar calls it when no parked player car is in reach. */
export interface CarjackService {
  /** Try to carjack an ambient car near pos; true if the player is now driving it. */
  tryCarjack(pos: Vec3): boolean;
}
export const CARJACK = token<CarjackService>('carjack');

/**
 * Optional light cone that frightens Gloomites (token LIGHT_SOURCES). Provided by the companion (Lumo);
 * npc reads it with tryGet each tick. `dir` of length 0 = omnidirectional lantern. Cone half-angle and
 * range are npc rules (25 degrees half-angle, 9 m); the provider only reports pos/dir/lit.
 */
export interface LightSourceService {
  /** True while the lamp is actually emitting (night / switched on). */
  readonly lit: boolean;
  /** World position of the lamp (live reference). */
  readonly pos: Vec3;
  /** Normalised aim direction, or zero length for "all around". */
  readonly dir: Vec3;
}
export const LIGHT_SOURCES = token<LightSourceService>('lightSources');

/** What one claw swing touched (cops are scored by combat through `crime` events, so only cars raise stars here). */
export interface MeleeResult {
  /** Crates smashed (loot dropped) by this swing. */
  broken: number;
  /** A cruiser was clawed (+1 wanted). */
  hitCar: boolean;
}

/**
 * Melee side effects of a claw swing (token MELEE, provided by combat; WP9): swipe sound, props/crates,
 * pickups, police stun. Extracted from Game.onSwipe. Damage to Damageables stays in WeaponSystem.
 */
export interface MeleeService {
  /** Apply one swing from `origin` along `facing` (xz) with `reach` metres. */
  swing(origin: Vec3, facing: Vec2, reach: number): MeleeResult;
}
export const MELEE = token<MeleeService>('melee');
