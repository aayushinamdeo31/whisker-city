import type { Vec3 } from './math';
import type { District } from '../world/CityBuilder';

export type { District };
/** Allegiance used by combat, witnesses and AI. */
export type Team = 'player' | 'police' | 'citizen' | 'gang' | 'swarm' | 'neutral';
/** Crimes the wanted bridge understands (SPEC F3). */
export type CrimeKind = 'gunfire' | 'assault_citizen' | 'assault_cop' | 'ko_cop' | 'carjack' | 'speeding' | 'explosion';
export type SaveReason = 'auto' | 'manual' | 'mission' | 'hidden';
export type RespawnReason = 'ko' | 'busted' | 'load' | 'new';
type Empty = Record<string, never>;

/** The single catalogue of game events. Append-only: never rename or change an existing payload. */
export interface GameEvents {
  'game:started': { continued: boolean };
  'game:newGame': Empty;
  'player:damaged': { amount: number; source: Team; armorAbsorbed: number };
  'player:knockedOut': Empty;
  'player:busted': Empty;
  'player:respawned': { at: Vec3; reason: RespawnReason };
  'currency:changed': { fish: number; delta: number };
  'score:changed': { score: number; delta: number };
  'crime': { kind: CrimeKind; pos: Vec3; witnessed: boolean };
  'weapon:fired': { weaponId: string; origin: Vec3; dir: Vec3 };
  'weapon:changed': { weaponId: string };
  'entity:damaged': { targetId: string; team: Team; amount: number; by: Team };
  'entity:killed': { targetId: string; team: Team; archetype: string; pos: Vec3; by: Team };
  'explosion': { pos: Vec3; radius: number; by: Team };
  'mission:completed': { id: string };
  'mission:failed': { id: string; reason: string };
  'district:entered': { district: District; name: string };
  'time:phase': { phase: 'dawn' | 'day' | 'dusk' | 'night'; hour: number };
  'vehicle:entered': { carjacked: boolean };
  'vehicle:exited': Empty;
  'save:request': { reason: SaveReason };
  'save:completed': { reason: SaveReason; ok: boolean };
  'ui:toast': { text: string; ms?: number };
}
