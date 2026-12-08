import { ROAD_HALF_W } from '../core/constants';
import type { CollisionSystem } from '../systems/CollisionSystem';
import type { Batches } from './Batches';
import type { AssetKit } from './AssetKit';
import { RoadGraph, tileCenterX, tileCenterZ } from './RoadGraph';
import { KERB_H, type Bay } from './Sidewalks';

export interface DressCtx {
  b: Batches;
  /** Manifest assets (parked cars); null = procedural cars. */
  kit?: AssetKit | null;
  collision: CollisionSystem;
  roads: RoadGraph;
  rng: () => number;
  density: number;
  /** Batch chunk name (district) for a world position. */
  chunk(x: number, z: number): string;
  /** True near spawn points, landmarks and mission rings: keep clear. */
  protectedSpot(x: number, z: number, r: number): boolean;
}

/** Rotate a local (x, z) offset by yaw (same convention as THREE rotateY). */
const rx = (yaw: number, lx: number, lz: number): number => lx * Math.cos(yaw) + lz * Math.sin(yaw);
const rz = (yaw: number, lx: number, lz: number): number => -lx * Math.sin(yaw) + lz * Math.cos(yaw);

const CAR_COLORS = [0xff7a66, 0x58c9b0, 0xf4dfb0, 0x9a88e8, 0x2c8fa0, 0xf2c14e, 0xeeeeee, 0x2f4a78, 0xd8323c, 0x7a8a96];

/** Axis-aligned collider for a yawed (multiple of 90 degrees) footprint. */
function footprint(ctx: DressCtx, x: number, z: number, w: number, d: number, yaw: number, y0: number, h: number): void {
  const swap = Math.abs(Math.sin(yaw)) > 0.7;
  const hw = (swap ? d : w) / 2;
  const hd = (swap ? w : d) / 2;
  ctx.collision.add({ x: x - hw, y: y0, z: z - hd }, { x: x + hw, y: y0 + h, z: z + hd }, 'furniture', { blocksSight: false });
}

/** Signal poles with two heads at every intersection corner (lit red on one axis, green on the other). */
export function addTrafficLights(ctx: DressCtx): number {
  let n = 0;
  const A = ROAD_HALF_W + 0.95;
  for (const t of ctx.roads.tiles) {
    const open = t.open.filter(Boolean).length;
    if (open < 3) continue;
    const cx = tileCenterX(t.c);
    const cz = tileCenterZ(t.r);
    for (const sx of [-1, 1] as const) {
      for (const sz of [-1, 1] as const) {
        // only corners whose two adjacent arms are both open have a kerb corner to stand on
        const nz = sz < 0 ? t.open[0] : t.open[2];
        const nx = sx > 0 ? t.open[1] : t.open[3];
        if (!nz || !nx) continue;
        if (ctx.density < 0.5 && (t.c + t.r + (sx > 0 ? 1 : 0)) % 2) continue;
        const px = cx + sx * A;
        const pz = cz + sz * A;
        const ch = ctx.chunk(px, pz);
        ctx.b.cyl(ch, px, KERB_H, pz, 0.075, 4.3, 0x2a2e38);
        ctx.b.cyl(ch, px, KERB_H, pz, 0.14, 0.35, 0x2a2e38);
        // head facing along z (towards drivers on this corner's N/S arm), head facing along x
        for (const axis of [0, 1] as const) {
          const dirx = axis === 1 ? sx : 0;
          const dirz = axis === 0 ? sz : 0;
          const hx = px + dirx * 0.2;
          const hz = pz + dirz * 0.2;
          ctx.b.box(ch, hx, KERB_H + 3.25, hz, axis === 0 ? 0.34 : 0.3, 1.05, axis === 0 ? 0.3 : 0.34, 0x20232b);
          const fx = px + dirx * 0.38;
          const fz = pz + dirz * 0.38;
          const lit = axis === 0 ? [0xff3b30, 0x5a4300, 0x0b4a24] : [0x5a1410, 0x5a4300, 0x3dff7a];
          for (let k = 0; k < 3; k++) ctx.b.glow(ch, fx, KERB_H + 3.25 + 0.78 - k * 0.33, fz, 0.11, lit[k] as number);
          // sun hood above the head
          ctx.b.box(ch, hx + dirx * 0.12, KERB_H + 4.3, hz + dirz * 0.12, axis === 0 ? 0.4 : 0.34, 0.05, axis === 0 ? 0.34 : 0.4, 0x20232b);
        }
        ctx.collision.add({ x: px - 0.15, y: KERB_H, z: pz - 0.15 }, { x: px + 0.15, y: KERB_H + 4.3, z: pz + 0.15 }, 'furniture', { blocksSight: false });
        n++;
      }
    }
  }
  return n;
}

/** Raised zebra stripes mid-block on a share of straight tiles. */
export function addCrosswalks(ctx: DressCtx, bays: Bay[]): number {
  let n = 0;
  for (const t of ctx.roads.tiles) {
    if (t.type !== 'straight' || t.open.filter(Boolean).length !== 2) continue;
    if (ctx.rng() > 0.4 * Math.min(1, ctx.density + 0.3)) continue;
    const cx = tileCenterX(t.c);
    const cz = tileCenterZ(t.r);
    if (ctx.protectedSpot(cx, cz, 5)) continue;
    const vertical = t.open[0] && t.open[2];
    if (bays.some((b) => b.tile === t && Math.abs((vertical ? (b.z0 + b.z1) / 2 - cz : (b.x0 + b.x1) / 2 - cx)) < 5.2)) continue;
    const ch = ctx.chunk(cx, cz);
    for (let i = -3; i <= 2; i++) {
      const off = (i + 0.5) * 0.95;
      // stripes run along the road, spread across it
      if (vertical) ctx.b.decal(ch, cx + off, 0, cz, 0.5, 0.03, 3.1, 0xf1ede2);
      else ctx.b.decal(ch, cx, 0, cz + off, 3.1, 0.03, 0.5, 0xf1ede2);
    }
    // stop lines
    n++;
  }
  return n;
}

/** Parked cars in the kerb bays (asphalt patch + bay lines + a static low-poly car as instanced parts). */
export function addParkedCars(ctx: DressCtx, bays: Bay[]): number {
  let cars = 0;
  for (const bay of bays) {
    const bx = (bay.x0 + bay.x1) / 2;
    const bz = (bay.z0 + bay.z1) / 2;
    const ch = ctx.chunk(bx, bz);
    // asphalt patch over the painted pavement, white corner ticks along the open side
    ctx.b.decal(ch, bx, 0, bz, bay.x1 - bay.x0, 0.02, bay.z1 - bay.z0, 0x383843);
    const along = bay.axis === 'z';
    const len = along ? bay.z1 - bay.z0 : bay.x1 - bay.x0;
    for (const e of [-1, 1]) {
      const lx = along ? bx : bx + e * (len / 2 - 0.05);
      const lz = along ? bz + e * (len / 2 - 0.05) : bz;
      ctx.b.decal(ch, lx, 0.02, lz, along ? bay.x1 - bay.x0 - 0.2 : 0.1, 0.012, along ? 0.1 : bay.z1 - bay.z0 - 0.2, 0xe8e4d8);
    }
    if (ctx.rng() > 0.78 * Math.min(1, ctx.density + 0.25)) continue;
    const yaw = along ? 0 : Math.PI / 2;
    const color = CAR_COLORS[Math.floor(ctx.rng() * CAR_COLORS.length)] as number;
    const van = ctx.rng() < 0.22;
    // nudge the car a little towards the kerb (away from the road)
    const cxp = bx - bay.towardRoad.x * 0.05;
    const czp = bz - bay.towardRoad.z * 0.05;
    const cyaw = yaw + (ctx.rng() < 0.5 ? 0 : Math.PI);
    const carId = ctx.kit ? pickCar(ctx, ch, van) : null;
    if (carId) ctx.kit?.add(carId, cxp, czp, cyaw, 0.92);
    else addCar(ctx, ch, cxp, czp, cyaw, color, van);
    footprint(ctx, cxp, czp, 1.85, 4.2, yaw, 0, van ? 2.0 : 1.45);
    cars++;
  }
  return cars;
}

const CARS = ['veh.sedan', 'veh.sedan_sports', 'veh.hatchback_sports', 'veh.suv', 'veh.suv_luxury', 'veh.taxi', 'veh.race', 'veh.police'];
const VANS = ['veh.van', 'veh.delivery', 'veh.truck_flat'];
const KK_CARS = ['veh.kk_hatchback', 'veh.kk_sedan', 'veh.kk_stationwagon', 'veh.kk_taxi'];

/** A manifest vehicle id for a parked car (Warrens gets the KayKit cars); null when the manifest lacks it. */
function pickCar(ctx: DressCtx, chunk: string, van: boolean): string | null {
  const list = van ? VANS : chunk === 'warrens' ? KK_CARS : CARS;
  const id = list[Math.floor(ctx.rng() * list.length)] as string;
  return ctx.kit?.has(id) ? id : null;
}

function addCar(ctx: DressCtx, ch: string, x: number, z: number, yaw: number, color: number, van: boolean): void {
  const b = ctx.b;
  const at = (lx: number, lz: number): [number, number] => [x + rx(yaw, lx, lz), z + rz(yaw, lx, lz)];
  const part = (lx: number, lz: number, y0: number, w: number, h: number, d: number, c: number): void => {
    const [px, pz] = at(lx, lz);
    b.box(ch, px, y0, pz, w, h, d, c, yaw);
  };
  const dark = 0x2a3140;
  part(0, 0, 0.32, 1.78, 0.58, 4.1, color); // lower body
  if (van) {
    part(0, -0.2, 0.9, 1.7, 1.05, 3.5, color);
    part(0, 1.3, 1.0, 1.5, 0.55, 0.12, dark); // windscreen
    part(0.86, -0.1, 1.15, 0.05, 0.5, 2.2, dark); // side glass strips
    part(-0.86, -0.1, 1.15, 0.05, 0.5, 2.2, dark);
  } else {
    part(0, -0.25, 0.9, 1.5, 0.48, 2.1, dark); // glasshouse
    part(0, -0.25, 1.36, 1.56, 0.1, 2.0, color); // roof
    part(0, 0, 0.9, 1.7, 0.06, 4.0, color);
  }
  part(0, 2.02, 0.28, 1.7, 0.2, 0.18, 0xdfe3e8); // bumpers
  part(0, -2.02, 0.28, 1.7, 0.2, 0.18, 0xdfe3e8);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const [wx, wz] = at(sx * 0.86, sz * 1.3);
      b.cyl(ch, wx, 0, wz, 0.34, 0.26, 0x16161c, 0, Math.PI / 2, yaw);
    }
    const [hx, hz] = at(sx * 0.6, 2.08);
    b.glow(ch, hx, 0.68, hz, 0.12, 0xfff2c0);
    const [tx, tz] = at(sx * 0.6, -2.08);
    b.glow(ch, tx, 0.68, tz, 0.1, 0xc0202c);
  }
}

/** Bus shelter: glass-and-steel box with a bench. `yaw` faces the road (like benches). */
export function addBusShelter(ctx: DressCtx, x: number, z: number, yaw: number, y0 = KERB_H): void {
  const ch = ctx.chunk(x, z);
  const at = (lx: number, lz: number): [number, number] => [x + rx(yaw, lx, lz), z + rz(yaw, lx, lz)];
  const box = (lx: number, lz: number, yy: number, w: number, h: number, d: number, c: number): void => {
    const [px, pz] = at(lx, lz);
    ctx.b.box(ch, px, y0 + yy, pz, w, h, d, c, yaw);
  };
  const steel = 0x3c4452;
  box(0, 0, 2.45, 3.3, 0.12, 1.7, 0xe6564a); // roof
  box(0, 0, 2.57, 3.4, 0.05, 1.8, steel);
  for (const sx of [-1.55, 1.55]) {
    for (const sz of [-0.7, 0.7]) box(sx, sz, 0, 0.09, 2.45, 0.09, steel);
  }
  box(0, -0.72, 0.15, 3.0, 2.2, 0.05, 0xa9dcee); // back glass
  box(-1.52, 0, 0.15, 0.05, 2.2, 1.3, 0xa9dcee); // side glass
  box(0, -0.62, 0.48, 2.0, 0.07, 0.42, 0x9a6438); // bench
  box(-0.9, -0.62, 0, 0.07, 0.48, 0.4, steel);
  box(0.9, -0.62, 0, 0.07, 0.48, 0.4, steel);
  box(1.25, -0.65, 0.5, 0.9, 1.5, 0.08, 0xfff1c0); // timetable board
  footprint(ctx, x, z, 3.4, 1.8, yaw, y0, 2.6);
}

export function addNewsBox(ctx: DressCtx, x: number, z: number, yaw: number, color: number, y0 = KERB_H): void {
  const ch = ctx.chunk(x, z);
  ctx.b.box(ch, x, y0, z, 0.5, 0.95, 0.42, color, yaw);
  ctx.b.box(ch, x, y0 + 0.95, z, 0.54, 0.07, 0.46, 0x2a2e38, yaw);
  ctx.b.box(ch, x + rx(yaw, 0, 0.22), y0 + 0.55, z + rz(yaw, 0, 0.22), 0.36, 0.3, 0.03, 0xf4efe0, yaw);
  footprint(ctx, x, z, 0.5, 0.42, yaw, y0, 1.0);
}

/** Raised brick planter (the tree itself comes from VegetationSystem). */
export function addPlanter(ctx: DressCtx, x: number, z: number, y0 = KERB_H, size = 1.35): void {
  const ch = ctx.chunk(x, z);
  ctx.b.box(ch, x, y0, z, size, 0.42, size, 0x9a5b43);
  ctx.b.box(ch, x, y0 + 0.42, z, size + 0.14, 0.07, size + 0.14, 0xd9cdb8);
  ctx.b.box(ch, x, y0 + 0.4, z, size - 0.2, 0.06, size - 0.2, 0x4a3a2c);
  ctx.collision.add({ x: x - size / 2 - 0.05, y: y0, z: z - size / 2 - 0.05 }, { x: x + size / 2 + 0.05, y: y0 + 0.49, z: z + size / 2 + 0.05 }, 'furniture', { blocksSight: false });
}

/** Flower bed: low brick border, dark soil and a scatter of coloured blooms. */
export function addFlowerBed(ctx: DressCtx, x: number, z: number, w: number, d: number, yaw: number, y0 = 0): void {
  const ch = ctx.chunk(x, z);
  const bed = [0xff5c8a, 0xffd23f, 0xffffff, 0xb085ff, 0xff8f3f];
  ctx.b.box(ch, x, y0, z, w, 0.28, d, 0xa8654a, yaw);
  ctx.b.box(ch, x, y0 + 0.26, z, w - 0.18, 0.06, d - 0.18, 0x4a3426, yaw);
  const n = Math.max(4, Math.round(w * d * 3 * ctx.density));
  for (let i = 0; i < n; i++) {
    const lx = (ctx.rng() - 0.5) * (w - 0.35);
    const lz = (ctx.rng() - 0.5) * (d - 0.35);
    const c = bed[Math.floor(ctx.rng() * bed.length)] as number;
    const px = x + rx(yaw, lx, lz);
    const pz = z + rz(yaw, lx, lz);
    ctx.b.cyl(ch, px, y0 + 0.3, pz, 0.025, 0.2, 0x3f8f3c);
    ctx.b.blob(ch, px, y0 + 0.54, pz, 0.1, 0.07, 0.1, c);
  }
  ctx.collision.add({ x: x - Math.max(w, d) / 2, y: y0, z: z - Math.max(w, d) / 2 }, { x: x + Math.max(w, d) / 2, y: y0 + 0.3, z: z + Math.max(w, d) / 2 }, 'furniture', { blocksSight: false });
}

/** Clipped hedge box with a lumpy top, axis-aligned (length along x unless `alongZ`). */
export function addHedge(ctx: DressCtx, x: number, z: number, len: number, alongZ: boolean, y0 = 0, h = 0.85): void {
  const ch = ctx.chunk(x, z);
  const w = alongZ ? 0.8 : len;
  const d = alongZ ? len : 0.8;
  ctx.b.box(ch, x, y0, z, w, h, d, 0x2f8a48);
  const n = Math.max(2, Math.round((len / 1.1) * Math.min(1, ctx.density + 0.3)));
  for (let i = 0; i < n; i++) {
    const t = ((i + 0.5) / n - 0.5) * (len - 0.4);
    const px = x + (alongZ ? 0 : t);
    const pz = z + (alongZ ? t : 0);
    ctx.b.blob(ch, px, y0 + h, pz, 0.55, 0.28, 0.55, ctx.rng() < 0.5 ? 0x3da356 : 0x2a7a3e);
  }
  ctx.collision.add({ x: x - w / 2, y: y0, z: z - d / 2 }, { x: x + w / 2, y: y0 + h + 0.1, z: z + d / 2 }, 'furniture', { blocksSight: false });
}
