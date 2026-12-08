import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { instantiate } from '../engine/three/Models';

/** Reference palm is 7 units tall; instances are scaled to their requested height. */
const REF_HEIGHT = 7;

function trunkGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const segs = 9;
  for (let i = 0; i < segs; i++) {
    const t0 = i / segs;
    const t1 = (i + 1) / segs;
    const h = (REF_HEIGHT - 0.4) / segs;
    const r0 = 0.3 - 0.13 * t0;
    const r1 = 0.3 - 0.13 * t1;
    // gentle curve: the trunk leans more the higher it goes
    const x0 = 0.9 * t0 * t0;
    const x1 = 0.9 * t1 * t1;
    const seg = new THREE.CylinderGeometry(r1, r0 * 1.06, h, 7, 1).toNonIndexed();
    seg.rotateZ(-Math.atan2(x1 - x0, h));
    seg.translate((x0 + x1) / 2, (i + 0.5) * h, 0);
    parts.push(seg);
    // bark ring at each joint
    const ring = new THREE.TorusGeometry(r0 * 1.02, 0.045, 3, 8).toNonIndexed().rotateX(Math.PI / 2);
    ring.translate(x0, i * h, 0);
    parts.push(ring);
  }
  const g = mergeGeometries(parts.map((p) => { p.deleteAttribute('uv'); return p; }), false);
  if (!g) throw new Error('palm trunk merge failed');
  return g;
}

function leaf(len: number, width: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(width, len, 2, 7).toNonIndexed();
  g.rotateX(-Math.PI / 2); // lie flat, length along -Z
  g.translate(0, 0, -len / 2);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const l = -p.getZ(i) / len; // 0 at the stem, 1 at the tip
    const x = p.getX(i);
    const taper = Math.sin(Math.min(1, l * 1.15) * Math.PI) * 0.9 + 0.1;
    p.setX(i, x * taper);
    // droop toward the tip and fold into a shallow V along the midrib
    p.setY(i, 0.55 * l - 1.9 * l * l - Math.abs(x * taper) * 0.45);
  }
  g.computeVertexNormals();
  return g;
}

function frondGeometry(): THREE.BufferGeometry {
  const top = new THREE.Vector3(0.9, REF_HEIGHT - 0.4, 0);
  const parts: THREE.BufferGeometry[] = [];
  const n = 9;
  for (let i = 0; i < n; i++) {
    const g = leaf(3.3 + (i % 3) * 0.35, 0.95);
    g.rotateX(0.25 - (i % 2) * 0.22);
    g.rotateY((i / n) * Math.PI * 2 + (i % 2) * 0.2);
    g.translate(top.x, top.y, top.z);
    parts.push(g);
  }
  const g = mergeGeometries(parts.map((p) => { p.deleteAttribute('uv'); return p; }), false);
  if (!g) throw new Error('palm frond merge failed');
  return g;
}

function coconutGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const c = new THREE.SphereGeometry(0.17, 7, 5).toNonIndexed();
    c.translate(0.9 + Math.cos(a) * 0.22, REF_HEIGHT - 0.62, Math.sin(a) * 0.22);
    parts.push(c);
  }
  const g = mergeGeometries(parts.map((p) => { p.deleteAttribute('uv'); return p; }), false);
  if (!g) throw new Error('coconut merge failed');
  return g;
}

/**
 * All palm trees in three instanced draw calls (trunks, fronds, coconuts).
 * Call add() while building, then build() once.
 */
export class PalmTrees {
  private readonly items: { x: number; z: number; height: number; yaw: number; crown: number }[] = [];
  private meshes: THREE.InstancedMesh[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();
  private readonly sc = new THREE.Vector3();

  add(x: number, z: number, height: number, yaw = Math.random() * Math.PI * 2): void {
    this.items.push({ x, z, height, yaw, crown: 1 });
  }

  private fromModel = false;

  build(scene: THREE.Scene, gradient: THREE.Texture, gltf?: GLTF): void {
    const n = this.items.length;
    if (!n) return;
    if (gltf) {
      this.buildFromModel(scene, gltf);
      return;
    }
    const meshes = [
      new THREE.InstancedMesh(trunkGeometry(), new THREE.MeshToonMaterial({ color: 0x9a6b42, gradientMap: gradient }), n),
      new THREE.InstancedMesh(frondGeometry(), new THREE.MeshToonMaterial({ color: 0x3fae4f, gradientMap: gradient, side: THREE.DoubleSide }), n),
      new THREE.InstancedMesh(coconutGeometry(), new THREE.MeshToonMaterial({ color: 0x5a3b22, gradientMap: gradient }), n),
    ];
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    this.items.forEach((it, i) => {
      const s = it.height / REF_HEIGHT;
      q.setFromAxisAngle(up, it.yaw);
      m.compose(new THREE.Vector3(it.x, 0, it.z), q, new THREE.Vector3(s, s, s));
      for (const mesh of meshes) mesh.setMatrixAt(i, m);
    });
    this.meshes = meshes;
    for (const mesh of meshes) {
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      scene.add(mesh);
    }
  }

  /**
   * Fronds that would sit between the camera and the cat fold away smoothly (the trunk stays),
   * so a palm never blankets the screen.
   */
  /** Drop-in prop_palm_tree.glb: one InstancedMesh per mesh in the file, every palm in a few draw calls. */
  private buildFromModel(scene: THREE.Scene, gltf: GLTF): void {
    this.fromModel = true;
    const inst = instantiate(gltf, 'palm');
    inst.root.updateMatrixWorld(true);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    inst.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const geo = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
      const im = new THREE.InstancedMesh(geo, mesh.material, this.items.length);
      this.items.forEach((it, i) => {
        const s = it.height / REF_HEIGHT;
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), it.yaw);
        m.compose(new THREE.Vector3(it.x, 0, it.z), q, new THREE.Vector3(s, s, s));
        im.setMatrixAt(i, m);
      });
      im.castShadow = im.receiveShadow = true;
      im.computeBoundingSphere();
      scene.add(im);
    });
  }

  update(cam: THREE.Vector3, target: THREE.Vector3, dt: number): void {
    if (!this.meshes.length || this.fromModel) return;
    const [, fronds, nuts] = this.meshes as [THREE.InstancedMesh, THREE.InstancedMesh, THREE.InstancedMesh];
    const dx = target.x - cam.x;
    const dz = target.z - cam.z;
    const len2 = dx * dx + dz * dz || 1;
    let dirty = false;
    this.items.forEach((it, i) => {
      // closest point of the camera->cat segment to this palm (XZ), and how close the camera itself is
      const t = Math.max(0, Math.min(1, ((it.x - cam.x) * dx + (it.z - cam.z) * dz) / len2));
      const px = cam.x + dx * t - it.x;
      const pz = cam.z + dz * t - it.z;
      const near = Math.hypot(px, pz) < 3.6 && t < 0.95;
      const goal = near ? 0.05 : 1;
      if (Math.abs(it.crown - goal) < 0.01) return;
      it.crown += (goal - it.crown) * Math.min(1, dt * 7);
      const s = it.height / REF_HEIGHT;
      this.q.setFromAxisAngle(this.v.set(0, 1, 0), it.yaw);
      this.m.compose(this.v.set(it.x, 0, it.z), this.q, this.sc.set(s, s, s));
      // shrink the crown toward the trunk top
      const top = new THREE.Vector3(0.9, REF_HEIGHT - 0.4, 0).applyQuaternion(this.q).multiplyScalar(s).add(this.v.set(it.x, 0, it.z));
      const k = it.crown;
      const crown = new THREE.Matrix4().makeTranslation(top.x, top.y, top.z)
        .multiply(new THREE.Matrix4().makeScale(k, k, k))
        .multiply(new THREE.Matrix4().makeTranslation(-top.x, -top.y, -top.z))
        .multiply(this.m);
      fronds.setMatrixAt(i, crown);
      nuts.setMatrixAt(i, crown);
      dirty = true;
    });
    if (dirty) {
      fronds.instanceMatrix.needsUpdate = true;
      nuts.instanceMatrix.needsUpdate = true;
    }
  }
}
