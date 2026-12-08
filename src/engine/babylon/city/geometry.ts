import { Matrix } from '@babylonjs/core/Maths/math.vector';
import type { Material } from '@babylonjs/core/Materials/material';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import type { BabylonRenderPort } from '../BabylonRenderPort';

/** CPU copy of one glTF primitive in asset space (the primitive's own world matrix already applied). */
export interface PartGeo {
  material: Material;
  pos: Float32Array;
  nor: Float32Array;
  uv: Float32Array | null;
  /** RGBA float vertex colours, null when the primitive has none. */
  col: Float32Array | null;
  idx: Uint32Array;
}

const toF32 = (a: ArrayLike<number> | null): Float32Array | null => (a ? (a instanceof Float32Array ? a : Float32Array.from(a)) : null);

/**
 * Reads the geometry of a loaded (non-skinned) asset as asset-space parts, or null when the asset is not ready.
 * The result is cached by the caller; bounding boxes and materials come from the render port's canonical containers.
 */
export function extractParts(port: BabylonRenderPort, assetId: string): PartGeo[] | null {
  const e = port.entry(assetId);
  if (!e || e.state !== 'ready' || !e.container || e.skinned) return null;
  const out: PartGeo[] = [];
  const v = { x: 0, y: 0, z: 0 };
  for (const src of e.container.meshes) {
    if (!(src instanceof Mesh) || src.getTotalVertices() === 0 || !src.material) continue;
    src.computeWorldMatrix(true);
    const w = src.getWorldMatrix().m;
    const p0 = toF32(src.getVerticesData(VertexBuffer.PositionKind));
    const n0 = toF32(src.getVerticesData(VertexBuffer.NormalKind));
    const idx0 = src.getIndices();
    if (!p0 || !idx0) continue;
    const count = p0.length / 3;
    const pos = new Float32Array(count * 3);
    const nor = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const x = p0[i * 3] as number, y = p0[i * 3 + 1] as number, z = p0[i * 3 + 2] as number;
      pos[i * 3] = x * (w[0] as number) + y * (w[4] as number) + z * (w[8] as number) + (w[12] as number);
      pos[i * 3 + 1] = x * (w[1] as number) + y * (w[5] as number) + z * (w[9] as number) + (w[13] as number);
      pos[i * 3 + 2] = x * (w[2] as number) + y * (w[6] as number) + z * (w[10] as number) + (w[14] as number);
      if (n0) {
        const nx = n0[i * 3] as number, ny = n0[i * 3 + 1] as number, nz = n0[i * 3 + 2] as number;
        v.x = nx * (w[0] as number) + ny * (w[4] as number) + nz * (w[8] as number);
        v.y = nx * (w[1] as number) + ny * (w[5] as number) + nz * (w[9] as number);
        v.z = nx * (w[2] as number) + ny * (w[6] as number) + nz * (w[10] as number);
        const l = Math.hypot(v.x, v.y, v.z) || 1;
        nor[i * 3] = v.x / l;
        nor[i * 3 + 1] = v.y / l;
        nor[i * 3 + 2] = v.z / l;
      } else nor[i * 3 + 1] = 1;
    }
    // a mirrored primitive matrix flips the triangle winding
    const det = (w[0] as number) * ((w[5] as number) * (w[10] as number) - (w[6] as number) * (w[9] as number)) - (w[1] as number) * ((w[4] as number) * (w[10] as number) - (w[6] as number) * (w[8] as number)) + (w[2] as number) * ((w[4] as number) * (w[9] as number) - (w[5] as number) * (w[8] as number));
    const idx = Uint32Array.from(idx0 as ArrayLike<number>);
    if (det < 0) for (let t = 0; t < idx.length; t += 3) { const a = idx[t + 1] as number; idx[t + 1] = idx[t + 2] as number; idx[t + 2] = a; }
    const c0 = toF32(src.getVerticesData(VertexBuffer.ColorKind));
    let col: Float32Array | null = null;
    if (c0) {
      const comp = c0.length / count;
      col = new Float32Array(count * 4);
      for (let i = 0; i < count; i++) for (let k = 0; k < 4; k++) col[i * 4 + k] = k < comp ? (c0[i * comp + k] as number) : 1;
    }
    out.push({ material: src.material, pos, nor, uv: toF32(src.getVerticesData(VertexBuffer.UVKind)), col, idx });
  }
  return out;
}

/** Placement matrix of a manifest asset (scale, yaw about +Y, translation), same maths as RenderPort `compose` without the primitive matrix. */
export function placementMatrix(x: number, y: number, z: number, yaw: number, scale: number, out: Matrix): Matrix {
  const c = Math.cos(yaw) * scale;
  const s = Math.sin(yaw) * scale;
  // row-vector convention: v' = v * M; rotation about +Y by yaw: x' = x c + z s, z' = -x s + z c
  Matrix.FromValuesToRef(c, 0, -s, 0, 0, scale, 0, 0, s, 0, c, 0, x, y, z, 1, out);
  return out;
}
