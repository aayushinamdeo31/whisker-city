import { describe, expect, it } from 'vitest';
import { FADE_RADIUS, LOOK_HEIGHT, MIN_OPACITY, fadeForDistance, pointSegmentDistance, shoulderTarget } from './LumoRules';

describe('shoulderTarget', () => {
  it('never lands within the fade radius of the camera-to-cat line, for any camera yaw', () => {
    const out = { x: 0, y: 0, z: 0 };
    for (let k = 0; k < 24; k++) {
      const yaw = (k / 24) * Math.PI * 2;
      // cat at origin, camera 6 m behind and 3.2 m up along -forward(yaw)
      const cx = -Math.sin(yaw) * 6;
      const cz = -Math.cos(yaw) * 6;
      shoulderTarget(0, 0, yaw, 1.0, 0.2, 2.35, out);
      const d = pointSegmentDistance(out.x, out.y, out.z, cx, 3.2, cz, 0, LOOK_HEIGHT, 0);
      expect(d).toBeGreaterThan(FADE_RADIUS);
    }
  });
});

describe('pointSegmentDistance', () => {
  it('measures to the nearest point on the segment', () => {
    expect(pointSegmentDistance(0, 1, 0, -1, 0, 0, 1, 0, 0)).toBeCloseTo(1);
    expect(pointSegmentDistance(3, 0, 0, -1, 0, 0, 1, 0, 0)).toBeCloseTo(2); // clamps to the end
    expect(pointSegmentDistance(1, 1, 1, 0, 0, 0, 0, 0, 0)).toBeCloseTo(Math.sqrt(3)); // degenerate segment
  });
});

describe('fadeForDistance', () => {
  it('is opaque outside, translucent on the line, monotonic between', () => {
    expect(fadeForDistance(FADE_RADIUS + 0.1)).toBe(1);
    expect(fadeForDistance(0)).toBeCloseTo(MIN_OPACITY);
    expect(fadeForDistance(0.3)).toBeGreaterThan(fadeForDistance(0.1));
  });
});
