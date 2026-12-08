import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { makeCanvas, mulberry32 } from '../core/util';
import { ROAD_HALF_W, TILE } from '../core/constants';
import type { CollisionSystem } from '../systems/CollisionSystem';
import { RoadGraph, isRoadTile, tileCenterX, tileCenterZ, worldToTile, type RoadTile } from './RoadGraph';

/** Height of the raised sidewalk slab (kerb) above the asphalt. */
export const KERB_H = 0.15;
const T = TILE / 2;
const A = ROAD_HALF_W;
const FILLET = 1.6;
const BAY_DEPTH = 2.3;
const BAY_LEN = 4.8;

/** A parking bay notched into a sidewalk: world rect (x0..x1, z0..z1) plus the kerb side it opens to. */
export interface Bay {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  /** Road axis the bay runs along ('x' = a horizontal road). */
  axis: 'x' | 'z';
  /** Direction from the bay towards the road centreline. */
  towardRoad: { x: number; z: number };
  tile: RoadTile;
}

type Pt = [number, number];

/** One slab piece: polygon in tile-local (x, z) plus its bounding box for the collider. */
interface Piece {
  poly: Pt[];
  box: [number, number, number, number];
  /** Colliders replacing `box` when the piece has a bay carved out. */
  extra?: [number, number, number, number][];
}

const rect = (x0: number, x1: number, z0: number, z1: number): Piece => ({ poly: [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], box: [x0, x1, z0, z1] });

function fillet(sx: number, sz: number): Piece {
  const poly: Pt[] = [[sx * T, sz * T], [sx * T, sz * A], [sx * (A + FILLET), sz * A]];
  const cx = sx * (A + FILLET);
  const cz = sz * (A + FILLET);
  const n = 6;
  for (let i = 1; i < n; i++) {
    const th = (i / n) * (Math.PI / 2);
    poly.push([cx + FILLET * -sx * Math.sin(th), cz + FILLET * -sz * Math.cos(th)]);
  }
  poly.push([sx * A, sz * (A + FILLET)], [sx * A, sz * T]);
  const bx: Pt = sx > 0 ? [A, T] : [-T, -A];
  const bz: Pt = sz > 0 ? [A, T] : [-T, -A];
  return { poly, box: [bx[0], bx[1], bz[0], bz[1]] };
}

/** Slab pieces for a road tile (empty for corner tiles, whose asphalt is curved). */
function piecesFor(t: RoadTile, bays: Bay[], rng: () => number, avoid: (x: number, z: number) => boolean): Piece[] {
  const [n, e, s, w] = t.open;
  const count = Number(n) + Number(e) + Number(s) + Number(w);
  const cx = tileCenterX(t.c);
  const cz = tileCenterZ(t.r);
  if (count === 4) return [fillet(1, 1), fillet(1, -1), fillet(-1, 1), fillet(-1, -1)];
  if (count === 3) {
    if (!n) return [rect(-T, T, -T, -A), fillet(1, 1), fillet(-1, 1)];
    if (!s) return [rect(-T, T, A, T), fillet(1, -1), fillet(-1, -1)];
    if (!e) return [rect(A, T, -T, T), fillet(-1, 1), fillet(-1, -1)];
    return [rect(-T, -A, -T, T), fillet(1, 1), fillet(1, -1)];
  }
  if (count !== 2 || (n && !s) || (e && !w) || (s && !n) || (w && !e)) return []; // corners / dead ends: left flat
  const vertical = n && s;
  const out: Piece[] = [];
  for (const side of [-1, 1] as const) {
    // bay candidate along the side
    let notch: [number, number] | null = null;
    if (rng() < 0.62) {
      const first = rng() < 0.5;
      const z0 = first ? -T + 1.4 : 3.6;
      const lo = z0;
      const hi = z0 + BAY_LEN;
      const wx = vertical ? cx + side * (A + BAY_DEPTH / 2) : cx + (lo + hi) / 2;
      const wz = vertical ? cz + (lo + hi) / 2 : cz + side * (A + BAY_DEPTH / 2);
      if (!avoid(wx, wz)) {
        notch = [lo, hi];
        const lx0 = side > 0 ? A : -A - BAY_DEPTH;
        const lx1 = side > 0 ? A + BAY_DEPTH : -A;
        if (vertical) bays.push({ x0: cx + lx0, x1: cx + lx1, z0: cz + lo, z1: cz + hi, axis: 'z', towardRoad: { x: -side, z: 0 }, tile: t });
        else bays.push({ x0: cx + lo, x1: cx + hi, z0: cz + lx0, z1: cz + lx1, axis: 'x', towardRoad: { x: 0, z: -side }, tile: t });
      }
    }
    // build in (u = lateral, v = along) then map to (x, z)
    const map = (u: number, v: number): Pt => (vertical ? [u, v] : [v, u]);
    const u0 = side > 0 ? A : -T;
    const u1 = side > 0 ? T : -A;
    if (!notch) {
      const a = map(u0, -T);
      const b = map(u1, T);
      out.push(rect(Math.min(a[0], b[0]), Math.max(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[1], b[1])));
      continue;
    }
    const [lo, hi] = notch;
    const inner = side > 0 ? A : -A; // kerb line
    const deep = side > 0 ? A + BAY_DEPTH : -A - BAY_DEPTH;
    const outer = side > 0 ? T : -T;
    // polygon: outer rail, then along the kerb with the bay carved out
    const uv: Pt[] = [[outer, -T], [outer, T], [inner, T], [inner, hi], [deep, hi], [deep, lo], [inner, lo], [inner, -T]];
    // the bay may sit at either end; keep vertices ordered along v by sorting the carve into place
    const carved: Piece = { poly: uv.map(([u, v]) => map(u, v)), box: [0, 0, 0, 0] };
    out.push(carved);
    // colliders: before / after the bay full width, behind the bay only beyond its depth
    const pieces: [number, number, number, number][] = [];
    const rr = (ua: number, ub: number, va: number, vb: number): void => {
      const a = map(Math.min(ua, ub), va);
      const b = map(Math.max(ua, ub), vb);
      pieces.push([Math.min(a[0], b[0]), Math.max(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[1], b[1])]);
    };
    if (lo > -T + 0.01) rr(u0, u1, -T, lo);
    if (hi < T - 0.01) rr(u0, u1, hi, T);
    rr(side > 0 ? deep : outer, side > 0 ? outer : deep, lo, hi);
    carved.extra = pieces;
  }
  return out;
}

function pavers(): THREE.CanvasTexture {
  const [c, g] = makeCanvas(256, 256);
  g.fillStyle = '#cdc4b4';
  g.fillRect(0, 0, 256, 256);
  const r = mulberry32(21);
  for (let y = 0; y < 2; y++) {
    for (let x = 0; x < 2; x++) {
      g.fillStyle = `rgba(${r() < 0.5 ? '255,250,235' : '120,100,80'},${0.06 + r() * 0.07})`;
      g.fillRect(x * 128, y * 128, 128, 128);
    }
  }
  g.strokeStyle = 'rgba(90,76,62,0.5)';
  g.lineWidth = 3;
  g.strokeRect(1.5, 1.5, 253, 253);
  g.beginPath();
  g.moveTo(128, 0);
  g.lineTo(128, 256);
  g.moveTo(0, 128);
  g.lineTo(256, 128);
  g.stroke();
  for (let i = 0; i < 90; i++) {
    g.fillStyle = `rgba(90,76,62,${0.05 + r() * 0.08})`;
    g.fillRect(r() * 256, r() * 256, 2 + r() * 4, 2 + r() * 4);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.repeat.set(1 / 4, 1 / 4); // one 256 px sheet = 4 x 4 m (2 m slabs)
  return t;
}

export interface SidewalkResult {
  bays: Bay[];
  /** True when (x, z) stands on a raised sidewalk slab (not asphalt, not a parking bay). */
  onSlab(x: number, z: number): boolean;
}

/**
 * Raised sidewalks: for every road tile, the area outside the asphalt becomes an extruded slab
 * (top at KERB_H) with a stone-coloured kerb face. All slabs merge into two static meshes; each
 * piece also gets a 0.15 m collider ('furniture' kind: the cat steps up, Rapier cars bump, the
 * camera ignores it) so props and pickups land on top via groundHeight.
 */
export function buildSidewalks(scene: THREE.Scene, roads: RoadGraph, collision: CollisionSystem, gradient: THREE.Texture, avoid: (x: number, z: number) => boolean): SidewalkResult {
  const rng = mulberry32(0x51de);
  const bays: Bay[] = [];
  const tops: THREE.BufferGeometry[] = [];
  const sides: THREE.BufferGeometry[] = [];
  const BOTTOM = -0.03;

  const slabbed = (c: number, r: number): boolean => {
    if (!isRoadTile(c, r)) return false;
    const t = roads.tile(roads.id(c, r));
    if (!t) return false;
    const [n, e, s, w] = t.open;
    const count = Number(n) + Number(e) + Number(s) + Number(w);
    return count >= 3 || (n && s && !e && !w) || (e && w && !n && !s);
  };

  for (const t of roads.tiles) {
    const cx = tileCenterX(t.c);
    const cz = tileCenterZ(t.r);
    for (const piece of piecesFor(t, bays, rng, avoid)) {
      // polygon orientation: make it counter-clockwise seen from above (x right, z down => signed area < 0)
      const poly = piece.poly.slice();
      let area = 0;
      for (let i = 0; i < poly.length; i++) {
        const [x0, z0] = poly[i] as Pt;
        const [x1, z1] = poly[(i + 1) % poly.length] as Pt;
        area += x0 * z1 - x1 * z0;
      }
      if (area > 0) poly.reverse(); // now area < 0: up-facing triangles use the order produced below
      const tri = THREE.ShapeUtils.triangulateShape(poly.map((p) => new THREE.Vector2(p[0], p[1])), []);
      const pos: number[] = [];
      const uv: number[] = [];
      for (const [i, j, k] of tri) {
        for (const idx of [i, k, j]) {
          const p = poly[idx as number] as Pt;
          pos.push(cx + p[0], KERB_H, cz + p[1]);
          uv.push(cx + p[0], cz + p[1]);
        }
      }
      const top = new THREE.BufferGeometry();
      top.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      top.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      top.computeVertexNormals();
      // ensure up-facing
      if ((top.getAttribute('normal') as THREE.BufferAttribute).getY(0) < 0) {
        const p = top.getAttribute('position') as THREE.BufferAttribute;
        for (let i = 0; i < p.count; i += 3) {
          const ax = p.getX(i + 1);
          const ay = p.getY(i + 1);
          const az = p.getZ(i + 1);
          p.setXYZ(i + 1, p.getX(i + 2), p.getY(i + 2), p.getZ(i + 2));
          p.setXYZ(i + 2, ax, ay, az);
        }
        top.computeVertexNormals();
      }
      tops.push(top);

      // kerb faces (skip edges buried against a neighbouring road tile's slab)
      const sp: number[] = [];
      const sn: number[] = [];
      for (let i = 0; i < poly.length; i++) {
        const [x0, z0] = poly[i] as Pt;
        const [x1, z1] = poly[(i + 1) % poly.length] as Pt;
        const onEdge = (cond: boolean, dc: number, dr: number): boolean => cond && slabbed(t.c + dc, t.r + dr);
        if (onEdge(Math.abs(x0 - T) < 1e-4 && Math.abs(x1 - T) < 1e-4, 1, 0)) continue;
        if (onEdge(Math.abs(x0 + T) < 1e-4 && Math.abs(x1 + T) < 1e-4, -1, 0)) continue;
        if (onEdge(Math.abs(z0 - T) < 1e-4 && Math.abs(z1 - T) < 1e-4, 0, 1)) continue;
        if (onEdge(Math.abs(z0 + T) < 1e-4 && Math.abs(z1 + T) < 1e-4, 0, -1)) continue;
        // outward edge normal for an area<0 polygon in (x,z)
        const dx = x1 - x0;
        const dz = z1 - z0;
        const len = Math.hypot(dx, dz) || 1;
        const nx = -dz / len;
        const nz = dx / len;
        const a: Pt = [cx + x0, cz + z0];
        const b: Pt = [cx + x1, cz + z1];
        const quad = [
          [a[0], KERB_H, a[1]], [b[0], KERB_H, b[1]], [b[0], BOTTOM, b[1]],
          [a[0], KERB_H, a[1]], [b[0], BOTTOM, b[1]], [a[0], BOTTOM, a[1]],
        ];
        // winding check against desired normal
        const e1 = [quad[1]![0]! - quad[0]![0]!, 0, quad[1]![2]! - quad[0]![2]!];
        const e2 = [0, quad[2]![1]! - quad[1]![1]!, 0];
        const cxn = e1[1]! * e2[2]! - e1[2]! * e2[1];
        const czn = e1[0]! * e2[1]! - e1[1]! * e2[0];
        const flip = cxn * nx + czn * nz < 0;
        const order = flip ? [0, 2, 1, 3, 5, 4] : [0, 1, 2, 3, 4, 5];
        for (const q of order) {
          sp.push(...(quad[q] as number[]));
          sn.push(nx, 0, nz);
        }
      }
      if (sp.length) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(sn, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((sp.length / 3) * 2), 2));
        sides.push(g);
      }

      const boxes = piece.extra ?? [piece.box];
      for (const [x0, x1, z0, z1] of boxes) {
        collision.add({ x: cx + x0, y: 0, z: cz + z0 }, { x: cx + x1, y: KERB_H, z: cz + z1 }, 'furniture', { blocksSight: false });
      }
    }
  }

  const topMat = new THREE.MeshToonMaterial({ color: 0xffffff, map: pavers(), gradientMap: gradient });
  const sideMat = new THREE.MeshToonMaterial({ color: 0xb9b2a4, gradientMap: gradient });
  for (const [geos, mat] of [[tops, topMat], [sides, sideMat]] as const) {
    const g = mergeGeometries(geos as THREE.BufferGeometry[], false);
    if (!g) continue;
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, mat);
    mesh.receiveShadow = true;
    scene.add(mesh);
  }

  return {
    bays,
    onSlab(x: number, z: number): boolean {
      const c = worldToTile(x);
      const r = worldToTile(z);
      if (!slabbed(c, r) || roads.onAsphalt(x, z)) return false;
      for (const b of bays) if (x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1) return false;
      return true;
    },
  };
}
