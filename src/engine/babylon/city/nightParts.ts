import type { LayoutDistrict } from '../../../world/layout/types';
import type { PartGeo } from './geometry';
import type { GlassPane } from './windows';

/** [linear r, g, b, weight] colours of lit windows per district, plus the share of panes that are lit. */
interface Palette {
  lit: number;
  colors: readonly (readonly [number, number, number, number])[];
}

const lin = (hex: number): [number, number, number] => [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255].map((v) => Math.pow(v, 2.2)) as [number, number, number];
const pal = (...c: [number, number][]): Palette['colors'] => c.map(([h, w]) => [...lin(h), w] as const);

const PALETTES: Record<LayoutDistrict, Palette> = {
  downtown: { lit: 0.5, colors: pal([0xffc46b, 0.5], [0xffe9b0, 0.25], [0xa8d8ff, 0.25]) },
  warrens: { lit: 0.55, colors: pal([0xff3fa4, 0.25], [0x3de8ff, 0.25], [0xb06bff, 0.15], [0xffb347, 0.35]) },
  heights: { lit: 0.42, colors: pal([0xffc070, 0.75], [0xffe2a8, 0.25]) },
  docks: { lit: 0.32, colors: pal([0xffd9a0, 0.6], [0xbfe8ff, 0.4]) },
  beach: { lit: 0.3, colors: pal([0xffd9a0, 1]) },
};

/** Per-building lit share of its windows, 40-70 % (the district only decides the colours). */
function litFraction(rnd: () => number): number {
  return 0.4 + rnd() * 0.3;
}

/**
 * Fallback lit windows for buildings whose glass could not be detected: a grid of emissive quads (1.3 x 1.4 m every
 * 3 x 3.2 m, from 1.8 m up) on the four faces of the footprint box, 5 cm off the wall, in world space.
 */
export function fallbackWindows(
  min: { x: number; y: number; z: number },
  max: { x: number; y: number; z: number },
  district: LayoutDistrict,
  rnd: () => number,
): PartGeo | null {
  const p = PALETTES[district];
  const lit = litFraction(rnd);
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const quad = (ox: number, oy: number, oz: number, ux: number, uz: number, nx: number, nz: number, c: readonly number[], b: number): void => {
    const base = pos.length / 3;
    const w = 1.3, h = 1.4;
    pos.push(ox, oy, oz, ox + ux * w, oy, oz + uz * w, ox + ux * w, oy + h, oz + uz * w, ox, oy + h, oz);
    for (let k = 0; k < 4; k++) { nor.push(nx, 0, nz); col.push((c[0] as number) * b, (c[1] as number) * b, (c[2] as number) * b, 1); }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  const colour = (): readonly number[] => {
    let pick = rnd();
    for (const cc of p.colors) { pick -= cc[3] as number; if (pick <= 0) return cc; }
    return p.colors[0] as readonly number[];
  };
  const face = (x0: number, z0: number, x1: number, z1: number, nx: number, nz: number): void => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const ux = (x1 - x0) / len, uz = (z1 - z0) / len;
    for (let t = 0.9; t + 1.3 < len - 0.5; t += 2.6) {
      for (let y = min.y + 1.5; y + 1.4 < max.y - 0.3; y += 3) {
        if (rnd() > lit) continue;
        quad(x0 + ux * t + nx * 0.05, y, z0 + uz * t + nz * 0.05, ux, uz, nx, nz, colour(), 0.75 + rnd() * 0.5);
      }
    }
  };
  // winding: counter-clockwise seen from outside, matching the glass panes (normals face outward)
  face(max.x, min.z, min.x, min.z, 0, -1);
  face(min.x, max.z, max.x, max.z, 0, 1);
  face(min.x, min.z, min.x, max.z, -1, 0);
  face(max.x, max.z, max.x, min.z, 1, 0);
  if (!pos.length) return null;
  return { material: null as never, pos: Float32Array.from(pos), nor: Float32Array.from(nor), uv: null, col: Float32Array.from(col), idx: Uint32Array.from(idx) };
}

/** Small deterministic generator (mulberry32). */
export function rng32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Lit window overlays for one building placement: a random share of the asset's glass panes, each in a palette colour
 * (asset space; the caller supplies the placement matrix). Returns null when nothing is lit.
 */
export function litWindows(panes: readonly GlassPane[], district: LayoutDistrict, rnd: () => number): PartGeo | null {
  const p = PALETTES[district];
  const chosen: { pane: GlassPane; c: readonly number[]; b: number }[] = [];
  let verts = 0;
  const lit = litFraction(rnd);
  for (const pane of panes) {
    if (rnd() > lit) continue;
    let pick = rnd();
    let c = p.colors[0] as readonly number[];
    for (const cc of p.colors) { pick -= cc[3] as number; if (pick <= 0) { c = cc; break; } }
    chosen.push({ pane, c, b: 0.75 + rnd() * 0.5 });
    verts += pane.pos.length / 3;
  }
  if (!chosen.length) return null;
  const pos = new Float32Array(verts * 3);
  const nor = new Float32Array(verts * 3);
  const col = new Float32Array(verts * 4);
  const idx = new Uint32Array(verts);
  let o = 0;
  for (const { pane, c, b } of chosen) {
    const n = pane.pos.length / 3;
    pos.set(pane.pos, o * 3);
    nor.set(pane.nor, o * 3);
    for (let v = 0; v < n; v++) col.set([(c[0] as number) * b, (c[1] as number) * b, (c[2] as number) * b, 1], (o + v) * 4);
    for (let v = 0; v < n; v++) idx[o + v] = o + v;
    o += n;
  }
  return { material: null as never, pos, nor, uv: null, col, idx };
}

/** A glowing lamp bulb / neon tube: three crossed quads (visible from any side), colour in linear RGB, size in metres. */
export function bulb(x: number, y: number, z: number, rgb: readonly [number, number, number], size: number): PartGeo {
  const h = size / 2;
  const pos = new Float32Array([
    x - h, y, z - h, x + h, y, z - h, x + h, y, z + h, x - h, y, z + h,
    x - h, y - h, z, x + h, y - h, z, x + h, y + h, z, x - h, y + h, z,
    x, y - h, z - h, x, y - h, z + h, x, y + h, z + h, x, y + h, z - h,
  ]);
  const nor = new Float32Array(36);
  for (let v = 0; v < 4; v++) nor[v * 3 + 1] = 1;
  for (let v = 4; v < 8; v++) nor[v * 3 + 2] = 1;
  for (let v = 8; v < 12; v++) nor[v * 3] = 1;
  const col = new Float32Array(48);
  for (let v = 0; v < 12; v++) col.set([rgb[0], rgb[1], rgb[2], 1], v * 4);
  const idx = new Uint32Array(18);
  for (let q = 0; q < 3; q++) idx.set([q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3], q * 6);
  return { material: null as never, pos, nor, uv: null, col, idx };
}

/** A flat light pool decal on the ground (uv 0..1 for a radial gradient texture). */
export function pool(x: number, y: number, z: number, radius: number, rgb: readonly [number, number, number], strength: number): PartGeo {
  const pos = new Float32Array([x - radius, y, z - radius, x + radius, y, z - radius, x + radius, y, z + radius, x - radius, y, z + radius]);
  const nor = new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]);
  const uv = new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]);
  const col = new Float32Array(16);
  for (let v = 0; v < 4; v++) col.set([rgb[0] * strength, rgb[1] * strength, rgb[2] * strength, 1], v * 4);
  return { material: null as never, pos, nor, uv, col, idx: new Uint32Array([0, 2, 1, 0, 3, 2]) };
}

/** sRGB hex to linear rgb tuple. */
export const linear = lin;
