import type { EventBus } from '../../core/EventBus';
import type { GameEvents, SaveReason } from '../../core/events';
import type { Persistable, SaveService } from '../../core/Persistable';
import type { StorageAdapter } from './StorageAdapter';

/** localStorage key of the save envelope; `SAVE_KEY + '.bak'` holds a corrupt save for forensics. */
export const SAVE_KEY = 'whiskercity.save';

/** On-disk format. */
export interface SaveEnvelope {
  format: 1;
  savedAt: number;
  playTime: number;
  build: string;
  slices: Record<string, { v: number; d: unknown }>;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Envelope-based save game: one JSON blob, one versioned slice per Persistable. */
export class SaveServiceImpl implements SaveService {
  lastSavedAt = 0;

  private readonly slices = new Map<string, Persistable>();
  private corruptNotice = false;

  constructor(
    private readonly storage: StorageAdapter,
    private readonly bus: EventBus<GameEvents>,
    private readonly playTime: () => number,
    private readonly build = 'dev',
  ) {}

  register(p: Persistable): void {
    this.slices.set(p.saveKey, p);
  }

  /** True once after a corrupt save was discarded (the caller shows the toast). */
  takeCorruptNotice(): boolean {
    const n = this.corruptNotice;
    this.corruptNotice = false;
    return n;
  }

  hasSave(): boolean {
    return this.read() !== null;
  }

  peek(): { savedAt: number; fish: number; playTime: number } | null {
    const env = this.read();
    if (!env) return null;
    const player = env.slices['player']?.d;
    const fish = isRecord(player) && typeof player['fish'] === 'number' && Number.isFinite(player['fish']) ? player['fish'] : 0;
    return { savedAt: env.savedAt, fish, playTime: env.playTime };
  }

  save(reason: SaveReason): boolean {
    const slices: SaveEnvelope['slices'] = {};
    try {
      for (const p of this.slices.values()) slices[p.saveKey] = { v: p.saveVersion, d: p.serialize() };
    } catch (e) {
      console.error('[save] serialize failed', e);
      this.bus.emit('save:completed', { reason, ok: false });
      return false;
    }
    const env: SaveEnvelope = { format: 1, savedAt: Date.now(), playTime: this.playTime(), build: this.build, slices };
    const ok = this.storage.set(SAVE_KEY, JSON.stringify(env));
    if (ok) this.lastSavedAt = env.savedAt;
    this.bus.emit('save:completed', { reason, ok });
    return ok;
  }

  load(): boolean {
    const env = this.read();
    if (!env) {
      for (const p of this.slices.values()) p.reset();
      return false;
    }
    for (const p of this.slices.values()) {
      const s = env.slices[p.saveKey];
      try {
        if (!s || typeof s.v !== 'number' || s.v > p.saveVersion) p.reset();
        else p.deserialize(s.d, s.v);
      } catch (e) {
        console.error(`[save] slice "${p.saveKey}" failed to load`, e);
        p.reset();
      }
    }
    this.lastSavedAt = env.savedAt;
    return true;
  }

  newGame(): void {
    for (const p of this.slices.values()) p.reset();
    this.storage.remove(SAVE_KEY);
    this.lastSavedAt = 0;
  }

  /** Parse + validate the stored envelope; a corrupt one is moved to the .bak key. */
  private read(): SaveEnvelope | null {
    const raw = this.storage.get(SAVE_KEY);
    if (raw === null) return null;
    try {
      const j: unknown = JSON.parse(raw);
      if (isRecord(j) && j['format'] === 1 && typeof j['savedAt'] === 'number' && isRecord(j['slices'])) {
        return {
          format: 1,
          savedAt: j['savedAt'],
          playTime: typeof j['playTime'] === 'number' && Number.isFinite(j['playTime']) ? j['playTime'] : 0,
          build: typeof j['build'] === 'string' ? j['build'] : '',
          slices: j['slices'] as SaveEnvelope['slices'],
        };
      }
    } catch {
      /* fall through: corrupt */
    }
    this.storage.set(SAVE_KEY + '.bak', raw);
    this.storage.remove(SAVE_KEY);
    this.corruptNotice = true;
    return null;
  }
}
