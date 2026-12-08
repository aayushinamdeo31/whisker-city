import type { QualityTier } from '../../core/Quality';
import type { BombView, CarKind, CarView, CatView, CopView, LumoView, NpcViews, RingView, ViewPort } from '../ports/ViewPort';
import type { BabylonCamera } from './BabylonCamera';
import { BabylonCatView, type ViewContext } from './BabylonCatView';
import { BabylonGltfCat, TIM_TIM_ASSET } from './BabylonGltfCat';
import type { BabylonLighting } from './BabylonLighting';
import { BabylonRingView } from './BabylonRingView';
import { BabylonBombView } from './views/BabylonBombView';
import { BabylonCarView } from './views/BabylonCarView';
import { BabylonCopView } from './views/BabylonCopView';
import { BabylonLumoView } from './views/BabylonLumoView';
import { BabylonNpcViews } from './views/BabylonNpcViews';

/**
 * Babylon ViewPort (ADR-002 M3b): approved glTF Tim Tim (procedural cat as the fallback), round-2 vehicle glTFs with a
 * siren and driver, the smooth bulldog cop, pooled glTF NPCs with crowd LOD and a Gloomite swarm, Lumo and bombs.
 */
export class BabylonViews implements ViewPort {
  readonly npcs: NpcViews;

  constructor(
    private readonly ctx: ViewContext,
    private readonly lighting: BabylonLighting,
    camera: BabylonCamera,
    tier: QualityTier,
  ) {
    this.npcs = new BabylonNpcViews(ctx, tier, () => camera.position);
  }

  cat(): CatView {
    // approved smooth glTF; the procedural port stays as the fallback when the asset row is missing
    return this.ctx.port.has(TIM_TIM_ASSET) ? new BabylonGltfCat(this.ctx) : new BabylonCatView(this.ctx);
  }

  car(kind: CarKind, paint?: number): CarView {
    return new BabylonCarView(this.ctx, kind, paint);
  }

  cop(): CopView {
    return new BabylonCopView(this.ctx);
  }

  lumo(withLight: boolean): LumoView {
    return new BabylonLumoView(this.ctx, this.lighting, withLight);
  }

  bomb(): BombView {
    return new BabylonBombView(this.ctx);
  }

  ring(x: number, z: number, radius: number, color: number, label?: string): RingView {
    return new BabylonRingView(this.ctx.scene, x, z, radius, color, label);
  }
}
