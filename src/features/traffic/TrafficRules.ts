/** Pure traffic rules (no THREE): lane geometry, following gaps, carjack target choice. */

/** Lateral offset of the right-hand lane from the road centreline (same as police cruisers). */
export const LANE_OFFSET = 1.5;

/** Right-hand lane point beside `node` for travel from `prev` to `node` (formula shared with PoliceAI). */
export function laneTarget(nodeX: number, nodeZ: number, prevX: number, prevZ: number, out: { x: number; z: number }, lat = LANE_OFFSET): { x: number; z: number } {
  const dx = nodeX - prevX;
  const dz = nodeZ - prevZ;
  const len = Math.hypot(dx, dz) || 1;
  out.x = nodeX + (-dz / len) * lat;
  out.z = nodeZ + (dx / len) * lat;
  return out;
}

/**
 * Distance to an obstacle straight ahead (centre to centre, along the heading), or Infinity if it
 * is behind, beyond `maxRange`, or further than `halfWidth` to the side.
 */
export function gapAhead(x: number, z: number, heading: number, ox: number, oz: number, maxRange: number, halfWidth: number): number {
  const fx = Math.sin(heading);
  const fz = Math.cos(heading);
  const dx = ox - x;
  const dz = oz - z;
  const along = dx * fx + dz * fz;
  if (along <= 0 || along > maxRange) return Infinity;
  const side = Math.abs(dx * fz - dz * fx);
  return side <= halfWidth ? along : Infinity;
}

/** Fraction of cruise speed allowed for a gap: 0 below `stop`, 1 beyond `free`, linear between. */
export function speedFactorForGap(gap: number, stop: number, free: number): number {
  if (gap <= stop) return 0;
  if (gap >= free) return 1;
  return (gap - stop) / (free - stop);
}

/** Anything with a horizontal position. */
export interface HasXZ {
  readonly x: number;
  readonly z: number;
}

/** Nearest candidate within `reach` of (x, z), or null. */
export function pickCarjackTarget<T>(items: readonly T[], x: number, z: number, reach: number, posOf: (t: T) => HasXZ): T | null {
  let best: T | null = null;
  let bd = reach * reach;
  for (const it of items) {
    const p = posOf(it);
    const d2 = (p.x - x) ** 2 + (p.z - z) ** 2;
    if (d2 <= bd) {
      bd = d2;
      best = it;
    }
  }
  return best;
}

/** Half extents of an ambient traffic car's footprint (metres): width and length. */
export const CAR_HALF = { w: 0.95, l: 1.95 } as const;

/**
 * Push vector that moves a circle (x, z, radius) out of a car's oriented footprint, written to `out`.
 * Returns false (out untouched) when they do not overlap. The car faces `heading` (forward = (sin, cos)).
 * Used to keep the cat out of traffic cars and to detect a player car touching one (pass a larger radius).
 */
export function pushOutOfCar(
  x: number, z: number, radius: number,
  carX: number, carZ: number, heading: number, halfW: number, halfL: number,
  out: { x: number; z: number },
): boolean {
  const fx = Math.sin(heading);
  const fz = Math.cos(heading);
  const dx = x - carX;
  const dz = z - carZ;
  const along = dx * fx + dz * fz;
  const side = dx * fz - dz * fx; // unit side vector s = (fz, -fx)
  const ca = Math.max(-halfL, Math.min(halfL, along));
  const cs = Math.max(-halfW, Math.min(halfW, side));
  let na = along - ca;
  let ns = side - cs;
  let d = Math.hypot(na, ns);
  let push: number;
  if (d < 1e-6) {
    // centre inside the box: leave through the nearest face
    const ea = halfL - Math.abs(along);
    const es = halfW - Math.abs(side);
    if (ea < es) {
      na = Math.sign(along) || 1;
      ns = 0;
      push = ea + radius;
    } else {
      na = 0;
      ns = Math.sign(side) || 1;
      push = es + radius;
    }
    d = 1;
  } else if (d < radius) {
    push = radius - d;
  } else return false;
  na /= d;
  ns /= d;
  out.x = (na * fx + ns * fz) * push;
  out.z = (na * fz - ns * fx) * push;
  return true;
}

/** Cop range (m) within which a carjack counts as seen even before combat's line-of-sight check (SPEC F3). */
export const CARJACK_COP_RANGE = 40;
/** Citizen range (m) for carjack witnesses. */
export const CARJACK_CITIZEN_RANGE = 25;

/**
 * Whether a carjack is already known to be witnessed: a cop within range or a living citizen within range.
 * (Unwitnessed carjacks still emit `crime`; combat's WantedBridge may yet add a star if a cop has line of sight.
 * With nobody around there is no star by design, SPEC F3.)
 */
export function carjackWitnessed(nearestCopDist: number, citizensNear: number): boolean {
  return nearestCopDist < CARJACK_COP_RANGE || citizensNear > 0;
}
