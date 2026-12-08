import * as THREE from 'three';
import type { BombView } from '../../ports/ViewPort';

const BALL_R = 0.2;
let ballGeo: THREE.SphereGeometry | null = null;

/** One catnip bomb ball with a hot-wire blink. */
export class ThreeBombView implements BombView {
  private readonly mesh: THREE.Mesh;
  private readonly mat = new THREE.MeshStandardMaterial({ color: 0x4cc46a, emissive: 0xff5522, emissiveIntensity: 0 });

  constructor(scene: THREE.Scene) {
    ballGeo ??= new THREE.SphereGeometry(BALL_R, 12, 8);
    this.mesh = new THREE.Mesh(ballGeo, this.mat);
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  setVisible(v: boolean): void {
    this.mesh.visible = v;
  }

  setPosition(x: number, y: number, z: number): void {
    this.mesh.position.set(x, y, z);
  }

  setBlink(on: boolean): void {
    this.mat.emissiveIntensity = on ? 1.6 : 0.1;
  }
}
