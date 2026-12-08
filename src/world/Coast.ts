import * as THREE from 'three';
import { BEACH_DEPTH, HALF, ISLAND_HALF, WORLD_MAX_X } from '../core/constants';
import type { CollisionSystem } from '../systems/CollisionSystem';
import { Batches, ColoredMesh } from './Batches';
import type { GrassField } from './Grass';

export interface CoastCtx {
  b: Batches;
  grass: GrassField;
  collision: CollisionSystem;
  scene: THREE.Scene;
  /** Shared vertex-colour toon material for hand-built meshes. */
  vcMat: THREE.Material;
  rng: () => number;
  density: number;
  /** Is a w x d patch around (x, z) free of palms, umbrellas and other solids? */
  free(x: number, z: number, r: number): boolean;
}

const BEACH_MID = HALF + BEACH_DEPTH / 2; // 207
const SANDS = ['south', 'north', 'east', 'west'] as const;

/** World position on the beach ring: side index, distance along the side, offset across it (+ = towards the sea). */
export function beachAt(side: number, t: number, off: number): [number, number] {
  switch (side) {
    case 0:
      return [t, BEACH_MID + off];
    case 1:
      return [t, -BEACH_MID - off];
    case 2:
      return [BEACH_MID + off, t];
    default:
      return [-BEACH_MID - off, t];
  }
}

const PIER_W = 4.2;
const PIER_TOP = 0.6;

/** Pick the x of the south pier: a stretch of beach with no palms or umbrellas. */
export function planPier(ctx: CoastCtx): number {
  for (let k = 0; k < 60; k++) {
    const x = (k % 2 ? 1 : -1) * (30 + Math.floor(k / 2) * 5);
    let ok = true;
    for (let z = HALF + 1; z < HALF + 16; z += 2) if (!ctx.free(x, z, 3.2)) ok = false;
    if (ok) return x;
  }
  return 0;
}

/** Hull lofted from stations: pointed bow, flat transom, sheer rise, vertex-coloured by height band. */
export function hullGeometry(L: number, Wd: number, D: number, bottom: number, body: number, trim: number): THREE.BufferGeometry {
  const N = 12;
  const stations: THREE.Vector3[][] = [];
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    const z = -L / 2 + u * L;
    const s = u < 0.55 ? 0 : (u - 0.55) / 0.45;
    const f = (u < 0.55 ? 0.88 + 0.12 * (u / 0.55) : Math.sqrt(Math.max(0, 1 - s * s))) * (Wd / 2);
    const rise = D * 0.14 * u * u * u;
    const keel = D * 0.4 * u ** 4;
    stations.push([
      new THREE.Vector3(-f, D + rise, z),
      new THREE.Vector3(-f * 0.86, D * 0.3 + keel * 0.5, z),
      new THREE.Vector3(0, keel, z),
      new THREE.Vector3(f * 0.86, D * 0.3 + keel * 0.5, z),
      new THREE.Vector3(f, D + rise, z),
    ]);
  }
  const pos: number[] = [];
  const tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3): void => {
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
    const cen = new THREE.Vector3().add(a).add(b).add(c).multiplyScalar(1 / 3);
    const out = new THREE.Vector3(cen.x, cen.y - D * 0.5, 0);
    if (n.dot(out) < 0) pos.push(a.x, a.y, a.z, c.x, c.y, c.z, b.x, b.y, b.z);
    else pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  };
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < 4; j++) {
      const a = (stations[i] as THREE.Vector3[])[j] as THREE.Vector3;
      const b = (stations[i] as THREE.Vector3[])[j + 1] as THREE.Vector3;
      const c = (stations[i + 1] as THREE.Vector3[])[j + 1] as THREE.Vector3;
      const d = (stations[i + 1] as THREE.Vector3[])[j] as THREE.Vector3;
      tri(a, b, c);
      tri(a, c, d);
    }
  }
  // transom
  const st = stations[0] as THREE.Vector3[];
  const mid = new THREE.Vector3(0, D * 0.55, -L / 2);
  for (let j = 0; j < 4; j++) {
    const a = st[j] as THREE.Vector3;
    const b = st[j + 1] as THREE.Vector3;
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(mid, a));
    if (n.z < 0) pos.push(a.x, a.y, a.z, b.x, b.y, b.z, mid.x, mid.y, mid.z);
    else pos.push(a.x, a.y, a.z, mid.x, mid.y, mid.z, b.x, b.y, b.z);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  const col: number[] = [];
  const c = new THREE.Color();
  for (let i = 0; i < pos.length; i += 9) {
    const yAvg = ((pos[i + 1] as number) + (pos[i + 4] as number) + (pos[i + 7] as number)) / 3;
    c.setHex(yAvg < D * 0.28 ? bottom : yAvg > D * 0.9 ? trim : body);
    for (let k = 0; k < 3; k++) col.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

/** Row boat / small fishing boat built from the hull loft plus a deck, bench and cabin. */
function boat(ctx: CoastCtx, x: number, y: number, z: number, yaw: number, big: boolean): void {
  const cm = new ColoredMesh();
  const L = big ? 7.5 : 4.6;
  const W = big ? 2.7 : 1.7;
  const D = big ? 1.2 : 0.75;
  cm.add(hullGeometry(L, W, D, 0xb23a3a, big ? 0x2f6f9a : 0xf2efe6, 0xf4d35e));
  cm.box(W * 0.78, 0.07, L * 0.8, 0, D * 0.78, -L * 0.04, 0x9a6a3e);
  if (big) {
    cm.box(1.6, 1.1, 1.8, 0, D * 0.8, -L * 0.18, 0xf2efe6);
    cm.box(1.7, 0.1, 1.9, 0, D * 0.8 + 1.1, -L * 0.18, 0xe6564a);
    cm.cyl(0.05, 3.2, 0, D * 0.8, L * 0.18, 0x6b4a2a, 6);
  } else {
    cm.box(W * 0.8, 0.07, 0.35, 0, D * 0.78 + 0.2, 0.2, 0x7a5230);
    cm.box(0.06, 1.1, 0.06, 0, D * 0.78, 0.9, 0x6b4a2a);
  }
  const mesh = cm.build(ctx.scene, ctx.vcMat);
  if (mesh) {
    mesh.position.set(x, y, z);
    mesh.rotation.y = yaw;
  }
}

/** Dunes, rocks, driftwood, volleyball court and a boardwalk pier with a moored boat. */
export function buildBeach(ctx: CoastCtx, pierX: number): void {
  const { b, rng } = ctx;
  const d = ctx.density;
  SANDS.forEach((_, si) => {
    const count = Math.round(9 * d);
    for (let i = 0; i < count; i++) {
      const t = -HALF + 6 + rng() * (HALF * 2 - 12);
      const off = -5.6 + rng() * 2.6;
      const [x, z] = beachAt(si, t, off);
      if (!ctx.free(x, z, 2.2)) continue;
      const rxx = 2.2 + rng() * 2.8;
      const rzz = 1.4 + rng() * 1.2;
      const alongX = si < 2;
      const yaw = alongX ? 0 : Math.PI / 2;
      const top = 0.14 + rng() * 0.1;
      b.blob('beach', x, top - 0.28, z, rxx, 0.28, rzz, rng() < 0.5 ? 0xe9c98f : 0xf0d6a4, yaw);
      // sea oats on the crest
      for (let k = 0; k < 4; k++) ctx.grass.add('beach', x + (rng() - 0.5) * rxx, z + (rng() - 0.5) * rzz, 1.1 + rng() * 0.6, rng() * 6, rng(), top - 0.05);
    }
    // rock clusters near the waterline
    const clusters = Math.round(4 * d);
    for (let i = 0; i < clusters; i++) {
      const t = -HALF + 10 + rng() * (HALF * 2 - 20);
      const [cx, cz] = beachAt(si, t, 4.6 + rng() * 1.4);
      if (!ctx.free(cx, cz, 2.5)) continue;
      const n = 2 + Math.floor(rng() * 3);
      for (let k = 0; k < n; k++) {
        const px = cx + (rng() - 0.5) * 2.6;
        const pz = cz + (rng() - 0.5) * 2.6;
        const r = 0.35 + rng() * 0.7;
        b.blob('beach', px, r * 0.35, pz, r, r * 0.8, r * 1.1, [0x7d7872, 0x938c84, 0x6a6660][Math.floor(rng() * 3)] as number, rng() * 3);
        ctx.collision.add({ x: px - r * 0.8, y: 0, z: pz - r * 0.8 }, { x: px + r * 0.8, y: r * 1.0, z: pz + r * 0.8 }, 'furniture', { blocksSight: false });
      }
    }
    // driftwood
    const logs = Math.round(3 * d);
    for (let i = 0; i < logs; i++) {
      const t = -HALF + 8 + rng() * (HALF * 2 - 16);
      const [lx, lz] = beachAt(si, t, 1 + rng() * 3.5);
      if (!ctx.free(lx, lz, 1.6)) continue;
      const r = 0.1 + rng() * 0.08;
      const len = 1.8 + rng() * 1.8;
      const yaw = rng() * Math.PI;
      b.cyl('beach', lx, r * 0.9, lz, r, len, rng() < 0.5 ? 0xa38a6b : 0x8b7355, 0, Math.PI / 2, yaw);
      b.cyl('beach', lx + Math.cos(yaw) * 0.3, r * 2.2, lz - Math.sin(yaw) * 0.3, r * 0.45, 0.55, 0x8b7355, 0.5, 0, yaw);
      ctx.collision.add({ x: lx - 0.9, y: 0, z: lz - 0.9 }, { x: lx + 0.9, y: 0.3, z: lz + 0.9 }, 'furniture', { blocksSight: false });
    }
  });

  // beach volleyball court on the south sand
  for (let t = -120; t <= 120; t += 8) {
    const [cx, cz] = beachAt(0, t, 0);
    if (Math.abs(t - pierX) < 14 || !ctx.free(cx, cz, 6.5)) continue;
    for (const sx of [-1, 1]) b.cyl('beach', cx + sx * 3.4, 0, cz, 0.06, 2.45, 0xf2efe6);
    b.box('beach', cx, 2.2, cz, 6.8, 0.07, 0.05, 0xf8f8f8);
    b.box('beach', cx, 1.32, cz, 6.8, 0.07, 0.05, 0xf8f8f8);
    for (let k = -6; k <= 6; k++) b.box('beach', cx + k * 0.52, 1.32, cz, 0.025, 0.95, 0.025, 0xe8e8e8, 0, false);
    for (const [lx, lz, w, dd] of [[0, -4.2, 9, 0.1], [0, 4.2, 9, 0.1], [-4.5, 0, 0.1, 8.5], [4.5, 0, 0.1, 8.5]] as const) b.decal('beach', cx + lx, 0, cz + lz, w, 0.01, dd, 0xfff8e8);
    ctx.collision.add({ x: cx - 3.5, y: 0, z: cz - 0.1 }, { x: cx - 3.3, y: 2.4, z: cz + 0.1 }, 'furniture', { blocksSight: false });
    ctx.collision.add({ x: cx + 3.3, y: 0, z: cz - 0.1 }, { x: cx + 3.5, y: 2.4, z: cz + 0.1 }, 'furniture', { blocksSight: false });
    break;
  }

  buildPier(ctx, pierX);
}

function buildPier(ctx: CoastCtx, x0: number): void {
  const { b, collision } = ctx;
  const zStart = ISLAND_HALF - 11.6;
  const zEnd = ISLAND_HALF + 34;
  const wood = [0x9a6a42, 0x8a5c38, 0xa8764a];
  // stairs from the sand up to the deck
  const stairD = 0.6;
  for (let i = 0; i < 4; i++) {
    const z0 = zStart + i * stairD;
    b.box('beach', x0, 0, z0 + stairD / 2, PIER_W + 0.3, 0.15 * (i + 1), stairD, 0x8a5c38);
    collision.add({ x: x0 - PIER_W / 2, y: 0, z: z0 }, { x: x0 + PIER_W / 2, y: 0.15 * (i + 1), z: z0 + stairD }, 'furniture', { blocksSight: false });
  }
  const deckZ0 = zStart + 4 * stairD;
  // planks
  const plank = 0.7;
  for (let z = deckZ0, i = 0; z < zEnd; z += plank, i++) {
    const len = Math.min(plank, zEnd - z);
    b.box('beach', x0, PIER_TOP - 0.16, z + len / 2, PIER_W, 0.16, len - 0.04, wood[i % 3] as number);
  }
  collision.add({ x: x0 - PIER_W / 2, y: 0, z: deckZ0 }, { x: x0 + PIER_W / 2, y: PIER_TOP, z: zEnd }, 'furniture', { blocksSight: false });
  // stringers + posts + rails
  for (const sx of [-1, 1]) {
    b.box('beach', x0 + sx * (PIER_W / 2 - 0.12), PIER_TOP - 0.46, (deckZ0 + zEnd) / 2, 0.16, 0.3, zEnd - deckZ0, 0x5e3f28);
    for (let z = deckZ0 + 0.4; z < zEnd; z += 3.4) {
      b.cyl('beach', x0 + sx * (PIER_W / 2 - 0.1), -1.6, z, 0.17, 1.6 + PIER_TOP + 1.0, 0x5e3f28);
      b.cyl('beach', x0 + sx * (PIER_W / 2 - 0.1), PIER_TOP + 1.0, z, 0.2, 0.08, 0x3c2a1c);
    }
    b.box('beach', x0 + sx * (PIER_W / 2 - 0.1), PIER_TOP + 1.0, (deckZ0 + zEnd) / 2, 0.1, 0.08, zEnd - deckZ0, 0x7a5230);
    b.box('beach', x0 + sx * (PIER_W / 2 - 0.1), PIER_TOP + 0.55, (deckZ0 + zEnd) / 2, 0.06, 0.06, zEnd - deckZ0, 0x7a5230);
    // invisible side walls keep the cat on the boards
    collision.add({ x: x0 + sx * (PIER_W / 2 + 0.05) - 0.1, y: 0, z: deckZ0 }, { x: x0 + sx * (PIER_W / 2 + 0.05) + 0.1, y: 4, z: zEnd }, 'wall', { blocksSight: false });
  }
  collision.add({ x: x0 - PIER_W / 2, y: 0, z: zEnd }, { x: x0 + PIER_W / 2, y: 4, z: zEnd + 0.3 }, 'wall', { blocksSight: false });
  // end-of-pier lamp post and ladder
  b.cyl('beach', x0 + 1.7, PIER_TOP, zEnd - 0.4, 0.06, 2.6, 0x2a2e38);
  b.glow('beach', x0 + 1.7, PIER_TOP + 2.75, zEnd - 0.4, 0.2, 0xfff0b0);
  // moored boats: one tied up on each side of the pier head
  boat(ctx, x0 + PIER_W / 2 + 2.0, -0.45, zEnd - 7, 0.05, true);
  boat(ctx, x0 - PIER_W / 2 - 1.6, -0.45, zEnd - 16, -0.12, false);
  for (const [bx, bz] of [[x0 + PIER_W / 2 - 0.1, zEnd - 7], [x0 - PIER_W / 2 + 0.1, zEnd - 16]] as const) b.cyl('beach', bx, PIER_TOP, bz, 0.09, 0.3, 0x2a2e38);
}

/** Docks: mooring bollards + rope coils along the quay, a ship alongside, floating dock fenders. */
export function buildQuay(ctx: CoastCtx): void {
  const { b, scene } = ctx;
  const quayX = HALF + 9.2;
  const shipZ = 138;
  for (let z = 62; z < WORLD_MAX_X - 12; z += 8) {
    if (z > 188) break;
    b.cyl('docks', quayX, 0, z, 0.22, 0.62, 0x2a2e38);
    b.cyl('docks', quayX, 0.62, z, 0.3, 0.1, 0xf1c40f);
    if (z % 16 === 6) b.cyl('docks', quayX - 0.9, 0, z + 1.1, 0.5, 0.22, 0xc9a66b); // rope coil
    ctx.collision.add({ x: quayX - 0.3, y: 0, z: z - 0.3 }, { x: quayX + 0.3, y: 0.7, z: z + 0.3 }, 'furniture', { blocksSight: false });
    if (Math.abs(z - shipZ) < 22 && (z - 62) % 16 === 0) {
      // mooring line to the hull
      const dx = ISLAND_HALF + 1.4 - quayX;
      const dy = 2.4;
      const len = Math.hypot(dx, dy);
      b.push('cyl', 'docks', quayX + dx / 2, 0.62 + dy / 2, z, 0.045, len, 0.045, 0x4a3a2a, 0, 0, Math.atan2(-dx, dy));
    }
  }
  // fenders (tyres) on the quay edge
  for (let z = 70; z < 188; z += 16) b.cyl('docks', ISLAND_HALF - 1.0, 0.1, z, 0.34, 0.3, 0x1a1a1f);

  // ship: hull loft + superstructure + deck cargo
  const cm = new ColoredMesh();
  const L = 54;
  const W = 11;
  const D = 7.2;
  cm.add(hullGeometry(L, W, D, 0x8c2a2a, 0x2c3e55, 0xe9e4d8));
  cm.box(W * 0.9, 0.15, L * 0.84, 0, D * 0.82, -L * 0.05, 0x6a5a48); // main deck
  cm.box(7.6, 4.6, 8.5, 0, D * 0.82, -L * 0.36, 0xece6da); // aft castle
  cm.box(8.2, 0.3, 9.1, 0, D * 0.82 + 4.6, -L * 0.36, 0xd1473b);
  cm.box(6.4, 2.4, 3.4, 0, D * 0.82 + 4.9, -L * 0.34, 0xece6da); // bridge
  cm.box(6.6, 0.8, 3.5, 0, D * 0.82 + 5.8, -L * 0.34, 0x2a3a4c); // bridge windows band
  cm.cyl(1.3, 4.5, 0, D * 0.82 + 5.2, -L * 0.42, 0xd1473b, 12);
  cm.cyl(1.32, 0.6, 0, D * 0.82 + 9.1, -L * 0.42, 0x1b1b22, 12);
  cm.cyl(0.12, 6.5, 0, D * 0.82 + 7.0, -L * 0.3, 0x8a8f96, 6);
  const colors = [0xc0392b, 0x2471a3, 0x1e8449, 0xd68910, 0x7d3c98, 0x839192];
  for (let i = 0; i < 6; i++) {
    for (const sx of [-1, 1]) {
      const stack = 1 + ((i + (sx > 0 ? 1 : 0)) % 3);
      for (let k = 0; k < stack; k++) cm.box(2.5, 2.6, 6.1, sx * 2.9, D * 0.82 + 0.15 + k * 2.6, -L * 0.08 + i * 6.4 - 8, colors[(i * 2 + k + (sx > 0 ? 3 : 0)) % colors.length] as number);
    }
  }
  cm.box(0.9, 8, 0.9, 0, D * 0.82, L * 0.34, 0xf1c40f); // foredeck crane mast
  cm.box(0.5, 0.5, 9, 0, D * 0.82 + 8, L * 0.34 + 3.5, 0xf1c40f);
  const mesh = cm.build(scene, ctx.vcMat);
  if (mesh) mesh.position.set(ISLAND_HALF + W / 2 + 0.2, -2.9, shipZ);
}

/** Forklift built from instanced boxes + wheels (static, with a solid collider). */
export function addForklift(ctx: CoastCtx, chunk: string, x: number, z: number, yaw: number): void {
  const { b } = ctx;
  const cs = Math.cos(yaw);
  const sn = Math.sin(yaw);
  const at = (lx: number, lz: number): [number, number] => [x + lx * cs + lz * sn, z - lx * sn + lz * cs];
  const part = (lx: number, lz: number, y0: number, w: number, h: number, dd: number, c: number): void => {
    const [px, pz] = at(lx, lz);
    b.box(chunk, px, y0, pz, w, h, dd, c, yaw);
  };
  const yellow = 0xf2b705;
  part(0, -0.35, 0.3, 1.15, 0.65, 1.7, yellow); // body
  part(0, -1.1, 0.95, 1.1, 0.5, 0.5, 0x2a2e38); // counterweight
  part(0, 0.25, 0.3, 0.95, 0.5, 0.9, yellow);
  for (const sx of [-1, 1]) {
    for (const sz of [-0.3, -0.85]) part(sx * 0.5, sz - 0.1, 0.95, 0.06, 1.15, 0.06, 0x2a2e38); // cab posts
    part(sx * 0.42, 0.95, 0.15, 0.08, 2.4, 0.08, 0x3c4452); // mast
    part(sx * 0.35, 1.45, 0.06, 0.12, 0.06, 1.0, 0x3c4452); // forks
    for (const sz of [0.4, -1.0]) {
      const [wx, wz] = at(sx * 0.58, sz);
      b.cyl(chunk, wx, 0, wz, 0.3, 0.2, 0x16161c, 0, Math.PI / 2, yaw);
    }
  }
  part(0, -0.6, 2.1, 1.15, 0.07, 1.1, 0x2a2e38); // cab roof
  const swap = Math.abs(sn) > 0.7;
  const hw = (swap ? 3.0 : 1.4) / 2;
  const hd = (swap ? 1.4 : 3.0) / 2;
  ctx.collision.add({ x: x - hw, y: 0, z: z - hd }, { x: x + hw, y: 2.2, z: z + hd }, 'furniture', { blocksSight: false });
}

/** Stack of oil drums: a ring of barrels with a second layer on top. */
export function addBarrels(ctx: CoastCtx, chunk: string, x: number, z: number): void {
  const { b, rng } = ctx;
  const colors = [0xc0392b, 0x2471a3, 0x1e8449, 0xd68910, 0x6b7a8a];
  const spots: [number, number][] = [[0, 0], [0.72, 0.1], [-0.7, 0.05], [0.3, 0.7], [-0.3, -0.68]];
  spots.forEach(([ox, oz], i) => {
    if (i > 2 && rng() < 0.4) return;
    const c = colors[Math.floor(rng() * colors.length)] as number;
    b.cyl(chunk, x + ox, 0, z + oz, 0.32, 0.92, c);
    b.cyl(chunk, x + ox, 0.62, z + oz, 0.335, 0.05, 0x2a2e38);
    b.cyl(chunk, x + ox, 0.92, z + oz, 0.3, 0.04, 0x2a2e38);
  });
  const c = colors[Math.floor(rng() * colors.length)] as number;
  b.cyl(chunk, x + 0.35, 0.92, z + 0.05, 0.32, 0.92, c);
  ctx.collision.add({ x: x - 1.05, y: 0, z: z - 1.0 }, { x: x + 1.05, y: 1.85, z: z + 1.05 }, 'furniture', { blocksSight: false });
}
