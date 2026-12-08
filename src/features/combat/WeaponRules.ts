import { weaponById, WEAPONS, type WeaponDef } from '../../data/weapons';
import type { Persistable } from '../../core/Persistable';

/** Serialized 'weapons' slice. */
export interface WeaponsSaveV1 {
  owned: string[];
  ammo: Record<string, number>;
  current: string;
}

/** Result of pulling the trigger. */
export type TriggerResult = 'none' | 'fired' | 'empty';

/** Seconds of dry-clicking before an empty weapon falls back to claws. */
export const EMPTY_SWITCH_DELAY = 0.5;

/**
 * Inventory + fire cadence, no engine dependencies (docs/LLD.md §12). The WeaponSystem is a thin
 * adapter that feeds it input and turns 'fired' into rays/projectiles.
 */
export class Loadout implements Persistable<WeaponsSaveV1> {
  readonly saveKey = 'weapons';
  readonly saveVersion = 1;

  private ownedIds: string[] = ['claws'];
  private ammo: Record<string, number> = {};
  private cur = 'claws';
  private cooldown = 0;
  private emptyTimer = -1;
  /** Called whenever the selected weapon changes. */
  onChange: ((id: string) => void) | null = null;

  get current(): string {
    return this.cur;
  }

  get def(): WeaponDef {
    return weaponById(this.cur) as WeaponDef;
  }

  owned(): readonly string[] {
    return this.ownedIds;
  }

  has(id: string): boolean {
    return this.ownedIds.includes(id);
  }

  ammoOf(id: string): number {
    return this.ammo[id] ?? 0;
  }

  /** Grant a weapon (starting ammo, or `ammo`); if already owned only tops the ammo up. Selects it when new. */
  give(id: string, ammo?: number): void {
    const d = weaponById(id);
    if (!d) return;
    if (!this.has(id)) {
      this.ownedIds.push(id);
      this.ownedIds.sort((a, b) => WEAPONS.findIndex((w) => w.id === a) - WEAPONS.findIndex((w) => w.id === b));
      this.ammo[id] = 0;
      this.addAmmo(id, ammo ?? d.startAmmo);
      this.select(id);
    } else {
      this.addAmmo(id, ammo ?? d.ammoPack);
    }
  }

  addAmmo(id: string, n: number): void {
    const d = weaponById(id);
    if (!d || d.kind === 'melee' || !Number.isFinite(n)) return;
    this.ammo[id] = Math.max(0, Math.min(d.maxAmmo, Math.floor(this.ammoOf(id) + n)));
  }

  /** BUSTED penalty: zero the ammo of everything not in `keep`. */
  stripAmmo(keep: readonly string[]): void {
    for (const id of Object.keys(this.ammo)) if (!keep.includes(id)) this.ammo[id] = 0;
    if (this.cur !== 'claws' && this.def.kind !== 'melee' && this.ammoOf(this.cur) <= 0) this.select('claws');
  }

  /** Select an owned weapon; false if not owned. */
  select(id: string): boolean {
    if (!this.has(id)) return false;
    if (id !== this.cur) {
      this.cur = id;
      this.emptyTimer = -1;
      this.onChange?.(id);
    }
    return true;
  }

  /** Keys 1..5 select slot n (1-based) of the full table. */
  selectSlot(n: number): boolean {
    const d = WEAPONS[n - 1];
    return d ? this.select(d.id) : false;
  }

  /** Cycle through owned weapons. */
  cycle(dir: 1 | -1): void {
    const i = this.ownedIds.indexOf(this.cur);
    const n = this.ownedIds.length;
    this.select(this.ownedIds[(i + dir + n) % n] as string);
  }

  /** Advance cooldowns; handles the delayed fallback to claws after dry-firing. */
  tick(dt: number): void {
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.emptyTimer >= 0) {
      this.emptyTimer += dt;
      if (this.emptyTimer >= EMPTY_SWITCH_DELAY) this.select('claws');
    }
  }

  /**
   * Pull the trigger of the current ranged weapon. `edge` = fresh press, `held` = still down
   * (repeats only for auto weapons). Consumes one round on 'fired'. Melee never fires here.
   */
  trigger(edge: boolean, held: boolean): TriggerResult {
    const d = this.def;
    if (d.kind === 'melee') return 'none';
    if (!(edge || (held && d.auto))) return 'none';
    if (this.cooldown > 0) return 'none';
    if (this.ammoOf(d.id) <= 0) {
      this.cooldown = 0.25;
      if (this.emptyTimer < 0) this.emptyTimer = 0;
      return 'empty';
    }
    this.ammo[d.id] = this.ammoOf(d.id) - 1;
    this.cooldown = 1 / d.rate;
    return 'fired';
  }

  /** Throw a bomb regardless of the selected weapon (key G). */
  tryThrow(): boolean {
    const d = weaponById('bomb') as WeaponDef;
    if (this.cooldown > 0 || this.ammoOf('bomb') <= 0 || !this.has('bomb')) return false;
    this.ammo['bomb'] = this.ammoOf('bomb') - 1;
    this.cooldown = 1 / d.rate;
    return true;
  }

  // ------------------------------------------------------------------------ Persistable
  serialize(): WeaponsSaveV1 {
    return { owned: [...this.ownedIds], ammo: { ...this.ammo }, current: this.cur };
  }

  deserialize(data: unknown): void {
    this.reset();
    if (typeof data !== 'object' || data === null) return;
    const d = data as Record<string, unknown>;
    if (Array.isArray(d['owned'])) {
      for (const id of d['owned']) if (typeof id === 'string' && weaponById(id) && !this.has(id)) this.ownedIds.push(id);
      this.ownedIds.sort((a, b) => WEAPONS.findIndex((w) => w.id === a) - WEAPONS.findIndex((w) => w.id === b));
    }
    const ammo = typeof d['ammo'] === 'object' && d['ammo'] !== null ? (d['ammo'] as Record<string, unknown>) : {};
    for (const id of this.ownedIds) {
      const w = weaponById(id) as WeaponDef;
      const v = ammo[id];
      if (w.kind !== 'melee' && typeof v === 'number' && Number.isFinite(v)) this.ammo[id] = Math.max(0, Math.min(w.maxAmmo, Math.floor(v)));
    }
    const cur = d['current'];
    this.cur = typeof cur === 'string' && this.has(cur) ? cur : 'claws';
    this.onChange?.(this.cur);
  }

  reset(): void {
    this.ownedIds = ['claws'];
    this.ammo = {};
    this.cur = 'claws';
    this.cooldown = 0;
    this.emptyTimer = -1;
    this.onChange?.(this.cur);
  }
}

/** Inputs that can start a claw swipe this frame. */
export interface ClawIntent {
  /** `swipe` action edge (touch button / legacy). */
  swipeEdge: boolean;
  /** `interact` edge left over after the interact system ran (it consumes the edge itself when it has a prompt). */
  interactEdge: boolean;
  fireEdge: boolean;
  fireHeld: boolean;
  /** Claws are the selected weapon. */
  clawsOut: boolean;
}

/**
 * Input routing (WP9): a claw swipe starts on `swipe`, on a leftover `interact` edge (E with nothing to use) and,
 * while claws are selected, on fire (held = repeat; the cat's swipe cooldown paces it).
 */
export function wantsClawSwipe(i: ClawIntent): boolean {
  return i.swipeEdge || i.interactEdge || (i.clawsOut && (i.fireEdge || i.fireHeld));
}
