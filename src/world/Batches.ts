import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { detectTier, profileFor } from '../core/Quality';

/** Density multiplier for decorative detail: low 0.4, medium 0.7, high 1. */
export function detailDensity(): number {
  const t = profileFor(detectTier()).tier;
  return t === 'low' ? 0.4 : t === 'medium' ? 0.7 : 1;
}

export type BatchKind = 'box' | 'boxN' | 'decal' | 'cyl' | 'cone' | 'ico' | 'glow' | 'neon';

interface Chunk {
  kind: BatchKind;
  matrices: number[];
  colors: number[];
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();

/**
 * City-wide instanced primitives. Everything repeated (cars, poles, planters, rocks, stripes...)
 * lands in one InstancedMesh per (primitive, district), tinted per instance, so the whole street
 * dressing costs a handful of draw calls and still gets frustum-culled per district.
 */
export class Batches {
  private readonly chunks = new Map<string, Chunk>();
  private readonly signs = new Map<string, { matrices: number[]; rects: number[] }>();
  /** Unlit material of the neon bars and signs (tracked by World.neonMats). */
  readonly neonMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  /** Atlas holding every sign (set by the builder before build()). */
  signMap: THREE.Texture | null = null;
  /** Every instance mesh created by build() (for tests / debugging). */
  readonly meshes: THREE.InstancedMesh[] = [];

  constructor(private readonly gradient: THREE.Texture) {}

  private chunk(kind: BatchKind, chunk: string): Chunk {
    const key = `${kind}|${chunk}`;
    let c = this.chunks.get(key);
    if (!c) {
      c = { kind, matrices: [], colors: [] };
      this.chunks.set(key, c);
    }
    return c;
  }

  /** Generic instance: centre position, per-axis scale, yaw/pitch/roll (YXZ order), colour. */
  push(kind: BatchKind, chunk: string, x: number, y: number, z: number, sx: number, sy: number, sz: number, color: number, yaw = 0, pitch = 0, roll = 0): void {
    const c = this.chunk(kind, chunk);
    _q.setFromEuler(_e.set(pitch, yaw, roll, 'YXZ'));
    _m.compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz));
    for (let i = 0; i < 16; i++) c.matrices.push(_m.elements[i] as number);
    _c.setHex(color);
    c.colors.push(_c.r, _c.g, _c.b);
  }

  /** Box whose BOTTOM face sits at y0. */
  box(chunk: string, x: number, y0: number, z: number, w: number, h: number, d: number, color: number, yaw = 0, shadow = true): void {
    this.push(shadow ? 'box' : 'boxN', chunk, x, y0 + h / 2, z, w, h, d, color, yaw);
  }

  /** Thin raised decal box (stripes, patches): polygon-offset material, no shadows. */
  decal(chunk: string, x: number, y0: number, z: number, w: number, h: number, d: number, color: number, yaw = 0): void {
    this.push('decal', chunk, x, y0 + h / 2, z, w, h, d, color, yaw);
  }

  /** Vertical cylinder (radius r, height h) with its bottom at y0. */
  cyl(chunk: string, x: number, y0: number, z: number, r: number, h: number, color: number, pitch = 0, roll = 0, yaw = 0): void {
    this.push('cyl', chunk, x, y0 + h / 2, z, r, h, r, color, yaw, pitch, roll);
  }

  /** Low-poly blob (rocks, dunes, canopies) centred at (x,y,z) with radii. */
  blob(chunk: string, x: number, y: number, z: number, rx: number, ry: number, rz: number, color: number, yaw = 0): void {
    this.push('ico', chunk, x, y, z, rx, ry, rz, color, yaw);
  }

  /** Glowing neon bar (unlit box, colour per instance). */
  neon(chunk: string, x: number, y0: number, z: number, w: number, h: number, d: number, color: number, yaw = 0): void {
    this.push('neon', chunk, x, y0 + h / 2, z, w, h, d, color, yaw);
  }

  /** Cone with its base at y0 (umbrellas, roofs): radius r, height h. */
  cone(chunk: string, x: number, y0: number, z: number, r: number, h: number, color: number): void {
    this.push('cone', chunk, x, y0 + h / 2, z, r, h, r, color);
  }

  /** Flat sign plane 0.9 x 2.4 showing atlas cell `rect` = [u0, v0, u1, v1]; faces +z rotated by yaw, double-sided. */
  sign(chunk: string, x: number, y: number, z: number, yaw: number, rect: readonly number[]): void {
    let c = this.signs.get(chunk);
    if (!c) {
      c = { matrices: [], rects: [] };
      this.signs.set(chunk, c);
    }
    _q.setFromEuler(_e.set(0, yaw, 0, 'YXZ'));
    _m.compose(_p.set(x, y, z), _q, _s.set(1, 1, 1));
    for (let i = 0; i < 16; i++) c.matrices.push(_m.elements[i] as number);
    c.rects.push(rect[0] as number, rect[1] as number, rect[2] as number, rect[3] as number);
  }

  /** Unlit bulb (traffic lights, lamps, headlights). */
  glow(chunk: string, x: number, y: number, z: number, r: number, color: number): void {
    this.push('glow', chunk, x, y, z, r, r, r, color);
  }

  build(scene: THREE.Scene): void {
    const toon = new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: this.gradient });
    const decalMat = new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: this.gradient, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const glowMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    const geos: Record<BatchKind, THREE.BufferGeometry> = {
      box: new THREE.BoxGeometry(1, 1, 1),
      boxN: new THREE.BoxGeometry(1, 1, 1),
      decal: new THREE.BoxGeometry(1, 1, 1),
      cyl: new THREE.CylinderGeometry(1, 1, 1, 10),
      cone: new THREE.ConeGeometry(1, 1, 10),
      neon: new THREE.BoxGeometry(1, 1, 1),
      ico: new THREE.IcosahedronGeometry(1, 1),
      glow: new THREE.SphereGeometry(1, 8, 6),
    };
    const mats: Record<BatchKind, THREE.Material> = { box: toon, boxN: toon, decal: decalMat, cyl: toon, cone: toon, ico: toon, glow: glowMat, neon: this.neonMaterial };
    for (const c of this.chunks.values()) {
      const n = c.matrices.length / 16;
      if (!n) continue;
      const mesh = new THREE.InstancedMesh(geos[c.kind], mats[c.kind], n);
      (mesh.instanceMatrix.array as Float32Array).set(c.matrices);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(c.colors), 3);
      mesh.castShadow = c.kind === 'box' || c.kind === 'cyl' || c.kind === 'cone';
      mesh.receiveShadow = c.kind !== 'glow' && c.kind !== 'neon';
      mesh.computeBoundingSphere();
      scene.add(mesh);
      this.meshes.push(mesh);
    }
    this.chunks.clear();
    if (this.signMap) this.buildSigns(scene, this.signMap);
  }

  private buildSigns(scene: THREE.Scene, map: THREE.Texture): void {
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, map, side: THREE.DoubleSide, toneMapped: false });
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 aRect;')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef USE_MAP\nvMapUv = mix(aRect.xy, aRect.zw, uv);\n#endif');
    };
    mat.customProgramCacheKey = () => 'wc-sign-atlas';
    for (const c of this.signs.values()) {
      const n = c.matrices.length / 16;
      const geo = new THREE.PlaneGeometry(0.9, 2.4);
      geo.setAttribute('aRect', new THREE.InstancedBufferAttribute(new Float32Array(c.rects), 4));
      const mesh = new THREE.InstancedMesh(geo, mat, n);
      (mesh.instanceMatrix.array as Float32Array).set(c.matrices);
      mesh.castShadow = false;
      mesh.computeBoundingSphere();
      scene.add(mesh);
      this.meshes.push(mesh);
    }
    this.signs.clear();
  }
}

/** Merge helper for hand-made static geometry (boats, ships, forklifts): colours baked into vertices. */
export class ColoredMesh {
  private readonly parts: THREE.BufferGeometry[] = [];

  /** Add geometry; flat `color` unless the geometry already carries a `color` attribute. */
  add(geo: THREE.BufferGeometry, color = 0xffffff): this {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.deleteAttribute('uv');
    if (!g.getAttribute('color')) {
      const n = g.getAttribute('position').count;
      const col = new Float32Array(n * 3);
      _c.setHex(color);
      for (let i = 0; i < n; i++) {
        col[i * 3] = _c.r;
        col[i * 3 + 1] = _c.g;
        col[i * 3 + 2] = _c.b;
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    }
    this.parts.push(g);
    return this;
  }

  box(w: number, h: number, d: number, x: number, y0: number, z: number, color: number, yaw = 0): this {
    const g = new THREE.BoxGeometry(w, h, d);
    if (yaw) g.rotateY(yaw);
    g.translate(x, y0 + h / 2, z);
    return this.add(g, color);
  }

  cyl(r: number, h: number, x: number, y0: number, z: number, color: number, seg = 10): this {
    const g = new THREE.CylinderGeometry(r, r, h, seg);
    g.translate(x, y0 + h / 2, z);
    return this.add(g, color);
  }

  build(parent: THREE.Object3D, mat: THREE.Material, shadow = true): THREE.Mesh | null {
    const g = mergeGeometries(this.parts, false);
    if (!g) return null;
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, mat);
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    parent.add(mesh);
    this.parts.length = 0;
    return mesh;
  }
}
