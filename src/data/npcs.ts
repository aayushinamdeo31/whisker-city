import type { District, Team } from '../core/events';

/** NPC kinds (matches Damageable.archetype). */
export type NpcId = 'citizen' | 'tinker' | 'bilge_rat' | 'gloomite';

/** Static description of one NPC kind (SPEC F5, LLD §6). */
export interface NpcArchetype {
  id: NpcId;
  team: Team;
  hp: number;
  /** Walking speed, m/s. */
  speed: number;
  /** Run speed when fleeing / chasing / swarming, m/s. */
  runSpeed: number;
  radius: number;
  height: number;
  districts: District[] | 'any';
  /** [from, to) hours of day it may spawn in; wraps midnight (20..5). Absent = always. */
  hours?: [number, number];
  groupSize: [number, number];
  /** Spawn weight: expected NPCs per 20x20 tile of the spawn ring when allowed. */
  density: number;
  attack?: { damage: number; interval: number; range: number; ranged: boolean };
  loot?: { fish: [number, number]; ammo?: { weapon: string; n: number } };
}

/** The four archetypes. */
export const NPC_ARCHETYPES: Readonly<Record<NpcId, NpcArchetype>> = {
  citizen: {
    id: 'citizen', team: 'citizen', hp: 30, speed: 1.3, runSpeed: 4.2, radius: 0.35, height: 0.8,
    districts: 'any', groupSize: [1, 2], density: 0.18, loot: { fish: [0, 1] },
  },
  tinker: {
    id: 'tinker', team: 'citizen', hp: 30, speed: 1.1, runSpeed: 3.6, radius: 0.35, height: 1.15,
    districts: 'any', groupSize: [1, 1], density: 0.08, loot: { fish: [1, 2] },
  },
  bilge_rat: {
    id: 'bilge_rat', team: 'gang', hp: 40, speed: 2.4, runSpeed: 3.2, radius: 0.4, height: 1.1,
    districts: ['docks'], groupSize: [2, 4], density: 0.12,
    attack: { damage: 5, interval: 1.25, range: 22, ranged: true },
    loot: { fish: [1, 3], ammo: { weapon: 'pistol', n: 6 } },
  },
  gloomite: {
    id: 'gloomite', team: 'swarm', hp: 10, speed: 2.2, runSpeed: 3.6, radius: 0.28, height: 0.5,
    districts: ['warrens'], hours: [20, 5], groupSize: [5, 8], density: 0.3,
    attack: { damage: 3, interval: 0.6, range: 1.3, ranged: false },
    loot: { fish: [0, 1] },
  },
};

/** Iteration order for spawn weighting. */
export const NPC_LIST: readonly NpcArchetype[] = [NPC_ARCHETYPES.citizen, NPC_ARCHETYPES.tinker, NPC_ARCHETYPES.bilge_rat, NPC_ARCHETYPES.gloomite];

/** Tabby-ish fur palettes for citizens (hex): base, dark shade, stripe colour. */
export const CAT_PALETTES: readonly { fur: number; furDark: number; stripe: number }[] = [
  { fur: 0xd98a4a, furDark: 0xb06a32, stripe: 0x7a3f1c }, // ginger
  { fur: 0x8d939c, furDark: 0x6c727c, stripe: 0x3c4048 }, // slate grey
  { fur: 0x3b3640, furDark: 0x2a252f, stripe: 0x17141a }, // near-black
  { fur: 0xe9dcc0, furDark: 0xcdbd9a, stripe: 0xa08b63 }, // cream
  { fur: 0x7a5a45, furDark: 0x5f4435, stripe: 0x3a2619 }, // cocoa
  { fur: 0xb7b2d6, furDark: 0x948fb8, stripe: 0x5d5883 }, // lilac
];

/** Tinker robot paint jobs (body, trim, light). */
export const TINKER_PAINTS: readonly { body: number; trim: number; light: number }[] = [
  { body: 0x4fb3bf, trim: 0x2d6e78, light: 0xfff29a },
  { body: 0xe8b04a, trim: 0x9a6a1c, light: 0x9affc6 },
  { body: 0xd9677b, trim: 0x8c3447, light: 0xaee6ff },
];
