import type { SaveReason } from './events';

/** A slice of game state that survives page reloads. */
export interface Persistable<T = unknown> {
  /** Unique slice key: 'player', 'weapons', 'time', 'missions', ... */
  readonly saveKey: string;
  /** Bump when T changes; deserialize receives the stored version to migrate. */
  readonly saveVersion: number;
  serialize(): T;
  /** Must validate (finite numbers, ranges); ignore bad fields instead of throwing. */
  deserialize(data: unknown, version: number): void;
  /** Back to New Game defaults. */
  reset(): void;
}

/** Public save API (token SAVE). */
export interface SaveService {
  register(p: Persistable): void;
  hasSave(): boolean;
  /** Small summary for the main menu. */
  peek(): { savedAt: number; fish: number; playTime: number } | null;
  save(reason: SaveReason): boolean;
  /** Applies every registered slice present; slices missing from the save are reset(). */
  load(): boolean;
  /** reset() every slice and delete the stored game (settings survive). */
  newGame(): void;
  readonly lastSavedAt: number;
}
