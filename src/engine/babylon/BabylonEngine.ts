import type { Material } from '@babylonjs/core/Materials/material';
import type { QualityProfile } from '../../core/Quality';
import type { Physics } from '../../systems/Physics';
import type { GameWorld } from '../../world/GameWorld';
import { buildCityLayout } from '../../world/layout/buildCityLayout';
import type { CityLayout } from '../../world/layout/types';
import type { AmbientTrafficHandle, AssetTask, EngineAdapter } from '../ports/EngineAdapter';
import { BabylonCharacters } from './BabylonCharacters';
import { BabylonApp } from './BabylonApp';
import { BabylonCamera } from './BabylonCamera';
import { BabylonTraffic } from './traffic/BabylonTraffic';
import { NPC_VIEW_ASSET_IDS } from './views/BabylonNpcViews';
import { BabylonFx } from './BabylonFx';
import { BabylonLighting } from './BabylonLighting';
import { BabylonRenderPort } from './BabylonRenderPort';
import { CITY_VIEW_RADIUS } from './CityRenderer';
import { BabylonViews } from './BabylonViews';
import { BabylonWorld } from './BabylonWorld';

/** Seed shared with the three adapter's `?layout=assets` mode so both engines draw the same city. */
export const LAYOUT_SEED = 0xc47c17;

/** Round-1/round-2 ids the entity views spawn (preloaded so entities never pop in). */
const VIEW_ASSETS = [
  'char.tim_tim',
  'veh.sports_a', 'veh.sports_b', 'veh.police_q', 'veh.taxi_q', 'veh.car_q', 'veh.car_q2', 'veh.suv_q', 'veh.pickup', 'veh.truck_q', 'veh.food_truck',
  'veh.sedan_sports', 'veh.race', 'veh.police', 'veh.kk_police', 'veh.sedan',
  'char.cop_dog', 'char.cop_husky', ...NPC_VIEW_ASSET_IDS,
  'wpn.pistol', 'wpn.smg', 'wpn.shotgun', 'wpn.bomb',
  'pickup.fish_gold', 'pickup.fish', 'pickup.milk', 'pickup.yarn', 'prop.kk_box_a', 'dock.barrel',
];

/**
 * Babylon implementation of EngineAdapter (ADR-002 M3a): scene/app, glTF RenderPort, orbit camera, lighting + post,
 * fx pools, Tim Tim's view and the CityLayout world. `?engine=babylon` selects it; three stays the default.
 */
export class BabylonEngine implements EngineAdapter {
  readonly id = 'babylon' as const;
  readonly app: BabylonApp;
  readonly render: BabylonRenderPort;
  readonly camera: BabylonCamera;
  readonly fx: BabylonFx;
  readonly lighting: BabylonLighting;
  readonly characters: BabylonCharacters;
  readonly views: BabylonViews;
  private quality: QualityProfile;
  private layout: CityLayout | null = null;
  private world: BabylonWorld | null = null;

  constructor(canvas: HTMLCanvasElement, quality: QualityProfile) {
    this.quality = quality;
    this.app = new BabylonApp({ canvas, quality });
    const scene = this.app.scene;
    this.render = new BabylonRenderPort({ scene });
    this.camera = new BabylonCamera(scene);
    this.camera.resize(window.innerWidth, window.innerHeight);
    this.lighting = new BabylonLighting(scene, this.camera.camera, quality);
    this.lighting.bindEmissive(this.render.emissiveMaterials as ReadonlySet<Material>);
    this.render.meshHook = this.lighting.registerMesh;
    this.fx = new BabylonFx(scene);
    this.characters = new BabylonCharacters(() => this.render);
    this.views = new BabylonViews({ scene, port: this.render, hook: this.lighting.registerMesh }, this.lighting, this.camera, quality.tier);
  }

  private ensureLayout(): CityLayout {
    this.layout ??= buildCityLayout(LAYOUT_SEED, this.quality.tier);
    return this.layout;
  }

  loadAssets(task: AssetTask): void {
    const layout = this.ensureLayout();
    task('environment', () => this.lighting.loadEnvironments());
    task('city', async () => {
      await this.render.preload([...new Set([...layout.assetIds, ...VIEW_ASSETS])].filter((id) => this.render.has(id)));
      // build the world and warm every material now, behind the loading bar, so the first frames are never empty
      const world = this.createWorld();
      const warm = this.views.cat();
      await this.app.scene.whenReadyAsync();
      warm.dispose();
      this.world = world;
    });
  }

  private createWorld(): BabylonWorld {
    const world = new BabylonWorld({
      app: this.app,
      port: this.render,
      views: this.views,
      fx: this.fx,
      layout: this.ensureLayout(),
      tier: this.quality.tier,
      baseUrl: (import.meta.env?.BASE_URL as string | undefined) ?? '/',
    });
    this.camera.bindCollision(world.collision);
    this.lighting.bindOcean(world.oceanView);
    return world;
  }

  buildWorld(physics: Physics): GameWorld {
    // normally built by the 'city' load task (shader warm-up); built here when loadAssets was skipped
    this.world ??= this.createWorld();
    this.world.attachPhysics(physics);
    return this.world;
  }

  createTraffic(world: GameWorld): AmbientTrafficHandle {
    return BabylonTraffic.create(this.render, world.roads, world.collision);
  }

  applyQuality(q: QualityProfile): boolean {
    const tierChanged = q.tier !== this.quality.tier;
    this.quality = q;
    this.app.setPixelRatio(q.pixelRatio);
    this.lighting.configure(q);
    this.world?.city && (this.world.city.viewRadius = CITY_VIEW_RADIUS[q.tier]);
    // placements are tier-dependent (density): a reload re-rolls the layout
    return tierChanged;
  }

  setAnimationLoop(cb: (nowMs: number) => void): void {
    this.app.setAnimationLoop(cb);
  }

  get drawCalls(): number {
    return this.app.drawCalls;
  }

  frame(_dt: number): void {
    this.app.render();
  }

  resize(width: number, height: number): void {
    this.app.resize();
    this.camera.resize(width, height);
  }

  dispose(): void {
    this.lighting.dispose();
    this.app.dispose();
  }
}
