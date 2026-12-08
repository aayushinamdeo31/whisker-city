/** The part of `PickupField` that a New Game reset touches (structural, so tests need no scene). */
export interface ResettablePickups {
  readonly list: { tag: string; active: boolean; respawnIn: number }[];
  removeByTag(tag: 'loot' | 'frenzy'): void;
}

/**
 * New Game without a reload: drop loot and frenzy pickups and make every collected ambient pickup (fish, milk,
 * yarn) come back on the next field update. Uses only `PickupField`'s public surface (its update re-activates an
 * inactive ambient pickup once `respawnIn` runs out).
 */
export function resetPickups(field: ResettablePickups): void {
  field.removeByTag('loot');
  field.removeByTag('frenzy');
  for (const p of field.list) if (p.tag === 'ambient' && !p.active) p.respawnIn = 1e-6;
}
