import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Material } from '@babylonjs/core/Materials/material';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Constants } from '@babylonjs/core/Engines/constants';
import type { Scene } from '@babylonjs/core/scene';
import type { LayoutLight } from '../../../world/layout/types';
import type { LightingState } from '../../ports/LightingPort';
import '../imports';

const registry = new WeakMap<Scene, NightGlow>();

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Night-only emissive layer of the city: lit window panes and lamp bulbs (unlit PBR, HDR so bloom picks them up) and
 * additive light pools on the ground. The meshes are merged per chunk by CityRenderer; this class owns the two
 * materials and the day/night level (everything is disabled by day, so it costs no draw calls).
 */
export class NightGlow {
  /** HDR-capable unlit material for windows and bulbs (vertex colour = emitted colour). */
  readonly glowMat: PBRMaterial;
  /** Additive radial-gradient material for ground light pools. */
  readonly poolMat: StandardMaterial;
  /** Night level 0..1 (windows/bulbs). */
  level = 0;
  /** Street lamps / neon signs of the layout (positions for light pools and the clustered point lights). */
  sources: readonly LayoutLight[] = [];

  /** Glow state registered for a scene (BabylonLighting looks it up by scene). */
  static forScene(scene: Scene): NightGlow | undefined {
    return registry.get(scene);
  }

  /** Get-or-create the scene's NightGlow. */
  static ensure(scene: Scene): NightGlow {
    let g = registry.get(scene);
    if (!g) registry.set(scene, (g = new NightGlow(scene)));
    return g;
  }

  private constructor(scene: Scene) {
    const m = new PBRMaterial('night:glow', scene);
    m.unlit = true;
    m.albedoColor = new Color3(2.4, 2.4, 2.4);
    m.backFaceCulling = false;
    m.environmentIntensity = 0;
    m.disableLighting = true;
    this.glowMat = m;

    const tex = new DynamicTexture('night:pool', { width: 128, height: 128 }, scene, true);
    const ctx = tex.getContext();
    const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.45)');
    g.addColorStop(0.7, 'rgba(255,255,255,0.12)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    tex.update(false);
    tex.wrapU = tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    const p = new StandardMaterial('night:pool', scene);
    p.disableLighting = true;
    p.diffuseColor = new Color3(0, 0, 0);
    p.specularColor = Color3.Black();
    p.emissiveTexture = tex;
    p.emissiveColor = new Color3(0.9, 0.9, 0.9);
    p.transparencyMode = Material.MATERIAL_ALPHABLEND;
    p.alphaMode = Constants.ALPHA_ADD;
    p.backFaceCulling = false;
    p.disableDepthWrite = true;
    p.fogEnabled = false;
    p.zOffset = -2;
    this.poolMat = p;
  }

  /** True while any night glow should render. */
  get active(): boolean {
    return this.level > 0.02;
  }

  /** Follow the palette: windows and bulbs ramp in with night, pools slightly earlier. */
  apply(s: LightingState): void {
    this.level = smooth(0.08, 0.5, s.night);
    const k = 0.3 + 1.7 * this.level;
    this.glowMat.albedoColor.set(k, k, k);
    const pl = this.level;
    this.poolMat.emissiveColor.set(pl * 0.85, pl * 0.85, pl * 0.85);
  }
}
