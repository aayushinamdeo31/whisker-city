import * as THREE from 'three';
import type { QualityProfile } from '../../core/Quality';
import type { Physics } from '../../systems/Physics';
import { AmbientTraffic } from '../../world/AmbientTraffic';
import { CityBuilder, type World } from '../../world/CityBuilder';
import type { AmbientTrafficHandle, AssetTask, EngineAdapter } from '../ports/EngineAdapter';
import type { RenderPort } from '../ports/RenderPort';
import { CameraRig } from './CameraRig';
import { ThreeCharacters } from './ThreeCharacters';
import { ThreeFx } from './ThreeFx';
import { ThreeLighting } from './ThreeLighting';
import { loadThreeAssets, type ThreeAssets } from './ThreeAssets';
import { ThreeViews } from './views/ThreeViews';

/** Options for the three engine adapter. */
export interface ThreeEngineOptions {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  quality: QualityProfile;
}

/**
 * three.js implementation of EngineAdapter (ADR-002 M1a). It owns the camera rig, the fx pools and the lighting
 * applier; the world's own ThreeRenderPort becomes `render` once `bindWorld` has been called by Game.
 */
export class ThreeEngine implements EngineAdapter {
  readonly id = 'three' as const;
  readonly scene: THREE.Scene;
  readonly renderer: THREE.WebGLRenderer;
  readonly camera: CameraRig;
  readonly fx: ThreeFx;
  readonly lighting: ThreeLighting;
  readonly characters: ThreeCharacters;
  readonly views: ThreeViews;
  /** Textures + drop-in models, filled by `loadAssets` (world builders and views read it). */
  readonly assets: ThreeAssets = { tex: {} as ThreeAssets['tex'], aspect: {} as ThreeAssets['aspect'], models: {} };
  private world: World | null = null;

  constructor(opts: ThreeEngineOptions) {
    this.renderer = opts.renderer;
    this.scene = opts.scene;
    this.camera = new CameraRig(window.innerWidth / window.innerHeight);
    this.camera.resize(window.innerWidth, window.innerHeight);
    this.fx = new ThreeFx(this.scene);
    this.lighting = new ThreeLighting(this.scene, this.renderer);
    this.characters = new ThreeCharacters(() => this.render);
    this.views = new ThreeViews(this.scene, this.assets, opts.quality);
  }

  loadAssets(task: AssetTask): void {
    loadThreeAssets(task, this.renderer.capabilities.getMaxAnisotropy(), this.assets);
  }

  buildWorld(physics: Physics): World {
    const world = new CityBuilder(this.scene, this.assets, this.fx.particles, physics).build();
    this.bindWorld(world);
    return world;
  }

  createTraffic(world: World): AmbientTrafficHandle {
    return new AmbientTraffic(this.scene, world.roads, world.collision);
  }

  applyQuality(q: QualityProfile): boolean {
    const shadowsChanged = q.shadows !== this.renderer.shadowMap.enabled;
    this.renderer.setPixelRatio(q.pixelRatio);
    return shadowsChanged;
  }

  setAnimationLoop(cb: (nowMs: number) => void): void {
    this.renderer.setAnimationLoop(cb);
  }

  /** The world's RenderPort (spawn assets here). Only valid after `bindWorld`. */
  get render(): RenderPort {
    const port = this.world?.kit?.port;
    if (!port) throw new Error('ThreeEngine.render used before bindWorld()');
    return port;
  }

  /** Connect the built world: camera collision, lighting targets, render port. */
  private bindWorld(world: World): void {
    this.world = world;
    this.camera.bindCollision(world.collision);
    this.lighting.bindWorld(world);
  }

  get drawCalls(): number {
    return this.renderer.info.render.calls;
  }

  frame(_dt: number): void {
    this.renderer.render(this.scene, this.camera.camera);
  }

  resize(width: number, height: number): void {
    this.renderer.setSize(width, height, false);
    this.camera.resize(width, height);
  }

  dispose(): void {
    this.renderer.dispose();
  }
}
