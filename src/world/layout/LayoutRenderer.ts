import type { CollisionSystem } from '../../systems/CollisionSystem';
import type { AssetKit } from '../AssetKit';
import type { CityLayout } from './types';

/**
 * Three adapter for an engine-neutral CityLayout: tinted placements become single models, the rest are
 * queued into per-chunk instanced batches (flushed by the kit), colliders go to the world's CollisionSystem.
 * Returns the number of rendered placements. The Babylon renderer will do the same through its RenderPort.
 */
export function renderLayout(layout: CityLayout, kit: AssetKit, collision: CollisionSystem): number {
  let n = 0;
  for (const p of layout.placements) {
    if (!kit.has(p.assetId)) continue;
    if (p.collider) {
      collision.add(p.collider.min, p.collider.max, p.collider.kind, { blocksSight: p.collider.kind === 'building' });
    }
    if (p.tint !== undefined) kit.one(p.assetId, p.pos.x, p.pos.z, p.yaw, p.tint, p.scale, p.pos.y);
    else kit.add(p.assetId, p.pos.x, p.pos.z, p.yaw, p.scale, p.pos.y);
    n++;
  }
  return n;
}
