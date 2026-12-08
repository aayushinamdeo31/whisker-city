import * as THREE from 'three';
import type { LumoView, LumoViewState } from '../../ports/ViewPort';

/** Lumo's paper lantern, rotor, eyes, optional warm point light and the cyan objective arrow. */
export class ThreeLumoView implements LumoView {
  private readonly root = new THREE.Group();
  private readonly rotor = new THREE.Mesh();
  private readonly arrow = new THREE.Mesh();
  private readonly paper = new THREE.MeshBasicMaterial({ color: 0xffd7a0, toneMapped: false, transparent: true });
  private readonly dark = new THREE.MeshBasicMaterial({ color: 0x3a2a3c, transparent: true });
  private readonly light: THREE.PointLight | null;

  constructor(private readonly scene: THREE.Scene, withLight: boolean) {
    const dark = this.dark;
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.56, 0.46), this.paper);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.08, 0.54), dark);
    cap.position.y = 0.32;
    const base = cap.clone();
    base.position.y = -0.32;
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.16, 5), dark);
    mast.position.y = 0.44;
    this.rotor.geometry = new THREE.BoxGeometry(0.8, 0.025, 0.09);
    this.rotor.material = dark;
    this.rotor.position.y = 0.53;
    const eyeGeo = new THREE.BoxGeometry(0.07, 0.1, 0.02);
    const eyeL = new THREE.Mesh(eyeGeo, dark);
    eyeL.position.set(-0.11, 0.04, 0.235);
    const eyeR = eyeL.clone();
    eyeR.position.x = 0.11;
    this.root.add(body, cap, base, mast, this.rotor, eyeL, eyeR);
    this.root.name = 'lumo';
    this.root.scale.setScalar(0.8);
    if (withLight) {
      this.light = new THREE.PointLight(0xffc27a, 0, 24, 2);
      this.root.add(this.light);
    } else this.light = null;
    this.arrow.geometry = new THREE.ConeGeometry(0.14, 0.45, 8).rotateX(Math.PI / 2);
    this.arrow.material = new THREE.MeshBasicMaterial({ color: 0x3de8ff, toneMapped: false });
    this.arrow.visible = false;
    scene.add(this.root, this.arrow);
  }

  update(s: LumoViewState): void {
    this.root.position.set(s.x, s.y, s.z);
    this.root.rotation.y = s.rotY;
    this.root.rotation.z = s.rotZ;
    this.rotor.rotation.y = s.rotorY;
    this.paper.opacity = s.fade;
    this.dark.opacity = s.fade;
    if (this.light) this.light.intensity = s.lightIntensity;
    this.paper.color.setRGB(0.95 + s.glow * 0.05, 0.72 + s.glow * 0.14, 0.4 + s.glow * 0.08);
    const a = s.arrow;
    this.arrow.visible = a.visible;
    if (a.visible) {
      this.arrow.position.set(a.x, a.y, a.z);
      this.arrow.lookAt(a.lookX, a.y, a.lookZ);
      this.arrow.scale.setScalar(a.scale);
    }
  }

  dispose(): void {
    this.scene.remove(this.root);
    this.scene.remove(this.arrow);
  }
}
