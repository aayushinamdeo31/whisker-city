import { GARAGE_PAINTS, GARAGE_PRICE, VET_PRICE } from '../../data/shops';
import { isNightHour } from '../time/ClockModel';

/** Nine Lives Vet: can Tim Tim be patched up? */
export function vetCheck(input: { health: number; maxHealth: number; fish: number }): 'ok' | 'full' | 'broke' {
  if (input.health >= input.maxHealth) return 'full';
  return input.fish < VET_PRICE ? 'broke' : 'ok';
}

/** Fresh Coat Garage: why the respray is refused, or 'ok'. `pinned` = a mission holds the wanted level. */
export function garageCheck(input: { driving: boolean; seen: boolean; pinned: boolean; fish: number }): 'ok' | 'not_driving' | 'seen' | 'pinned' | 'broke' {
  if (!input.driving) return 'not_driving';
  if (input.seen) return 'seen';
  if (input.pinned) return 'pinned';
  return input.fish < GARAGE_PRICE ? 'broke' : 'ok';
}

/** Tim Tim's Box: sleeping skips the night (to 08:00); during the day the clock is left alone. */
export function sleepTarget(hour: number): number | null {
  return isNightHour(hour) ? 8 : null;
}

/** A respray colour different from the current one. */
export function nextPaint(current: number | null, rnd: () => number = Math.random): number {
  const options = GARAGE_PAINTS.filter((p) => p !== current);
  return options[Math.floor(rnd() * options.length)] as number;
}
