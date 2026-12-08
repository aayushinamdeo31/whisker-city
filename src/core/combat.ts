import type { Vec3 } from './math';
import type { Team } from './events';

/** Anything that can be hit: player, cops, NPCs. */
export interface Damageable {
  readonly id: string;
  readonly team: Team;
  /** 'player' | 'cop' | 'citizen' | 'tinker' | 'bilge_rat' | 'gloomite' */
  readonly archetype: string;
  /** Feet position (live reference, do not mutate). */
  readonly pos: Vec3;
  readonly radius: number;
  readonly height: number;
  hp: number;
  readonly maxHp: number;
  readonly alive: boolean;
  /**
   * Apply damage. Pass RAW damage: for the player this forwards to `PlayerHealthService.hurt`, which applies armor
   * itself (never pre-reduce). dir = normalized hit direction.
   */
  takeDamage(amount: number, by: Team, dir: Vec3): void;
}

export interface HitResult {
  target: Damageable | null;
  point: Vec3;
  distance: number;
}

/** Spatial registry of damageables + hit queries (token TARGETS, provided by combat). */
export interface TargetRegistry {
  add(d: Damageable): () => void;
  /** Nearest living damageable not on `exclude` in a horizontal cone with line of sight. */
  acquire(origin: Vec3, forward: Vec3, maxDist: number, halfAngle: number, exclude: Team): Damageable | null;
  /** First damageable along the ray before static geometry (Rapier castRay for the blocker distance). */
  hitscan(origin: Vec3, dir: Vec3, maxDist: number, exclude: Team, out: HitResult): HitResult;
  inRadius(center: Vec3, r: number, cb: (d: Damageable) => void): void;
  /** Applies damage and emits entity:damaged / entity:killed (+ crime events per SPEC F3). */
  damage(target: Damageable, amount: number, by: Team, dir: Vec3): void;
}

/** Player-weapon API (token WEAPONS, provided by combat). */
export interface WeaponService {
  give(id: string, ammo?: number): void;
  addAmmo(id: string, n: number): void;
  owned(): readonly string[];
  current(): string;
  ammoOf(id: string): number;
  /** Remove ammo of every weapon not in `keep` (BUSTED penalty). */
  stripAmmo(keep: readonly string[]): void;
}

/**
 * Single authority for player hp <= 0 (provided by combat as PLAYER_HEALTH).
 * Rule: if the last damage came from team 'police' while stars > 0 -> BUSTED, else KNOCKED OUT.
 */
export interface PlayerHealthService {
  /** Route all damage to Tim Tim through here. `amount` is RAW damage: armor (60 % absorb) is applied inside, then events and death routing. */
  hurt(amount: number, by: Team, dir?: Vec3): void;
  readonly armor: number;
  setArmor(v: number): void;
}
