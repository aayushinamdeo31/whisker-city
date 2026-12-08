import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { BoxBuilder } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { SphereBuilder } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { CylinderBuilder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { LumoView, LumoViewState } from '../../ports/ViewPort';
import type { ViewContext } from '../BabylonCatView';
import type { BabylonLighting } from '../BabylonLighting';

function unlit(ctx: ViewContext, name: string, r: number, g: number, b: number): StandardMaterial {
  const m = new StandardMaterial(name, ctx.scene);
  m.diffuseColor = Color3.Black();
  m.specularColor = Color3.Black();
  m.emissiveColor = new Color3(r, g, b).toLinearSpace();
  m.disableLighting = true;
  return m;
}

/**
 * Lumo, the lantern drone: a glowing paper body, dark cap/base/mast/eyes (merged into one mesh), a spinning rotor,
 * the warm lantern light through the lighting port and the cyan objective arrow. Three draw calls plus the arrow.
 */
export class BabylonLumoView implements LumoView {
  private readonly root: TransformNode;
  private readonly rotor: Mesh;
  private readonly arrow: Mesh;
  private readonly paper: StandardMaterial;
  private readonly dark: StandardMaterial;
  private readonly parts: Mesh[] = [];

  constructor(ctx: ViewContext, private readonly lighting: BabylonLighting, private readonly withLight: boolean) {
    this.root = new TransformNode('lumo', ctx.scene);
    this.root.scaling.setAll(0.55);
    this.paper = unlit(ctx, 'lumoPaper', 1, 0.84, 0.63);
    this.paper.alpha = 1;
    this.dark = unlit(ctx, 'lumoDark', 0.23, 0.16, 0.24);
    const body = SphereBuilder.CreateSphere('lumoBody', { diameterX: 0.5, diameterY: 0.62, diameterZ: 0.5, segments: 10 }, ctx.scene);
    body.material = this.paper;
    body.parent = this.root;
    const box = (w: number, h: number, d: number, x: number, y: number, z: number): Mesh => {
      const m = BoxBuilder.CreateBox('lumoPart', { width: w, height: h, depth: d }, ctx.scene);
      m.position.set(x, y, z);
      return m;
    };
    const mast = CylinderBuilder.CreateCylinder('lumoMast', { diameter: 0.05, height: 0.16, tessellation: 5 }, ctx.scene);
    mast.position.y = 0.44;
    const disc = (y: number): Mesh => {
      const m = CylinderBuilder.CreateCylinder('lumoCap', { diameter: 0.4, height: 0.08, tessellation: 12 }, ctx.scene);
      m.position.y = y;
      return m;
    };
    const merged = Mesh.MergeMeshes(
      [disc(0.31), disc(-0.31), mast, box(0.07, 0.1, 0.02, -0.1, 0.04, 0.23), box(0.07, 0.1, 0.02, 0.1, 0.04, 0.23)],
      true,
    ) as Mesh;
    merged.material = this.dark;
    merged.parent = this.root;
    this.rotor = box(0.8, 0.025, 0.09, 0, 0.53, 0);
    this.rotor.material = this.dark;
    this.rotor.parent = this.root;
    this.arrow = CylinderBuilder.CreateCylinder('lumoArrow', { diameterTop: 0, diameterBottom: 0.28, height: 0.45, tessellation: 8 }, ctx.scene);
    this.arrow.material = unlit(ctx, 'lumoArrow', 0.24, 0.91, 1);
    this.arrow.setEnabled(false);
    this.parts.push(body, merged, this.rotor, this.arrow);
    for (const m of this.parts) m.isPickable = false;
  }

  update(s: LumoViewState): void {
    this.root.position.set(s.x, s.y, s.z);
    this.root.rotation.y = s.rotY;
    this.root.rotation.z = s.rotZ;
    this.rotor.rotation.y = s.rotorY;
    this.paper.alpha = Math.max(0.02, s.fade);
    this.dark.alpha = Math.max(0.02, s.fade);
    this.paper.emissiveColor.set(0.95 + s.glow * 0.05, 0.72 + s.glow * 0.14, 0.4 + s.glow * 0.08).toLinearSpaceToRef(this.paper.emissiveColor);
    if (this.withLight) this.lighting.setLantern({ x: s.x, y: s.y, z: s.z }, s.lightIntensity);
    const a = s.arrow;
    this.arrow.setEnabled(a.visible);
    if (a.visible) {
      this.arrow.position.set(a.x, a.y, a.z);
      this.arrow.scaling.setAll(a.scale);
      this.arrow.rotation.y = Math.atan2(a.lookX - a.x, a.lookZ - a.z);
      this.arrow.rotation.x = Math.PI / 2;
    }
  }

  dispose(): void {
    if (this.withLight) this.lighting.setLantern(null, 0);
    for (const m of this.parts) m.dispose();
    this.root.dispose();
    void Vector3;
  }
}
