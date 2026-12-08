import * as THREE from 'three';
import { GRID, HALF, ROAD_HALF_W, ROAD_LINES, TILE } from '../core/constants';

/** Directions, clockwise starting at north (-Z). */
export const DIRS = [
  { name: 'N', dc: 0, dr: -1 },
  { name: 'E', dc: 1, dr: 0 },
  { name: 'S', dc: 0, dr: 1 },
  { name: 'W', dc: -1, dr: 0 },
] as const;

export type TileType = 'straight' | 'corner' | 'tjunction' | 'intersection';

export interface RoadTile {
  c: number;
  r: number;
  type: TileType;
  /** Quarter turns CLOCKWISE (seen from above) applied to the texture's base orientation. */
  rotation: number;
  /** Connection flags in DIRS order. */
  open: [boolean, boolean, boolean, boolean];
}

/**
 * Base orientation of each shipped road texture (looked at, not guessed):
 *   straight      - lane runs North-South
 *   corner        - road enters from the West and leaves to the South
 *   tjunction     - open West, East and South (closed on the North side)
 *   intersection  - open on all four sides
 * Indices are DIRS indices (0=N,1=E,2=S,3=W).
 */
const BASE_OPEN: Record<TileType, number[]> = {
  straight: [0, 2],
  corner: [3, 2],
  tjunction: [3, 1, 2],
  intersection: [0, 1, 2, 3],
};

export const tileCenterX = (c: number): number => (c + 0.5) * TILE - HALF;
export const tileCenterZ = (r: number): number => (r + 0.5) * TILE - HALF;
export const worldToTile = (v: number): number => Math.floor((v + HALF) / TILE);
export const inGrid = (c: number, r: number): boolean => c >= 0 && r >= 0 && c < GRID && r < GRID;
export const isRoadTile = (c: number, r: number): boolean => inGrid(c, r) && (ROAD_LINES.includes(c) || ROAD_LINES.includes(r));

function classify(c: number, r: number): RoadTile {
  const open = DIRS.map((d) => isRoadTile(c + d.dc, r + d.dr)) as [boolean, boolean, boolean, boolean];
  const idx = open.flatMap((v, i) => (v ? [i] : []));
  let type: TileType;
  if (idx.length >= 4) type = 'intersection';
  else if (idx.length === 3) type = 'tjunction';
  else if (idx.length === 2 && (idx[1] as number) - (idx[0] as number) === 2) type = 'straight';
  else if (idx.length === 2) type = 'corner';
  else type = 'straight'; // dead end: show a straight piece
  const want = new Set(idx);
  let rotation = 0;
  for (let k = 0; k < 4; k++) {
    const rotated = new Set(BASE_OPEN[type].map((d) => (d + k) % 4));
    if (rotated.size === want.size && [...rotated].every((d) => want.has(d))) {
      rotation = k;
      break;
    }
  }
  if (idx.length === 1) rotation = (idx[0] as number) % 2; // dead end along its only axis
  return { c, r, type, rotation, open };
}

export class RoadGraph {
  readonly tiles: RoadTile[] = [];
  private readonly byId = new Map<number, RoadTile>();
  private readonly positions = new Map<number, THREE.Vector3>();

  constructor() {
    for (let r = 0; r < GRID; r++) {
      for (let c = 0; c < GRID; c++) {
        if (!isRoadTile(c, r)) continue;
        const t = classify(c, r);
        this.tiles.push(t);
        this.byId.set(this.id(c, r), t);
        this.positions.set(this.id(c, r), new THREE.Vector3(tileCenterX(c), 0, tileCenterZ(r)));
      }
    }
  }

  id(c: number, r: number): number {
    return r * GRID + c;
  }

  get nodeCount(): number {
    return this.tiles.length;
  }

  tile(id: number): RoadTile | undefined {
    return this.byId.get(id);
  }

  pos(id: number): THREE.Vector3 {
    return this.positions.get(id) as THREE.Vector3;
  }

  neighbors(id: number): number[] {
    const t = this.byId.get(id);
    if (!t) return [];
    const out: number[] = [];
    DIRS.forEach((d, i) => {
      if (t.open[i]) out.push(this.id(t.c + d.dc, t.r + d.dr));
    });
    return out;
  }

  randomNode(): number {
    return this.idOf(this.tiles[Math.floor(Math.random() * this.tiles.length)] as RoadTile);
  }

  private idOf(t: RoadTile): number {
    return this.id(t.c, t.r);
  }

  /** Next patrol node: random neighbour, avoiding an immediate U-turn when possible. */
  randomNeighbor(id: number, avoid = -1): number {
    const n = this.neighbors(id);
    const options = n.filter((x) => x !== avoid);
    const list = options.length ? options : n;
    return list[Math.floor(Math.random() * list.length)] ?? id;
  }

  /** Nearest road tile to a world position. */
  nearestNode(x: number, z: number): number {
    const c0 = worldToTile(x);
    const r0 = worldToTile(z);
    if (isRoadTile(c0, r0)) return this.id(c0, r0);
    let best = -1;
    let bd = Infinity;
    for (const t of this.tiles) {
      const d = (tileCenterX(t.c) - x) ** 2 + (tileCenterZ(t.r) - z) ** 2;
      if (d < bd) {
        bd = d;
        best = this.idOf(t);
      }
    }
    return best;
  }

  /** Is (x,z) on drivable asphalt? */
  onAsphalt(x: number, z: number): boolean {
    const c = worldToTile(x);
    const r = worldToTile(z);
    const t = this.byId.get(this.id(c, r));
    if (!t) return false;
    const lx = x - tileCenterX(c);
    const lz = z - tileCenterZ(r);
    const hw = ROAD_HALF_W;
    if (Math.abs(lx) <= hw && Math.abs(lz) <= hw) return true;
    if (Math.abs(lx) <= hw && ((lz < 0 && t.open[0]) || (lz > 0 && t.open[2]))) return true;
    if (Math.abs(lz) <= hw && ((lx > 0 && t.open[1]) || (lx < 0 && t.open[3]))) return true;
    return false;
  }

  /** A* over the road graph (Manhattan heuristic). Returns node ids from `from` to `to` inclusive. */
  findPath(from: number, to: number): number[] {
    if (from === to) return [from];
    const open = new Set<number>([from]);
    const came = new Map<number, number>();
    const g = new Map<number, number>([[from, 0]]);
    const f = new Map<number, number>([[from, this.h(from, to)]]);
    while (open.size) {
      let cur = -1;
      let best = Infinity;
      for (const n of open) {
        const v = f.get(n) ?? Infinity;
        if (v < best) {
          best = v;
          cur = n;
        }
      }
      if (cur === to) {
        const path = [cur];
        while (came.has(cur)) {
          cur = came.get(cur) as number;
          path.push(cur);
        }
        return path.reverse();
      }
      open.delete(cur);
      for (const nb of this.neighbors(cur)) {
        const tentative = (g.get(cur) ?? 0) + 1;
        if (tentative < (g.get(nb) ?? Infinity)) {
          came.set(nb, cur);
          g.set(nb, tentative);
          f.set(nb, tentative + this.h(nb, to));
          open.add(nb);
        }
      }
    }
    return [from];
  }

  private h(a: number, b: number): number {
    return Math.abs((a % GRID) - (b % GRID)) + Math.abs(Math.floor(a / GRID) - Math.floor(b / GRID));
  }
}
