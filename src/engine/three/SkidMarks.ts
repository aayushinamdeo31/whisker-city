import * as THREE from 'three';

const MAX = 900;

/** Tyre marks: a ring buffer of thin dark quads on the ground, one draw call for all of them. */
export class SkidMarks {
  private readonly mesh: THREE.InstancedMesh;
  private cursor = 0;
  private readonly last: (THREE.Vector3 | null)[] = [null, null, null, null];
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  private readonly p = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);

  constructor(scene: THREE.Scene) {
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ color: 0x241a1a, transparent: true, opacity: 0.32, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, fog: true });
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.m.makeScale(0, 0, 0);
    for (let i = 0; i < MAX; i++) this.mesh.setMatrixAt(i, this.m);
    scene.add(this.mesh);
  }

  /** Stamp one mark segment centred at (x, z), rotated by `yaw` (0 = +Z), `width` x `length` metres. */
  stamp(x: number, z: number, yaw: number, width: number, length: number): void {
    this.p.set(x, 0.025, z);
    this.q.setFromAxisAngle(this.up, yaw);
    this.s.set(width, 1, length);
    this.m.compose(this.p, this.q, this.s);
    this.mesh.setMatrixAt(this.cursor, this.m);
    this.cursor = (this.cursor + 1) % MAX;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  /** Lay a mark for wheel `i` if it is sliding; breaks the trail when it is not. */
  add(i: number, x: number, z: number, sliding: boolean): void {
    const prev = this.last[i];
    if (!sliding) {
      this.last[i] = null;
      return;
    }
    if (!prev) {
      this.last[i] = new THREE.Vector3(x, 0, z);
      return;
    }
    const dx = x - prev.x;
    const dz = z - prev.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.35) return;
    this.p.set((x + prev.x) / 2, 0.025, (z + prev.z) / 2);
    this.q.setFromAxisAngle(this.up, Math.atan2(dx, dz));
    this.s.set(0.26, 1, len + 0.05);
    this.m.compose(this.p, this.q, this.s);
    this.mesh.setMatrixAt(this.cursor, this.m);
    this.cursor = (this.cursor + 1) % MAX;
    this.mesh.instanceMatrix.needsUpdate = true;
    prev.set(x, 0, z);
  }
}
