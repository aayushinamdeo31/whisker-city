import type { MeleeResult, MeleeService } from '../../core/tokens';
import { V2, V3 } from '../../core/math';

/** The slice of the game a claw swing touches (injected so the rules are unit-testable). */
export interface MeleePorts {
  /** Swipe sound + whoosh. */
  swingSfx(): void;
  /** Crate / can sfx after the props reacted. */
  propSfx(broken: boolean, tipped: boolean): void;
  /** Flick crates and cans in the cone; returns crates broken and cans tipped. */
  props(origin: V3, facing: V2, reach: number): { broken: V3[]; tipped: number };
  dropLoot(pos: V3): void;
  /** Swat pickups out of the way. */
  swatPickups(origin: V3, facing: V2, reach: number): void;
  /** Stun cops / push cruisers. */
  police(origin: V3, facing: V2, reach: number): { cop: boolean; car: boolean };
  /** Called when a cop or cruiser was clawed outside combat scoring (+1 star, alert, toast). */
  policeHit(cop: boolean): void;
}

/** MeleeService implementation: the old `Game.onSwipe`, minus Damageable damage (WeaponSystem owns that). */
export class Melee implements MeleeService {
  constructor(private readonly ports: MeleePorts) {}

  swing(origin: V3, facing: V2, reach: number): MeleeResult {
    const p = this.ports;
    p.swingSfx();
    const { broken, tipped } = p.props(origin, facing, reach);
    p.propSfx(broken.length > 0, tipped > 0);
    for (const pos of broken) p.dropLoot(pos);
    p.swatPickups(origin, facing, reach);
    const hit = p.police(origin, facing, reach);
    if (hit.cop || hit.car) p.policeHit(hit.cop);
    return { broken: broken.length, hitCar: hit.car };
  }
}
