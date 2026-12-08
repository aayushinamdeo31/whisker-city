import * as THREE from 'three';
import type { Batches } from './Batches';
import type { CollisionSystem } from '../systems/CollisionSystem';

export type FurnitureKind = 'lamp' | 'hydrant' | 'bench' | 'bin' | 'umbrella' | 'neonLamp';

const SIZE: Record<FurnitureKind, { r: number; h: number }> = {
  lamp: { r: 0.18, h: 4.6 },
  neonLamp: { r: 0.15, h: 3.6 },
  hydrant: { r: 0.25, h: 0.95 },
  bench: { r: 0.4, h: 0.5 },
  bin: { r: 0.32, h: 0.92 },
  umbrella: { r: 0.12, h: 2.6 },
};

const METAL = 0x2e3440;
const RED = 0xd8323c;
const WOOD = 0x9a6438;
const BIN = 0x2f6b55;
const WHITE = 0xf6f2ea;

interface Item {
  kind: FurnitureKind;
  x: number;
  z: number;
  yaw: number;
  color: number;
}

/**
 * Static street furniture (lamps, hydrants, benches, bins, beach umbrellas): instanced, so the whole
 * city's worth costs about a dozen draw calls. Each piece gets a solid collider the cat, cops and
 * the physics car all respect.
 */
export class StreetFurniture {
  private readonly items: Item[] = [];
  /** Lamp heads and neon tubes: the day/night cycle drives their emissive intensity. */
  readonly glowMaterials: THREE.MeshStandardMaterial[] = [
    new THREE.MeshStandardMaterial({ color: 0xfff3cf, emissive: 0xffd79a, emissiveIntensity: 0.4 }),
    new THREE.MeshStandardMaterial({ color: 0xff6ad5, emissive: 0xff3cc8, emissiveIntensity: 1.2 }),
  ];
  /** World positions of lamp heads (for night-time light pools). */
  readonly lampHeads: THREE.Vector3[] = [];
  /** Ground height under a piece (raised sidewalks); defaults to flat. Set before build(). */
  groundAt: (x: number, z: number) => number = () => 0;

  add(kind: FurnitureKind, x: number, z: number, yaw = 0, color = 0xffffff): void {
    this.items.push({ kind, x, z, yaw, color });
  }

  /** Free spot check against what was already placed (keeps pieces from stacking up). */
  near(x: number, z: number, r: number): boolean {
    return this.items.some((i) => Math.abs(i.x - x) < r && Math.abs(i.z - z) < r);
  }

  /**
   * Furniture is assembled from the shared instanced primitives (one box / cylinder / cone mesh per
   * district for the whole city), plus two tiny emissive meshes for lamp heads and neon tubes.
   * Each piece gets a solid collider the cat, cops and the physics car all respect.
   */
  build(batches: Batches, scene: THREE.Scene, collision: CollisionSystem, chunkOf: (x: number, z: number) => string): void {
    const glowGeo = new THREE.BoxGeometry(1, 1, 1);
    const glowMesh = new THREE.InstancedMesh(glowGeo, this.glowMaterials[0] as THREE.Material, Math.max(1, this.items.filter((i) => i.kind === 'lamp').length));
    const neonMesh = new THREE.InstancedMesh(glowGeo, this.glowMaterials[1] as THREE.Material, Math.max(1, this.items.filter((i) => i.kind === 'neonLamp').length));
    let gi = 0;
    let ni = 0;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const v = new THREE.Vector3();
    const sc = new THREE.Vector3();
    for (const it of this.items) {
      const gy = this.groundAt(it.x, it.z);
      const ch = chunkOf(it.x, it.z);
      const cs = Math.cos(it.yaw);
      const sn = Math.sin(it.yaw);
      const wx = (lx: number, lz: number): number => it.x + lx * cs + lz * sn;
      const wz = (lx: number, lz: number): number => it.z - lx * sn + lz * cs;
      const box = (lx: number, y0: number, lz: number, w: number, h: number, d: number, color: number, pitch = 0): void => batches.push('box', ch, wx(lx, lz), gy + y0 + h / 2, wz(lx, lz), w, h, d, color, it.yaw, pitch);
      const cyl = (lx: number, y0: number, lz: number, r: number, h: number, color: number): void => batches.cyl(ch, wx(lx, lz), gy + y0, wz(lx, lz), r, h, color);
      switch (it.kind) {
        case 'lamp':
          cyl(0, 0, 0, 0.1, 4.6, METAL);
          cyl(0, 0, 0, 0.2, 0.3, METAL);
          cyl(0, 0.3, 0, 0.14, 0.25, METAL);
          box(0, 4.51, 0.6, 0.08, 0.08, 1.3, METAL);
          m.compose(v.set(wx(0, 1.2), gy + 4.45, wz(0, 1.2)), q.setFromAxisAngle(up, it.yaw), sc.set(0.42, 0.14, 0.5));
          glowMesh.setMatrixAt(gi++, m);
          break;
        case 'neonLamp':
          cyl(0, 0, 0, 0.085, 3.6, METAL);
          m.compose(v.set(wx(0, 0), gy + 3.0, wz(0, 0)), q.setFromAxisAngle(up, it.yaw), sc.set(0.16, 1.4, 0.16));
          neonMesh.setMatrixAt(ni++, m);
          break;
        case 'hydrant':
          cyl(0, 0, 0, 0.18, 0.75, RED);
          cyl(0, 0.75, 0, 0.21, 0.1, RED);
          cyl(0, 0.85, 0, 0.13, 0.1, RED);
          box(0, 0.45, 0, 0.5, 0.12, 0.12, RED);
          break;
        case 'bench':
          box(0, 0.43, -0.14, 1.6, 0.07, 0.24, WOOD);
          box(0, 0.43, 0.14, 1.6, 0.07, 0.24, WOOD);
          box(0, 0.58, -0.3, 1.6, 0.32, 0.06, WOOD, -0.18);
          box(-0.65, 0, 0, 0.07, 0.45, 0.5, METAL);
          box(0.65, 0, 0, 0.07, 0.45, 0.5, METAL);
          break;
        case 'bin':
          cyl(0, 0, 0, 0.28, 0.85, BIN);
          cyl(0, 0.85, 0, 0.33, 0.08, METAL);
          break;
        case 'umbrella':
          cyl(0, 0, 0, 0.05, 2.6, WHITE);
          batches.cone(ch, it.x, gy + 2.35, it.z, 1.9, 0.8, it.color);
          break;
      }
      const s = SIZE[it.kind];
      collision.add({ x: it.x - s.r, y: gy, z: it.z - s.r }, { x: it.x + s.r, y: gy + s.h, z: it.z + s.r }, 'furniture', { blocksSight: false });
      if (it.kind === 'lamp') this.lampHeads.push(new THREE.Vector3(it.x + Math.sin(it.yaw) * 1.2, 4.3 + gy, it.z + Math.cos(it.yaw) * 1.2));
    }
    for (const [mesh, n] of [[glowMesh, gi], [neonMesh, ni]] as const) {
      mesh.count = n;
      if (!n) continue;
      mesh.computeBoundingSphere();
      mesh.castShadow = false;
      scene.add(mesh);
    }
  }

  /** 0 = noon, 1 = midnight. */
  setNight(n: number): void {
    const [lamp, neon] = this.glowMaterials;
    if (lamp) lamp.emissiveIntensity = 0.3 + n * 3.2;
    if (neon) neon.emissiveIntensity = 0.9 + n * 2.6;
  }
}
