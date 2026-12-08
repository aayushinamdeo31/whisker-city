import { BEACH_DEPTH, GRID, HALF, ISLAND_HALF, QUAY_Z0, QUAY_Z1, ROAD_HALF_W, TILE } from '../../core/constants';
import { RoadGraph, tileCenterX, tileCenterZ, worldToTile, type RoadTile } from '../RoadGraph';
import { districtOfTile } from './buildCityLayout';

/**
 * Engine-neutral ground plan (ADR-002 M3a): everything flat in the city expressed as quads + colliders, derived from
 * the same road graph / constants the three builder uses. Renderers turn the quads into meshes (Babylon: one merged
 * mesh per material); the plan also supplies the kerb colliders and `groundAt` for gameplay. Pure data, no engine imports.
 */

/** Height of the raised sidewalk slab above the asphalt (same as Sidewalks.KERB_H). */
export const KERB = 0.15;
const T = TILE / 2;
/** Deterministic 0..1 hash of a lot tile (decides yards vs paving). */
const lotHash = (c: number, r: number): number => (Math.imul((c * 73856093) ^ (r * 19349663), 0x9e3779b1) >>> 0) % 1000 / 1000;
const A = ROAD_HALF_W;

/** What a quad is made of (one merged mesh per kind). */
export type SurfaceKind = 'asphalt' | 'slab' | 'kerb' | 'flat' | 'concrete' | 'yard' | 'grass' | 'sand' | 'mark' | 'markY';

/** A planar quad, corners in winding order seen from above/outside (counter-clockwise). Coordinates are [x, y, z] x4 flattened. */
export interface Surface {
  kind: SurfaceKind;
  /** 12 numbers: four corners. */
  p: readonly number[];
  /** Outward normal (0,1,0 for tops). */
  n: readonly [number, number, number];
}

/** Axis-aligned collider box produced by the plan. */
export interface PlanCollider {
  min: { x: number; y: number; z: number };
  max: { x: number; y: number; z: number };
}

/** Result of `buildGroundPlan`. */
export interface GroundPlan {
  surfaces: Surface[];
  colliders: PlanCollider[];
  roads: RoadGraph;
  /** True when (x, z) stands on a raised sidewalk slab. */
  onSlab(x: number, z: number): boolean;
  /** Ground height under (x, z): KERB on slabs, else 0. */
  groundAt(x: number, z: number): number;
}

type Cell = 'asphalt' | 'slab' | 'flat';

const topQuad = (kind: SurfaceKind, x0: number, z0: number, x1: number, z1: number, y: number): Surface => ({
  kind,
  // counter-clockwise seen from +Y with x right, z towards the viewer: (x0,z1) -> (x1,z1) -> (x1,z0) -> (x0,z0)
  p: [x0, y, z1, x1, y, z1, x1, y, z0, x0, y, z0],
  n: [0, 1, 0],
});

/** A vertical quad along an axis-aligned edge from y=lo to y=hi facing (nx, nz). */
function wall(kind: SurfaceKind, ax: number, az: number, bx: number, bz: number, lo: number, hi: number, nx: number, nz: number): Surface {
  // order so the winding faces (nx, nz): a -> b along the edge, going down then up
  const flip = (bx - ax) * nz - (bz - az) * nx > 0;
  const [x0, z0, x1, z1] = flip ? [bx, bz, ax, az] : [ax, az, bx, bz];
  return { kind, p: [x0, lo, z0, x1, lo, z1, x1, hi, z1, x0, hi, z0], n: [nx, 0, nz] };
}

/** Is a road tile raised (straights, T-junctions, intersections), as in the three builder? Corners / dead ends stay flat. */
function slabbed(t: RoadTile | undefined): boolean {
  if (!t) return false;
  const [n, e, s, w] = t.open;
  const count = Number(n) + Number(e) + Number(s) + Number(w);
  return count >= 3 || (n && s && !e && !w) || (e && w && !n && !s);
}

/** Kind of cell (i, j) in {-1, 0, 1}^2 of a road tile. */
function cellOf(t: RoadTile, i: number, j: number): Cell {
  if (i === 0 && j === 0) return 'asphalt';
  const arm = i === 0 ? (j < 0 ? t.open[0] : t.open[2]) : j === 0 ? (i > 0 ? t.open[1] : t.open[3]) : null;
  if (arm) return 'asphalt';
  return slabbed(t) ? 'slab' : 'flat';
}

const span = (i: number): [number, number] => (i < 0 ? [-T, -A] : i === 0 ? [-A, A] : [A, T]);


/** Number of open arms of a tile. */
const armCount = (t: RoadTile): number => t.open.filter(Boolean).length;
const MARK_Y = 0.02;

/**
 * Road markings of one tile: per open arm a double-yellow centre line and white edge lines (starting after the zebra on
 * junction arms), zebra stripes across every arm of a junction tile. Arm k of DIRS order N,E,S,W points (0,-1),(1,0),(0,1),(-1,0).
 */
function addMarks(out: Surface[], t: RoadTile, cx: number, cz: number): void {
  const junction = armCount(t) >= 3;
  const dirs: [number, number][] = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  /** Rectangle in arm-local coordinates: `a` across the road, `d` distance along the arm from the tile centre. */
  const rect = (kind: SurfaceKind, dx: number, dz: number, a0: number, a1: number, d0: number, d1: number): void => {
    const px = -dz;
    const pz = dx;
    const xs = [cx + dx * d0 + px * a0, cx + dx * d1 + px * a1, cx + dx * d0 + px * a1, cx + dx * d1 + px * a0];
    const zs = [cz + dz * d0 + pz * a0, cz + dz * d1 + pz * a1, cz + dz * d0 + pz * a1, cz + dz * d1 + pz * a0];
    out.push(topQuad(kind, Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs), MARK_Y));
  };
  t.open.forEach((open, k) => {
    if (!open) return;
    const [dx, dz] = dirs[k] as [number, number];
    const start = junction ? A + 3.0 : t.type === 'corner' ? A : 0;
    rect('markY', dx, dz, -0.16, -0.06, start, T);
    rect('markY', dx, dz, 0.06, 0.16, start, T);
    if (t.type !== 'corner') {
      rect('mark', dx, dz, A - 0.3, A - 0.17, start, T);
      rect('mark', dx, dz, -A + 0.17, -A + 0.3, start, T);
    }
    if (junction) {
      for (let a = -A + 0.35; a < A - 0.3; a += 1.05) rect('mark', dx, dz, a, a + 0.55, A + 0.5, A + 2.3);
      rect('mark', dx, dz, 0.1, A - 0.3, A + 2.55, A + 2.9);
    }
  });
}

/** Builds the ground plan for the island (grid + beach ring). */
export function buildGroundPlan(roads: RoadGraph = new RoadGraph()): GroundPlan {
  const surfaces: Surface[] = [];
  const colliders: PlanCollider[] = [];
  const byTile = (c: number, r: number): RoadTile | undefined => roads.tile(roads.id(c, r));

  /** Kind of the cell on the far side of the edge of cell (i,j) of tile (c,r) in direction (di,dj). */
  const neighbour = (c: number, r: number, i: number, j: number, di: number, dj: number): Cell | 'lot' => {
    const ni = i + di;
    const nj = j + dj;
    if (ni >= -1 && ni <= 1 && nj >= -1 && nj <= 1) return cellOf(byTile(c, r) as RoadTile, ni, nj);
    const nt = byTile(c + di, r + dj);
    if (!nt) return 'lot';
    return cellOf(nt, ni < -1 ? 1 : ni > 1 ? -1 : ni, nj < -1 ? 1 : nj > 1 ? -1 : nj);
  };

  for (const t of roads.tiles) {
    const cx = tileCenterX(t.c);
    const cz = tileCenterZ(t.r);
    const raised = slabbed(t);
    // ---- surfaces per cell
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const cell = cellOf(t, i, j);
        const [x0, x1] = span(i);
        const [z0, z1] = span(j);
        if (cell === 'asphalt') surfaces.push(topQuad('asphalt', cx + x0, cz + z0, cx + x1, cz + z1, 0.004));
        else if (cell === 'flat') surfaces.push(topQuad('flat', cx + x0, cz + z0, cx + x1, cz + z1, 0.006));
        else {
          surfaces.push(topQuad('slab', cx + x0, cz + z0, cx + x1, cz + z1, KERB));
          // kerb faces towards anything that is not part of the slab
          const edges: [number, number, number, number, number, number][] = [
            [-1, 0, cx + x0, cz + z0, cx + x0, cz + z1],
            [1, 0, cx + x1, cz + z0, cx + x1, cz + z1],
            [0, -1, cx + x0, cz + z0, cx + x1, cz + z0],
            [0, 1, cx + x0, cz + z1, cx + x1, cz + z1],
          ];
          for (const [di, dj, ax, az, bx, bz] of edges) {
            if (neighbour(t.c, t.r, i, j, di, dj) !== 'slab') surfaces.push(wall('kerb', ax, az, bx, bz, 0, KERB, di, dj));
          }
        }
      }
    }
    // ---- road markings: double-yellow centre, white edge lines, zebra crossings on junction arms
    addMarks(surfaces, t, cx, cz);
    // ---- colliders for raised pavement: merge cells into rows, then rows with identical x-span
    if (raised) {
      const rows: { x0: number; x1: number; z0: number; z1: number }[] = [];
      for (let j = -1; j <= 1; j++) {
        let run: [number, number] | null = null;
        const flush = (): void => {
          if (run) rows.push({ x0: run[0], x1: run[1], z0: span(j)[0], z1: span(j)[1] });
          run = null;
        };
        for (let i = -1; i <= 1; i++) {
          if (cellOf(t, i, j) === 'slab') {
            const [a, b] = span(i);
            run = run ? [run[0], b] : [a, b];
          } else flush();
        }
        flush();
      }
      const merged: typeof rows = [];
      for (const r of rows) {
        const prev = merged.find((m) => m.x0 === r.x0 && m.x1 === r.x1 && m.z1 === r.z0);
        if (prev) prev.z1 = r.z1;
        else merged.push({ ...r });
      }
      for (const m of merged) colliders.push({ min: { x: cx + m.x0, y: 0, z: cz + m.z0 }, max: { x: cx + m.x1, y: KERB, z: cz + m.z1 } });
    }
  }

  // ---- lots: every non-road tile of the grid
  for (let r = 0; r < GRID; r++) {
    for (let c = 0; c < GRID; c++) {
      if (byTile(c, r)) continue;
      const d = districtOfTile(c, r);
      const kind: SurfaceKind = d === 'docks' ? 'yard' : d === 'heights' || (d === 'downtown' && lotHash(c, r) < 0.4) ? 'grass' : 'concrete';
      surfaces.push(topQuad(kind, tileCenterX(c) - T, tileCenterZ(r) - T, tileCenterX(c) + T, tileCenterZ(r) + T, 0));
    }
  }
  // ---- beach ring (sand) plus a sloping skirt into the water
  const E = ISLAND_HALF;
  const sand = (x0: number, z0: number, x1: number, z1: number): void => {
    surfaces.push(topQuad('sand', x0, z0, x1, z1, 0));
  };
  sand(-E, -E, E, -HALF);
  sand(-E, HALF, E, E);
  sand(-E, -HALF, -HALF, HALF);
  // docks quay: the east beach between QUAY_Z0 and QUAY_Z1 is port yard (concrete) up to the water, with a vertical quay face
  sand(HALF, -HALF, E, QUAY_Z0);
  sand(HALF, QUAY_Z1, E, HALF);
  surfaces.push(topQuad('yard', HALF, QUAY_Z0, E, QUAY_Z1, 0));
  surfaces.push(wall('kerb', E, QUAY_Z0, E, QUAY_Z1, -1, 0, 1, 0));
  const SLOPE = 7;
  const DEPTH = -1.0;
  // outward sloping quads (normal tilted up/outward is approximated by +Y)
  const slope = (ax: number, az: number, bx: number, bz: number, nx: number, nz: number): void => {
    const ox = nx * SLOPE;
    const oz = nz * SLOPE;
    const flip = (bx - ax) * nz - (bz - az) * nx > 0; // keep +Y facing winding
    const p = flip
      ? [bx, 0, bz, ax, 0, az, ax + ox, DEPTH, az + oz, bx + ox, DEPTH, bz + oz]
      : [ax, 0, az, bx, 0, bz, bx + ox, DEPTH, bz + oz, ax + ox, DEPTH, az + oz];
    surfaces.push({ kind: 'sand', p, n: [0, 1, 0] });
  };
  slope(-E, -E, E, -E, 0, -1);
  slope(-E, E, E, E, 0, 1);
  slope(-E, -E, -E, E, -1, 0);
  slope(E, -E, E, QUAY_Z0, 1, 0);
  slope(E, QUAY_Z1, E, E, 1, 0);
  // below the quay: seabed at the bottom of the quay face instead of a beach skirt
  surfaces.push(topQuad('sand', E, QUAY_Z0, E + SLOPE, QUAY_Z1, DEPTH));
  void BEACH_DEPTH;

  const onSlab = (x: number, z: number): boolean => {
    const c = worldToTile(x);
    const r = worldToTile(z);
    const t = byTile(c, r);
    if (!t || !slabbed(t)) return false;
    const lx = x - tileCenterX(c);
    const lz = z - tileCenterZ(r);
    const i = lx < -A ? -1 : lx > A ? 1 : 0;
    const j = lz < -A ? -1 : lz > A ? 1 : 0;
    return cellOf(t, i, j) === 'slab';
  };
  return { surfaces, colliders, roads, onSlab, groundAt: (x, z) => (onSlab(x, z) ? KERB : 0) };
}
