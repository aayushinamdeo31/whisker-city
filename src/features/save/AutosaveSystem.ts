import type { GameContext } from '../../core/GameContext';
import type { GameSystem } from '../../core/System';
import { ORDER } from '../../core/System';
import type { SaveServiceImpl } from './SaveService';

const AUTOSAVE_EVERY = 30;
const SAFE_SAMPLE_EVERY = 2;

/**
 * Save policy (SPEC F1): every 30 s while wanted == 0 and no mission is active; on mission
 * complete; on `save:request`; on pagehide / tab hidden (skipped while wanted). Also samples the
 * last safe position every 2 s (on foot, grounded, 0 stars, not inside a collider).
 */
export class AutosaveSystem implements GameSystem {
  readonly id = 'autosave';
  readonly order = ORDER.meta;

  private ctx!: GameContext;
  private timer = 0;
  private sample = 0;
  private started = false;
  private readonly offs: (() => void)[] = [];

  constructor(private readonly save: SaveServiceImpl) {}

  init(ctx: GameContext): void {
    this.ctx = ctx;
    this.offs.push(
      ctx.bus.on('mission:completed', () => {
        if (this.started) this.save.save('mission');
      }),
      ctx.bus.on('save:request', ({ reason }) => {
        this.save.save(reason);
      }),
    );
    const hide = (): void => {
      if (this.started && this.ctx.wanted.stars === 0) this.save.save('hidden');
    };
    const onVis = (): void => {
      if (document.visibilityState === 'hidden') hide();
    };
    window.addEventListener('pagehide', hide);
    document.addEventListener('visibilitychange', onVis);
    this.offs.push(
      () => window.removeEventListener('pagehide', hide),
      () => document.removeEventListener('visibilitychange', onVis),
    );
  }

  onStart(ctx: GameContext): void {
    this.started = true;
    this.timer = 0;
    this.sample = 0;
    if (this.save.takeCorruptNotice()) ctx.hud.toast("Save couldn't be read — starting fresh", 3500);
  }

  update(dt: number, ctx: GameContext): void {
    const { cat, wanted, missions, player, world } = ctx;
    this.sample += dt;
    if (this.sample >= SAFE_SAMPLE_EVERY) {
      this.sample = 0;
      if (!cat.car && cat.onGround && wanted.stars === 0 && !world.collision.pointBlocked(cat.pos.x, cat.pos.z, 0.5)) {
        player.lastSafePos.copy(cat.pos);
      }
    }
    this.timer += dt;
    if (this.timer >= AUTOSAVE_EVERY) {
      this.timer = 0;
      if (wanted.stars === 0 && !missions.active) this.save.save('auto');
    }
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.offs.length = 0;
  }
}
