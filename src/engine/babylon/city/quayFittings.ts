import type { Material } from '@babylonjs/core/Materials/material';
import type { QuayFitting } from '../../../world/layout/types';
import type { PartGeo } from './geometry';
import type { MergeBucket } from './MergeBucket';
import { placementMatrix } from './geometry';
import { Matrix } from '@babylonjs/core/Maths/math.vector';

/** Closed vertical prism (flat-shaded sides, top cap) from y0 to y1 with `sides` facets. */
function prism(material: Material, radius: number, y0: number, y1: number, sides: number): PartGeo {
  const pos: number[] = [];
  const nor: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i < sides; i++) {
    const a0 = (i / sides) * Math.PI * 2;
    const a1 = ((i + 1) / sides) * Math.PI * 2;
    const am = (a0 + a1) / 2;
    const base = pos.length / 3;
    pos.push(Math.cos(a0) * radius, y0, Math.sin(a0) * radius, Math.cos(a1) * radius, y0, Math.sin(a1) * radius, Math.cos(a1) * radius, y1, Math.sin(a1) * radius, Math.cos(a0) * radius, y1, Math.sin(a0) * radius);
    for (let k = 0; k < 4; k++) nor.push(Math.cos(am), 0, Math.sin(am));
    idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
    const c = pos.length / 3;
    pos.push(0, y1, 0, Math.cos(a0) * radius, y1, Math.sin(a0) * radius, Math.cos(a1) * radius, y1, Math.sin(a1) * radius);
    nor.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
    idx.push(c, c + 2, c + 1);
  }
  return { material, pos: Float32Array.from(pos), nor: Float32Array.from(nor), uv: null, col: null, idx: Uint32Array.from(idx) };
}

/** Axis-aligned box centred at (0, cy, 0) with full extents sx, sy, sz. */
export function boxPart(material: Material, cy: number, sx: number, sy: number, sz: number): PartGeo {
  const hx = sx / 2, hy = sy / 2, hz = sz / 2;
  const faces: [number[], number[]][] = [
    [[0, 1, 0], [-hx, hy, -hz, -hx, hy, hz, hx, hy, hz, hx, hy, -hz]],
    [[0, 0, 1], [-hx, -hy, hz, hx, -hy, hz, hx, hy, hz, -hx, hy, hz]],
    [[0, 0, -1], [hx, -hy, -hz, -hx, -hy, -hz, -hx, hy, -hz, hx, hy, -hz]],
    [[1, 0, 0], [hx, -hy, hz, hx, -hy, -hz, hx, hy, -hz, hx, hy, hz]],
    [[-1, 0, 0], [-hx, -hy, -hz, -hx, -hy, hz, -hx, hy, hz, -hx, hy, -hz]],
  ];
  const pos: number[] = [];
  const nor: number[] = [];
  const idx: number[] = [];
  for (const [n, q] of faces) {
    const base = pos.length / 3;
    for (let k = 0; k < 4; k++) { pos.push(q[k * 3] as number, (q[k * 3 + 1] as number) + cy, q[k * 3 + 2] as number); nor.push(n[0] as number, n[1] as number, n[2] as number); }
    idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }
  return { material, pos: Float32Array.from(pos), nor: Float32Array.from(nor), uv: null, col: null, idx: Uint32Array.from(idx) };
}

const _m = new Matrix();

/**
 * Bakes quay ironwork into a (flat-colour) bucket: bollards are dark iron posts with a yellow-banded cap, cleats are low
 * iron horns on a plinth. Everything is generated geometry, no asset.
 */
export function addQuayFittings(bucket: MergeBucket, material: Material, fittings: readonly QuayFitting[]): void {
  const post = prism(material, 0.17, 0, 0.5, 8);
  const cap = prism(material, 0.23, 0.5, 0.62, 8);
  const plinth = boxPart(material, 0.04, 0.5, 0.08, 0.2);
  const horns = boxPart(material, 0.14, 0.44, 0.1, 0.1);
  const stem = boxPart(material, 0.09, 0.12, 0.1, 0.12);
  for (const f of fittings) {
    placementMatrix(f.x, 0, f.z, f.yaw, 1, _m);
    if (f.kind === 'pier') {
      const len = f.len ?? 12;
      const deck = boxPart(material, 0, len, 0.2, 2.8);
      placementMatrix(f.x + len / 2 + 0.2, -0.12, f.z, f.yaw, 1, _m);
      bucket.add(deck, _m, 0.3, 0.17, 0.09);
      const pile = prism(material, 0.14, -1.2, 0.5, 6);
      for (let x = 0.5; x <= len; x += 3) for (const dz of [-1.3, 1.3]) {
        placementMatrix(f.x + x, 0, f.z + dz, f.yaw, 1, _m);
        bucket.add(pile, _m, 0.16, 0.1, 0.06);
      }
    } else if (f.kind === 'bollard') {
      bucket.add(post, _m, 0.07, 0.07, 0.08);
      bucket.add(cap, _m, 0.62, 0.45, 0.05);
    } else {
      bucket.add(plinth, _m, 0.07, 0.07, 0.08);
      bucket.add(stem, _m, 0.07, 0.07, 0.08);
      bucket.add(horns, _m, 0.1, 0.1, 0.11);
    }
  }
}
