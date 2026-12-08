/** Pure camera math (no THREE / DOM) so the rules are unit-testable. Yaw convention: forward = (sin yaw, cos yaw); pitch > 0 = looking down. */

export const PITCH_MIN = (-10 * Math.PI) / 180;
export const PITCH_MAX = (55 * Math.PI) / 180;
/** Radians of rotation per (sensitivity-1) pixel of mouse / touch travel. */
export const LOOK_RAD_PER_PX = 0.0022;

const TAU = Math.PI * 2;
const wrap = (a: number): number => {
  const m = (((a + Math.PI) % TAU) + TAU) % TAU;
  return m - Math.PI;
};

export const clampPitch = (p: number): number => (p < PITCH_MIN ? PITCH_MIN : p > PITCH_MAX ? PITCH_MAX : p);

/** Mouse right (dx > 0) turns the view right (yaw decreases); mouse down (dy > 0) looks down unless inverted. */
export function applyLook(yaw: number, pitch: number, dx: number, dy: number, sens = 1, invertY = false): { yaw: number; pitch: number } {
  const k = LOOK_RAD_PER_PX * sens;
  return { yaw: wrap(yaw - dx * k), pitch: clampPitch(pitch + (invertY ? -dy : dy) * k) };
}

/** Shortest signed arc from `from` to `to`, in (-PI, PI]. */
export const shortestArc = (from: number, to: number): number => wrap(to - from);

/**
 * One frame-rate independent easing step of `yaw` toward `goal` along the shortest arc,
 * with exponential approach `rate` (1/s) and an angular speed cap `maxRate` (rad/s).
 */
export function followYawStep(yaw: number, goal: number, rate: number, dt: number, maxRate: number): number {
  const diff = shortestArc(yaw, goal);
  let step = diff * (1 - Math.exp(-rate * dt));
  const cap = maxRate * dt;
  if (step > cap) step = cap;
  else if (step < -cap) step = -cap;
  return wrap(yaw + step);
}

/** Camera offset from the pivot for an orbit of radius `dist` (forward vector fx,fz is the view direction on XZ). */
export function orbitOffset(yaw: number, pitch: number, dist: number): { x: number; y: number; z: number } {
  const h = Math.cos(pitch) * dist;
  return { x: -Math.sin(yaw) * h, y: Math.sin(pitch) * dist, z: -Math.cos(yaw) * h };
}

/** Distance the camera may sit from the pivot: stop `margin` before a hit, never closer than `minDist`, never further than `desired`. */
export function pullInDistance(desired: number, hitDist: number | null, margin: number, minDist: number): number {
  if (hitDist === null) return desired;
  return Math.min(desired, Math.max(minDist, hitDist - margin));
}

/** Pull in fast, recover slowly (both frame-rate independent). */
export function smoothDistance(current: number, target: number, dt: number, inRate = 18, outRate = 2.5): number {
  const rate = target < current ? inRate : outRate;
  return current + (target - current) * (1 - Math.exp(-rate * dt));
}

/** Slab test: distance along the (unit) ray at which it enters the box, 0 if it starts inside, null if it misses within maxT. */
export function rayBoxEntry(
  o: readonly [number, number, number],
  d: readonly [number, number, number],
  min: readonly [number, number, number],
  max: readonly [number, number, number],
  maxT: number,
): number | null {
  let t0 = 0;
  let t1 = maxT;
  for (let i = 0; i < 3; i++) {
    const oi = o[i] as number;
    const di = d[i] as number;
    const lo = min[i] as number;
    const hi = max[i] as number;
    if (Math.abs(di) < 1e-9) {
      if (oi < lo || oi > hi) return null;
    } else {
      let a = (lo - oi) / di;
      let b = (hi - oi) / di;
      if (a > b) [a, b] = [b, a];
      if (a > t0) t0 = a;
      if (b < t1) t1 = b;
      if (t0 > t1) return null;
    }
  }
  return t0;
}
