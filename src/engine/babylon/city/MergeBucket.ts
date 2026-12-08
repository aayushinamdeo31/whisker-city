import type { Matrix } from '@babylonjs/core/Maths/math.vector';
import type { Material } from '@babylonjs/core/Materials/material';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { PartGeo } from './geometry';

/**
 * Accumulates transformed copies of parts (one bucket = one material = one draw call) and bakes them into a single
 * static mesh with per-vertex tint colours. All inputs are baked in world space, so the mesh needs no world matrix.
 */
export class MergeBucket {
  private readonly pos: Float32Array[] = [];
  private readonly nor: Float32Array[] = [];
  private readonly uv: Float32Array[] = [];
  private readonly col: Float32Array[] = [];
  private readonly idx: Uint32Array[] = [];
  private vertexCount = 0;
  private hasUv = false;
  /** Number of vertices accumulated so far. */
  get vertices(): number {
    return this.vertexCount;
  }

  /** Bake `part` through matrix `m` (full asset-space to world), multiplying vertex colours by the linear tint. */
  add(part: PartGeo, m: Matrix, r: number, g: number, b: number): void {
    const w = m.m;
    const count = part.pos.length / 3;
    const pos = new Float32Array(count * 3);
    const nor = new Float32Array(count * 3);
    const col = new Float32Array(count * 4);
    const uv = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      const x = part.pos[i * 3] as number, y = part.pos[i * 3 + 1] as number, z = part.pos[i * 3 + 2] as number;
      pos[i * 3] = x * (w[0] as number) + y * (w[4] as number) + z * (w[8] as number) + (w[12] as number);
      pos[i * 3 + 1] = x * (w[1] as number) + y * (w[5] as number) + z * (w[9] as number) + (w[13] as number);
      pos[i * 3 + 2] = x * (w[2] as number) + y * (w[6] as number) + z * (w[10] as number) + (w[14] as number);
      const nx = part.nor[i * 3] as number, ny = part.nor[i * 3 + 1] as number, nz = part.nor[i * 3 + 2] as number;
      const ox = nx * (w[0] as number) + ny * (w[4] as number) + nz * (w[8] as number);
      const oy = nx * (w[1] as number) + ny * (w[5] as number) + nz * (w[9] as number);
      const oz = nx * (w[2] as number) + ny * (w[6] as number) + nz * (w[10] as number);
      const l = Math.hypot(ox, oy, oz) || 1;
      nor[i * 3] = ox / l; nor[i * 3 + 1] = oy / l; nor[i * 3 + 2] = oz / l;
      const c = part.col;
      col[i * 4] = (c ? (c[i * 4] as number) : 1) * r;
      col[i * 4 + 1] = (c ? (c[i * 4 + 1] as number) : 1) * g;
      col[i * 4 + 2] = (c ? (c[i * 4 + 2] as number) : 1) * b;
      col[i * 4 + 3] = 1;
      if (part.uv) { uv[i * 2] = part.uv[i * 2] as number; uv[i * 2 + 1] = part.uv[i * 2 + 1] as number; }
    }
    // a mirrored placement flips winding
    const det = (w[0] as number) * ((w[5] as number) * (w[10] as number) - (w[6] as number) * (w[9] as number)) - (w[1] as number) * ((w[4] as number) * (w[10] as number) - (w[6] as number) * (w[8] as number)) + (w[2] as number) * ((w[4] as number) * (w[9] as number) - (w[5] as number) * (w[8] as number));
    const idx = new Uint32Array(part.idx.length);
    const off = this.vertexCount;
    if (det < 0) for (let t = 0; t < idx.length; t += 3) { idx[t] = (part.idx[t] as number) + off; idx[t + 1] = (part.idx[t + 2] as number) + off; idx[t + 2] = (part.idx[t + 1] as number) + off; }
    else for (let t = 0; t < idx.length; t++) idx[t] = (part.idx[t] as number) + off;
    if (part.uv) this.hasUv = true;
    this.pos.push(pos); this.nor.push(nor); this.uv.push(uv); this.col.push(col); this.idx.push(idx);
    this.vertexCount += count;
  }

  /** Bake into a frozen, unpickable mesh using `material`. */
  build(name: string, scene: Scene, material: Material): Mesh {
    const cat = <T extends Float32Array | Uint32Array>(parts: T[], Ctor: { new (n: number): T }): T => {
      let n = 0;
      for (const p of parts) n += p.length;
      const out = new Ctor(n);
      let o = 0;
      for (const p of parts) { out.set(p as never, o); o += p.length; }
      return out;
    };
    const vd = new VertexData();
    vd.positions = cat(this.pos, Float32Array);
    vd.normals = cat(this.nor, Float32Array);
    if (this.hasUv) vd.uvs = cat(this.uv, Float32Array);
    vd.colors = cat(this.col, Float32Array);
    vd.indices = cat(this.idx, Uint32Array);
    const mesh = new Mesh(name, scene);
    vd.applyToMesh(mesh, false);
    mesh.material = material;
    mesh.isPickable = false;
    mesh.receiveShadows = true;
    mesh.hasVertexAlpha = false;
    mesh.freezeWorldMatrix();
    mesh.doNotSyncBoundingInfo = true;
    return mesh;
  }
}
