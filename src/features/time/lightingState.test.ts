import { describe, expect, it } from 'vitest';
import { computeLighting, newLightingState } from './lightingState';

describe('computeLighting', () => {
  it('is brighter and less glowing at noon than at midnight', () => {
    const noon = computeLighting(12, 0, newLightingState());
    const mid = computeLighting(0, 1, newLightingState());
    expect(noon.sunIntensity).toBeGreaterThan(mid.sunIntensity);
    expect(noon.emissive).toBeCloseTo(0.15, 5);
    expect(mid.emissive).toBeCloseTo(1.6, 5);
    expect(noon.neon).toBeCloseTo(0.35, 5);
    expect(mid.neon).toBeCloseTo(1, 5);
  });
  it('packs colours as 0xRRGGBB (17 h sun is 0xffb36b)', () => {
    expect(computeLighting(17, 0.3, newLightingState()).sunColor).toBe(0xffb36b);
  });
  it('reuses the output object', () => {
    const o = newLightingState();
    expect(computeLighting(5, 0.8, o)).toBe(o);
  });
});
