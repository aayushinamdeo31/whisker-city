import type { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { ColorCurves } from '@babylonjs/core/Materials/colorCurves';
import { CubeTexture } from '@babylonjs/core/Materials/Textures/cubeTexture';
import { HDRCubeTexture } from '@babylonjs/core/Materials/Textures/hdrCubeTexture';
import { ImageProcessingConfiguration } from '@babylonjs/core/Materials/imageProcessingConfiguration';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import type { Material } from '@babylonjs/core/Materials/material';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { PointLight } from '@babylonjs/core/Lights/pointLight';
import { CascadedShadowGenerator } from '@babylonjs/core/Lights/Shadows/cascadedShadowGenerator';
import { GlowLayer } from '@babylonjs/core/Layers/glowLayer';
import { DefaultRenderingPipeline } from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline';
import type { SSAO2RenderingPipeline } from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/ssao2RenderingPipeline';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { QualityProfile } from '../../core/Quality';
import type { LightingPort, LightingState } from '../ports/LightingPort';
import type { BabylonOcean } from './BabylonOcean';
import { BabylonSky } from './BabylonSky';
import { NightGlow } from './city/NightGlow';
import { srgb } from './color';
import './imports';

/** Calibration of the palette's three-era intensities against Babylon's PBR light units (tuned against three screenshots). */
const K_SUN = 0.85;
const K_HEMI = 1.0;
const K_AMBIENT = 0.4;
const K_EXPOSURE = 1.0;

type EnvName = 'day' | 'sunset' | 'night';
const ENV_INTENSITY: Record<EnvName, number> = { day: 0.8, sunset: 0.6, night: 0.42 };
/** Clustered point lights (nearest lamps / neon signs) per tier. */
const CLUSTER: Record<'low' | 'medium' | 'high', number> = { low: 0, medium: 3, high: 6 };

const _dir = new Vector3();
const _toSun = new Vector3();

/** Post-processing tier derived from the quality profile. */
type PostLevel = 'off' | 'basic' | 'full';

/**
 * Babylon implementation of LightingPort (ADR-002): sun (DirectionalLight + CascadedShadowGenerator), hemisphere and
 * ambient fill, HDRI image-based lighting blended by hour, gradient sky, exponential fog, emissive window/neon
 * materials with a GlowLayer, and a DefaultRenderingPipeline (ACES, bloom, FXAA, sharpen; SSAO2 on high only).
 */
export class BabylonLighting implements LightingPort {
  readonly sun: DirectionalLight;
  readonly sky: BabylonSky;
  /** Meshes drawn into the shadow map. */
  private readonly casters: AbstractMesh[] = [];
  private shadow: CascadedShadowGenerator | null = null;
  private readonly hemi: HemisphericLight;
  private readonly ambient: HemisphericLight;
  private readonly lantern: PointLight;
  private pipeline: DefaultRenderingPipeline | null = null;
  private ssao: SSAO2RenderingPipeline | null = null;
  private glow: GlowLayer | null = null;
  private ocean: BabylonOcean | null = null;
  private readonly envs: Partial<Record<EnvName, BaseTexture>> = {};
  private envName: EnvName | null = null;
  private emissiveMats: ReadonlySet<Material> = new Set();
  private lastState: LightingState | null = null;
  private post: PostLevel = 'off';
  private glowMeshes = 0;
  private readonly cluster: PointLight[] = [];
  private clusterMax = 0;
  private clusterClock = 0;
  private nightLevel = 0;
  private castRadius = 60;
  private castDirty = false;
  private castClock = 0;

  constructor(
    private readonly scene: Scene,
    private readonly camera: FreeCamera,
    quality: QualityProfile,
  ) {
    this.sun = new DirectionalLight('sun', new Vector3(-0.5, -0.8, -0.3), scene);
    this.hemi = new HemisphericLight('hemi', new Vector3(0, 1, 0), scene);
    this.ambient = new HemisphericLight('ambient', new Vector3(0, 1, 0), scene);
    this.ambient.specular = Color3.Black();
    this.lantern = new PointLight('lantern', new Vector3(0, 3, 0), scene);
    this.lantern.intensity = 0;
    this.lantern.range = 22;
    this.lantern.diffuse = new Color3(1, 0.8, 0.45);
    this.lantern.specular = Color3.Black();
    this.sky = new BabylonSky(scene);

    scene.fogMode = 2; // FOGMODE_EXP2
    const ip = scene.imageProcessingConfiguration;
    ip.toneMappingEnabled = true;
    ip.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
    ip.exposure = 1.05;
    ip.contrast = 1.05;

    this.configure(quality);
    scene.onBeforeRenderObservable.add(() => {
      const dt = scene.getEngine().getDeltaTime() / 1000;
      this.updateCluster(dt);
      this.updateCasters(dt);
    });
  }

  /** Shadow list = casters within the cascade range of the camera (disposed / disabled meshes dropped); re-evaluated at 4 Hz. */
  private updateCasters(dt: number): void {
    this.castClock -= dt;
    const list = this.shadow?.getShadowMap()?.renderList;
    if (!list || (this.castClock > 0 && !this.castDirty)) return;
    this.castClock = 0.25;
    this.castDirty = false;
    list.length = 0;
    const cam = this.camera.position;
    const r = this.castRadius;
    for (let i = this.casters.length - 1; i >= 0; i--) {
      const m = this.casters[i] as AbstractMesh;
      if (m.isDisposed()) { this.casters.splice(i, 1); continue; }
      if (!m.isEnabled()) continue;
      const b = m.getBoundingInfo().boundingBox;
      const dx = Math.max(b.minimumWorld.x - cam.x, 0, cam.x - b.maximumWorld.x);
      const dz = Math.max(b.minimumWorld.z - cam.z, 0, cam.z - b.maximumWorld.z);
      // tall statics (merged city chunks) cast out to the cascade range; cars / people only near the player
      const lim = m.name.startsWith('city:') ? r : Math.min(r, 42);
      if (dx * dx + dz * dz < lim * lim) list.push(m);
    }
  }

  /** Re-pick the nearest lamps / neon signs every 0.3 s and drive the clustered point lights (night only). */
  private updateCluster(dt: number): void {
    this.clusterClock -= dt;
    if (this.clusterClock > 0) return;
    this.clusterClock = 0.3;
    const glow = NightGlow.forScene(this.scene);
    const on = !!glow && glow.active && this.clusterMax > 0;
    for (let i = 0; i < this.cluster.length; i++) {
      const l = this.cluster[i] as PointLight;
      if (!on || i >= this.clusterMax) { if (l.isEnabled()) l.setEnabled(false); continue; }
    }
    if (!on || !glow) return;
    const cam = this.camera.position;
    const fwd = this.camera.getDirection(Vector3.Forward(this.scene.useRightHandedSystem));
    const fx = cam.x + fwd.x * 14;
    const fz = cam.z + fwd.z * 14;
    const best: { d: number; i: number }[] = [];
    const src = glow.sources;
    for (let i = 0; i < src.length; i++) {
      const s = src[i] as (typeof src)[number];
      const d = (s.x - fx) * (s.x - fx) + (s.z - fz) * (s.z - fz) + (s.kind === 'neon' ? -40 : 0);
      if (best.length < this.clusterMax) { best.push({ d, i }); best.sort((a, b) => a.d - b.d); }
      else if (d < (best[best.length - 1] as { d: number }).d) { best[best.length - 1] = { d, i }; best.sort((a, b) => a.d - b.d); }
    }
    while (this.cluster.length < this.clusterMax) {
      const l = new PointLight(`cluster${this.cluster.length}`, new Vector3(), this.scene);
      l.specular = Color3.Black();
      l.range = 16;
      this.cluster.push(l);
    }
    best.forEach((b, k) => {
      const s = src[b.i] as (typeof src)[number];
      const l = this.cluster[k] as PointLight;
      l.position.set(s.x, s.y - 0.3, s.z);
      srgb(s.color, l.diffuse);
      l.intensity = (s.kind === 'lamp' ? 1.5 : 2.0) * this.nightLevel;
      l.range = s.kind === 'lamp' ? 13 : 10;
      if (!l.isEnabled()) l.setEnabled(true);
    });
    for (let k = best.length; k < this.clusterMax; k++) (this.cluster[k] as PointLight).setEnabled(false);
  }

  /** Receive the Ocean so the palette reaches its uniforms. */
  bindOcean(o: BabylonOcean): void {
    this.ocean = o;
    if (this.lastState) this.apply(this.lastState);
  }

  /** Materials (from the render port) whose emissive follows the day/night glow. */
  bindEmissive(mats: ReadonlySet<Material>): void {
    this.emissiveMats = mats;
  }

  /** Mesh hook for the render port: shadow casters and glow inclusion. */
  registerMesh = (mesh: AbstractMesh, cast: boolean): void => {
    if (cast) {
      this.casters.push(mesh);
      if (this.shadow) this.castDirty = true;
    }
    if (mesh instanceof Mesh && mesh.material && this.emissiveMats.has(mesh.material)) this.addGlow(mesh);
  };

  /** Number of meshes in the glow layer (diagnostics). */
  get glowCount(): number {
    return this.glowMeshes;
  }

  private addGlow(mesh: Mesh): void {
    if (this.post !== 'full' && this.post !== 'basic') return;
    if (!this.glow) {
      this.glow = new GlowLayer('glow', this.scene, { mainTextureFixedSize: 512, blurKernelSize: 24 });
      this.glow.intensity = 0.6;
    }
    this.glow.addIncludedOnlyMesh(mesh);
    this.glowMeshes++;
  }

  /** Load the three prefiltered environments (`.env` baked by scripts/env, falling back to the raw `.hdr`). */
  async loadEnvironments(): Promise<void> {
    const base = (import.meta.env?.BASE_URL as string | undefined) ?? '/';
    const files: Record<EnvName, string> = { day: 'sunny_day_1k', sunset: 'sunset_1k', night: 'night_city_1k' };
    await Promise.all(
      (Object.keys(files) as EnvName[]).map(async (name) => {
        const stem = `${base}assets/env/${files[name]}`;
        let tex: BaseTexture | null = null;
        const hasEnv = await fetch(`${stem}.env`, { method: 'HEAD' }).then((r) => r.ok && !(r.headers.get('content-type') ?? '').includes('html')).catch(() => false);
        if (hasEnv) {
          tex = await new Promise<BaseTexture>((resolve, reject) => {
            const t = CubeTexture.CreateFromPrefilteredData(`${stem}.env`, this.scene);
            t.onLoadObservable.addOnce(() => resolve(t));
            window.setTimeout(() => reject(new Error('env timeout')), 15000);
          }).catch(() => null);
        }
        if (!tex) {
          tex = await new Promise<BaseTexture>((resolve, reject) => {
            const t = new HDRCubeTexture(`${stem}.hdr`, this.scene, 128, false, true, false, true, () => resolve(t), (m) => reject(new Error(m)));
          }).catch(() => null);
        }
        if (tex) this.envs[name] = tex;
      }),
    );
    if (this.lastState) this.apply(this.lastState);
  }

  /** (Re)build shadows and post-processing for a quality profile. */
  configure(q: QualityProfile): void {
    this.setQuality(q.shadows, q.shadowMapSize, q.tier === 'high' ? 'full' : q.tier === 'medium' ? 'basic' : 'off', q.tier);
  }

  setQuality(shadows: boolean, shadowMapSize: number, post: PostLevel, tier: 'low' | 'medium' | 'high' = post === 'full' ? 'high' : post === 'basic' ? 'medium' : 'low'): void {
    // ---- shadows
    this.shadow?.dispose();
    this.shadow = null;
    if (shadows) {
      const cascades = 2;
      const g = new CascadedShadowGenerator(shadowMapSize, this.sun);
      g.numCascades = cascades;
      g.lambda = 0.7;
      g.shadowMaxZ = tier === 'high' ? 80 : 55;
      g.stabilizeCascades = true;
      g.autoCalcDepthBounds = false;
      g.usePercentageCloserFiltering = true;
      g.filteringQuality = tier === 'high' ? 1 : 2; // MEDIUM / LOW PCF
      g.bias = 0.0015;
      g.normalBias = 0.03;
      g.depthClamp = true;
      g.cascadeBlendPercentage = 0.08;
      g.transparencyShadow = false;
      g.getShadowMap()!.renderList = [];
      this.castRadius = tier === 'high' ? 80 : 55;
      this.castDirty = true;
      this.castClock = 0;
      this.shadow = g;
    }
    this.sun.shadowEnabled = shadows;

    // ---- post
    this.post = post;
    this.clusterMax = CLUSTER[tier];
    this.ssao?.dispose();
    this.ssao = null;
    this.pipeline?.dispose();
    this.pipeline = new DefaultRenderingPipeline('wc', true, this.scene, [this.camera]);
    const p = this.pipeline;
    p.imageProcessingEnabled = true;
    p.imageProcessing.toneMappingEnabled = true;
    p.imageProcessing.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
    const cc = new ColorCurves();
    cc.globalSaturation = 16;
    cc.shadowsHue = 250;
    cc.shadowsDensity = 20;
    cc.shadowsSaturation = 15;
    p.imageProcessing.colorCurvesEnabled = true;
    p.imageProcessing.colorCurves = cc;
    p.imageProcessing.contrast = 1.14;
    p.imageProcessing.vignetteEnabled = post !== 'off';
    p.imageProcessing.vignetteWeight = 1.6;
    p.imageProcessing.vignetteStretch = 0.3;
    p.imageProcessing.vignetteColor.set(0, 0, 0, 0);
    p.fxaaEnabled = post !== 'off';
    p.sharpenEnabled = post === 'full';
    if (p.sharpenEnabled) p.sharpen.edgeAmount = 0.25;
    p.bloomEnabled = post !== 'off';
    p.bloomThreshold = 0.9;
    p.bloomWeight = post === 'full' ? 0.32 : 0.22;
    p.bloomKernel = 48;
    p.bloomScale = 0.5;
    if (post === 'full' && new URLSearchParams(window.location.search).get('ssao') !== '0') {
      // SSAO2 is high-tier only: its code loads as a separate chunk
      const cam = this.camera;
      void import('@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/ssao2RenderingPipeline').then(({ SSAO2RenderingPipeline: S }) => {
        if (this.pipeline !== p || this.ssao) return;
        const o = new S('ssao', this.scene, { ssaoRatio: 0.5, blurRatio: 0.5 }, [cam]);
        o.radius = 2.2;
        o.totalStrength = 0.8;
        o.expensiveBlur = false;
        o.samples = 8;
        o.maxZ = 80;
        this.ssao = o;
      });
    }
    if (this.lastState) this.apply(this.lastState);
  }

  apply(s: LightingState): void {
    this.lastState = s;
    const el = Math.max(Math.abs(s.sunElevation), 0.38);
    const ce = Math.cos(el);
    _toSun.set(ce * Math.sin(s.sunAzimuth), Math.sin(el), ce * Math.cos(s.sunAzimuth));
    _dir.copyFrom(_toSun).scaleInPlace(-1);
    this.sun.direction.copyFrom(_dir);
    this.sun.diffuse = srgb(s.sunColor, this.sun.diffuse);
    this.sun.specular = this.sun.diffuse;
    this.sun.intensity = s.sunIntensity * K_SUN;

    this.hemi.diffuse = srgb(s.hemiSky, this.hemi.diffuse);
    this.hemi.groundColor = srgb(s.hemiGround, this.hemi.groundColor);
    this.hemi.specular = this.hemi.diffuse;
    this.hemi.intensity = s.hemiIntensity * K_HEMI * (1 + 1.1 * s.night);
    this.ambient.diffuse = srgb(s.ambientColor, this.ambient.diffuse);
    this.ambient.groundColor = this.ambient.diffuse;
    this.ambient.intensity = s.ambientIntensity * K_AMBIENT * (1 + 0.9 * s.night);

    this.scene.fogColor = srgb(s.fogColor, this.scene.fogColor);
    this.scene.fogDensity = s.fogDensity;
    this.scene.clearColor.set(this.scene.fogColor.r, this.scene.fogColor.g, this.scene.fogColor.b, 1);
    this.scene.imageProcessingConfiguration.exposure = s.exposure * K_EXPOSURE;
    if (this.pipeline) this.pipeline.imageProcessing.exposure = s.exposure * K_EXPOSURE;

    // image-based lighting: nearest of day / sunset / night by hour
    const h = s.hour;
    const want: EnvName = h < 5 || h >= 20 ? 'night' : h < 7 || h >= 17 ? 'sunset' : 'day';
    // the baked night HDRI is sodium-orange and turns every neutral surface brown: night borrows the (blue) day sky at low intensity
    const tex = (want === 'night' ? this.envs.day : this.envs[want]) ?? this.envs.day ?? this.envs.sunset ?? this.envs.night;
    if (tex && this.envName !== want) {
      this.scene.environmentTexture = tex;
      this.envName = want;
    }
    this.scene.environmentIntensity = ENV_INTENSITY[want];

    for (const m of this.emissiveMats) (m as Material & { emissiveIntensity: number }).emissiveIntensity = s.emissive;
    if (this.glow) this.glow.intensity = 0.15 + 0.9 * s.neon * s.night;

    NightGlow.forScene(this.scene)?.apply(s);
    this.nightLevel = NightGlow.forScene(this.scene)?.level ?? 0;
    if (this.pipeline) {
      this.pipeline.bloomThreshold = 0.9 - 0.4 * this.nightLevel;
      this.pipeline.bloomWeight = (this.post === 'full' ? 0.32 : 0.22) + 0.55 * this.nightLevel;
    }
    this.sky.apply(s, _toSun);
    this.ocean?.apply(s, _toSun);
  }

  /** Keep the sun's shadow volume centred on the action (directional lights do not need a position, but the CSM uses the camera). */
  follow(_focus: { x: number; y: number; z: number }): void {
    // cascaded shadows follow the active camera frustum automatically
  }

  setLantern(pos: { x: number; y: number; z: number } | null, intensity: number): void {
    if (!pos || intensity <= 0) {
      this.lantern.intensity = 0;
      return;
    }
    this.lantern.position.set(pos.x, pos.y, pos.z);
    this.lantern.intensity = intensity * 0.5;
  }

  dispose(): void {
    this.shadow?.dispose();
    this.pipeline?.dispose();
    this.ssao?.dispose();
    this.glow?.dispose();
  }
}
