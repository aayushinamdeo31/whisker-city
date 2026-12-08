import type { CrimeKind } from '../../core/events';
import type { Vec3 } from '../../core/math';
import { CrimeLedger, WITNESS } from './WantedRules';

/** Engine hooks for the bridge (injected so the witness rules are testable). */
export interface WantedPorts {
  /** Running game time (s). */
  now(): number;
  /** A living cop within 40 m with line of sight to `pos`. */
  copSees(pos: Vec3): boolean;
  /** Living citizens within 25 m with line of sight to `pos`. */
  citizensSee(pos: Vec3): number;
  addStars(n: number, pos: Vec3): void;
}

interface Pending {
  due: number;
  kind: CrimeKind;
  pos: Vec3;
}

/** Turns `crime` events into stars per SPEC F3 (witness rules + cooldowns). Speeding is Game's own. */
export class WantedBridge {
  private readonly ledger = new CrimeLedger();
  private pending: Pending[] = [];

  constructor(private readonly ports: WantedPorts) {}

  /** Handle one crime event. `witnessed` = the emitter already knows somebody saw it. */
  onCrime(kind: CrimeKind, pos: Vec3, witnessed: boolean): void {
    if (kind === 'speeding') return;
    if (witnessed || this.ports.copSees(pos)) {
      this.apply(kind, pos);
      return;
    }
    if (this.ports.citizensSee(pos) > 0) this.pending.push({ due: this.ports.now() + WITNESS.citizenDelay, kind, pos: { x: pos.x, y: pos.y, z: pos.z } });
  }

  /** Citizens file their report after 2 s, unless nobody who saw it is left. */
  update(): void {
    if (this.pending.length === 0) return;
    const now = this.ports.now();
    const keep: Pending[] = [];
    for (const p of this.pending) {
      if (p.due > now) keep.push(p);
      else if (this.ports.citizensSee(p.pos) > 0) this.apply(p.kind, p.pos);
    }
    this.pending = keep;
  }

  reset(): void {
    this.pending = [];
    this.ledger.reset();
  }

  private apply(kind: CrimeKind, pos: Vec3): void {
    const n = this.ledger.stars(kind, this.ports.now());
    if (n > 0) this.ports.addStars(n, pos);
  }
}
