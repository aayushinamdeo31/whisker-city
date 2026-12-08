import { describe, expect, it } from 'vitest';
import { ChatterGate, chatterLine } from './Chatter';

describe('ChatterGate', () => {
  it('allows one line per 60 s', () => {
    const g = new ChatterGate(60);
    expect(g.tryFire(5)).toBe(true);
    expect(g.tryFire(30)).toBe(false);
    expect(g.tryFire(64.9)).toBe(false);
    expect(g.tryFire(65)).toBe(true);
    g.reset();
    expect(g.tryFire(66)).toBe(true);
  });
  it('has lines for every district', () => {
    for (const d of ['downtown', 'warrens', 'heights', 'docks', 'beach'] as const) expect(chatterLine(d, 3)).toMatch(/^Lumo: /);
  });
});
