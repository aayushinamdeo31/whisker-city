import { R2_CREDITS } from '../data/assets.r2.gen';

/** One line of the Credits screen. */
export interface CreditEntry {
  title: string;
  author: string;
  licence: string;
  /** Source page (https). */
  page: string;
  /** What was changed (required for CC-BY works). */
  changes?: string;
  /** How many shipped assets use this source. */
  uses: number;
  /** True for licences that legally require attribution. */
  attribution: boolean;
}

/** Packs credited as a group (CC0, courtesy credit). */
export const GROUP_CREDITS: readonly { name: string; url: string; licence: string; note: string }[] = [
  { name: 'Kenney', url: 'https://kenney.nl', licence: 'CC0 1.0', note: 'cars, roads, buildings, nature, watercraft, props' },
  { name: 'Quaternius', url: 'https://quaternius.com', licence: 'CC0 1.0', note: 'animals, street props, robot, fish' },
  { name: 'KayKit (Kay Lousberg)', url: 'https://kaylousberg.com', licence: 'CC0 1.0', note: 'city buildings' },
  { name: 'Poly Haven', url: 'https://polyhaven.com', licence: 'CC0 1.0', note: 'HDRI skies and PBR ground textures' },
];

/**
 * Builds the Credits list from the generated per-asset credits (src/data/assets.r2.gen.ts, read-only): identical
 * sources collapse into one line with a use count; attribution-required (CC-BY) works come first.
 */
export function buildCredits(src: Readonly<Record<string, { title: string; author: string; licence: string; page: string; changes?: string }>> = R2_CREDITS): CreditEntry[] {
  const byKey = new Map<string, CreditEntry>();
  for (const c of Object.values(src)) {
    const key = `${c.title}|${c.author}|${c.licence}|${c.page}`;
    const hit = byKey.get(key);
    if (hit) { hit.uses++; continue; }
    byKey.set(key, { ...c, uses: 1, attribution: /^CC-?BY/i.test(c.licence) });
  }
  return [...byKey.values()].sort((a, b) => Number(b.attribution) - Number(a.attribution) || a.author.localeCompare(b.author) || a.title.localeCompare(b.title));
}
