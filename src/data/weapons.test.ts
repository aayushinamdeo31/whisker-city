import { describe, expect, it } from 'vitest';
import { weaponById, WEAPONS } from './weapons';

describe('weapons table (SPEC F2)', () => {
  it('has the five weapons in slot order', () => {
    expect(WEAPONS.map((w) => w.id)).toEqual(['claws', 'pistol', 'smg', 'shotgun', 'bomb']);
  });
  it('matches the spec numbers', () => {
    const p = weaponById('pistol');
    expect([p?.damage, p?.rate, p?.range, p?.mag, p?.startAmmo, p?.price]).toEqual([18, 3, 40, 12, 36, 25]);
    const s = weaponById('smg');
    expect([s?.damage, s?.rate, s?.range, s?.startAmmo, s?.auto, s?.price]).toEqual([9, 10, 30, 90, true, 70]);
    const g = weaponById('shotgun');
    expect([g?.damage, g?.pellets, g?.rate, g?.range, g?.startAmmo, g?.price]).toEqual([8, 8, 1.1, 14, 18, 90]);
    const b = weaponById('bomb');
    expect([b?.damage, b?.range, b?.startAmmo, b?.ammoPrice, b?.kind]).toEqual([80, 18, 3, 15, 'thrown']);
    const c = weaponById('claws');
    expect([c?.damage, c?.rate, c?.range, c?.price]).toEqual([25, 2.8, 1.8, 0]);
  });
  it('is internally consistent', () => {
    for (const w of WEAPONS) {
      expect(w.rate).toBeGreaterThan(0);
      expect(w.range).toBeGreaterThan(0);
      expect(w.startAmmo).toBeLessThanOrEqual(w.maxAmmo);
      if (w.kind !== 'melee') expect(w.ammoPack).toBeGreaterThan(0);
      expect(w.icon.length).toBeGreaterThan(0);
    }
  });
});
