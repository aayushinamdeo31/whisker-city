import { Constants } from '@babylonjs/core/Engines/constants';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CylinderBuilder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { DiscBuilder } from '@babylonjs/core/Meshes/Builders/discBuilder';
import { PlaneBuilder } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import { TorusBuilder } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { RingView } from '../ports/ViewPort';

/** Glowing ground ring + light beam + optional floating label (mission triggers, checkpoints). Port of ThreeRingView. */
export class BabylonRingView implements RingView {
  private readonly group: TransformNode;
  private readonly ring: Mesh;
  private readonly disc: Mesh;
  private readonly beam: Mesh;
  private readonly discMat: StandardMaterial;
  private label: Mesh | null = null;
  private readonly phase = Math.random() * 6;

  constructor(scene: Scene, x: number, z: number, radius: number, color: number, label?: string) {
    this.group = new TransformNode('ring', scene);
    this.group.position.set(x, 0, z);
    const rgb = new Color3(((color >> 16) & 255) / 255, ((color >> 8) & 255) / 255, (color & 255) / 255).toLinearSpace();
    const mat = (alpha: number): StandardMaterial => {
      const m = new StandardMaterial('ringmat', scene);
      m.disableLighting = true;
      m.emissiveColor = rgb.scale(1.6);
      m.alpha = alpha;
      m.alphaMode = Constants.ALPHA_ADD;
      m.backFaceCulling = false;
      m.disableDepthWrite = true;
      m.fogEnabled = true;
      return m;
    };
    this.ring = TorusBuilder.CreateTorus('ringTorus', { diameter: radius * 1.82, thickness: radius * 0.18, tessellation: 56 }, scene);
    this.ring.scaling.y = 0.12;
    this.ring.material = mat(0.95);
    this.discMat = mat(0.2);
    this.disc = DiscBuilder.CreateDisc('ringDisc', { radius: radius * 0.82, tessellation: 40 }, scene);
    this.disc.rotation.x = Math.PI / 2;
    this.disc.material = this.discMat;
    this.beam = CylinderBuilder.CreateCylinder('ringBeam', { diameter: radius * 1.8, height: 7, tessellation: 28, cap: Mesh.NO_CAP }, scene);
    this.beam.material = mat(0.16);
    this.ring.position.y = this.disc.position.y = 0.06;
    this.beam.position.y = 3.5;
    for (const m of [this.ring, this.disc, this.beam]) {
      m.parent = this.group;
      m.isPickable = false;
      m.renderingGroupId = 1;
    }
    if (label) {
      const size = { width: 512, height: 128 };
      const tex = new DynamicTexture('ringLabel', size, scene, true);
      tex.hasAlpha = true;
      const ctx = tex.getContext() as CanvasRenderingContext2D;
      let px = 54;
      ctx.font = `900 ${px}px "Trebuchet MS", system-ui, sans-serif`;
      while (ctx.measureText(label).width > 480 && px > 18) {
        px -= 2;
        ctx.font = `900 ${px}px "Trebuchet MS", system-ui, sans-serif`;
      }
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.shadowColor = `#${color.toString(16).padStart(6, '0')}`;
      ctx.shadowBlur = 18;
      ctx.fillStyle = '#ffffff';
      ctx.fillText(label, 256, 64);
      ctx.shadowBlur = 0;
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.55)';
      ctx.strokeText(label, 256, 64);
      ctx.fillText(label, 256, 64);
      tex.update();
      const lm = new StandardMaterial('ringLabelMat', scene);
      lm.diffuseTexture = tex;
      lm.useAlphaFromDiffuseTexture = true;
      lm.emissiveColor = new Color3(1, 1, 1);
      lm.disableLighting = true;
      lm.disableDepthWrite = true;
      lm.backFaceCulling = false;
      this.label = PlaneBuilder.CreatePlane('ringLabelPlane', { width: 4.2 * 4 * 0.5, height: 4.2 * 0.5 }, scene);
      this.label.material = lm;
      this.label.billboardMode = Mesh.BILLBOARDMODE_ALL;
      this.label.parent = this.group;
      this.label.position.y = 5.2;
      this.label.isPickable = false;
      this.label.renderingGroupId = 1;
      this.label.applyFog = false;
    }
  }

  setGroundY(y: number): void {
    this.group.position.y = y;
  }

  setVisible(v: boolean): void {
    this.group.setEnabled(v);
  }

  update(t: number): void {
    const p = Math.sin(t * 3 + this.phase);
    this.ring.scaling.x = this.ring.scaling.z = 1 + p * 0.05;
    this.discMat.alpha = 0.18 + 0.1 * p;
    this.beam.rotation.y = t * 0.6;
    if (this.label) this.label.position.y = 5.1 + Math.sin(t * 2 + this.phase) * 0.18;
  }

  dispose(): void {
    this.group.dispose(false, true);
  }
}
