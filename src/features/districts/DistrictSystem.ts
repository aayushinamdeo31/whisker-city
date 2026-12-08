import type { GameContext } from '../../core/GameContext';
import type { GameSystem } from '../../core/System';
import { type District } from '../../core/events';
import { DISTRICT_NAMES } from '../../world/CityBuilder';
import { DistrictTracker } from './DistrictTracker';

/** Shows the district banner and emits `district:entered` when Tim Tim crosses a border (SPEC F6). */
export class DistrictSystem implements GameSystem {
  readonly id = 'districts';
  readonly order = 410;
  private readonly tracker = new DistrictTracker<District>(0.5);

  init(ctx: GameContext): void {
    ctx.debug.register('district', () => ctx.world.districtAt(ctx.cat.pos.x, ctx.cat.pos.z));
  }

  onStart(): void {
    this.tracker.reset();
  }

  update(dt: number, ctx: GameContext): void {
    const { world, cat } = ctx;
    const d = this.tracker.update(dt, () => world.districtAt(cat.pos.x, cat.pos.z));
    if (!d) return;
    const name = DISTRICT_NAMES[d];
    ctx.hud.showDistrict(name);
    ctx.bus.emit('district:entered', { district: d, name });
  }
}
