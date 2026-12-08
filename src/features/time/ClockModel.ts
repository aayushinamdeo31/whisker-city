/** Pure clock rules for the day/night cycle (no THREE, no DOM): see docs/LLD.md §5 and SPEC F7. */

/** Real seconds per in-game day (SPEC F7: 16 minutes). */
export const DAY_SECONDS = 960;
/** In-game hours that pass per real second. */
export const HOURS_PER_SECOND = 24 / DAY_SECONDS;
/** Where New Game starts. */
export const START_HOUR = 9;

/** Coarse time-of-day bucket reported by `time:phase`. */
export type Phase = 'dawn' | 'day' | 'dusk' | 'night';

/** Wrap any finite hour into [0, 24). */
export function wrapHour(h: number): number {
  const w = h % 24;
  return w < 0 ? w + 24 : w;
}

/** dawn 05-07, day 07-17, dusk 17-21, night 21-05. */
export function phaseOf(hour: number): Phase {
  const h = wrapHour(hour);
  if (h >= 5 && h < 7) return 'dawn';
  if (h >= 7 && h < 17) return 'day';
  if (h >= 17 && h < 21) return 'dusk';
  return 'night';
}

/** "HH:MM" (24 h clock). */
export function formatClock(hour: number): string {
  const total = Math.floor(wrapHour(hour) * 60);
  const hh = Math.floor(total / 60);
  const mm = total % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

/** Hour -> darkness keyframes, smoothstepped between neighbours (0 = full day, 1 = deep night). */
const NIGHT_KEYS: readonly (readonly [number, number])[] = [
  [0, 1],
  [5, 0.85],
  [7, 0.12],
  [12, 0],
  [17, 0.1],
  [19, 0.35],
  [21, 1],
  [24, 1],
];

/** Darkness 0..1 for an hour of day. */
export function nightAt(hour: number): number {
  const h = wrapHour(hour);
  for (let i = 1; i < NIGHT_KEYS.length; i++) {
    const b = NIGHT_KEYS[i] as readonly [number, number];
    if (h <= b[0]) {
      const a = NIGHT_KEYS[i - 1] as readonly [number, number];
      const t = (h - a[0]) / (b[0] - a[0]);
      return a[1] + (b[1] - a[1]) * (t * t * (3 - 2 * t));
    }
  }
  return 1;
}

/** True when it is dark enough to count as "night" for sleeping / Lumo's lamp (about 19:30-05:30). */
export const isNightHour = (hour: number): boolean => nightAt(hour) > 0.5;

/** Lumo's lamp is on 19:00-06:00 (SPEC F7). */
export const lampOn = (hour: number): boolean => {
  const h = wrapHour(hour);
  return h >= 19 || h < 6;
};

/** The running clock. */
export class ClockModel {
  hour = START_HOUR;

  /** Advance by real seconds of game time; returns the new hour. */
  advance(dt: number): number {
    if (dt > 0 && Number.isFinite(dt)) this.hour = wrapHour(this.hour + dt * HOURS_PER_SECOND);
    return this.hour;
  }

  /** Jump to an hour (wraps; non-finite values are ignored). */
  setHour(h: number): void {
    if (Number.isFinite(h)) this.hour = wrapHour(h);
  }

  get night(): number {
    return nightAt(this.hour);
  }

  get phase(): Phase {
    return phaseOf(this.hour);
  }

  get text(): string {
    return formatClock(this.hour);
  }
}
