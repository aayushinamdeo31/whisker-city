import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { SphereBuilder } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { BombView } from '../../ports/ViewPort';
import type { ViewContext } from '../BabylonCatView';
import { BabylonModelHandle } from '../BabylonRenderPort';

/** A thrown catnip bomb: the round-2 `wpn.bomb` glTF, with a hot-wire spark sphere that blinks. */
export class BabylonBombView implements BombView {
  private readonly root: TransformNode;
  private readonly model: BabylonModelHandle | null;
  private readonly spark: Mesh;
  private readonly sparkMat: StandardMaterial;

  constructor(ctx: ViewContext) {
    this.root = new TransformNode('bomb', ctx.scene);
    this.root.setEnabled(false);
    this.model = ctx.port.has('wpn.bomb') ? (ctx.port.spawn('wpn.bomb', { pos: { x: 0, y: -0.14, z: 0 }, scale: 1.25 }) as BabylonModelHandle) : null;
    if (this.model) this.model.root.parent = this.root;
    this.sparkMat = new StandardMaterial('bombspark', ctx.scene);
    this.sparkMat.diffuseColor = new Color3(0.3, 0.8, 0.4);
    this.sparkMat.emissiveColor = Color3.Black();
    this.spark = SphereBuilder.CreateSphere('bombspark', { diameter: this.model ? 0.1 : 0.4, segments: 8 }, ctx.scene);
    this.spark.material = this.sparkMat;
    this.spark.parent = this.root;
    this.spark.position.y = this.model ? 0.2 : 0;
    this.spark.isPickable = false;
  }

  setVisible(v: boolean): void {
    this.root.setEnabled(v);
  }

  setPosition(x: number, y: number, z: number): void {
    this.root.position.set(x, y, z);
  }

  setBlink(on: boolean): void {
    this.sparkMat.emissiveColor.set(on ? 1 : 0, on ? 0.3 : 0, on ? 0.1 : 0);
  }
}
