import * as THREE from 'three';
import type { RingView } from '../../ports/ViewPort';
import { labelTexture } from '../textures';

/** Glowing ground ring + light beam + optional floating label (mission triggers, checkpoints). */
export class ThreeRingView implements RingView {
  readonly group = new THREE.Group();
  private readonly ring: THREE.Mesh;
  private readonly disc: THREE.Mesh;
  private readonly beam: THREE.Mesh;
  private label: THREE.Sprite | null = null;
  private phase = Math.random() * 6;

  constructor(private readonly parent: THREE.Object3D, x: number, z: number, radius: number, color: number, label?: string) {
    const add = (geo: THREE.BufferGeometry, opacity: number): THREE.Mesh => {
      const m = new THREE.Mesh(
        geo,
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          fog: false,
        }),
      );
      m.renderOrder = 3;
      this.group.add(m);
      return m;
    };
    this.ring = add(new THREE.RingGeometry(radius * 0.82, radius, 56).rotateX(-Math.PI / 2), 0.95);
    this.disc = add(new THREE.CircleGeometry(radius * 0.82, 40).rotateX(-Math.PI / 2), 0.2);
    this.beam = add(new THREE.CylinderGeometry(radius * 0.9, radius * 0.9, 7, 28, 1, true), 0.16);
    this.ring.position.y = this.disc.position.y = 0.06;
    this.beam.position.y = 3.5;
    this.group.position.set(x, 0, z);
    parent.add(this.group);

    if (label) {
      const { tex, aspect } = labelTexture(label, '#ffffff', `#${color.toString(16).padStart(6, '0')}`);
      const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false });
      this.label = new THREE.Sprite(mat);
      this.label.scale.set(4.2 * aspect * 0.5, 4.2 * 0.5, 1);
      this.label.position.y = 5.2;
      this.label.renderOrder = 6;
      this.group.add(this.label);
    }
  }

  setGroundY(y: number): void {
    this.group.position.y = y;
  }

  setVisible(v: boolean): void {
    this.group.visible = v;
  }

  update(t: number): void {
    const p = Math.sin(t * 3 + this.phase);
    this.ring.scale.setScalar(1 + p * 0.05);
    (this.disc.material as THREE.MeshBasicMaterial).opacity = 0.18 + 0.1 * p;
    this.beam.rotation.y = t * 0.6;
    if (this.label) this.label.position.y = 5.1 + Math.sin(t * 2 + this.phase) * 0.18;
  }

  dispose(): void {
    this.parent.remove(this.group);
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      (m.material as THREE.Material | undefined)?.dispose();
    });
  }
}
