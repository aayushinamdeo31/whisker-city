import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Reference tropical tree is 7 units tall; instances scale to their requested height. */
const REF_HEIGHT = 7;

/** Merge non-indexed, uv-less copies so mixed primitive types combine cleanly. */
function mergeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(
    parts.map((p) => {
      const n = p.index ? p.toNonIndexed() : p;
      n.deleteAttribute('uv');
      return n;
    }),
    false,
  );
  if (!g) throw new Error('vegetation merge failed');
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

function tropicalTrunk(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const segs = 6;
  const h = 4.2 / segs;
  for (let i = 0; i < segs; i++) {
    const t = i / segs;
    const seg = new THREE.CylinderGeometry(0.34 - t * 0.12, 0.4 - t * 0.12, h, 7, 1);
    seg.translate(Math.sin(t * 2.2) * 0.25, (i + 0.5) * h, 0);
    parts.push(seg);
  }
  return mergeParts(parts);
}

/** Clustered blobs: a rounded broadleaf crown. */
function tropicalCrown(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const blobs: [number, number, number, number][] = [
    [0, 5.2, 0, 1.9],
    [1.3, 4.7, 0.4, 1.4],
    [-1.2, 4.8, -0.5, 1.45],
    [0.3, 4.6, 1.3, 1.3],
    [-0.4, 4.5, -1.3, 1.3],
    [0.2, 6.2, 0.1, 1.2],
  ];
  for (const [x, y, z, r] of blobs) {
    const s = new THREE.IcosahedronGeometry(r, 1);
    s.scale(1, 0.78, 1);
    s.translate(x, y, z);
    parts.push(s);
  }
  return mergeParts(parts);
}

function bushGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const [x, z, r] of [[0, 0, 0.75], [0.55, 0.2, 0.55], [-0.5, -0.15, 0.6], [0.1, -0.5, 0.5]] as const) {
    const s = new THREE.IcosahedronGeometry(r, 1);
    s.scale(1, 0.8, 1);
    s.translate(x, r * 0.75, z);
    parts.push(s);
  }
  return mergeParts(parts);
}

interface Item {
  x: number;
  z: number;
  height: number;
  yaw: number;
  tint: number;
}

/**
 * Broadleaf tropical trees and bushes, each kind drawn in a single instanced call.
 * Palms live in PalmTrees (it owns the fold-away-fronds camera logic and the drop-in palm glb).
 */
export class VegetationSystem {
  private readonly trees: Item[] = [];
  private readonly bushes: Item[] = [];
  private crowns: THREE.InstancedMesh | null = null;
  private crownScale: number[] = [];

  addTropical(x: number, z: number, height: number, yaw = Math.random() * Math.PI * 2): void {
    this.trees.push({ x, z, height, yaw, tint: Math.random() });
  }

  addBush(x: number, z: number, scale = 1): void {
    this.bushes.push({ x, z, height: scale, yaw: Math.random() * Math.PI * 2, tint: Math.random() });
  }

  /** Trunk footprints (bushes are soft: you walk through them). */
  get trunkColliders(): { x: number; z: number; r: number }[] {
    return this.trees.map((t) => ({ x: t.x, z: t.z, r: 0.35 * (t.height / REF_HEIGHT) }));
  }

  build(scene: THREE.Scene, gradient: THREE.Texture): void {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const v = new THREE.Vector3();
    const s = new THREE.Vector3();
    const leafA = new THREE.Color(0x2f9a4a);
    const leafB = new THREE.Color(0x6cc04a);
    const c = new THREE.Color();

    if (this.trees.length) {
      const trunk = new THREE.InstancedMesh(tropicalTrunk(), new THREE.MeshToonMaterial({ color: 0x8a5a36, gradientMap: gradient }), this.trees.length);
      const crown = new THREE.InstancedMesh(tropicalCrown(), new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: gradient }), this.trees.length);
      this.trees.forEach((t, i) => {
        const k = t.height / REF_HEIGHT;
        m.compose(v.set(t.x, 0, t.z), q.setFromAxisAngle(up, t.yaw), s.set(k, k, k));
        trunk.setMatrixAt(i, m);
        crown.setMatrixAt(i, m);
        crown.setColorAt(i, c.copy(leafA).lerp(leafB, t.tint * 0.7));
        this.crownScale.push(1);
      });
      for (const mesh of [trunk, crown]) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.computeBoundingSphere();
        scene.add(mesh);
      }
      crown.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.crowns = crown;
    }

    if (this.bushes.length) {
      const bush = new THREE.InstancedMesh(bushGeometry(), new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: gradient }), this.bushes.length);
      this.bushes.forEach((b, i) => {
        m.compose(v.set(b.x, 0, b.z), q.setFromAxisAngle(up, b.yaw), s.set(b.height, b.height, b.height));
        bush.setMatrixAt(i, m);
        bush.setColorAt(i, c.copy(leafA).lerp(leafB, 0.3 + b.tint * 0.7));
      });
      bush.castShadow = true;
      bush.receiveShadow = true;
      bush.computeBoundingSphere();
      scene.add(bush);
    }
  }

  /** Crowns that sit between the camera and the player shrink away (only touched instances are re-uploaded). */
  update(cam: THREE.Vector3, target: THREE.Vector3, dt: number): void {
    const crowns = this.crowns;
    if (!crowns) return;
    const dx = target.x - cam.x;
    const dz = target.z - cam.z;
    const len2 = dx * dx + dz * dz || 1;
    let dirty = false;
    for (let i = 0; i < this.trees.length; i++) {
      const t = this.trees[i] as Item;
      const u = Math.max(0, Math.min(1, ((t.x - cam.x) * dx + (t.z - cam.z) * dz) / len2));
      const near = Math.hypot(cam.x + dx * u - t.x, cam.z + dz * u - t.z) < 3.4 && u < 0.95 && cam.y < t.height + 2;
      const goal = near ? 0.05 : 1;
      const cur = this.crownScale[i] as number;
      if (Math.abs(cur - goal) < 0.01) continue;
      const next = cur + (goal - cur) * Math.min(1, dt * 7);
      this.crownScale[i] = next;
      const k = t.height / REF_HEIGHT;
      _m.compose(_v.set(t.x, 0, t.z), _q.setFromAxisAngle(_up, t.yaw), _s.set(k * next, k, k * next));
      crowns.setMatrixAt(i, _m);
      dirty = true;
    }
    if (dirty) crowns.instanceMatrix.needsUpdate = true;
  }
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
