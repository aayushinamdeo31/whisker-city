import type { Damageable, PlayerHealthService } from '../../core/combat';
import { V3 } from '../../core/math';
import { CAT } from '../../core/constants';
import type { Team } from '../../core/events';
import { applyArmor, routeDeath, type DeathOutcome } from './DeathRouter';

/** What PlayerHealthCore needs from the world (all injectable for tests). */
export interface HealthPorts {
  cat: { health: number; invulnerable: number; hurt(n: number): boolean };
  player: { armor: number };
  stars(): number;
  /** Emits `player:damaged`. */
  damaged(amount: number, by: Team, absorbed: number): void;
  /** hp reached 0: run the KO / BUSTED flow. */
  died(outcome: DeathOutcome): void;
}

/**
 * Armor + death routing for Tim Tim (LLD §9 rule 1). Engine-free: PlayerHealth wires the ports.
 * Contract note: callers pass the RAW damage; armor is applied here.
 */
export class PlayerHealthCore implements PlayerHealthService {
  /** True from hp 0 until the respawn finished: further damage is ignored. */
  dying = false;
  lastBy: Team = 'neutral';

  constructor(private readonly p: HealthPorts) {}

  get armor(): number {
    return this.p.player.armor;
  }

  setArmor(v: number): void {
    this.p.player.armor = Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : 0;
  }

  hurt(amount: number, by: Team, _dir?: V3): void {
    if (this.dying || amount <= 0 || this.p.cat.invulnerable > 0) return;
    const r = applyArmor(amount, this.p.player.armor);
    this.p.player.armor = r.armor;
    this.p.cat.hurt(r.hp);
    this.lastBy = by;
    this.p.damaged(r.hp, by, r.absorbed);
    if (this.p.cat.health <= 0) {
      this.dying = true;
      this.p.died(routeDeath(by, this.p.stars()));
    }
  }
}

/** Tim Tim as a Damageable (so NPC fire / explosions can target him via TARGETS). takeDamage applies armor. */
export class PlayerDamageable implements Damageable {
  readonly id = 'player';
  readonly team: Team = 'player';
  readonly archetype = 'player';
  readonly radius = 0.4;
  readonly height = 0.9;
  readonly maxHp = CAT.healthMax;

  constructor(
    private readonly cat: { pos: V3; health: number },
    private readonly health: PlayerHealthService,
  ) {}

  get pos(): V3 {
    return this.cat.pos;
  }
  get hp(): number {
    return this.cat.health;
  }
  set hp(v: number) {
    this.cat.health = v;
  }
  get alive(): boolean {
    return this.cat.health > 0;
  }
  takeDamage(amount: number, by: Team, dir: V3): void {
    this.health.hurt(amount, by, dir);
  }
}
