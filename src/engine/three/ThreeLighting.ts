import * as THREE from 'three';
import type { LightingPort, LightingState } from '../ports/LightingPort';
import type { World } from '../../world/CityBuilder';

const _c = new THREE.Color();

/**
 * three implementation of LightingPort: applies a LightingState to the world's sun / hemisphere / ambient,
 * fog, sky gradient texture, window + neon materials, street furniture, ocean and renderer exposure.
 */
export class ThreeLighting implements LightingPort {
  private world: World | null = null;
  private neonBase: THREE.Color[] = [];
  private skyCanvas: HTMLCanvasElement | null = null;
  private skyTexture: THREE.CanvasTexture | null = null;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly renderer: THREE.WebGLRenderer,
  ) {}

  /** Connect the built world (called once by ThreeEngine.bindWorld). */
  bindWorld(world: World): void {
    this.world = world;
    const bg = this.scene.background;
    if (bg instanceof THREE.CanvasTexture && bg.image instanceof HTMLCanvasElement) {
      this.skyTexture = bg;
      this.skyCanvas = bg.image;
    }
  }

  apply(s: LightingState): void {
    const world = this.world;
    if (!world) return;
    const set = (c: THREE.Color, hex: number): void => {
      c.setHex(hex, THREE.SRGBColorSpace);
    };
    set(world.sun.color, s.sunColor);
    world.sun.intensity = s.sunIntensity;
    set(world.hemi.color, s.hemiSky);
    set(world.hemi.groundColor, s.hemiGround);
    world.hemi.intensity = s.hemiIntensity;
    set(world.ambient.color, s.ambientColor);
    world.ambient.intensity = s.ambientIntensity;
    this.renderer.toneMappingExposure = s.exposure;

    const fog = this.scene.fog;
    if (fog) {
      set(fog.color, s.fogColor);
      if (fog instanceof THREE.FogExp2) fog.density = s.fogDensity;
    }
    this.paintSky(s);

    for (const m of world.windowMats) m.emissiveIntensity = s.emissive;
    const mats = world.neonMats;
    for (let i = this.neonBase.length; i < mats.length; i++) this.neonBase.push((mats[i] as THREE.MeshBasicMaterial).color.clone());
    for (let i = 0; i < mats.length; i++) (mats[i] as THREE.MeshBasicMaterial).color.copy(this.neonBase[i] as THREE.Color).multiplyScalar(s.neon);
    world.furniture.setNight(s.night);
    world.ocean.setNight(s.night);
  }

  /** Lumo owns its lantern light in M1a; the port hook is a no-op until M1b moves it here. */
  setLantern(_pos: { x: number; y: number; z: number } | null, _intensity: number): void {}

  /** Quality is applied by Game on the renderer in M1a; kept for the port contract. */
  setQuality(_shadows: boolean, _shadowMapSize: number, _post: 'off' | 'basic' | 'full'): void {}

  private paintSky(s: LightingState): void {
    const bg = this.scene.background;
    if (bg instanceof THREE.Color) {
      _c.setHex(s.skyHorizon, THREE.SRGBColorSpace);
      bg.copy(_c);
      return;
    }
    const canvas = this.skyCanvas;
    const tex = this.skyTexture;
    if (!canvas || !tex || bg !== tex) return;
    const g = canvas.getContext('2d');
    if (!g) return;
    const grad = g.createLinearGradient(0, 0, 0, canvas.height);
    const css = (hex: number): string => `rgb(${(hex >> 16) & 255},${(hex >> 8) & 255},${hex & 255})`;
    grad.addColorStop(0, css(s.skyTop));
    grad.addColorStop(0.45, css(s.skyMid));
    grad.addColorStop(0.78, css(s.skyHorizon));
    grad.addColorStop(1, css(s.skyBottom));
    g.fillStyle = grad;
    g.fillRect(0, 0, canvas.width, canvas.height);
    tex.needsUpdate = true;
  }
}
