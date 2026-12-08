import { describe, expect, it } from 'vitest';
import { R2_CREDITS } from '../data/assets.r2.gen';
import { buildCredits } from './credits';

describe('buildCredits', () => {
  const list = buildCredits();
  it('lists attribution-required works first, each with author, page and a change note', () => {
    const by = list.filter((c) => c.attribution);
    expect(by.length).toBeGreaterThan(0);
    expect(list.slice(0, by.length)).toEqual(by);
    for (const c of by) {
      expect(c.author).toBeTruthy();
      expect(c.page).toMatch(/^https:\/\//);
      expect(c.changes).toBeTruthy();
    }
  });
  it('covers every credited asset exactly once', () => {
    expect(list.reduce((n, c) => n + c.uses, 0)).toBe(Object.keys(R2_CREDITS).length);
  });
  it('collapses duplicate sources', () => {
    const rows = buildCredits({ a: { title: 'Cat', author: 'X', licence: 'CC-BY 3.0', page: 'https://e/x' }, b: { title: 'Cat', author: 'X', licence: 'CC-BY 3.0', page: 'https://e/x' } });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.uses).toBe(2);
  });
});
