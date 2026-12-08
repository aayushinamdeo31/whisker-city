import type { Team } from '../../core/events';

export type DeathOutcome = 'busted' | 'ko';

/** Armor absorbs this fraction of incoming damage until depleted (SPEC F2). */
export const ARMOR_ABSORB = 0.6;

/**
 * Single authority for what happens at hp <= 0 (LLD §9 rule 1): police damage while wanted -> BUSTED,
 * anything else -> KNOCKED OUT.
 */
export function routeDeath(lastDamageBy: Team, stars: number): DeathOutcome {
  return lastDamageBy === 'police' && stars > 0 ? 'busted' : 'ko';
}

/** Split `amount` into armor-absorbed and hp damage; returns the new armor too. */
export function applyArmor(amount: number, armor: number): { hp: number; absorbed: number; armor: number } {
  const absorbed = Math.min(Math.max(0, armor), amount * ARMOR_ABSORB);
  return { hp: amount - absorbed, absorbed, armor: Math.max(0, armor - absorbed) };
}

/** KO penalty: 10 % of the fish (rounded down). */
export const koPenalty = (fish: number): number => Math.floor(fish * 0.1);
/** BUSTED penalty: 15 % of the fish (rounded down). */
export const bustedPenalty = (fish: number): number => Math.floor(fish * 0.15);
