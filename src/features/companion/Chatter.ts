import type { District } from '../../core/events';

/** At most one chatter line per `gap` seconds (SPEC F8: 1 / 60 s). */
export class ChatterGate {
  private last = -Infinity;

  constructor(private readonly gap = 60) {}

  /** True (and arms the gate) if enough time has passed since the last line. */
  tryFire(now: number): boolean {
    if (now - this.last < this.gap) return false;
    this.last = now;
    return true;
  }

  /** Forget history (new game). */
  reset(): void {
    this.last = -Infinity;
  }
}

const LINES: Record<District, readonly string[]> = {
  downtown: ['Deco Downtown! Shiny. Mind the glass, Tim Tim.', 'Fun fact: Downtown fish taste better with a view.'],
  warrens: ['The Neon Warrens. Stay close to my glow after dark.', 'Rooftops here are full of golden fish. Just saying.'],
  heights: ['Palm Heights: pools, lawns, and very polite dogs.', 'Quiet streets. Suspiciously quiet.'],
  docks: ['Rustwater Docks. The Bilge Rats do not like visitors.', 'Smells like fish. Mostly the good kind.'],
  beach: ['Sunset Beach! Sand between the toes, fish in the sea.', 'Lovely view. Do not chase the waves, Tim Tim.'],
};

/** Pick a line for a district; `n` rotates through the options. */
export function chatterLine(d: District, n: number): string {
  const lines = LINES[d];
  return `Lumo: "${lines[Math.abs(n) % lines.length]}"`;
}
