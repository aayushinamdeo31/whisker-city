import * as THREE from 'three';
import { radialTexture } from '../textures';

let sharedTex: THREE.CanvasTexture | null = null;
const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

/** Sprites cannot receive/cast real shadows, so every billboard gets a soft ground blob. */
export class BlobShadow {
  readonly mesh: THREE.Mesh;
  private readonly mat: THREE.MeshBasicMaterial;

  constructor(parent: THREE.Object3D, private readonly baseSize = 1.4) {
    sharedTex ??= radialTexture('rgba(0,0,0,0.62)', 'rgba(0,0,0,0)');
    this.mat = new THREE.MeshBasicMaterial({ map: sharedTex, transparent: true, depthWrite: false, fog: false });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.renderOrder = 2;
    this.mesh.scale.set(baseSize, 1, baseSize * 0.7);
    parent.add(this.mesh);
  }

  /** Place under (x, groundY, z); `height` above the ground shrinks and fades it. */
  set(x: number, groundY: number, z: number, height = 0): void {
    const k = Math.max(0.25, 1 - height * 0.16);
    this.mesh.position.set(x, groundY + 0.04, z);
    this.mesh.scale.set(this.baseSize * k, 1, this.baseSize * 0.7 * k);
    this.mat.opacity = Math.max(0.25, 1 - height * 0.18);
  }

  setVisible(v: boolean): void {
    this.mesh.visible = v;
  }
}
