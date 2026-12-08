import type { Persistable } from '../../core/Persistable';
import { detectTier, profileFor, setPreferredTier, type QualityProfile, type QualityTier } from '../../core/Quality';
import { createStorage, type StorageAdapter } from './StorageAdapter';

/** Storage key of the settings slice (separate from the save so New Game keeps it). */
export const SETTINGS_KEY = 'whiskercity.settings';

/** Quality choice: a fixed tier or device auto-detection. */
export type QualityChoice = QualityTier | 'auto';

/** Persisted preferences. */
export interface SettingsData {
  muted: boolean;
  quality: QualityChoice;
  camSens: number;
}

const isChoice = (v: unknown): v is QualityChoice => v === 'auto' || v === 'low' || v === 'medium' || v === 'high';

/**
 * Settings slice. Persistable-shaped but stored under its own key and NOT registered with the
 * SaveService, so New Game never wipes it.
 */
export class SettingsSlice implements Persistable<SettingsData> {
  readonly saveKey = 'settings';
  readonly saveVersion = 1;
  muted = false;
  quality: QualityChoice = 'auto';
  camSens = 1;

  constructor(private readonly storage: StorageAdapter = createStorage()) {}

  serialize(): SettingsData {
    return { muted: this.muted, quality: this.quality, camSens: this.camSens };
  }

  deserialize(data: unknown): void {
    if (typeof data !== 'object' || data === null) return;
    const d = data as Record<string, unknown>;
    if (typeof d['muted'] === 'boolean') this.muted = d['muted'];
    if (isChoice(d['quality'])) this.quality = d['quality'];
    setPreferredTier(this.quality);
    if (typeof d['camSens'] === 'number' && Number.isFinite(d['camSens'])) this.camSens = Math.min(3, Math.max(0.25, d['camSens']));
  }

  reset(): void {
    this.muted = false;
    this.quality = 'auto';
    this.camSens = 1;
    setPreferredTier('auto');
  }

  /** Read from storage (missing/corrupt -> defaults). */
  load(): void {
    const raw = this.storage.get(SETTINGS_KEY);
    if (!raw) return;
    try {
      this.deserialize(JSON.parse(raw));
    } catch {
      /* ignore corrupt settings */
    }
  }

  /** Write to storage. */
  write(): void {
    this.storage.set(SETTINGS_KEY, JSON.stringify(this.serialize()));
  }
}

/** Effective quality profile: ?quality= URL param, else the persisted choice, else device detection. */
export function resolveQuality(settings: SettingsSlice): QualityProfile {
  const url = new URLSearchParams(window.location.search).get('quality');
  if (url === 'low' || url === 'medium' || url === 'high') return profileFor(url);
  return profileFor(settings.quality === 'auto' ? detectTier() : settings.quality);
}
