import * as THREE from 'three';
import type { CarView } from '../../ports/ViewPort';
import { radialTexture } from '../textures';
import { GROUND_Y, type CarVisual } from './CarModel';

/** True for a saturated, opaque, non-glowing standard material (the body paint, not trim/glass/lamps). */
export function isBodyPaint(m: THREE.Material): m is THREE.MeshStandardMaterial {
  const s = m as THREE.MeshStandardMaterial;
  if (!s.isMeshStandardMaterial || s.transparent) return false;
  if (s.emissive && s.emissive.getHex() !== 0 && s.emissiveIntensity > 0.05) return false;
  const { r, g, b } = s.color;
  const mx = Math.max(r, g, b);
  return mx > 0.08 && (mx - Math.min(r, g, b)) / mx > 0.45;
}

/**
 * Recolour a car's body paint in place. Materials are cloned before they are touched (they are
 * shared between cars through CarModel's cache) and the clones are tagged so a second respray
 * mutates them instead of cloning again. `skip` (the driver) is left alone.
 */
export function paintCarBody(root: THREE.Object3D, hex: number, skip?: THREE.Object3D | null): void {
  const clones = new Map<THREE.Material, THREE.MeshStandardMaterial>();
  const swap = (mt: THREE.Material): THREE.Material => {
    const tagged = mt.userData.respray === true;
    if (!tagged && !isBodyPaint(mt)) return mt;
    if (tagged) {
      (mt as THREE.MeshStandardMaterial).color.setHex(hex);
      return mt;
    }
    let c = clones.get(mt);
    if (!c) {
      c = (mt as THREE.MeshStandardMaterial).clone();
      c.color.setHex(hex);
      c.userData.respray = true;
      clones.set(mt, c);
    }
    return c;
  };
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (let p: THREE.Object3D | null = o; p; p = p.parent) if (p === skip) return;
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
  });
}

const RED = 0xff3355;
const BLUE = 0x3377ff;
let glowTex: THREE.CanvasTexture | null = null;
const _t = new THREE.Vector3();

/**
 * three implementation of CarView around a CarVisual (procedural CarModel or a drop-in glb). Also the physics
 * pose target of PlayerCar and the arcade-pose target of Car (police, traffic). Cruisers own their two light-bar
 * halo sprites.
 */
export class ThreeCarView implements CarView {
  x = 0;
  y = 0;
  z = 0;
  heading = 0;
  private readonly glow: THREE.Sprite[] = [];

  constructor(private readonly scene: THREE.Scene, readonly visual: CarVisual, withHalos = false) {
    scene.add(visual.root);
    if (visual.driver) {
      visual.root.add(visual.driver);
      visual.driver.visible = false;
    }
    if (withHalos) {
      glowTex ??= radialTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0)');
      for (const color of [RED, BLUE]) {
        const m = new THREE.SpriteMaterial({ map: glowTex, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, fog: false });
        const s = new THREE.Sprite(m);
        s.scale.set(1.4, 1.4, 1);
        s.renderOrder = 7;
        scene.add(s);
        this.glow.push(s);
      }
    }
  }

  setPose(px: number, py: number, pz: number, qx: number, qy: number, qz: number, qw: number): void {
    const root = this.visual.root;
    root.position.set(px, py, pz);
    root.quaternion.set(qx, qy, qz, qw);
    this.x = px;
    this.y = py;
    this.z = pz;
    this.heading = Math.atan2(2 * (qx * qz + qw * qy), 1 - 2 * (qx * qx + qy * qy));
  }

  setArcadePose(x: number, y: number, z: number, heading: number): void {
    const root = this.visual.root;
    root.position.set(x, -GROUND_Y + y, z);
    root.rotation.y = heading;
    this.x = x;
    this.y = -GROUND_Y + y;
    this.z = z;
    this.heading = heading;
  }

  setWheelsArcade(spin: number, steer: number): void {
    this.visual.wheels.forEach((w, i) => {
      w.spin.rotation.x = spin;
      w.mount.rotation.y = i < 2 ? steer * -0.45 : 0;
    });
  }

  setWheel(i: number, drop: number, steer: number, rotation: number): void {
    const w = this.visual.wheels[i];
    if (!w) return;
    if (w.rest) w.mount.position.set(w.rest.x, w.rest.y + drop, w.rest.z);
    w.mount.rotation.y = steer;
    w.spin.rotation.x = rotation;
  }

  setVisible(v: boolean): void {
    this.visual.root.visible = v;
  }

  setDriverVisible(v: boolean): void {
    if (this.visual.driver) this.visual.driver.visible = v;
  }

  setPaint(hex: number): void {
    paintCarBody(this.visual.root, hex, this.visual.driver);
  }

  setSiren(flashing: boolean, phase: boolean): void {
    const root = this.visual.root;
    root.updateMatrixWorld();
    const lamps = this.visual.lamps;
    this.glow.forEach((g, i) => {
      const on = flashing && (i === 0) === phase;
      const lamp = lamps[i];
      if (lamp) {
        (lamp.material as THREE.MeshStandardMaterial).emissiveIntensity = on ? 4 : flashing ? 0.6 : 0.25;
        lamp.getWorldPosition(g.position); // soft additive halo sitting on the real lamp
      } else {
        // drop-in model without our lamp meshes: float the light bar halos over the roof
        g.position.copy(root.localToWorld(_t.set(i === 0 ? 0.25 : -0.25, 1.75, -0.2)));
      }
      (g.material as THREE.SpriteMaterial).opacity = on ? 0.9 : 0;
    });
  }

  update(dt: number): void {
    (this.visual.driver?.userData.cat as { update?: (...a: unknown[]) => void } | undefined)?.update?.(dt, 0, 'idle', 0, 0, 0, 0, false);
  }

  dispose(): void {
    this.scene.remove(this.visual.root);
    for (const l of this.visual.lamps) (l.material as THREE.Material).dispose();
    for (const g of this.glow) {
      this.scene.remove(g);
      g.material.dispose();
    }
  }
}
