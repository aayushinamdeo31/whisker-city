import { describe, expect, it } from 'vitest';
import { selectNearest, type Selection } from './selection';

const spot = (id: string, x: number, z: number, radius: number, prompt: string | null) => ({ id, pos: { x, z }, radius, prompt });

describe('selectNearest', () => {
  const out = (): Selection<ReturnType<typeof spot>> => ({ item: null, prompt: null });
  const p = (s: ReturnType<typeof spot>): string | null => s.prompt;

  it('picks the nearest item within its radius', () => {
    const items = [spot('far', 10, 0, 12, 'far'), spot('near', 2, 0, 3, 'near'), spot('mid', 0, 3, 4, 'mid')];
    const r = selectNearest(items, 0, 0, p, out());
    expect(r.item?.id).toBe('near');
    expect(r.prompt).toBe('near');
  });

  it('ignores items out of reach and items with no prompt', () => {
    const items = [spot('out', 5, 0, 3, 'x'), spot('mute', 1, 0, 3, null), spot('ok', 2, 0, 3, 'ok')];
    expect(selectNearest(items, 0, 0, p, out()).item?.id).toBe('ok');
    expect(selectNearest([spot('out', 5, 0, 3, 'x')], 0, 0, p, out()).item).toBeNull();
  });

  it('clears the previous result when nothing qualifies', () => {
    const o = out();
    selectNearest([spot('a', 0, 0, 1, 'a')], 0, 0, p, o);
    expect(o.item).not.toBeNull();
    selectNearest([], 0, 0, p, o);
    expect(o.item).toBeNull();
    expect(o.prompt).toBeNull();
  });

  it('uses horizontal distance and the per-item radius (boundary inclusive)', () => {
    expect(selectNearest([spot('a', 3, 0, 3, 'a')], 0, 0, p, out()).item?.id).toBe('a');
    expect(selectNearest([spot('a', 3.01, 0, 3, 'a')], 0, 0, p, out()).item).toBeNull();
  });
});
