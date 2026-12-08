/** Device quality tier. */
export type QualityTier = 'low' | 'medium' | 'high';

/** Knobs every subsystem reads instead of sniffing the device itself. */
export interface QualityProfile {
  tier: QualityTier;
  pixelRatio: number;
  shadows: boolean;
  shadowMapSize: number;
  /** Building cull distance, metres. */
  viewDistance: number;
  npcCap: number;
  trafficCap: number;
  antialias: boolean;
  /** Draw-call budget at 1280x720 (main + shadow pass). */
  drawCallBudget: number;
}

const PROFILES: Record<QualityTier, Omit<QualityProfile, 'tier' | 'pixelRatio'> & { maxPixelRatio: number }> = {
  low: { maxPixelRatio: 1, shadows: false, shadowMapSize: 512, viewDistance: 160, npcCap: 12, trafficCap: 6, antialias: false, drawCallBudget: 160 },
  medium: { maxPixelRatio: 1.5, shadows: true, shadowMapSize: 1024, viewDistance: 220, npcCap: 22, trafficCap: 10, antialias: true, drawCallBudget: 220 },
  high: { maxPixelRatio: 2, shadows: true, shadowMapSize: 2048, viewDistance: 270, npcCap: 32, trafficCap: 14, antialias: true, drawCallBudget: 300 },
};

const isTier = (v: unknown): v is QualityTier => v === 'low' || v === 'medium' || v === 'high';

let preferred: QualityTier | null = null;

/**
 * Remember the player's saved quality choice (SettingsSlice) so every `detectTier()` caller, including world
 * building at boot, honours it. 'auto' (or anything else) clears it. The URL param still wins.
 */
export function setPreferredTier(choice: QualityTier | 'auto' | null): void {
  preferred = isTier(choice) ? choice : null;
}

/** ?quality= overrides; else the saved choice (`setPreferredTier`); coarse pointer + weak device = low; coarse = medium; else high. */
export function detectTier(): QualityTier {
  const q = new URLSearchParams(window.location.search).get('quality');
  if (isTier(q)) return q;
  if (preferred) return preferred;
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const nav = navigator as Navigator & { deviceMemory?: number };
  const weak = (nav.deviceMemory ?? 8) <= 4 || (navigator.hardwareConcurrency ?? 8) <= 4;
  if (coarse && weak) return 'low';
  if (coarse) return 'medium';
  return 'high';
}

/** Concrete profile for a tier on this device. */
export function profileFor(tier: QualityTier): QualityProfile {
  const { maxPixelRatio, ...rest } = PROFILES[tier];
  return { tier, pixelRatio: Math.min(window.devicePixelRatio || 1, maxPixelRatio), ...rest };
}
