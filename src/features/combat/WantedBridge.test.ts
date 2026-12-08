import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { WantedBridge } from './WantedBridge';
import { CrimeLedger, crimeStars } from './WantedRules';

function make() {
  const s = { now: 0, cop: false, citizens: 0, stars: 0, alerts: 0 };
  const b = new WantedBridge({
    now: () => s.now,
    copSees: () => s.cop,
    citizensSee: () => s.citizens,
    addStars: (n) => {
      s.stars += n;
      s.alerts++;
    },
  });
  return { s, b };
}
const P = new THREE.Vector3();

describe('crime values (SPEC F3)', () => {
  it('matches the table', () => {
    expect(crimeStars('gunfire')).toBe(1);
    expect(crimeStars('assault_citizen')).toBe(1);
    expect(crimeStars('assault_cop')).toBe(1);
    expect(crimeStars('ko_cop')).toBe(2);
    expect(crimeStars('carjack')).toBe(1);
    expect(crimeStars('speeding')).toBe(0);
  });
  it('gunfire counts once per 10 s', () => {
    const l = new CrimeLedger();
    expect(l.stars('gunfire', 0)).toBe(1);
    expect(l.stars('gunfire', 5)).toBe(0);
    expect(l.stars('explosion', 9)).toBe(0); // shares the bucket
    expect(l.stars('gunfire', 10.1)).toBe(1);
  });
});

describe('WantedBridge witness rules', () => {
  it('unwitnessed crimes give nothing', () => {
    const { s, b } = make();
    b.onCrime('carjack', P, false);
    b.update();
    expect(s.stars).toBe(0);
  });
  it('a cop in sight makes it count immediately', () => {
    const { s, b } = make();
    s.cop = true;
    b.onCrime('ko_cop', P, false);
    expect(s.stars).toBe(2);
  });
  it('a citizen reports after 2 s, if still around', () => {
    const { s, b } = make();
    s.citizens = 1;
    b.onCrime('assault_citizen', P, false);
    expect(s.stars).toBe(0);
    s.now = 1;
    b.update();
    expect(s.stars).toBe(0);
    s.now = 2.1;
    b.update();
    expect(s.stars).toBe(1);
  });
  it('a KO\'d citizen witness does not report', () => {
    const { s, b } = make();
    s.citizens = 1;
    b.onCrime('carjack', P, false);
    s.citizens = 0;
    s.now = 3;
    b.update();
    expect(s.stars).toBe(0);
  });
  it('ignores speeding (Game adds that star itself)', () => {
    const { s, b } = make();
    s.cop = true;
    b.onCrime('speeding', P, true);
    expect(s.stars).toBe(0);
  });
  it('pre-witnessed crimes count; melee spam is rate limited', () => {
    const { s, b } = make();
    b.onCrime('carjack', P, true);
    expect(s.stars).toBe(1);
    s.cop = true;
    b.onCrime('assault_cop', P, false);
    b.onCrime('assault_cop', P, false);
    expect(s.stars).toBe(2);
  });
});
