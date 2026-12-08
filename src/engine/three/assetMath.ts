/** Pure (engine-free) placement maths for manifest assets. Shared by the three adapter and tests. */
import type { Vec3 } from '../../core/math';
import type { AssetDef } from '../../data/assets';
import type { Transform } from '../ports/RenderPort';

export interface Placement { x: number; y: number; z: number; yaw: number; scale: number }

/** Final world placement of an asset: def scale/yaw/pivot folded into the spawn transform. */
export function placement(def: Pick<AssetDef, 'scale' | 'pivotY' | 'yawOffset'>, t: Transform): Placement {
  const k = t.scale ?? 1;
  return { x: t.pos.x, y: t.pos.y + def.pivotY * k, z: t.pos.z, yaw: (t.yaw ?? 0) + def.yawOffset, scale: def.scale * k };
}

/** Axis-aligned bounds at spawn scale 1, yaw 0 (i.e. with yawOffset applied), from the manifest box. */
export function boundsOf(def: Pick<AssetDef, 'box' | 'yawOffset'>): { min: Vec3; max: Vec3 } | null {
  const b = def.box;
  if (!b) return null;
  const c = Math.cos(def.yawOffset), s = Math.sin(def.yawOffset);
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const x of [b[0], b[3]]) for (const z of [b[2], b[5]]) {
    // rotation about +Y by yaw: x' = x cos + z sin, z' = -x sin + z cos
    const rx = x * c + z * s, rz = -x * s + z * c;
    minX = Math.min(minX, rx); maxX = Math.max(maxX, rx); minZ = Math.min(minZ, rz); maxZ = Math.max(maxZ, rz);
  }
  return { min: { x: minX, y: b[1], z: minZ }, max: { x: maxX, y: b[4], z: maxZ } };
}
