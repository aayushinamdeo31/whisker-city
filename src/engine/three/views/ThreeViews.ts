import type * as THREE from 'three';
import type { QualityProfile } from '../../../core/Quality';
import type {
  BombView, CarKind, CarView, CatView, CopView, LumoView, NpcView, NpcViewKind, NpcViews, RingView, SwarmView, ViewPort,
} from '../../ports/ViewPort';
import type { ThreeAssets } from '../ThreeAssets';
import { ThreeBombView } from './BombView';
import { ThreeCarView } from './CarView';
import { buildCar } from './CarModel';
import { ThreeCatView } from './CatView';
import { createCopView } from './CopView';
import { GloomiteField, VisualPool, type NpcVisual } from './NpcModels';
import { ThreeLumoView } from './LumoView';
import { ThreeRingView } from './RingView';

class PooledNpcView implements NpcView {
  constructor(readonly visual: NpcVisual) {}

  setVisible(v: boolean): void {
    this.visual.root.visible = v;
  }

  setPose(x: number, y: number, z: number, roll: number, scale: number): void {
    const r = this.visual.root;
    r.position.set(x, y, z);
    r.rotation.z = roll;
    r.scale.setScalar(scale);
  }

  animate(dt: number, time: number, speed: number, yaw: number): void {
    this.visual.animate(dt, time, speed, yaw);
  }
}

/** Pooled procedural NPC visuals (SimpleCat / CatModel citizens, Tinkers, Bilge Rats) + the Gloomite swarm. */
class ThreeNpcViews implements NpcViews {
  private readonly pool: VisualPool;

  constructor(private readonly scene: THREE.Scene, quality: QualityProfile) {
    this.pool = new VisualPool(quality.shadows);
  }

  acquire(kind: NpcViewKind, variant: number, hero: boolean): { key: string; view: NpcView } {
    const { key, visual } = this.pool.acquire(kind, variant, hero);
    this.scene.add(visual.root);
    return { key, view: new PooledNpcView(visual) };
  }

  release(key: string, view: NpcView): void {
    const v = (view as PooledNpcView).visual;
    this.scene.remove(v.root);
    this.pool.release(key, v);
  }

  swarm(capacity: number): SwarmView {
    return new GloomiteField(this.scene, capacity);
  }
}

/** three implementation of ViewPort: builds the procedural entity visuals into the engine's scene. */
export class ThreeViews implements ViewPort {
  readonly npcs: NpcViews;

  constructor(private readonly scene: THREE.Scene, private readonly assets: ThreeAssets, quality: QualityProfile) {
    this.npcs = new ThreeNpcViews(scene, quality);
  }

  cat(): CatView {
    return new ThreeCatView(this.scene, this.assets);
  }

  car(kind: CarKind, paint?: number): CarView {
    const m = this.assets.models;
    const visual = buildCar(kind, kind === 'convertible' ? { car: m.carRed, driver: m.timTim, paint } : { car: m.carPolice });
    return new ThreeCarView(this.scene, visual, kind === 'cruiser');
  }

  cop(): CopView {
    return createCopView(this.scene, this.assets);
  }

  lumo(withLight: boolean): LumoView {
    return new ThreeLumoView(this.scene, withLight);
  }

  bomb(): BombView {
    return new ThreeBombView(this.scene);
  }

  ring(x: number, z: number, radius: number, color: number, label?: string): RingView {
    return new ThreeRingView(this.scene, x, z, radius, color, label);
  }
}
