import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { Material } from '@babylonjs/core/Materials/material';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Matrix } from '@babylonjs/core/Maths/math.vector';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { GROUND_Y } from '../../../entities/carSpec';
import type { CarKind, CarView } from '../../ports/ViewPort';
import type { ViewContext } from '../BabylonCatView';
import { BabylonModelHandle } from '../BabylonRenderPort';

const Y = new Vector3(0, 1, 0);
/** Round-2 vehicle ids per role (first one that exists in the manifest wins). */
export const PLAYER_CAR_IDS = ['veh.sports_a', 'veh.sports_b', 'veh.car_q', 'veh.sedan_sports'] as const;
export const POLICE_CAR_IDS = ['veh.police_q', 'veh.police', 'veh.kk_police', 'veh.sedan'] as const;
/** Materials of the pp-vehicles glTFs that are the body paint (everything else is glass/trim/lamps). */
const BODY_PAINT = /^(White|Blue|LightBlue|Orange|DarkOrange|Yellow|Red|Green)$/;
/** Driver seat in car space (+Z forward; ground is at GROUND_Y). */
const DRIVER_SEAT = { x: 0.3, y: GROUND_Y + 0.78, z: -0.1 };

/** Height above the ground (m, car space) from which body triangles are cut away on the player's convertible. */
const ROOF_CUT = 0.93;

/** Picks the first manifest id of `ids` that exists. */
export function firstAsset(ctx: ViewContext, ids: readonly string[]): string {
  return ids.find((i) => ctx.port.has(i)) ?? (ids[0] as string);
}

/**
 * Babylon CarView around a round-2 vehicle glTF (ADR-002 M3b). The pp-vehicles models have no wheel nodes, so wheels do
 * not animate (body only); the cruiser's `BlueLights` material flashes for the siren; the convertible carries Tim Tim
 * (his glTF, idle clip) as the driver. Body paint recolours only the paint materials, never glass/tyres/lamps.
 */
export class BabylonCarView implements CarView {
  x = 0;
  y = 0;
  z = 0;
  heading = 0;
  private readonly pose: TransformNode;
  private readonly model: BabylonModelHandle;
  private driver: BabylonModelHandle | null = null;
  private readonly cloned = new Map<Material, PBRMaterial>();
  private readonly ownMats: Material[] = [];
  private lamps: PBRMaterial[] = [];
  private paint: number | null = null;
  private sirenState = -1;

  constructor(private readonly ctx: ViewContext, kind: CarKind, paint?: number, assetId?: string) {
    this.pose = new TransformNode('car', ctx.scene);
    this.pose.rotationQuaternion = Quaternion.Identity();
    const id = assetId ?? firstAsset(ctx, kind === 'convertible' ? PLAYER_CAR_IDS : POLICE_CAR_IDS);
    this.model = ctx.port.spawn(id, { pos: { x: 0, y: GROUND_Y, z: 0 } }) as BabylonModelHandle;
    this.model.root.parent = this.pose;
    if (kind === 'convertible') this.model.whenAttached(() => this.openRoof());
    if (kind === 'convertible' && ctx.port.has('char.tim_tim')) {
      this.driver = ctx.port.spawn('char.tim_tim', { pos: DRIVER_SEAT, scale: 1.1 }) as BabylonModelHandle;
      this.driver.root.parent = this.pose;
      this.driver.setVisible(false);
      this.driver.playAnim('Idle', true, 0);
    }
    if (paint !== undefined) this.setPaint(paint);
    if (kind === 'cruiser') this.model.whenAttached(() => this.findLamps());
  }

  /**
   * Turns the hard-top into a convertible so the driver shows: every triangle of this car's own geometry that lies
   * entirely above ROOF_CUT metres over the ground (roof panel, upper pillars, glass) is dropped, and the car's
   * materials become two-sided so the open cabin does not look hollow.
   */
  private openRoof(): void {
    this.pose.computeWorldMatrix(true);
    const inv = Matrix.Invert(this.pose.getWorldMatrix());
    const m = new Matrix();
    const cut = GROUND_Y + ROOF_CUT;
    for (const am of this.model.instanceMeshes) {
      const mesh = am as Mesh;
      if (typeof mesh.makeGeometryUnique !== 'function' || !mesh.getTotalVertices()) continue;
      const pos = mesh.getVerticesData(VertexBuffer.PositionKind);
      const idx = mesh.getIndices();
      if (!pos || !idx) continue;
      mesh.makeGeometryUnique();
      mesh.computeWorldMatrix(true);
      mesh.getWorldMatrix().multiplyToRef(inv, m);
      const e = m.m;
      const yOf = (i: number): number => (pos[i * 3] as number) * (e[1] as number) + (pos[i * 3 + 1] as number) * (e[5] as number) + (pos[i * 3 + 2] as number) * (e[9] as number) + (e[13] as number);
      const keep: number[] = [];
      for (let t = 0; t < idx.length; t += 3) {
        const a = idx[t] as number, b = idx[t + 1] as number, c = idx[t + 2] as number;
        if (yOf(a) > cut && yOf(b) > cut && yOf(c) > cut) continue;
        keep.push(a, b, c);
      }
      if (keep.length !== idx.length) mesh.setIndices(keep);
      if (mesh.material) {
        const own = mesh.material.clone(mesh.material.name);
        if (own) {
          own.backFaceCulling = false;
          if (own instanceof PBRMaterial) own.twoSidedLighting = true;
          mesh.material = own;
          this.ownMats.push(own);
        }
      }
    }
  }

  /** The cruiser's light-bar material is shared by every police car; clone it so each car flashes on its own. */
  private findLamps(): void {
    for (const m of this.model.instanceMeshes) {
      const mat = m.material;
      if (mat && /BlueLights|RedLights|LightBar/i.test(mat.name) && mat instanceof PBRMaterial) {
        let c = this.cloned.get(mat);
        if (!c) {
          c = mat.clone(`${mat.name}:siren`);
          this.cloned.set(mat, c);
          this.lamps.push(c);
        }
        m.material = c;
      }
    }
    this.sirenState = -1;
  }

  setPose(px: number, py: number, pz: number, qx: number, qy: number, qz: number, qw: number): void {
    this.pose.position.set(px, py, pz);
    (this.pose.rotationQuaternion as Quaternion).set(qx, qy, qz, qw);
    this.x = px;
    this.y = py;
    this.z = pz;
    this.heading = Math.atan2(2 * (qx * qz + qw * qy), 1 - 2 * (qx * qx + qy * qy));
  }

  setArcadePose(x: number, y: number, z: number, heading: number): void {
    this.pose.position.set(x, -GROUND_Y + y, z);
    Quaternion.RotationAxisToRef(Y, heading, this.pose.rotationQuaternion as Quaternion);
    this.x = x;
    this.y = -GROUND_Y + y;
    this.z = z;
    this.heading = heading;
  }

  /** The glTF cars have no separate wheel nodes. */
  setWheelsArcade(): void {}
  setWheel(): void {}

  setVisible(v: boolean): void {
    this.pose.setEnabled(v);
  }

  setDriverVisible(v: boolean): void {
    this.driver?.setVisible(v);
  }

  setPaint(hex: number): void {
    this.paint = hex;
    this.model.whenAttached(() => this.applyPaint());
  }

  private applyPaint(): void {
    if (this.paint === null) return;
    const c = Color3.FromHexString('#' + this.paint.toString(16).padStart(6, '0')).toLinearSpace().scale(0.9);
    for (const m of this.model.instanceMeshes) {
      const mat = m.material;
      if (!mat || !(mat instanceof PBRMaterial) || !BODY_PAINT.test(mat.name.replace(/:paint$/, ''))) continue;
      if (mat.name.endsWith(':paint')) {
        mat.albedoColor = c;
        continue;
      }
      let own = this.cloned.get(mat);
      if (!own) {
        own = mat.clone(`${mat.name}:paint`);
        this.cloned.set(mat, own);
      }
      own.albedoColor = c;
      m.material = own;
    }
  }

  setSiren(flashing: boolean, phase: boolean): void {
    const state = flashing ? (phase ? 1 : 2) : 0;
    if (state === this.sirenState) return;
    this.sirenState = state;
    for (const l of this.lamps) {
      if (state === 0) {
        l.emissiveColor.set(0, 0, 0);
        l.albedoColor.set(0.02, 0.06, 0.25);
      } else {
        const on = state === 1;
        // phase alternates red / blue so the bar visibly flips
        l.emissiveColor.copyFromFloats(on ? 0.1 : 1.6, on ? 0.35 : 0.05, on ? 1.6 : 0.05);
        l.albedoColor.set(on ? 0.1 : 0.9, on ? 0.3 : 0.05, on ? 0.9 : 0.05);
      }
    }
  }

  update(): void {}

  dispose(): void {
    this.model.dispose();
    this.driver?.dispose();
    for (const m of this.cloned.values()) m.dispose(false, false);
    this.cloned.clear();
    for (const m of this.ownMats) m.dispose(false, false);
    this.pose.dispose();
    void this.ctx;
  }
}
