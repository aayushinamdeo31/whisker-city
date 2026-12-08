import { describe, expect, it } from 'vitest';
import { resetPickups, type ResettablePickups } from './pickupReset';

describe('resetPickups', () => {
  it('removes loot/frenzy and revives collected ambient pickups', () => {
    const list = [
      { tag: 'ambient', active: false, respawnIn: 40 },
      { tag: 'ambient', active: true, respawnIn: 0 },
      { tag: 'loot', active: true, respawnIn: 0 },
      { tag: 'frenzy', active: true, respawnIn: 0 },
    ];
    const f: ResettablePickups = {
      list,
      removeByTag(tag) {
        for (let i = list.length - 1; i >= 0; i--) if (list[i]?.tag === tag) list.splice(i, 1);
      },
    };
    resetPickups(f);
    expect(list.map((p) => p.tag)).toEqual(['ambient', 'ambient']);
    expect(list[0]?.respawnIn).toBeGreaterThan(0);
    expect(list[0]?.respawnIn).toBeLessThan(0.001);
    expect(list[1]?.respawnIn).toBe(0);
  });
});
