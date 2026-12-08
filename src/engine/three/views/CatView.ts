import * as THREE from 'three';
import type { Vec3 } from '../../../core/math';
import type { CatView, CatViewState, WeaponView } from '../../ports/ViewPort';
import type { ThreeAssets } from '../ThreeAssets';
import { CatModel, type CatVisual } from './CatModel';
import { GltfCat } from './GltfCat';
import { WeaponModel } from './WeaponModel';

/** Weapon view riding on the cat's paw (procedural weapon meshes). */
class PawWeapon implements WeaponView {
  private readonly model: WeaponModel;
  constructor(root: THREE.Object3D) {
    this.model = new WeaponModel(root);
  }

  show(id: string | null, visible: boolean): void {
    this.model.show(id, visible);
  }

  muzzle(out: Vec3): Vec3 {
    const v = this.model.muzzle(_m.set(0, 0, 0));
    out.x = v.x; out.y = v.y; out.z = v.z;
    return out;
  }

  dispose(): void {
    this.model.dispose();
  }
}
const _m = new THREE.Vector3();

/**
 * three implementation of CatView: the procedural CatModel, or the drop-in tim_tim.glb (GltfCat) when it
 * loaded. Driven each frame by a CatViewState from the engine-neutral CatPlayer.
 */
export class ThreeCatView implements CatView {
  readonly weapon: PawWeapon;
  private readonly visual: CatVisual;

  constructor(private readonly scene: THREE.Scene, assets: ThreeAssets) {
    this.visual = assets.models.timTim ? new GltfCat(assets.models.timTim) : new CatModel();
    scene.add(this.visual.root);
    this.weapon = new PawWeapon(this.visual.root);
  }

  get visible(): boolean {
    return this.visual.root.visible;
  }

  update(s: CatViewState, dt: number, time: number): void {
    const pose = s.state === 'drive' ? 'idle' : s.state;
    this.visual.update(dt, time, pose, s.facingYaw, s.speed, s.vy, s.swipeT, s.landed);
    this.visual.root.position.set(s.pos.x, s.pos.y, s.pos.z);
    this.visual.root.visible = s.visible;
  }

  dispose(): void {
    this.weapon.dispose();
    this.scene.remove(this.visual.root);
  }
}
