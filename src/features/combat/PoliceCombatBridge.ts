import type { Damageable, TargetRegistry } from '../../core/combat';
import { V3 } from '../../core/math';
import type { PoliceAI, PoliceUnit } from '../../entities/PoliceAI';

let nextId = 1;

/** A foot cop as a Damageable (live view onto the PoliceUnit). */
export class CopDamageable implements Damageable {
  readonly id = `cop-${nextId++}`;
  readonly team = 'police' as const;
  readonly archetype = 'cop';
  readonly radius = 0.55;
  readonly height = 2.0;

  constructor(
    readonly unit: PoliceUnit,
    private readonly police: Pick<PoliceAI, 'hurtUnit' | 'alert'>,
  ) {}

  get pos(): V3 {
    return this.unit.pos;
  }
  get hp(): number {
    return this.unit.hp;
  }
  set hp(v: number) {
    this.unit.hp = v;
  }
  get maxHp(): number {
    return this.unit.maxHp;
  }
  get alive(): boolean {
    return this.unit.hp > 0 && this.unit.ko <= 0;
  }
  takeDamage(amount: number, _by: unknown, _dir: V3): void {
    this.police.hurtUnit(this.unit, amount);
  }
}

/** Keeps every foot cop registered with TARGETS for as long as the unit exists. */
export class PoliceCombatBridge {
  private readonly removers = new Map<PoliceUnit, () => void>();

  constructor(
    private readonly police: PoliceAI,
    private readonly targets: TargetRegistry,
  ) {
    police.combatManaged = true;
    police.onUnitAdded = (u) => this.add(u);
    police.onUnitRemoved = (u) => this.remove(u);
    for (const u of police.units) this.add(u);
  }

  private add(u: PoliceUnit): void {
    if (u.kind !== 'foot' || this.removers.has(u)) return;
    this.removers.set(u, this.targets.add(new CopDamageable(u, this.police)));
  }

  private remove(u: PoliceUnit): void {
    this.removers.get(u)?.();
    this.removers.delete(u);
  }

  dispose(): void {
    this.police.onUnitAdded = null;
    this.police.onUnitRemoved = null;
    this.police.combatManaged = false;
    for (const r of this.removers.values()) r();
    this.removers.clear();
  }
}
