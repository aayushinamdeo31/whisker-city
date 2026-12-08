/** World / tuning constants shared by every module. */
export const GRID = 20;
export const TILE = 20;
export const HALF = (GRID * TILE) / 2; // 200
/**
 * Tile indices (on both axes) that carry a road: an outer ring, avenues every third tile, and the
 * coastal boulevard along the last row/column. Line 12 is the avenue that separates the districts.
 */
export const ROAD_LINES: readonly number[] = [0, 3, 6, 9, 12, 15, GRID - 1];
/** Tile index of the avenue that splits the island into four districts. */
export const DISTRICT_SPLIT = 12;
/** Half-width of the drivable asphalt inside a road tile (matches the road textures). */
export const ROAD_HALF_W = 2.8;
/** Distance from a road centreline to the middle of the sidewalk. */
export const SIDEWALK_OFFSET = 4.9;

/** Whisker City is an island: a beach ring of this depth surrounds the grid on all four sides, then ocean. */
export const BEACH_DEPTH = 14;
export const ISLAND_HALF = HALF + BEACH_DEPTH; // sand edge / waterline
export const WORLD_MIN_X = -ISLAND_HALF + 1;
export const WORLD_MAX_X = ISLAND_HALF - 1;
export const WORLD_MIN_Z = -ISLAND_HALF + 1;
export const WORLD_MAX_Z = ISLAND_HALF - 1;

export const GRAVITY = 24;
export const CAT = {
  radius: 0.5,
  height: 1.7,
  walk: 6.4,
  sprint: 11.5,
  boxFactor: 0.25, // box stealth cuts speed by 75 %
  jumpV: 9.4,
  staminaMax: 100,
  staminaDrain: 28,
  staminaRegen: 18,
  healthMax: 100,
  swipeTime: 0.32,
  swipeCooldown: 0.45,
  swipeReach: 3.1,
} as const;

export const CAR = {
  maxSpeed: 25,
  accel: 21,
  brake: 34,
  reverseMax: 8,
  turnRate: 2.35,
  gripNormal: 7.5,
  gripDrift: 1.25,
  radius: 1.5,
} as const;

export const POLICE = {
  sightRange: 30,
  boxSightRange: 5,
  footPatrolSpeed: 2.6,
  footChaseSpeed: 8.2,
  cruiserPatrolSpeed: 9,
  cruiserChaseSpeed: 19,
  baseCruisers: 3,
  baseFoot: 4,
} as const;

export const MAX_STARS = 5;

/** Colours (hex) for the sunset palette. */
export const PALETTE = {
  coral: 0xff8f7a,
  mint: 0x7fe0c8,
  cream: 0xfff1d6,
  lavender: 0xb9a6ff,
  sky: 0xff9e7d,
  ground: 0x2b2d42,
  sun: 0xffb36b,
} as const;

/** Z range of the docks quay on the east waterfront (port yard replaces the sand there). */
export const QUAY_Z0 = 55;
/** See QUAY_Z0. */
export const QUAY_Z1 = 195;
