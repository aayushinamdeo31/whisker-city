import type { EventBus } from './EventBus';
import { V3 } from './math';
import type { GameEvents } from './events';
import type { Persistable } from './Persistable';

/** Lifetime counters (persisted with the player slice). */
export interface PlayerStats {
  fishCollected: number;
  distance: number;
  kos: number;
  busts: number;
  crimes: number;
  enemiesKOd: number;
}

/** Serialized 'player' slice. `pos` is the last SAFE position, not the live one. */
export interface PlayerSaveV1 {
  pos: [number, number, number];
  yaw: number;
  health: number;
  armor: number;
  fish: number;
  score: number;
  stats: PlayerStats;
}

/** Live values the slice needs from the cat (bound by Game). */
export interface PlayerBody {
  health(): number;
  /** Facing as yaw (0 = +Z). */
  yaw(): number;
}

const num = (v: unknown, lo: number, hi: number, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;

const zeroStats = (): PlayerStats => ({ fishCollected: 0, distance: 0, kos: 0, busts: 0, crimes: 0, enemiesKOd: 0 });

/**
 * Wallet, score, stats and the persisted 'player' slice (docs/LLD.md §1.7). Position/health live on
 * the cat; Game binds them via `bind()` and applies `loaded` after a Continue.
 */
export class PlayerState implements Persistable<PlayerSaveV1> {
  readonly saveKey = 'player';
  readonly saveVersion = 1;

  fish = 0;
  score = 0;
  /** 0..100. Owned by combat once it lands; persisted here. */
  armor = 0;
  readonly stats: PlayerStats = zeroStats();
  /** New Game position (set by Game from world.playerSpawn). */
  readonly spawn = new V3();
  /** Last place Tim Tim stood safely on foot (sampled by AutosaveSystem); what gets saved. */
  readonly lastSafePos = new V3();
  /** Values read from the last deserialize(); Game validates + applies them in start('continue'). */
  loaded: { pos: [number, number, number]; yaw: number; health: number } | null = null;

  private body: PlayerBody | null = null;

  constructor(protected readonly bus: EventBus<GameEvents>) {}

  /** Connect the live cat values (health, facing). */
  bind(body: PlayerBody): void {
    this.body = body;
  }

  /** Clamps at 0, emits currency:changed. */
  addFish(delta: number): void {
    const next = Math.max(0, Math.floor(this.fish + delta));
    const d = next - this.fish;
    this.fish = next;
    if (d > 0) this.stats.fishCollected += d;
    this.bus.emit('currency:changed', { fish: this.fish, delta: d });
  }

  /** Emits score:changed. */
  addScore(delta: number): void {
    this.score += delta;
    this.bus.emit('score:changed', { score: this.score, delta });
  }

  /** Deducts cost if affordable. */
  spend(cost: number): boolean {
    if (cost > this.fish) return false;
    this.addFish(-cost);
    return true;
  }

  // ------------------------------------------------------------------------ Persistable
  serialize(): PlayerSaveV1 {
    const p = this.lastSafePos;
    return {
      pos: [p.x, p.y, p.z],
      yaw: this.body?.yaw() ?? 0,
      health: this.body?.health() ?? 100,
      armor: this.armor,
      fish: this.fish,
      score: this.score,
      stats: { ...this.stats },
    };
  }

  deserialize(data: unknown): void {
    if (typeof data !== 'object' || data === null) return this.reset();
    const d = data as Record<string, unknown>;
    this.fish = Math.floor(num(d['fish'], 0, 1e9, 0));
    this.score = Math.floor(num(d['score'], -1e9, 1e9, 0));
    this.armor = num(d['armor'], 0, 100, 0);
    const s = (typeof d['stats'] === 'object' && d['stats'] !== null ? d['stats'] : {}) as Record<string, unknown>;
    for (const k of Object.keys(this.stats) as (keyof PlayerStats)[]) this.stats[k] = num(s[k], 0, 1e12, 0);
    const pos = d['pos'];
    const ok = Array.isArray(pos) && pos.length === 3 && pos.every((n) => typeof n === 'number' && Number.isFinite(n));
    this.loaded = {
      pos: ok ? [pos[0] as number, pos[1] as number, pos[2] as number] : [NaN, 0, NaN],
      yaw: num(d['yaw'], -1e3, 1e3, 0),
      health: num(d['health'], 1, 100, 100),
    };
    this.bus.emit('currency:changed', { fish: this.fish, delta: 0 });
    this.bus.emit('score:changed', { score: this.score, delta: 0 });
  }

  reset(): void {
    this.fish = 0;
    this.score = 0;
    this.armor = 0;
    Object.assign(this.stats, zeroStats());
    this.lastSafePos.copy(this.spawn);
    this.loaded = null;
    this.bus.emit('currency:changed', { fish: 0, delta: 0 });
    this.bus.emit('score:changed', { score: 0, delta: 0 });
  }
}
