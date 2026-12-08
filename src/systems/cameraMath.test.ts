import { describe, expect, it } from 'vitest';
import { PITCH_MAX, PITCH_MIN, applyLook, clampPitch, followYawStep, orbitOffset, pullInDistance, rayBoxEntry, shortestArc, smoothDistance } from './cameraMath';

describe('cameraMath', () => {
  it('clamps pitch to -10..+55 degrees', () => {
    expect(clampPitch(-1)).toBe(PITCH_MIN);
    expect(clampPitch(2)).toBe(PITCH_MAX);
    expect(clampPitch(0.2)).toBe(0.2);
    expect((PITCH_MAX * 180) / Math.PI).toBeCloseTo(55);
    expect((PITCH_MIN * 180) / Math.PI).toBeCloseTo(-10);
  });

  it('look delta: right turns right, down looks down, sensitivity scales, invert flips pitch', () => {
    const a = applyLook(0, 0.2, 100, 50);
    expect(a.yaw).toBeLessThan(0);
    expect(a.pitch).toBeGreaterThan(0.2);
    const b = applyLook(0, 0.2, 100, 50, 2);
    expect(b.yaw).toBeCloseTo(a.yaw * 2);
    expect(b.pitch - 0.2).toBeCloseTo((a.pitch - 0.2) * 2);
    const c = applyLook(0, 0.2, 100, 50, 1, true);
    expect(c.pitch).toBeLessThan(0.2);
    expect(c.yaw).toBeCloseTo(a.yaw);
    expect(applyLook(0, 0.5, 0, 1e6).pitch).toBe(PITCH_MAX);
  });

  it('auto-follow eases along the shortest arc', () => {
    expect(shortestArc(3, -3)).toBeGreaterThan(0); // 3 -> -3 wraps forward through PI
    const y = followYawStep(3, -3, 3, 0.1, 10);
    expect(y).toBeGreaterThan(3); // moved up towards PI, not down through 0
    expect(followYawStep(0, 1, 3, 0.1, 10)).toBeGreaterThan(0);
    expect(followYawStep(0, -1, 3, 0.1, 10)).toBeLessThan(0);
  });

  it('auto-follow is frame-rate independent and rate capped', () => {
    let a = 0;
    for (let i = 0; i < 10; i++) a = followYawStep(a, 1, 3, 0.1, 100);
    let b = 0;
    for (let i = 0; i < 100; i++) b = followYawStep(b, 1, 3, 0.01, 100);
    expect(a).toBeCloseTo(b, 3);
    expect(followYawStep(0, 3, 50, 0.1, 1)).toBeCloseTo(0.1);
  });

  it('orbit offset sits behind and above the pivot', () => {
    const o = orbitOffset(0, 0.2, 4.28); // yaw 0 => forward +z, camera at -z
    expect(o.z).toBeLessThan(-4);
    expect(o.y).toBeCloseTo(Math.sin(0.2) * 4.28);
    const o2 = orbitOffset(Math.PI / 2, 0, 5); // forward +x => camera at -x
    expect(o2.x).toBeCloseTo(-5);
  });

  it('collision pull-in distance', () => {
    expect(pullInDistance(4.2, null, 0.3, 1.2)).toBe(4.2);
    expect(pullInDistance(4.2, 10, 0.3, 1.2)).toBe(4.2);
    expect(pullInDistance(4.2, 3, 0.3, 1.2)).toBeCloseTo(2.7);
    expect(pullInDistance(4.2, 0.5, 0.3, 1.2)).toBe(1.2);
  });

  it('distance recovers slower than it pulls in', () => {
    const inn = smoothDistance(4, 1.2, 0.05);
    const out = smoothDistance(1.2, 4, 0.05);
    expect(4 - inn).toBeGreaterThan(out - 1.2);
  });

  it('ray vs box entry', () => {
    const min = [-1, 0, 2] as const;
    const max = [1, 5, 4] as const;
    expect(rayBoxEntry([0, 1, 0], [0, 0, 1], min, max, 10)).toBeCloseTo(2);
    expect(rayBoxEntry([0, 1, 0], [0, 0, 1], min, max, 1)).toBeNull();
    expect(rayBoxEntry([5, 1, 0], [0, 0, 1], min, max, 10)).toBeNull();
    expect(rayBoxEntry([0, 1, 3], [0, 0, 1], min, max, 10)).toBe(0);
    expect(rayBoxEntry([0, 8, 0], [0, 0, 1], min, max, 10)).toBeNull();
  });
});
