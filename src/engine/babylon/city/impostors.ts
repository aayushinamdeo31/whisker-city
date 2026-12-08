import type { Material } from '@babylonjs/core/Materials/material';
import { Matrix } from '@babylonjs/core/Maths/math.vector';
import type { Placement } from '../../../world/layout/types';
import { linear } from './nightParts';
import { MergeBucket } from './MergeBucket';
import { boxPart } from './quayFittings';

/** Metres each impostor box is pulled in from the real collider, so it hides inside the detailed mesh near the camera. */
const INSET = 0.3;
const _m = new Matrix();

/** Mean linear colour of a decoded albedo image (transparent texels skipped); null when empty. */
export function averageAlbedo(pal: { data: Uint8ClampedArray }): [number, number, number] | null {
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < pal.data.length; i += 4) {
    if ((pal.data[i + 3] as number) < 128) continue;
    r += pal.data[i] as number; g += pal.data[i + 1] as number; b += pal.data[i + 2] as number; n++;
  }
  if (!n) return null;
  return linear(((Math.round(r / n) & 255) << 16) | ((Math.round(g / n) & 255) << 8) | (Math.round(b / n) & 255));
}

/**
 * Far-chunk LOD (M5): all solid building-like placements (buildings, warehouses, container stacks) as one merged mesh of
 * inset boxes with averaged colours. It is always enabled (one draw call): near the camera the boxes sit inside the real
 * buildings and are depth-hidden, beyond the detail radius they are the skyline. Returns the bucket (null when empty).
 */
export function buildImpostors(
  placements: readonly Placement[],
  material: Material,
  colorOf: (p: Placement) => [number, number, number] | null,
): MergeBucket | null {
  const bucket = new MergeBucket();
  for (const p of placements) {
    const c = p.collider;
    if (!c || c.kind !== 'building') continue;
    const hx = (c.max.x - c.min.x) / 2 - INSET;
    const hz = (c.max.z - c.min.z) / 2 - INSET;
    const h = c.max.y - c.min.y - 0.2;
    if (hx < 0.5 || hz < 0.5 || h < 1) continue;
    const rgb = colorOf(p) ?? [0.3, 0.3, 0.3];
    const t = p.tint === undefined ? [1, 1, 1] : linear(p.tint);
    const geo = boxPart(material, h / 2, hx * 2, h, hz * 2);
    Matrix.FromValuesToRef(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, (c.min.x + c.max.x) / 2, c.min.y, (c.min.z + c.max.z) / 2, 1, _m);
    bucket.add(geo, _m, rgb[0] * (t[0] as number), rgb[1] * (t[1] as number), rgb[2] * (t[2] as number));
  }
  return bucket.vertices ? bucket : null;
}
