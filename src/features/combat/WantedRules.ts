import type { CrimeKind } from '../../core/events';

/** Stars a witnessed crime is worth (SPEC F3). Speeding is handled by Game directly: 0 here. */
export function crimeStars(kind: CrimeKind): number {
  switch (kind) {
    case 'gunfire':
    case 'explosion':
    case 'assault_citizen':
    case 'assault_cop':
    case 'carjack':
      return 1;
    case 'ko_cop':
      return 2;
    case 'speeding':
      return 0;
  }
}

export const WITNESS = { copRange: 40, citizenRange: 25, citizenDelay: 2 } as const;

/** Per-kind cooldown (s): firing a gun counts once per 10 s; melee spam once per second. */
const COOLDOWN: Partial<Record<CrimeKind, number>> = { gunfire: 10, explosion: 10, assault_cop: 1, assault_citizen: 1 };
/** Kinds sharing one cooldown bucket. */
const bucket = (k: CrimeKind): string => (k === 'explosion' ? 'gunfire' : k);

/** Decides whether a crime is worth stars right now. */
export class CrimeLedger {
  private readonly last = new Map<string, number>();

  /** Stars to add for `kind` at time `now` (seconds), or 0 when on cooldown / not a star crime. */
  stars(kind: CrimeKind, now: number): number {
    const base = crimeStars(kind);
    if (base <= 0) return 0;
    const cd = COOLDOWN[kind];
    if (cd !== undefined) {
      const b = bucket(kind);
      const prev = this.last.get(b);
      if (prev !== undefined && now - prev < cd) return 0;
      this.last.set(b, now);
    }
    return base;
  }

  reset(): void {
    this.last.clear();
  }
}
