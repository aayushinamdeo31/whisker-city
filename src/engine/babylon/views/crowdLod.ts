/** Crowd level-of-detail rules for skinned NPCs on Babylon (pure, unit-tested). */

/** Characters within this distance (m) of the camera animate at full rate. */
export const CROWD_FULL_DIST = 35;
/** Characters further than this are not drawn at all. */
export const CROWD_CULL_DIST = 80;

/** Max simultaneously animating skinned characters per quality tier. */
export const CROWD_CAP = { high: 14, medium: 9, low: 5 } as const;

/** What the ranking needs of a crowd member. */
export interface CrowdMember {
  /** Squared distance to the camera (XZ). */
  d2: number;
  /** Output: true when the member may play its clip this frame. */
  full: boolean;
}

const _scratch: CrowdMember[] = [];

/**
 * Marks the `cap` nearest members within `fullDist` as `full` and the rest as frozen. Returns the number of full members.
 */
export function rankCrowd(members: readonly CrowdMember[], cap: number, fullDist = CROWD_FULL_DIST): number {
  const lim = fullDist * fullDist;
  _scratch.length = 0;
  for (const m of members) {
    m.full = false;
    if (m.d2 <= lim) _scratch.push(m);
  }
  _scratch.sort((a, b) => a.d2 - b.d2);
  const n = Math.min(cap, _scratch.length);
  for (let i = 0; i < n; i++) (_scratch[i] as CrowdMember).full = true;
  _scratch.length = 0;
  return n;
}
