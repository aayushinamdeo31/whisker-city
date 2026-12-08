import type * as THREE from 'three';
import type { SyncTarget } from '../../systems/Physics';

/** Adapts a three Object3D to Physics.sync (position + quaternion written each interpolation). */
export function object3dTarget(o: THREE.Object3D): SyncTarget {
  return { setPose: (px, py, pz, qx, qy, qz, qw) => { o.position.set(px, py, pz); o.quaternion.set(qx, qy, qz, qw); } };
}
