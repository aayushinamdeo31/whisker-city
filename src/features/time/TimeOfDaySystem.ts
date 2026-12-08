import type { GameContext } from '../../core/GameContext';
import type { Persistable } from '../../core/Persistable';
import type { GameSystem } from '../../core/System';
import { ORDER } from '../../core/System';
import { SAVE, type ClockService } from '../../core/tokens';
import { ClockModel, START_HOUR, formatClock, wrapHour, type Phase } from './ClockModel';
import { computeLighting, newLightingState } from './lightingState';

/** Serialized 'time' slice. */
export interface TimeSave {
  hour: number;
}

/** Apply the look again once the clock moved this many hours (~0.4 s of real time). */
const APPLY_STEP = 0.01;
/**
 * Day/night cycle (SPEC F7): advances the clock, interpolates the lighting palette, drives window
 * glow / neon / street lamps / ocean, shows the HUD clock, emits `time:phase`, provides CLOCK and
 * owns the persisted 'time' slice.
 */
export class TimeOfDaySystem implements GameSystem, ClockService, Persistable<TimeSave> {
  readonly id = 'time';
  readonly order = ORDER.world;
  readonly saveKey = 'time';
  readonly saveVersion = 1;

  private readonly model = new ClockModel();
  private ctx!: GameContext;
  private lastApplied = -99;
  private lastMinuteText = '';
  private lastPhase: Phase | null = null;
  private readonly state = newLightingState();
  /** Debug/test: stop the clock from advancing. */
  frozen = false;

  get hour(): number {
    return this.model.hour;
  }

  get night(): number {
    return this.model.night;
  }

  setHour(h: number): void {
    this.model.setHour(h);
    if (this.ctx) {
      this.apply(true);
      this.syncPhase();
    }
  }

  serialize(): TimeSave {
    return { hour: this.model.hour };
  }

  deserialize(data: unknown): void {
    const h = (data as { hour?: unknown } | null)?.hour;
    if (typeof h === 'number' && Number.isFinite(h)) this.model.setHour(wrapHour(h));
    else this.model.setHour(START_HOUR);
    if (this.ctx) this.apply(true);
  }

  reset(): void {
    this.model.setHour(START_HOUR);
    if (this.ctx) this.apply(true);
  }

  init(ctx: GameContext): void {
    this.ctx = ctx;
    ctx.services.tryGet(SAVE)?.register(this);
    ctx.debug.register('setHour', (h: number) => this.setHour(h));
    ctx.debug.register('hour', () => this.model.hour);
    ctx.debug.register('freezeClock', (f: boolean) => {
      this.frozen = !!f;
    });
    this.apply(true);
  }

  onStart(): void {
    this.apply(true);
    this.lastPhase = null;
    this.syncPhase();
  }

  update(dt: number): void {
    if (!this.frozen) this.model.advance(dt);
    const moved = Math.abs(this.model.hour - this.lastApplied);
    if (moved >= APPLY_STEP && 24 - moved >= APPLY_STEP) this.apply(false);
    const text = formatClock(this.model.hour);
    if (text !== this.lastMinuteText) {
      this.lastMinuteText = text;
      this.ctx.hud.setClock(text);
    }
    this.syncPhase();
  }

  private syncPhase(): void {
    const ph = this.model.phase;
    if (ph === this.lastPhase) return;
    this.lastPhase = ph;
    this.ctx.bus.emit('time:phase', { phase: ph, hour: this.model.hour });
  }

  /** Compute the look for the current hour and hand it to the engine. */
  private apply(force: boolean): void {
    const hour = this.model.hour;
    if (!force && Math.abs(hour - this.lastApplied) < 1e-9) return;
    this.lastApplied = hour;
    this.ctx.engine.lighting.apply(computeLighting(hour, this.model.night, this.state));
  }
}
