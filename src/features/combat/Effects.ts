import type { FxPort } from '../../engine/ports/FxPort';
import type { Vec3 } from '../../core/math';
import type { AudioManager } from '../../systems/AudioManager';

/**
 * Shared combat effects: visuals go through the engine's FxPort (pooled tracers, flashes, sparks, blasts),
 * gun sounds through the AudioManager. The fx pools are updated by Game via `engine.fx.update`.
 */
export class CombatFx {
  constructor(
    private readonly fx: FxPort,
    private readonly audio: AudioManager,
  ) {}

  /** A bullet trail from a to b (hex colour). */
  tracer(a: Vec3, b: Vec3, color = 0xffe8a0): void {
    this.fx.tracer(a, b, color);
  }

  muzzleFlash(at: Vec3, size = 0.55): void {
    this.fx.muzzleFlash(at, 0, size);
  }

  /** Sparks where a bullet landed (wall = grey, flesh = warm). */
  impact(at: Vec3, hitTarget: boolean): void {
    this.fx.sparks(at, hitTarget ? 6 : 5, hitTarget ? 0xffc27a : 0xfff0c0);
  }

  /** Expanding fireball for explosions. */
  blast(at: Vec3, radius: number): void {
    this.fx.explosion(at, radius);
  }

  /** Gun report: pitched blip + noise burst. */
  gunSfx(freq: number, noise: number, volume = 1): void {
    this.audio.blip(freq, 0.08, 'square', 0.11 * volume, freq * 0.35);
    this.audio.noise(0.12, noise * volume, 700);
  }

  clickSfx(): void {
    this.audio.blip(120, 0.04, 'square', 0.08);
  }
}
