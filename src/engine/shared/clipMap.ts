import type { CharacterAnim } from '../ports/CharacterPort';

/** Substrings tried (in order, case-insensitive) against an asset's clip names for each generic state. */
const CANDIDATES: Record<CharacterAnim, readonly string[]> = {
  idle: ['idle', 'stand', 'breath'],
  walk: ['walk'],
  run: ['run', 'sprint', 'gallop', 'walk'],
  jump: ['jump'],
  fall: ['fall', 'jump'],
  land: ['land', 'idle'],
  attack: ['attack', 'punch', 'swipe', 'melee'],
  shoot: ['shoot', 'fire', 'attack'],
  hit: ['hit', 'hurt', 'damage'],
  death: ['death', 'die', 'dead', 'knock'],
  sit: ['sit', 'idle'],
  drive: ['drive', 'sit', 'idle'],
};

/** Picks the clip of `clips` that best plays generic state `anim`, or null when the asset has none. */
export function resolveClip(clips: readonly string[] | undefined, anim: CharacterAnim): string | null {
  if (!clips || clips.length === 0) return null;
  for (const key of CANDIDATES[anim]) {
    const hit = clips.find((c) => c.toLowerCase().includes(key));
    if (hit) return hit;
  }
  return null;
}
