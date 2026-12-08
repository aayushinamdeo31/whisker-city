import { BEACH_DEPTH, DISTRICT_SPLIT, GRID, HALF, ISLAND_HALF, QUAY_Z0, QUAY_Z1, ROAD_HALF_W, ROAD_LINES, SIDEWALK_OFFSET, TILE } from '../../core/constants';
import type { Vec3 } from '../../core/math';
import { assetByIdAll as assetById, type AssetDef } from '../../data/assets';
import type { ColliderKind } from '../../systems/CollisionSystem';
import { PAINTS, TINTS } from './palettes';
import { seeded } from './rng';
import type { CityLayout, ClimbRoute, LayoutDistrict, LayoutLight, LayoutRoadTile, LayoutTier, Placement, QuayFitting } from './types';

/** Tile centre (world units). */
export const tileX = (c: number): number => (c + 0.5) * TILE - HALF;
/** Tile centre (world units). */
export const tileZ = (r: number): number => (r + 0.5) * TILE - HALF;
/** True when the tile carries asphalt (outer ring, avenues every third tile, boulevard). */
export const isRoad = (c: number, r: number): boolean => c >= 0 && r >= 0 && c < GRID && r < GRID && (ROAD_LINES.includes(c) || ROAD_LINES.includes(r));
const tileOf = (v: number): number => Math.floor((v + HALF) / TILE);

/** District of a tile (same rules as CityBuilder.districtOf, engine-free). */
export function districtOfTile(c: number, r: number): LayoutDistrict {
  if (c < 0 || r < 0 || c >= GRID || r >= GRID) return 'beach';
  if (c < DISTRICT_SPLIT && r < DISTRICT_SPLIT) return 'downtown';
  if (c > DISTRICT_SPLIT && r < DISTRICT_SPLIT) return 'warrens';
  if (c < DISTRICT_SPLIT && r > DISTRICT_SPLIT) return 'heights';
  if (c > DISTRICT_SPLIT && r > DISTRICT_SPLIT) return 'docks';
  return c === DISTRICT_SPLIT ? (r < DISTRICT_SPLIT ? 'downtown' : 'heights') : c < DISTRICT_SPLIT ? 'downtown' : 'warrens';
}

/** District containing a world position. */
export function districtAtXZ(x: number, z: number): LayoutDistrict {
  if (Math.max(Math.abs(x), Math.abs(z)) > HALF) return 'beach';
  return districtOfTile(tileOf(x), tileOf(z));
}

/** Rotated world-space AABB of an asset's manifest box at a placement (exact for 90-degree yaws). */
export function footprintOf(def: AssetDef, x: number, z: number, yaw: number, scale: number): { min: Vec3; max: Vec3 } | null {
  const b = def.box;
  if (!b) return null;
  const c = Math.cos(yaw + def.yawOffset);
  const s = Math.sin(yaw + def.yawOffset);
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const lx of [b[0], b[3]]) for (const lz of [b[2], b[5]]) {
    const rx = (lx * c + lz * s) * scale;
    const rz = (-lx * s + lz * c) * scale;
    x0 = Math.min(x0, rx); x1 = Math.max(x1, rx); z0 = Math.min(z0, rz); z1 = Math.max(z1, rz);
  }
  return { min: { x: x + x0, y: 0, z: z + z0 }, max: { x: x + x1, y: b[4] * scale, z: z + z1 } };
}

interface AddOpts { tint?: number; y?: number; kind?: ColliderKind | null; hanging?: boolean }

const SW = SIDEWALK_OFFSET;
const DOWNTOWN = ['a', 'b', 'c', 'd', 'f', 'g', 'h', 'i', 'l', 'e', 'm'].map((s) => `city.building.downtown_${s}`);
const SKY = ['a', 'c', 'e'].map((s) => `city.building.skyscraper_${s}`);
const KK = 'abcdefgh'.split('').map((s) => `city.building.neon_${s}`);
const KK_PROPS = ['prop.kk_box_a', 'prop.kk_box_b', 'prop.kk_trash_a', 'prop.kk_trash_b', 'prop.kk_dumpster'];
const SUBURB = 'abcdefghijklmn'.split('').map((s) => `city.building.suburb_${s}`);
const IND = ['a', 'b', 'c', 'e', 'g', 'h', 'i', 'j'].map((s) => `city.building.industrial_${s}`);
/** Container models with the yaw that lays the long side along world X. */
const CONTAINER_MODELS: [string, number][] = [
  ['dock.shipping_container_a', Math.PI / 2], ['dock.shipping_container_b', Math.PI / 2], ['dock.shipping_container_c', Math.PI / 2],
  ['dock.container_q', 0], ['dock.container_red', 0], ['dock.cargo_container_a', Math.PI / 2], ['dock.cargo_container_b', Math.PI / 2],
];
/** Container paints (multiplied onto the model colour). */
const CONTAINER_TINTS = [0xffffff, 0xff9a80, 0x7fb0ff, 0xffd070, 0x86c99a, 0xd0d4dc, 0xe05a50, 0xb090e0];
const PARK_TREES = ['nature.tree_oak', 'nature.tree_fat', 'nature.tree_default', 'nature.tree_tall', 'nature.tree_simple'];
const SCATTER = ['nature.plant_bush', 'nature.plant_bush_small', 'nature.flower_red_a', 'nature.flower_yellow_a', 'nature.flower_purple_a'];
const PALMS = ['nature.tree_palm_tall', 'nature.tree_palm_bend', 'nature.pirate_palm_bend', 'nature.tree_palm_short'];
const SHORE = ['nature.rock_large_a', 'nature.rock_small_a', 'nature.stone_large_a', 'nature.flower_red_a', 'nature.flower_yellow_a', 'nature.plant_bush_small'];
const BOATS = ['boat.row_small', 'boat.speed_a', 'boat.fishing_small', 'boat.sail_a', 'boat.row_large', 'boat.speed_c'];
/** Raised pavement height (same as groundPlan.KERB; duplicated to avoid a circular import). */
const SLAB_Y = 0.15;
/** Lamp models: which local axis the arm extends along (negative direction) and where the bulb hangs. */
const LAMPS: Record<string, { axis: 'x' | 'z'; reach: number; h: number; color: number }> = {
  'prop.kk_streetlight': { axis: 'x', reach: 1.2, h: 5.3, color: 0xffdcae },
  'prop.light_curved': { axis: 'z', reach: 1.4, h: 5.3, color: 0xffe6c0 },
  'prop.light_square': { axis: 'z', reach: 1.75, h: 5.3, color: 0xfff0d8 },
  'prop.retro_light_single': { axis: 'z', reach: 1.1, h: 5.2, color: 0xffd9a0 },
};
const LAMP_BY_DISTRICT: Record<LayoutDistrict, string> = {
  downtown: 'prop.light_curved',
  warrens: 'prop.kk_streetlight',
  heights: 'prop.retro_light_single',
  docks: 'prop.light_square',
  beach: 'prop.light_curved',
};
const NEON_SIGNS = ['prop.neon_bar', 'prop.neon_open', 'prop.neon_fish'];
const NEON_COLORS = [0xff3fa4, 0x3de8ff, 0xb06bff, 0xffb02e];
const CAR_IDS = ['veh.kk_sedan', 'veh.sedan', 'veh.taxi', 'veh.hatchback_sports', 'veh.van', 'veh.suv'];
const DENSITY: Record<LayoutTier, number> = { low: 0.4, medium: 0.7, high: 1 };

/**
 * Deterministic, engine-free city layout built only from manifest assets: lots, props, nature, boats,
 * colliders (from AssetDef.box), fish spots, climb routes, plus road/landmark/spawn data copied from the
 * world definition. Same (seed, tier) always yields the same layout.
 */
export function buildCityLayout(seed: number, tier: LayoutTier): CityLayout {
  const rng = seeded(seed);
  const dens = DENSITY[tier];
  const placements: Placement[] = [];
  const fishSpots: Vec3[] = [];
  const climbRoutes: ClimbRoute[] = [];
  const pick = <T>(a: readonly T[]): T => a[Math.floor(rng() * a.length)] as T;
  const fwd = (yaw: number): [number, number] => [Math.sin(yaw), Math.cos(yaw)];
  const cell = (c: number, r: number) => ({ cx: tileX(c), cz: tileZ(r) });

  /** Add a placement; colliders default by asset collider type (building/furniture/palm). */
  const add = (id: string, x: number, z: number, yaw = 0, scale = 1, o: AddOpts = {}): Placement | null => {
    const def = assetById(id);
    if (!def) return null;
    if (Math.max(Math.abs(x), Math.abs(z)) < HALF) {
      // never let a footprint reach asphalt (lots end at the road-tile edge)
      const fp0 = footprintOf(def, x, z, yaw, scale);
      if (fp0 && [[fp0.min.x, fp0.min.z], [fp0.max.x, fp0.max.z], [fp0.min.x, fp0.max.z], [fp0.max.x, fp0.min.z]].some(([qx, qz]) => isRoad(tileOf(qx as number), tileOf(qz as number)))) return null;
    }
    const p: Placement = { assetId: id, pos: { x, y: o.y ?? 0, z }, yaw, scale, district: districtAtXZ(x, z) };
    if (o.tint !== undefined) p.tint = o.tint;
    if (o.hanging) p.hanging = true;
    const kind = o.kind === undefined ? (def.id.startsWith('city.building') ? 'building' : def.id.startsWith('nature.tree') || def.id.includes('palm') ? 'palm' : 'furniture') : o.kind;
    const fp = kind && def.collider !== 'none' ? footprintOf(def, x, z, yaw, scale) : null;
    if (kind && fp) {
      let { min, max } = fp;
      if (def.collider === 'cylinder') {
        const r = Math.max(0.25, Math.min(max.x - min.x, max.z - min.z) * 0.09);
        min = { x: x - r, y: 0, z: z - r };
        max = { x: x + r, y: fp.max.y, z: z + r };
      }
      const y0 = o.y ?? 0;
      p.collider = { kind, min: { ...min, y: y0 }, max: { ...max, y: y0 + fp.max.y } };
    }
    placements.push(p);
    return p;
  };
  const half = (id: string, yaw: number, scale = 1): { hx: number; hz: number; h: number } => {
    const def = assetById(id);
    const fp = def ? footprintOf(def, 0, 0, yaw, scale) : null;
    return fp ? { hx: Math.max(-fp.min.x, fp.max.x), hz: Math.max(-fp.min.z, fp.max.z), h: fp.max.y } : { hx: 1, hz: 1, h: 1 };
  };
  /** Pick the first id of a shuffled list whose footprint fits within `limit` (half extent) of the lot centre. */
  const fitting = (ids: readonly string[], yaw: number, limit: number, scale = 1): string => {
    for (let i = 0; i < 8; i++) {
      const id = pick(ids);
      const f = half(id, yaw, scale);
      if (f.hx <= limit && f.hz <= limit) return id;
    }
    return ids.reduce((best, id) => { const f = half(id, yaw, scale); const g = half(best, yaw, scale); return f.hx + f.hz < g.hx + g.hz ? id : best; }, ids[0] as string);
  };
  const lotYaw = (c: number, r: number): number => {
    const f: number[] = [];
    if (isRoad(c, r + 1)) f.push(0);
    if (isRoad(c, r - 1)) f.push(Math.PI);
    if (isRoad(c + 1, r)) f.push(Math.PI / 2);
    if (isRoad(c - 1, r)) f.push(-Math.PI / 2);
    return f.length ? pick(f) : 0;
  };
  const inLot = (px: number, pz: number, cx: number, cz: number, m = 9.3): boolean => Math.abs(px - cx) <= m && Math.abs(pz - cz) <= m;
  /** Free of every earlier collider (any kind) with margin. */
  const clear = (x: number, z: number, r: number): boolean => !placements.some((p) => p.collider && x > p.collider.min.x - r && x < p.collider.max.x + r && z > p.collider.min.z - r && z < p.collider.max.z + r);
  const n = (k: number): number => Math.max(0, Math.round(k * dens));
  // street dressing uses its own stream so the lot layout above stays independent of it
  const rd = seeded((seed ^ 0x5eed5eed) >>> 0);
  const pick2 = <T>(a: readonly T[]): T => a[Math.floor(rd() * a.length)] as T;
  const lights: LayoutLight[] = [];

  // ---------------------------------------------------------------- lots
  for (let r = 0; r < GRID; r++) {
    for (let c = 0; c < GRID; c++) {
      if (isRoad(c, r)) continue;
      const { cx, cz } = cell(c, r);
      const d = districtOfTile(c, r);
      const reserved = (c === 5 && r === 7) || (c === 7 && r === 5);
      const yaw = lotYaw(c, r);
      const [fx, fz] = fwd(yaw);
      const [sx, sz] = [fz, -fx];
      const roll = rng();
      if (reserved) { // storefront plazas: greenery only
        for (const [ox, oz] of [[-6, 6], [6.5, 5], [-5.5, -6], [6, -6.5]] as const) add(pick(PALMS), cx + ox, cz + oz, rng() * 6.28, 0.8 + rng() * 0.2);
        continue;
      }
      if (d === 'downtown') {
        if (roll < 0.09) { // plaza
          for (const [ox, oz] of [[-6, 6], [6.5, 5], [-5.5, -6], [6, -6.5]] as const) add(pick(PALMS), cx + ox, cz + oz, rng() * 6.28, 0.8 + rng() * 0.2);
          add('prop.kk_bench', cx, cz + 5, Math.PI, 1);
          add('prop.kk_bench', cx, cz - 5, 0, 1);
          for (let i = 0; i < n(8); i++) { const x = cx + (rng() - 0.5) * 14; const z = cz + (rng() - 0.5) * 14; if (clear(x, z, 1)) add(pick(SCATTER), x, z, rng() * 6.28, 0.8 + rng() * 0.5, { kind: null }); }
          add(rng() < 0.5 ? 'city.detail.parasol_a' : 'city.detail.parasol_b', cx + 2.5, cz + 1, 0, 0.55, { kind: null });
          fishSpots.push({ x: cx + 1, y: 0, z: cz - 1 });
          continue;
        }
        const sky = roll < 0.2;
        const id = fitting(sky ? SKY : DOWNTOWN, yaw, 8.9);
        add(id, cx, cz, yaw, 1, { tint: pick(TINTS.downtown) });
        const f = half(id, yaw);
        const depth = Math.abs(fx) * f.hx + Math.abs(fz) * f.hz;
        const width = Math.abs(fx) * f.hz + Math.abs(fz) * f.hx;
        if (9.4 - depth > 1.5) {
          for (const side of [-1, 1]) {
            const px = cx + fx * (depth + 1.0) + sx * side * width * 0.55;
            const pz = cz + fz * (depth + 1.0) + sz * side * width * 0.55;
            if (!inLot(px, pz, cx, cz) || !clear(px, pz, 0.8)) continue;
            if (rng() < 0.5) add('prop.suburb_planter', px, pz, yaw, 0.55, { kind: 'furniture' });
            else add(rng() < 0.5 ? 'city.detail.parasol_a' : 'city.detail.parasol_b', px, pz, rng() * 6.28, 0.5, { kind: null });
          }
        }
      } else if (d === 'warrens') {
        const scale = 1.3;
        const id = fitting(KK, yaw, 9.1, scale);
        const ox = (rng() - 0.5) * 1.5;
        const oz = (rng() - 0.5) * 1.5;
        add(id, cx + ox, cz + oz, yaw, scale, { tint: pick(TINTS.warrens) });
        const f = half(id, yaw, scale);
        const wDepth = Math.abs(fx) * f.hx + Math.abs(fz) * f.hz;
        const wWidth = Math.abs(fx) * f.hz + Math.abs(fz) * f.hx;
        for (let i = 0, k = rd() < 0.8 ? 1 + (rd() < 0.5 ? 1 : 0) : 0; i < k; i++) {
          const lat = (rd() - 0.5) * wWidth * 0.9;
          const sx0 = cx + ox + fx * (wDepth + 0.08) + sx * lat;
          const sz0 = cz + oz + fz * (wDepth + 0.08) + sz * lat;
          const sid = pick2(NEON_SIGNS);
          const sign = add(sid, sx0, sz0, yaw, 1.7, { y: 2.4 + rd() * 2.2, kind: null, hanging: true });
          if (sign) lights.push({ kind: 'neon', x: sx0 + fx * 0.6, y: sign.pos.y + 0.8, z: sz0 + fz * 0.6, color: pick2(NEON_COLORS), radius: 7 });
        }
        for (let i = 0, k = n(5) + 1; i < k; i++) {
          const px = cx + (rng() - 0.5) * 18;
          const pz = cz + (rng() - 0.5) * 18;
          if (!inLot(px, pz, cx, cz) || Math.abs(px - cx - ox) < f.hx + 1 && Math.abs(pz - cz - oz) < f.hz + 1 || !clear(px, pz, 1.2)) continue;
          add(pick(KK_PROPS), px, pz, rng() * 6.28, 1);
        }
        if (rng() < 0.35) { const px = cx + sx * 8, pz = cz + sz * 8; if (clear(px, pz, 3)) add('prop.kk_watertower', px, pz, rng() * 6.28, 0.5); }
      } else if (d === 'heights') {
        if (roll < 0.16) { // park
          add('nature.statue_obelisk', cx, cz, 0, 0.7);
          for (let i = 0; i < n(7); i++) { const x = cx + (rng() - 0.5) * 16; const z = cz + (rng() - 0.5) * 16; if (Math.hypot(x - cx, z - cz) > 4 && clear(x, z, 1.8)) add(pick(PARK_TREES), x, z, rng() * 6.28, 0.75 + rng() * 0.35); }
          for (let i = 0; i < n(18); i++) { const x = cx + (rng() - 0.5) * 17; const z = cz + (rng() - 0.5) * 17; if (Math.hypot(x - cx, z - cz) > 2.6 && clear(x, z, 0.9)) add(pick(SCATTER), x, z, rng() * 6.28, 0.7 + rng() * 0.6, { kind: null }); }
          add('prop.kk_bench', cx, cz + 5.5, Math.PI);
          add('prop.kk_bench', cx + 5.5, cz, -Math.PI / 2);
          add('nature.log_large', cx - 6.5, cz + 6.5, 0.6, 0.8);
          fishSpots.push({ x: cx + 1.4, y: 0, z: cz });
          continue;
        }
        const id = fitting(SUBURB, yaw, 7.2);
        const f = half(id, yaw);
        const depth = Math.abs(fx) * f.hx + Math.abs(fz) * f.hz;
        const hx0 = cx - fx * (9.0 - depth);
        const hz0 = cz - fz * (9.0 - depth);
        add(id, hx0, hz0, yaw, 1, { tint: pick(TINTS.heights) });
        const width = Math.abs(fx) * f.hz + Math.abs(fz) * f.hx;
        const front = depth;
        for (let i = 0; i < 3; i++) add('prop.suburb_path_stones_short', hx0 + fx * (front + 0.9 + i * 1.4), hz0 + fz * (front + 0.9 + i * 1.4), yaw, 1, { kind: null });
        for (const s of [-1, 1]) add('prop.suburb_planter', hx0 + fx * (front + 0.9) + sx * s * 2.4, hz0 + fz * (front + 0.9) + sz * s * 2.4, yaw, 0.5, { kind: null });
        for (const s of [-1, 1]) for (let k = 0; k < 3; k++) {
          const lat = s * (2.4 + k * 1.75);
          if (Math.abs(lat) > width + 1) continue;
          const px = hx0 + fx * (front + 4.4) + sx * lat;
          const pz = hz0 + fz * (front + 4.4) + sz * lat;
          if (inLot(px, pz, cx, cz)) add('prop.suburb_fence_low', px, pz, yaw, 0.5, { kind: 'kiosk' });
        }
        for (let i = 0; i < n(3); i++) {
          const px = cx + fx * (2 + rng() * 5) + sx * (rng() - 0.5) * 16;
          const pz = cz + fz * (2 + rng() * 5) + sz * (rng() - 0.5) * 16;
          if (inLot(px, pz, cx, cz) && clear(px, pz, 2)) add(rng() < 0.5 ? 'nature.suburb_tree_large' : 'nature.suburb_tree_small', px, pz, rng() * 6.28, 0.8 + rng() * 0.3);
        }
        for (let i = 0; i < n(10); i++) {
          const px = cx + (rng() - 0.5) * 17;
          const pz = cz + (rng() - 0.5) * 17;
          if (clear(px, pz, 0.8)) add(pick(SCATTER), px, pz, rng() * 6.28, 0.7 + rng() * 0.5, { kind: null });
        }
        if (rng() < 0.5) fishSpots.push({ x: cx + fx * 5, y: 0, z: cz + fz * 5 });
        if (rd() < 0.55) { // car in the driveway beside the house
          const px = hx0 + fx * (front + 3.2) + sx * (width + 1.6);
          const pz = hz0 + fz * (front + 3.2) + sz * (width + 1.6);
          if (inLot(px, pz, cx, cz, 8.4) && clear(px, pz, 1.6)) add(pick2(CAR_IDS), px, pz, yaw + (rd() < 0.5 ? 0 : Math.PI), 1, { kind: 'furniture' });
        }
      } else if (d === 'docks') {
        if (roll < 0.35) { // warehouse with loading-bay clutter
          const id = fitting(IND, yaw, 8.9);
          add(id, cx, cz, yaw, 1, { tint: pick(TINTS.docks) });
          const f = half(id, yaw);
          const depth = Math.abs(fx) * f.hx + Math.abs(fz) * f.hz;
          const pool = ['dock.crate', 'dock.crate_bottles', 'dock.barrel', 'dock.barrel', 'dock.crate', 'prop.retro_pallet', 'prop.retro_pallet'];
          for (let i = 0; 9.4 - depth > 1.6 && i < n(4) + 1; i++) {
            const lat = (rng() - 0.5) * 9;
            const px = cx + fx * (depth + 1.2) + sx * lat;
            const pz = cz + fz * (depth + 1.2) + sz * lat;
            if (inLot(px, pz, cx, cz) && clear(px, pz, 0.9)) {
              const pid = pick(pool);
              const pp = add(pid, px, pz, rng() * 6.28, pid === 'prop.retro_pallet' ? 1 : 1);
              if (pp && pid === 'prop.retro_pallet' && rng() < 0.6) add('dock.crate', px, pz, rng() * 6.28, 0.9, { y: 0.18, kind: null });
            }
          }
          if (rng() < 0.3) { const px = cx + sx * 8.2, pz = cz + sz * 8.2; if (clear(px, pz, 3.2)) add('dock.water_tower', px, pz, 0, 0.7); }
          if (rng() < 0.4) { const px = cx - fx * 2 + sx * 8, pz = cz - fz * 2 + sz * 8; if (clear(px, pz, 3)) add('veh.truck_flat', px, pz, yaw + Math.PI / 2, 1, { kind: 'furniture' }); }
        } else { // container yard: rows of 1-3 high stacks in mixed colours and models
          for (let row = 0; row < 3; row++) {
            for (let col = 0; col < 2; col++) {
              if (rng() < 0.12) continue;
              const x = cx - 4 + col * 8;
              const z = cz - 6 + row * 6;
              const stack = 1 + Math.floor(rng() * 3);
              const model = pick(CONTAINER_MODELS);
              const tint = pick(CONTAINER_TINTS);
              let y = 0;
              let base: Placement | null = null;
              for (let s = 0; s < stack; s++) {
                const pl = add(model[0], x, z, model[1], 1, { y, tint, kind: s === 0 ? 'building' : null });
                if (s === 0) base = pl;
                y += half(model[0], model[1]).h;
              }
              if (base?.collider) base.collider.max.y = y + 0.01;
              if (stack === 1) {
                const px = x + (col === 0 ? -4.4 : 4.4);
                add('dock.crate', px, z, 0, 1.2);
                add('dock.crate', px, z + 0.1, 0, 1.2, { y: 1.0, kind: null });
                const top: Vec3 = { x, y, z };
                if (rng() < 0.5) { fishSpots.push(top); climbRoutes.push({ steps: [{ x: px, y: 1.0, z }], top }); }
              }
            }
          }
          for (let i = 0; i < n(4); i++) { const px = cx + (rng() - 0.5) * 16; const pz = cz + 8.2; if (clear(px, pz, 1.2)) add(pick(['dock.barrel', 'dock.barrel', 'dock.crate', 'dock.crate_bottles', 'prop.retro_pallet']), px, pz, rng() * 6.28, 1); }
        }
      }
    }
  }

  // ------------------------------------------------------------------------ street dressing (sidewalks, corners)
  /** Roadside placement: bypasses the lot-only road check, optional pole-sized collider. */
  const side = (id: string, x: number, z: number, yaw: number, scale: number, o: { y?: number; col?: 'pole' | 'box' | null } = {}): Placement | null => {
    const def = assetById(id);
    if (!def) return null;
    const p: Placement = { assetId: id, pos: { x, y: o.y ?? SLAB_Y, z }, yaw, scale, district: districtAtXZ(x, z) };
    const y0 = p.pos.y;
    if (o.col === 'pole') p.collider = { kind: 'furniture', min: { x: x - 0.3, y: y0, z: z - 0.3 }, max: { x: x + 0.3, y: y0 + (def.box?.[4] ?? 1) * scale, z: z + 0.3 } };
    else if (o.col === 'box' || o.col === undefined) {
      const fp = footprintOf(def, x, z, yaw, scale);
      if (fp && def.collider === 'cylinder') {
        const rad = Math.max(0.25, Math.min(fp.max.x - fp.min.x, fp.max.z - fp.min.z) * 0.09);
        p.collider = { kind: def.id.includes('palm') || def.id.includes('tree') ? 'palm' : 'furniture', min: { x: x - rad, y: y0, z: z - rad }, max: { x: x + rad, y: y0 + fp.max.y, z: z + rad } };
      } else if (fp && def.collider !== 'none') p.collider = { kind: 'furniture', min: { ...fp.min, y: y0 }, max: { ...fp.max, y: y0 + fp.max.y } };
    }
    placements.push(p);
    return p;
  };
  const yawTo = (dx: number, dz: number): number => Math.atan2(dx, dz);
  /** Lamp with its arm pointing along (ux, uz); registers the bulb as a light. */
  const lamp = (id: string, x: number, z: number, ux: number, uz: number): void => {
    const L = LAMPS[id];
    if (!L) return;
    const yaw = L.axis === 'x' ? Math.atan2(uz, -ux) : Math.atan2(-ux, -uz);
    if (!side(id, x, z, yaw, 1, { col: 'pole' })) return;
    lights.push({ kind: 'lamp', x: x + ux * L.reach, y: SLAB_Y + L.h, z: z + uz * L.reach, color: L.color, radius: 9 });
  };
  const roadAt = (c: number, r: number): [boolean, boolean, boolean, boolean] => [isRoad(c, r - 1), isRoad(c + 1, r), isRoad(c, r + 1), isRoad(c - 1, r)];
  const slabKinds = ['downtown', 'warrens', 'heights', 'docks'] as const;
  for (let r = 0; r < GRID; r++) {
    for (let c = 0; c < GRID; c++) {
      if (!isRoad(c, r)) continue;
      const open = roadAt(c, r);
      const [on, oe, os, ow] = open;
      const cnt = open.filter(Boolean).length;
      const cx = tileX(c);
      const cz = tileZ(r);
      const d = districtOfTile(c, r);
      if (!(slabKinds as readonly string[]).includes(d)) continue;
      const lampId = LAMP_BY_DISTRICT[d];
      if (cnt >= 3) {
        // junction: lamps and traffic lights on the corner pavements
        const A = 3.9;
        const corners: [number, number][] = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
        corners.forEach(([kx, kz], i) => {
          const x = cx + kx * A;
          const z = cz + kz * A;
          const toward = [-kx, -kz];
          const len = Math.hypot(toward[0] as number, toward[1] as number);
          const ux = (toward[0] as number) / len;
          const uz = (toward[1] as number) / len;
          if (i % 3 === 0) lamp(lampId, x, z, ux, uz);
          else if (d !== 'docks' || rd() < 0.5) side('prop.kk_trafficlight_a', x, z, Math.atan2(uz, -ux), 1, { col: 'pole' });
          if (rd() < 0.35 * dens) side(pick2(['prop.road_sign_stop', 'prop.road_sign_street']), cx + kx * 9.2, cz + kz * 9.2, yawTo(-kx, -kz), 1, { col: 'pole' });
          if (rd() < 0.3 * dens) side('prop.kk_trash_b', cx + kx * 8.8, cz + kz * 6.2, rd() * 6.28, 0.7, { col: 'pole' });
        });
        continue;
      }
      const ns = on && os && !oe && !ow;
      const ew = oe && ow && !on && !os;
      if (!ns && !ew) continue;
      const ax = ew ? 1 : 0;
      const az = ew ? 0 : 1;
      const px = az; // perpendicular (across the road)
      const pz = ax;
      for (const s of [-1, 1]) {
        const at = (t: number, lat: number): [number, number] => [cx + ax * t + px * s * lat, cz + az * t + pz * s * lat];
        const toRoad: [number, number] = [-px * s, -pz * s];
        const yawRoad = yawTo(toRoad[0], toRoad[1]);
        // street lamp: one per side per tile, staggered between the two sides
        const lt = ((c + r) % 2 === 0 ? 1 : -1) * s * 5;
        { const [x, z] = at(lt, 3.6); lamp(lampId, x, z, toRoad[0], toRoad[1]); }
        if (dens > 0.6) { const [x, z] = at(-lt, 3.6); lamp(lampId, x, z, toRoad[0], toRoad[1]); }
        // curbside greenery
        if (d === 'downtown') for (const t of [-8, 8]) if (rd() < 0.8 * dens) { const [x, z] = at(t + (rd() - 0.5) * 2, 4.4); side(pick2(PALMS), x, z, rd() * 6.28, 0.5 + rd() * 0.15); }
        if (d === 'heights') for (const t of [-8, 8]) if (rd() < 0.7 * dens) { const [x, z] = at(t + (rd() - 0.5) * 2, 4.5); side(rd() < 0.5 ? 'nature.suburb_tree_small' : 'nature.suburb_tree_large', x, z, rd() * 6.28, 0.55); }
        // shrubs and flowers along the building side of the pavement
        if (d !== 'docks') for (let i = 0, k = Math.round(2 * dens); i < k; i++) { const [x, z] = at(rd() * 16 - 8, 9.5); side(pick2(SCATTER), x, z, rd() * 6.28, 0.8 + rd() * 0.5, { col: null }); }
        if (d === 'warrens' && rd() < 0.3 * dens) { const [x, z] = at(rd() * 14 - 7, 9.3); side(pick2(['prop.kk_dumpster', 'prop.kk_box_a', 'prop.kk_box_b']), x, z, yawRoad, 1); }
        if (rd() < 0.3 * dens) { const [x, z] = at(rd() < 0.5 ? -2 : 2.5, 3.3); side('prop.kk_firehydrant', x, z, yawRoad, 1, { col: 'pole' }); }
        // building-side furniture
        const roll = rd();
        if (roll < 0.28 * dens + 0.08) { const [x, z] = at(rd() * 8 - 4, 9.0); side(d === 'heights' ? 'prop.retro_bench' : 'prop.kk_bench', x, z, yawRoad, 1); }
        else if (roll < 0.5 * dens + 0.1) { const [x, z] = at(rd() * 10 - 5, 9.1); side(d === 'docks' ? 'dock.barrel' : pick2(['prop.kk_trash_a', 'prop.kk_trash_b']), x, z, rd() * 6.28, d === 'docks' ? 1 : 0.7, { col: 'pole' }); }
        else if (roll < 0.62 * dens + 0.12 && d !== 'docks') { const [x, z] = at(rd() * 8 - 4, 9.0); side('prop.suburb_planter', x, z, yawRoad, 0.5, { col: 'box' }); }
        if ((d === 'downtown' || d === 'warrens') && rd() < 0.16 * dens) {
          const [x, z] = at(rd() * 6 - 3, 8.4);
          side(pick2(['prop.food_stall_a', 'prop.food_stall_b', 'prop.food_cart']), x, z, yawRoad, 1);
          if (d === 'downtown' && rd() < 0.7) { const [x2, z2] = at((rd() - 0.5) * 8, 9.2); side(rd() < 0.5 ? 'city.detail.parasol_a' : 'city.detail.parasol_b', x2, z2, rd() * 6.28, 0.5, { col: null }); }
        }
        if (rd() < 0.08 * dens + 0.015) { const [x, z] = at(rd() * 6 - 3, 8.6); side('prop.bus_stop', x, z, yawRoad, 1); }
        if ((d === 'downtown' || d === 'warrens') && rd() < 0.07 * dens) { const [x, z] = at(rd() * 6 - 3, 9.6); side(rd() < 0.5 ? 'prop.billboard_a' : 'prop.billboard_b', x, z, yawRoad, 0.55); }
        if (d === 'warrens' && rd() < 0.35 * dens) {
          const [x, z] = at(rd() * 10 - 5, 9.2);
          const sid = pick2(NEON_SIGNS);
          const col = pick2(NEON_COLORS);
          // only mount the sign where a building wall stands right behind it (otherwise it would hover over the pavement)
          const wall = placements.some((q) => q.collider?.kind === 'building' && q.collider.max.y > 3.5 && x > q.collider.min.x - 2.5 && x < q.collider.max.x + 2.5 && z > q.collider.min.z - 2.5 && z < q.collider.max.z + 2.5);
          const sg = wall ? side(sid, x, z, yawRoad, 1.1, { y: SLAB_Y + 1.6, col: null }) : null;
          if (sg) {
            sg.hanging = true;
            lights.push({ kind: 'neon', x, y: SLAB_Y + 2.2, z, color: col, radius: 6 });
          }
        }
        if (d === 'docks' && rd() < 0.3 * dens) { const [x, z] = at(rd() * 10 - 5, 8.8); side(pick2(['dock.crate', 'dock.crate_bottles', 'dock.cargo_pile_a']), x, z, rd() * 6.28, 1); }
      }
    }
  }

  // ------------------------------------------------------------------ parked cars (every district except the beach)
  const rp = seeded((seed ^ 0xca5b0ca5) >>> 0);
  const pickp = <T>(a: readonly T[]): T => a[Math.floor(rp() * a.length)] as T;
  /** Round-1/2 car models whose body material is a plain colour (safe to paint); other models keep their own colours. */
  const PAINTABLE = new Set(['veh.car_q', 'veh.car_q2', 'veh.sports_a', 'veh.sports_b', 'veh.suv_q']);
  const parkedCars = ['veh.car_q', 'veh.car_q2', 'veh.car_q', 'veh.sports_a', 'veh.sports_b', 'veh.suv_q', 'veh.suv_q', 'veh.hatchback_sports', 'veh.sedan', 'veh.kk_taxi'];
  const parkedWork = ['veh.truck_q', 'veh.pickup', 'veh.delivery', 'veh.van'];
  /** Centre of a parked car: wholly on the raised pavement beside the asphalt (lateral = ROAD_HALF_W + 0.75, car half-width <= 1.2). */
  const PARK_LAT = ROAD_HALF_W + 1.0;
  /** True when (x, z) is on the raised pavement of a straight road tile (beside the asphalt strip). */
  const onPavement = (x: number, z: number): boolean => {
    const tc = tileOf(x);
    const tr = tileOf(z);
    if (!isRoad(tc, tr)) return false;
    const o = roadAt(tc, tr);
    if (o[0] && o[2] && !o[1] && !o[3]) return Math.abs(x - tileX(tc)) > ROAD_HALF_W;
    if (o[1] && o[3] && !o[0] && !o[2]) return Math.abs(z - tileZ(tr)) > ROAD_HALF_W;
    return false;
  };
  const nearSpawn = (x: number, z: number): boolean => Math.hypot(x - (tileX(5) - 7), z - (tileZ(6) + 5)) < 9;
  for (let r = 0; r < GRID; r++) {
    for (let c = 0; c < GRID; c++) {
      if (!isRoad(c, r)) continue;
      const open = roadAt(c, r);
      const ns = open[0] && open[2] && !open[1] && !open[3];
      const ew = open[1] && open[3] && !open[0] && !open[2];
      const d = districtOfTile(c, r);
      if ((!ns && !ew) || !(slabKinds as readonly string[]).includes(d)) continue;
      const cx = tileX(c);
      const cz = tileZ(r);
      for (const sd of [-1, 1]) {
        for (const t of [-6.2, 0.3, 6.6]) {
          if (rp() > dens * dens * 0.9 + 0.05) continue; // far fewer on low, so the tier difference survives the geometry rejections
          for (let attempt = 0; attempt < 3; attempt++) {
            const jt = t + (rp() - 0.5) * (attempt === 0 ? 1.2 : 3.4);
            const x = ns ? cx + sd * PARK_LAT : cx + jt;
            const z = ns ? cz + jt : cz + sd * PARK_LAT;
            const id = d === 'docks' && rp() < 0.4 ? pickp(parkedWork) : pickp(parkedCars);
            const yaw = ns ? (rp() < 0.5 ? 0 : Math.PI) : (rp() < 0.5 ? Math.PI / 2 : -Math.PI / 2);
            const def = assetById(id);
            const fp = def ? footprintOf(def, x, z, yaw, 1) : null;
            if (!fp || nearSpawn(x, z)) continue;
            const hw = ns ? (fp.max.x - fp.min.x) / 2 : (fp.max.z - fp.min.z) / 2;
            if (hw > 1.25) continue;
            // the whole footprint must stand on the pavement and clear of every earlier collider
            const corners: [number, number][] = [[fp.min.x, fp.min.z], [fp.max.x, fp.max.z], [fp.min.x, fp.max.z], [fp.max.x, fp.min.z]];
            if (corners.some(([qx, qz]) => !onPavement(qx, qz))) continue;
            if (placements.some((q) => q.collider && fp.min.x < q.collider.max.x + 0.3 && fp.max.x > q.collider.min.x - 0.3 && fp.min.z < q.collider.max.z + 0.3 && fp.max.z > q.collider.min.z - 0.3)) continue;
            const p = side(id, x, z, yaw, 1, { col: 'box' });
            if (p && PAINTABLE.has(id)) p.tint = pickp(PAINTS);
            break;
          }
        }
      }
    }
  }

  // ----------------------------------------------------------- docks quay (east waterfront, z QUAY_Z0..QUAY_Z1)
  const rq = seeded((seed ^ 0xd0c4d0c4) >>> 0);
  const pickq = <T>(a: readonly T[]): T => a[Math.floor(rq() * a.length)] as T;
  const quay: QuayFitting[] = [];
  const QX = ISLAND_HALF;
  // bollards every 6 m at the quay edge, cleats halfway between
  for (let z = QUAY_Z0 + 3; z < QUAY_Z1 - 2; z += 6) {
    quay.push({ kind: 'bollard', x: QX - 0.9, z, yaw: 0 });
    quay.push({ kind: 'cleat', x: QX - 0.9, z: z + 3, yaw: Math.PI / 2 });
  }
  // harbour lamps along the quay (arm over the water)
  const HL = LAMPS['prop.light_square'];
  if (HL) for (let z = QUAY_Z0 + 12; z < QUAY_Z1 - 6; z += 24) {
    const x = QX - 2.6;
    if (side('prop.light_square', x, z, Math.atan2(-1, 0), 1, { y: 0, col: 'pole' })) lights.push({ kind: 'lamp', x: x + HL.reach, y: HL.h, z, color: HL.color, radius: 10 });
  }
  // gantry cranes on the quay (the 32 m model is scaled down to read as a harbour crane next to the 2.6 m containers)
  for (const z of [88, 158]) add('dock.crane', HALF + 7.5, z, Math.PI / 2, 0.6, { kind: 'furniture' });
  // container stacks and cargo staged between the road and the quay edge
  for (let z = QUAY_Z0 + 12; z < QUAY_Z1 - 8; z += 9) {
    if (Math.abs(z - 88) < 7 || Math.abs(z - 158) < 7 || rq() < 0.3) continue;
    const x = HALF + 3.5 + (rq() < 0.5 ? 0 : 8);
    const stack = 1 + Math.floor(rq() * 3);
    const model = pickq(CONTAINER_MODELS);
    const tint = pickq(CONTAINER_TINTS);
    let y = 0;
    let base: Placement | null = null;
    for (let k = 0; k < stack; k++) {
      const pl = add(model[0], x, z, model[1], 1, { y, tint, kind: k === 0 ? 'building' : null });
      if (k === 0) base = pl;
      y += half(model[0], model[1]).h;
    }
    if (base?.collider) base.collider.max.y = y + 0.01;
  }
  for (let z = QUAY_Z0 + 8; z < QUAY_Z1 - 4; z += 10) {
    const x = QX - 4.4 - rq() * 1.5;
    if (rq() < 0.55 && clear(x, z, 1.6)) add(pickq(['dock.crate', 'dock.barrel', 'dock.barrel', 'dock.crate_bottles', 'prop.retro_pallet', 'dock.crate']), x, z, rq() * 6.28, 1);
  }
  for (const z of [72, 134]) add('veh.truck_flat', HALF + 3.2, z, Math.PI, 1, { kind: 'furniture' });
  // ships at anchor, tugs and boats beyond the quay, two fishing boats moored along it
  const ships: [string, number][] = [['boat.ship_cargo_a', 100], ['boat.ship_small', 168]];
  for (const [id, z] of ships) add(id, ISLAND_HALF + 12, z, 0, 1, { y: -0.3, kind: null });
  ['boat.tug_a', 'boat.fishing_small', 'boat.speed_e', 'boat.row_large', 'boat.tow_a', 'boat.speed_a'].forEach((id, i) => add(id, ISLAND_HALF + 9 + (i % 2) * 8, 66 + i * 21 + (i === 3 ? 6 : 0), Math.PI / 2 + (rng() - 0.5) * 0.3, 1, { y: -0.45, kind: null }));
  for (const [id, z] of [['boat.fishing_small', 126], ['boat.fishing_small', 184], ['boat.row_large', 146]] as const) add(id, ISLAND_HALF + 2.4, z, (rq() - 0.5) * 0.1, 1, { y: -0.45, kind: null });
  for (let z = 70; z < 190; z += 22) add(rng() < 0.5 ? 'dock.buoy' : 'dock.buoy_flag', ISLAND_HALF + 28 + rng() * 4, z, 0, 1, { y: -0.4, kind: null });
  // wooden piers over the water (engine-drawn plank decks on piles)
  for (const z of [77, 119, 160]) quay.push({ kind: 'pier', x: QX, z, yaw: 0, len: 13 });

  // ----------------------------------------------------------------------------------- beach
  const beachMid = HALF + BEACH_DEPTH / 2;
  const sides: ((t: number, off: number) => [number, number, number])[] = [
    (t, off) => [t, beachMid + off, Math.PI],
    (t, off) => [t, -beachMid - off, 0],
    (t, off) => [beachMid + off, t, -Math.PI / 2],
    (t, off) => [-beachMid - off, t, Math.PI / 2],
  ];
  sides.forEach((at, si) => {
    const from = -HALF + 12;
    const to = HALF - 12;
    const dockSide = (x: number, z: number): boolean => si === 2 && z > 55 && z < 195 && x > HALF;
    for (let t = from; t <= to; t += 21 / Math.max(0.5, dens)) {
      const [x, z] = at(t + (rng() - 0.5) * 8, -4.5 + rng() * 7);
      if (dockSide(x, z) || !clear(x, z, 1.4)) continue;
      add(pick(PALMS), x, z, rng() * 6.28, 0.8 + rng() * 0.3);
    }
    for (let i = 0, k = n((to - from) / 14); i < k; i++) {
      const [x, z] = at(from + rng() * (to - from), -5 + rng() * 9);
      if (dockSide(x, z) || !clear(x, z, 1.2)) continue;
      const id = pick(SHORE);
      if ((id.includes('rock') || id.includes('stone')) && Math.max(Math.abs(x), Math.abs(z)) < HALF + 3.6) continue; // rock colliders must not reach the ring road
      add(id, x, z, rng() * 6.28, 0.8 + rng() * 0.6, { kind: id.includes('rock') || id.includes('stone') ? 'furniture' : null });
    }
    for (const frac of [0.28, 0.68]) {
      const [tx, tz] = at(from + (to - from) * (frac + 0.1 * rng()), 1.5);
      if (dockSide(tx, tz) || !clear(tx, tz, 3.5)) continue;
      add('nature.tent_small_open', tx, tz, rng() * 6.28, 0.9, { kind: null });
      add('nature.canoe', tx + 3.2, tz + 1, rng() * 3, 0.9, { kind: null });
      add('city.detail.parasol_b', tx - 3.2, tz + 0.5, 0, 0.55, { kind: null });
    }
    if (si !== 2) for (let i = 0, k = n(3); i < k; i++) {
      const [x, z, yaw] = at(from + (to - from) * (0.1 + 0.8 * rng()), 15 + rng() * 22);
      add(pick(BOATS), x, z, yaw + (rng() - 0.5), 0.9, { y: -0.45, kind: null });
    }
  });

  // -------------------------------------------------------------------- roads, landmarks, spawns
  const roads: LayoutRoadTile[] = [];
  for (let r = 0; r < GRID; r++) for (let c = 0; c < GRID; c++) {
    if (!isRoad(c, r)) continue;
    const open: [boolean, boolean, boolean, boolean] = [isRoad(c, r - 1), isRoad(c + 1, r), isRoad(c, r + 1), isRoad(c - 1, r)];
    const k = open.filter(Boolean).length;
    const type = k >= 4 ? 'intersection' : k === 3 ? 'tjunction' : (open[0] && open[2]) || (open[1] && open[3]) ? 'straight' : 'corner';
    roads.push({ c, r, x: tileX(c), z: tileZ(r), type, open });
  }
  const onSidewalk = (c: number, row: number, dx: number, side: 1 | -1): Vec3 => ({ x: tileX(c) + dx, y: 0, z: tileZ(row) + side * SW });
  const lane = (row: number, dir: 1 | -1): number => tileZ(row) + 1.5 * dir;
  const instancedGroups: Record<string, Placement[]> = {};
  for (const p of placements) if (p.tint === undefined) (instancedGroups[p.assetId] ??= []).push(p);
  return {
    seed,
    tier,
    placements,
    quay,
    lights,
    instancedGroups,
    roads,
    landmarks: [
      { id: 'safehouse', label: "Tim Tim's Box", pos: onSidewalk(4, 6, 2, 1) },
      { id: 'armory', label: 'Claw & Order Arms', pos: onSidewalk(14, 6, 0, -1) },
      { id: 'vet', label: 'Nine Lives Vet', pos: onSidewalk(8, 9, -2, -1) },
      { id: 'garage', label: 'Fresh Coat Garage', pos: onSidewalk(4, 15, 0, 1) },
    ],
    carSpawns: [
      { x: tileX(4), z: lane(6, 1), heading: Math.PI / 2 },
      { x: tileX(8), z: lane(6, -1), heading: -Math.PI / 2 },
      { x: tileX(4), z: lane(GRID - 1, 1), heading: Math.PI / 2 },
      { x: tileX(16), z: lane(GRID - 1, -1), heading: -Math.PI / 2 },
      { x: tileX(2), z: lane(3, -1), heading: -Math.PI / 2 },
      { x: tileX(14), z: lane(9, 1), heading: Math.PI / 2 },
      { x: tileX(7), z: lane(15, -1), heading: -Math.PI / 2 },
    ],
    playerSpawn: { x: tileX(5) - 7, y: 0, z: tileZ(6) + 5 },
    fishSpots,
    climbRoutes,
    assetIds: [...new Set(placements.map((p) => p.assetId))].sort(),
  };
}

