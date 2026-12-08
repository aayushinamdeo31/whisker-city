import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { BoxBuilder } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Vec3 } from '../../core/math';
import type { CatView, CatViewState, WeaponView } from '../ports/ViewPort';
import { buildWeapon, HELD_SCALE, WEAPON_K, type ViewContext } from './BabylonCatView';
import { BabylonModelHandle } from './BabylonRenderPort';

/** Asset id of the approved smooth rigged Tim Tim. */
export const TIM_TIM_ASSET = 'char.tim_tim';
/** Round-2 pp-weapons glTF per weapon id and the spawn scale that makes it read at paw size (holder is ~0.5x). */
const WEAPON_MODELS: Record<string, { id: string; k: number }> = {
  pistol: { id: 'wpn.pistol', k: 2.3 },
  smg: { id: 'wpn.smg', k: 1.9 },
  shotgun: { id: 'wpn.shotgun', k: 2.2 },
  bomb: { id: 'wpn.bomb', k: 1.6 },
};
const _p = new Vector3();
const _m = new Vector3();

/** Weapon riding on the front-right foot joint (follows the skeleton; kept level and facing the cat's heading). */
class JointWeapon implements WeaponView {
  private readonly holder: TransformNode;
  private readonly built = new Map<string, TransformNode>();
  private shown = '';
  private on = false;

  constructor(private readonly ctx: ViewContext, private readonly joint: () => TransformNode | null) {
    this.holder = new TransformNode('weapon-holder', ctx.scene);
    this.holder.scaling.setAll(HELD_SCALE * WEAPON_K);
    this.holder.setEnabled(false);
  }

  show(id: string | null, visible: boolean): void {
    const want = id && id !== 'claws' ? id : '';
    if (want !== this.shown) {
      for (const n of this.built.values()) n.setEnabled(false);
      if (want) {
        let n = this.built.get(want) ?? null;
        if (!n) {
          const wm = WEAPON_MODELS[want];
          if (wm && this.ctx.port.has(wm.id)) {
            n = (this.ctx.port.spawn(wm.id, { pos: { x: 0, y: 0, z: 0 }, scale: wm.k }) as BabylonModelHandle).root;
          } else n = buildWeapon(this.ctx.scene, want, this.ctx.hook);
          if (n) {
            n.parent = this.holder;
            this.built.set(want, n);
          }
        }
        n?.setEnabled(true);
      }
      this.shown = want;
    }
    this.on = visible && want !== '' && this.built.has(want);
    this.holder.setEnabled(this.on);
  }

  /** Re-seat on the joint (call after the animation has advanced). */
  follow(yaw: number): void {
    const j = this.joint();
    if (!this.on || !j) return;
    j.computeWorldMatrix(true);
    _p.copyFrom(j.getAbsolutePosition());
    const s = Math.sin(yaw);
    const c = Math.cos(yaw);
    // small offset: slightly forward of the paw, a touch up
    // ahead of the chest, clear of the torso (visible from either side)
    this.holder.position.set(_p.x + s * 0.12, _p.y + 0.1, _p.z + c * 0.12);
    this.holder.rotation.y = yaw;
  }

  muzzle(out: Vec3): Vec3 {
    this.holder.computeWorldMatrix(true);
    const v = Vector3.TransformCoordinatesFromFloatsToRef(0, 0.02, 0.4, this.holder.getWorldMatrix(), _m);
    out.x = v.x;
    out.y = v.y;
    out.z = v.z;
    return out;
  }

  dispose(): void {
    this.holder.dispose(false, false);
  }
}

/**
 * Tim Tim from the approved glTF (smooth rigged cat, clips Idle/Walk/Run/Jump/Land/Swipe/Death/Hit). Game poses map to
 * clips by name; yaw is smoothed here; the weapon follows the FR_ft joint.
 */
export class BabylonGltfCat implements CatView {
  readonly weapon: JointWeapon;
  private readonly model: BabylonModelHandle;
  private readonly box: TransformNode;
  private yaw = 0;
  private shown = true;
  private landT = 0;
  private fr: TransformNode | null = null;

  constructor(ctx: ViewContext) {
    this.model = ctx.port.spawn(TIM_TIM_ASSET, { pos: { x: 0, y: 0, z: 0 } }) as BabylonModelHandle;
    this.box = new TransformNode('catbox', ctx.scene);
    const mat = new PBRMaterial('cardboard', ctx.scene);
    mat.albedoColor = Color3.FromHexString('#c99a62').toLinearSpace();
    mat.metallic = 0;
    mat.roughness = 0.95;
    const bp = (w: number, h: number, d: number, y: number, z: number, rx: number): void => {
      const m = BoxBuilder.CreateBox('cb', { width: w, height: h, depth: d }, ctx.scene);
      m.material = mat;
      m.parent = this.box;
      m.position.set(0, y, z);
      m.rotation.x = rx;
      m.isPickable = false;
      ctx.hook?.(m, true);
    };
    bp(0.95, 0.66, 1.2, 0.33, 0, 0);
    bp(0.95, 0.03, 0.45, 0.72, 0.62, -0.9);
    bp(0.95, 0.03, 0.45, 0.68, -0.64, 0.6);
    this.box.setEnabled(false);
    this.weapon = new JointWeapon(ctx, () => (this.fr ??= this.model.findNode('FR_ft')));
  }

  get visible(): boolean {
    return this.shown;
  }

  update(s: CatViewState, dt: number, _time: number): void {
    const pose = s.state === 'drive' ? 'idle' : s.state;
    let d = s.facingYaw - this.yaw;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    this.yaw += d * Math.min(1, dt * 14);
    this.model.setTransform({ pos: s.pos, yaw: this.yaw });
    this.shown = s.visible;
    this.model.setVisible(s.visible);

    const boxed = pose === 'box';
    this.box.setEnabled(boxed);
    if (s.landed) this.landT = 0.25;
    this.landT = Math.max(0, this.landT - dt);
    this.box.position.set(s.pos.x, s.pos.y, s.pos.z);
    this.box.rotation.y = this.yaw;
    if (boxed) this.model.setVisible(false);
    else if (pose === 'swipe') this.model.playAnim('Swipe', false, 0.08);
    else if (pose === 'jump') this.model.playAnim('Jump', false, 0.1);
    else if (this.landT > 0) this.model.playAnim('Land', false, 0.05);
    else if (pose === 'sprint') this.model.playAnim('Run', true, 0.15);
    else if (pose === 'walk' && s.speed > 0.3) this.model.playAnim('Walk', true, 0.15);
    else this.model.playAnim('Idle', true, 0.2);
    this.weapon.follow(this.yaw);
  }

  dispose(): void {
    this.weapon.dispose();
    this.box.dispose(false, false);
    this.model.dispose();
  }
}
