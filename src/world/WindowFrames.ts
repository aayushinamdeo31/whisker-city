import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Where one building's window frames live inside its district mesh. */
export interface FrameRange {
  district: string;
  start: number;
  end: number;
}

interface Chunk {
  matrices: number[];
  colors: number[];
  mesh: THREE.InstancedMesh | null;
  backup: Float32Array | null;
  cx: number;
  cz: number;
}

/** Spatial chunk (60 m, aligned to the 20 m tile grid, so no building straddles two) key for a world position. */
export const frameChunk = (x: number, z: number): string => `${Math.floor((x + 200) / 60)},${Math.floor((z + 200) / 60)}`;

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();
const _up = new THREE.Vector3(0, 1, 0);

/**
 * Real window frames, sills and mullions for the painted window grid. The window texture is a 4x4 grid
 * per `cell` metres (glass at px 14-50 x 12-52 of every 64 px block, canvas y flipped), so frames are
 * generated from the same wall inputs as the facade planes and sit exactly over the painted glass.
 * One InstancedMesh per district holds every window of every building.
 */
export class WindowFrames {
  private readonly chunks = new Map<string, Chunk>();
  private cur: { district: string; color: number; maxY: number; start: number } | null = null;
  /** Chunk meshes (distance-culled by update()). */
  private readonly meshes: THREE.InstancedMesh[] = [];
  private zones: { x: number; z: number; r2: number; maxY: number }[] = [];

  constructor(private readonly maxHeight: number) {}

  begin(district: string, color: number): void {
    const c = this.chunk(district);
    this.cur = { district, color, maxY: this.maxHeight, start: c.matrices.length / 16 };
    this.zones.length = 0;
  }

  /** Keep window frames out of a spot (doors, entrances) up to height `maxY`. */
  exclude(x: number, z: number, r: number, maxY: number): void {
    this.zones.push({ x, z, r2: r * r, maxY });
  }

  end(): FrameRange | null {
    const cur = this.cur;
    this.cur = null;
    if (!cur) return null;
    const end = (this.chunk(cur.district).matrices.length / 16) | 0;
    return end > cur.start ? { district: cur.district, start: cur.start, end } : null;
  }

  private chunk(d: string): Chunk {
    let c = this.chunks.get(d);
    if (!c) {
      const [gx, gz] = d.split(',').map(Number) as [number, number];
      c = { matrices: [], colors: [], mesh: null, backup: null, cx: gx * 60 - 200 + 30, cz: gz * 60 - 200 + 30 };
      this.chunks.set(d, c);
    }
    return c;
  }

  /** One facade wall: centre (wx, wz), bottom y0, width, height, plane yaw (outward normal = +z rotated by yaw), texture cell. */
  wall(wx: number, wz: number, y0: number, width: number, h: number, yaw: number, cell: number): void {
    const cur = this.cur;
    if (!cur) return;
    const c = this.chunk(cur.district);
    const cs = Math.cos(yaw);
    const sn = Math.sin(yaw);
    const s = cell / 12;
    _q.setFromAxisAngle(_up, yaw);
    _c.setHex(cur.color);
    const halfH = 0.078125 * cell;
    const sill = 0.17 * s;
    for (let u = cell * 0.125; u + cell * 0.09 <= width - 0.02; u += cell * 0.25) {
      if (u - cell * 0.09 < 0.02) continue;
      const lx = -width / 2 + u;
      for (let v = cell * 0.125; v + halfH <= h - 0.05; v += cell * 0.25) {
        if (y0 + v + halfH > cur.maxY) break;
        if (v - halfH - sill < 0.02) continue;
        const px = wx + lx * cs;
        const pz = wz - lx * sn;
        let skip = false;
        for (const zn of this.zones) {
          if (y0 + v < zn.maxY && (px - zn.x) ** 2 + (pz - zn.z) ** 2 < zn.r2) skip = true;
        }
        if (skip) continue;
        _m.compose(_p.set(px, y0 + v, pz), _q, _s.set(s, s, s));
        for (let i = 0; i < 16; i++) c.matrices.push(_m.elements[i] as number);
        c.colors.push(_c.r, _c.g, _c.b);
      }
    }
  }

  build(scene: THREE.Scene, gradient: THREE.Texture): number {
    // boxes without their back face (it sits inside the wall)
    const box = (w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry => {
      const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
      g.deleteAttribute('uv');
      const pos = g.getAttribute('position') as THREE.BufferAttribute;
      const nor = g.getAttribute('normal') as THREE.BufferAttribute;
      const keep: number[] = [];
      for (let i = 0; i < pos.count; i += 3) if (nor.getZ(i) > -0.5) keep.push(i, i + 1, i + 2);
      const out = new THREE.BufferGeometry();
      const p = new Float32Array(keep.length * 3);
      const n = new Float32Array(keep.length * 3);
      keep.forEach((src, k) => {
        p.set([pos.getX(src) + x, pos.getY(src) + y, pos.getZ(src) + z], k * 3);
        n.set([nor.getX(src), nor.getY(src), nor.getZ(src)], k * 3);
      });
      out.setAttribute('position', new THREE.BufferAttribute(p, 3));
      out.setAttribute('normal', new THREE.BufferAttribute(n, 3));
      return out;
    };
    const geo = mergeGeometries([
      box(2.15, 0.16, 0.2, 0, 1.02, 0.08), // lintel
      box(2.25, 0.13, 0.34, 0, -1.0, 0.13), // sill
      box(0.13, 2.0, 0.14, -0.93, 0.0, 0.05), // jambs
      box(0.13, 2.0, 0.14, 0.93, 0.0, 0.05),
    ], false);
    if (!geo) return 0;
    geo.computeBoundingSphere();
    const mat = new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: gradient });
    let total = 0;
    for (const c of this.chunks.values()) {
      const n = c.matrices.length / 16;
      if (!n) continue;
      const mesh = new THREE.InstancedMesh(geo, mat, n);
      (mesh.instanceMatrix.array as Float32Array).set(c.matrices);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(c.colors), 3);
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      scene.add(mesh);
      this.meshes.push(mesh);
      c.mesh = mesh;
      c.backup = new Float32Array(c.matrices);
      c.matrices.length = 0;
      c.colors.length = 0;
      total += n;
    }
    return total;
  }

  /** Hide chunks that are far from the camera (frustum culling handles the rest). */
  update(cam: THREE.Vector3, dist: number): void {
    for (const c of this.chunks.values()) {
      if (!c.mesh) continue;
      const dx = c.cx - cam.x;
      const dz = c.cz - cam.z;
      const lim = dist + 43; // half a chunk diagonal
      c.mesh.visible = dx * dx + dz * dz < lim * lim;
    }
  }

  /** Collapse (or restore) one building's frames: used while its shell is faded out. */
  setHidden(r: FrameRange, hidden: boolean): void {
    const c = this.chunks.get(r.district);
    if (!c?.mesh || !c.backup) return;
    const arr = c.mesh.instanceMatrix.array as Float32Array;
    if (hidden) arr.fill(0, r.start * 16, r.end * 16);
    else arr.set(c.backup.subarray(r.start * 16, r.end * 16), r.start * 16);
    c.mesh.instanceMatrix.needsUpdate = true;
  }
}
