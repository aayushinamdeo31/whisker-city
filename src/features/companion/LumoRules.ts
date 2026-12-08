/** Pure placement rules for Lumo (no THREE): keep the lantern off the camera-to-cat sight line. */

/** Metres from the camera-to-cat line inside which Lumo starts to fade. */
export const FADE_RADIUS = 0.6;
/** Opacity floor when Lumo sits right on the line. */
export const MIN_OPACITY = 0.12;
/** Where the line ends: this far above Tim Tim's feet (about the head). */
export const LOOK_HEIGHT = 0.8;

/** Horizontal vector (x, z) to the right of a camera looking along `yaw` (forward = (sin, cos)). */
export function cameraRight(yaw: number, out: { x: number; z: number }): { x: number; z: number } {
  out.x = -Math.cos(yaw);
  out.z = Math.sin(yaw);
  return out;
}

/**
 * Lumo's resting spot: above the cat's shoulder on the camera's right-hand side, a little ahead of the cat as seen
 * from the camera. Because the offset is expressed in camera axes it can never drift onto the camera-to-cat line,
 * whichever way Tim Tim faces.
 */
export function shoulderTarget(
  baseX: number,
  baseZ: number,
  camYaw: number,
  side: number,
  ahead: number,
  height: number,
  out: { x: number; y: number; z: number },
): { x: number; y: number; z: number } {
  const fx = Math.sin(camYaw);
  const fz = Math.cos(camYaw);
  out.x = baseX - Math.cos(camYaw) * side + fx * ahead;
  out.z = baseZ + Math.sin(camYaw) * side + fz * ahead;
  out.y = height;
  return out;
}

/** Shortest distance from point P to segment AB (3D). */
export function pointSegmentDistance(
  px: number, py: number, pz: number,
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
): number {
  const abx = bx - ax;
  const aby = by - ay;
  const abz = bz - az;
  const len2 = abx * abx + aby * aby + abz * abz;
  let t = len2 > 1e-9 ? ((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  const dx = px - (ax + abx * t);
  const dy = py - (ay + aby * t);
  const dz = pz - (az + abz * t);
  return Math.hypot(dx, dy, dz);
}

/** Opacity for a given distance from the sight line: 1 beyond FADE_RADIUS, falling to MIN_OPACITY at the line. */
export function fadeForDistance(d: number): number {
  if (d >= FADE_RADIUS) return 1;
  return MIN_OPACITY + (1 - MIN_OPACITY) * Math.max(0, d / FADE_RADIUS);
}
