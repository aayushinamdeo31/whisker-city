import { describe, expect, it } from 'vitest';
import { ClockModel, DAY_SECONDS, START_HOUR, formatClock, isNightHour, lampOn, nightAt, phaseOf, wrapHour } from './ClockModel';
import { P, samplePalette } from './Palette';

describe('ClockModel', () => {
  it('starts at 09:00 and a day lasts 16 minutes', () => {
    const c = new ClockModel();
    expect(c.hour).toBe(START_HOUR);
    expect(DAY_SECONDS).toBe(16 * 60);
    c.advance(DAY_SECONDS / 2);
    expect(c.hour).toBeCloseTo(21, 6);
    c.advance(DAY_SECONDS / 2);
    expect(c.hour).toBeCloseTo(9, 6);
  });

  it('wraps past midnight and ignores bad input', () => {
    const c = new ClockModel();
    c.setHour(23.9);
    c.advance(10);
    expect(c.hour).toBeCloseTo(0.15, 6);
    c.setHour(-1);
    expect(c.hour).toBe(23);
    c.setHour(Number.NaN);
    expect(c.hour).toBe(23);
    c.advance(Number.NaN);
    c.advance(-5);
    expect(c.hour).toBe(23);
    expect(wrapHour(48.5)).toBeCloseTo(0.5);
  });

  it('reports phases', () => {
    expect(phaseOf(4.9)).toBe('night');
    expect(phaseOf(5)).toBe('dawn');
    expect(phaseOf(7)).toBe('day');
    expect(phaseOf(16.99)).toBe('day');
    expect(phaseOf(17)).toBe('dusk');
    expect(phaseOf(21)).toBe('night');
    expect(phaseOf(0)).toBe('night');
  });

  it('formats HH:MM', () => {
    expect(formatClock(9)).toBe('09:00');
    expect(formatClock(22.5)).toBe('22:30');
    expect(formatClock(23.999)).toBe('23:59');
    expect(formatClock(24)).toBe('00:00');
  });

  it('darkness: 0 at noon, 1 at night, monotone into dusk', () => {
    expect(nightAt(12)).toBe(0);
    expect(nightAt(22)).toBe(1);
    expect(nightAt(0)).toBe(1);
    expect(nightAt(17)).toBeLessThan(nightAt(19));
    expect(nightAt(19)).toBeLessThan(nightAt(21));
    expect(isNightHour(22)).toBe(true);
    expect(isNightHour(9)).toBe(false);
    const c = new ClockModel();
    c.setHour(22);
    expect(c.night).toBe(1);
    expect(c.phase).toBe('night');
    expect(c.text).toBe('22:00');
  });

  it("Lumo's lamp is on 19:00-06:00", () => {
    expect(lampOn(18.9)).toBe(false);
    expect(lampOn(19)).toBe(true);
    expect(lampOn(2)).toBe(true);
    expect(lampOn(6)).toBe(false);
  });
});

describe('Palette', () => {
  it('is continuous around the day (no pop at midnight) and the 17 h key is the original sunset', () => {
    const a = new Float64Array(P.SIZE);
    const b = new Float64Array(P.SIZE);
    samplePalette(23.999, a);
    samplePalette(0, b);
    for (let i = 0; i < P.SIZE; i++) expect(Math.abs((a[i] as number) - (b[i] as number))).toBeLessThan(1e-3);
    samplePalette(17, a);
    expect(a[P.sunI]).toBeCloseTo(2.7, 6);
    expect(a[P.hemiI]).toBeCloseTo(1.05, 6);
    expect(a[P.fogD]).toBeCloseTo(0.0046, 6);
  });

  it('night is darker than noon', () => {
    const noon = samplePalette(12, new Float64Array(P.SIZE));
    const night = samplePalette(23, new Float64Array(P.SIZE));
    expect(night[P.sunI] as number).toBeLessThan((noon[P.sunI] as number) / 3);
    expect(night[P.hemiI] as number).toBeLessThan(noon[P.hemiI] as number);
  });
});
