import { describe, expect, it } from 'vitest';
import { CAR_HALF, carjackWitnessed, LANE_OFFSET, gapAhead, laneTarget, pickCarjackTarget, pushOutOfCar, speedFactorForGap } from './TrafficRules';

describe('laneTarget', () => {
  it('keeps to the right-hand lane (same side as police cruisers)', () => {
    const o = { x: 0, z: 0 };
    // travelling +Z: right-hand side is -X (forward (sin,cos), right (-cos,sin))
    laneTarget(0, 20, 0, 0, o);
    expect(o.x).toBeCloseTo(-LANE_OFFSET);
    expect(o.z).toBeCloseTo(20);
    // travelling +X: right is +Z
    laneTarget(20, 0, 0, 0, o);
    expect(o.x).toBeCloseTo(20);
    expect(o.z).toBeCloseTo(LANE_OFFSET);
  });

  it('opposite directions use opposite lanes', () => {
    const a = { x: 0, z: 0 };
    const b = { x: 0, z: 0 };
    laneTarget(0, 20, 0, 0, a);
    laneTarget(0, 0, 0, 20, b);
    expect(a.x).toBeCloseTo(-b.x);
  });
});

describe('gapAhead / speedFactorForGap', () => {
  it('sees things in front inside the lane, not behind or beside', () => {
    expect(gapAhead(0, 0, 0, 0, 6, 16, 1.9)).toBeCloseTo(6);
    expect(gapAhead(0, 0, 0, 0, -6, 16, 1.9)).toBe(Infinity);
    expect(gapAhead(0, 0, 0, 3, 6, 16, 1.9)).toBe(Infinity); // oncoming lane / sidewalk
    expect(gapAhead(0, 0, 0, 0, 20, 16, 1.9)).toBe(Infinity);
    // heading +X
    expect(gapAhead(0, 0, Math.PI / 2, 5, 0.5, 16, 1.9)).toBeCloseTo(5);
  });

  it('stops, eases and frees', () => {
    expect(speedFactorForGap(3, 5, 13)).toBe(0);
    expect(speedFactorForGap(9, 5, 13)).toBeCloseTo(0.5);
    expect(speedFactorForGap(40, 5, 13)).toBe(1);
    expect(speedFactorForGap(Infinity, 5, 13)).toBe(1);
  });
});

describe('pickCarjackTarget', () => {
  const cars = [{ id: 'a', p: { x: 3, z: 0 } }, { id: 'b', p: { x: 1, z: 1 } }, { id: 'c', p: { x: 9, z: 0 } }];
  it('takes the nearest car in reach', () => {
    expect(pickCarjackTarget(cars, 0, 0, 4.2, (c) => c.p)?.id).toBe('b');
  });
  it('returns null when none is in reach', () => {
    expect(pickCarjackTarget(cars, 30, 30, 4.2, (c) => c.p)).toBeNull();
    expect(pickCarjackTarget([], 0, 0, 4.2, (c: { p: { x: number; z: number } }) => c.p)).toBeNull();
  });
});


describe('pushOutOfCar', () => {
  const o = { x: 0, z: 0 };
  it('does nothing when clear', () => {
    expect(pushOutOfCar(5, 0, 0.3, 0, 0, 0, CAR_HALF.w, CAR_HALF.l, o)).toBe(false);
    expect(pushOutOfCar(0, 3, 0.3, 0, 0, 0, CAR_HALF.w, CAR_HALF.l, o)).toBe(false);
  });
  it('pushes a circle off the side of a car heading +Z', () => {
    expect(pushOutOfCar(1.1, 0, 0.3, 0, 0, 0, CAR_HALF.w, CAR_HALF.l, o)).toBe(true);
    expect(o.x).toBeCloseTo(0.3 + CAR_HALF.w - 1.1);
    expect(o.z).toBeCloseTo(0);
  });
  it('pushes off the nose along the heading', () => {
    // car heading +X (sin = 1): nose at x = +halfL
    expect(pushOutOfCar(CAR_HALF.l + 0.1, 0, 0.3, 0, 0, Math.PI / 2, CAR_HALF.w, CAR_HALF.l, o)).toBe(true);
    expect(o.x).toBeCloseTo(0.2);
    expect(Math.abs(o.z)).toBeLessThan(1e-9);
  });
  it('ejects a centre that is inside the footprint', () => {
    expect(pushOutOfCar(0.2, 0.3, 0.3, 0, 0, 0, CAR_HALF.w, CAR_HALF.l, o)).toBe(true);
    expect(Math.hypot(o.x, o.z)).toBeGreaterThan(0.3);
  });
});

describe('carjackWitnessed', () => {
  it('needs a cop within 40 m or a citizen nearby', () => {
    expect(carjackWitnessed(39, 0)).toBe(true);
    expect(carjackWitnessed(41, 0)).toBe(false);
    expect(carjackWitnessed(Infinity, 2)).toBe(true);
    expect(carjackWitnessed(Infinity, 0)).toBe(false);
  });
});
