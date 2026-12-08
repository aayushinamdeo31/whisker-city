import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();

/** Collects coloured primitives into ONE vertex-coloured BufferGeometry (one draw call per NPC part). */
export class GeoBuilder {
  private readonly parts: THREE.BufferGeometry[] = [];

  /** Add any primitive: position, scale, euler rotation, flat colour (hex). */
  add(geo: THREE.BufferGeometry, color: number, p: [number, number, number], s: [number, number, number] = [1, 1, 1], r: [number, number, number] = [0, 0, 0]): this {
    const g = geo;
    _q.setFromEuler(_e.set(r[0], r[1], r[2]));
    _m.compose(_p.set(p[0], p[1], p[2]), _q, _s.set(s[0], s[1], s[2]));
    g.applyMatrix4(_m);
    _c.setHex(color);
    const n = g.getAttribute('position').count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      col[i * 3] = _c.r;
      col[i * 3 + 1] = _c.g;
      col[i * 3 + 2] = _c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.deleteAttribute('uv');
    this.parts.push(g);
    return this;
  }

  box(w: number, h: number, d: number, color: number, p: [number, number, number], r?: [number, number, number]): this {
    return this.add(new THREE.BoxGeometry(w, h, d), color, p, [1, 1, 1], r);
  }

  sphere(rad: number, color: number, p: [number, number, number], s?: [number, number, number]): this {
    return this.add(new THREE.SphereGeometry(rad, 10, 8), color, p, s);
  }

  cyl(rt: number, rb: number, h: number, color: number, p: [number, number, number], r?: [number, number, number]): this {
    return this.add(new THREE.CylinderGeometry(rt, rb, h, 8), color, p, [1, 1, 1], r);
  }

  cone(rad: number, h: number, color: number, p: [number, number, number], r?: [number, number, number], s?: [number, number, number]): this {
    return this.add(new THREE.ConeGeometry(rad, h, 6), color, p, s, r);
  }

  capsule(rad: number, len: number, color: number, p: [number, number, number], s?: [number, number, number], r?: [number, number, number]): this {
    return this.add(new THREE.CapsuleGeometry(rad, len, 4, 8), color, p, s, r);
  }

  build(): THREE.BufferGeometry {
    const g = mergeGeometries(this.parts, false);
    for (const p of this.parts) p.dispose();
    this.parts.length = 0;
    if (!g) throw new Error('GeoBuilder: nothing to merge');
    g.computeBoundingSphere();
    return g;
  }
}

/**
 * Merge a model's direct Mesh children that share a material (and shadow flag) into one mesh per group,
 * baking their local transforms. Used to cut the draw calls of the multi-part CatModel. Fur-shaded meshes
 * with a non-identity transform are left alone (their stripes are painted in object space).
 * Recurses into child Groups so animated pivots stay intact.
 */
export function mergeByMaterial(group: THREE.Object3D): void {
  const buckets = new Map<string, THREE.Mesh[]>();
  for (const ch of [...group.children]) {
    if ((ch as THREE.Mesh).isMesh) {
      const m = ch as THREE.Mesh;
      const mat = m.material as THREE.Material;
      const fur = mat.customProgramCacheKey().startsWith('fur:');
      const identity = m.position.lengthSq() === 0 && m.rotation.x === 0 && m.rotation.y === 0 && m.rotation.z === 0 && m.scale.x === 1 && m.scale.y === 1 && m.scale.z === 1;
      if (fur && !identity) continue;
      const key = `${mat.uuid}:${m.castShadow ? 1 : 0}`;
      const list = buckets.get(key);
      if (list) list.push(m);
      else buckets.set(key, [m]);
    } else mergeByMaterial(ch);
  }
  for (const list of buckets.values()) {
    if (list.length < 2) continue;
    const geos: THREE.BufferGeometry[] = [];
    for (const m of list) {
      m.updateMatrix();
      const g = m.geometry.clone();
      g.applyMatrix4(m.matrix);
      geos.push(g);
    }
    const merged = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    if (!merged) continue;
    const first = list[0] as THREE.Mesh;
    const out = new THREE.Mesh(merged, first.material);
    out.castShadow = first.castShadow;
    out.receiveShadow = first.receiveShadow;
    group.add(out);
    for (const m of list) group.remove(m);
  }
}
