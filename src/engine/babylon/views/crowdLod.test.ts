import { describe, expect, it } from 'vitest';
import { CROWD_CAP, rankCrowd, type CrowdMember } from './crowdLod';

const mk = (ds: number[]): CrowdMember[] => ds.map((d) => ({ d2: d * d, full: false }));

describe('rankCrowd', () => {
  it('animates only the nearest `cap` members within the full distance', () => {
    const m = mk([5, 10, 20, 30, 34, 36, 50]);
    expect(rankCrowd(m, 3)).toBe(3);
    expect(m.map((x) => x.full)).toEqual([true, true, true, false, false, false, false]);
  });
  it('freezes everything beyond the full distance even under the cap', () => {
    const m = mk([40, 60]);
    expect(rankCrowd(m, 14)).toBe(0);
    expect(m.every((x) => !x.full)).toBe(true);
  });
  it('has the tier caps from the brief', () => {
    expect(CROWD_CAP).toEqual({ high: 14, medium: 9, low: 5 });
  });
});
