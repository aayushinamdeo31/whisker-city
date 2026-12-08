import type { PlayerHealthService, WeaponService } from '../../core/combat';
import { ARMOR_MAX, SHOP_ITEMS, type ShopItemDef } from '../../data/shops';

/** Row handed to `HUDManager.openPanel` (structurally a PanelSpec item). */
export interface ShopRow {
  id: string;
  label: string;
  price: number;
  disabled: boolean;
  note?: string;
}

/** Everything the rules touch; the real game wires services/PlayerState, tests pass fakes. */
export interface ShopDeps {
  fish(): number;
  /** Take the fish; false if the wallet is short. */
  spend(cost: number): boolean;
  weapons(): WeaponService | undefined;
  health(): PlayerHealthService | undefined;
}

/** Outcome of a purchase attempt. */
export interface BuyResult {
  ok: boolean;
  message: string;
}

/** Claw & Order Arms rules: what is offered, what is denied and why, what a purchase does. */
export class ShopRules {
  constructor(
    private readonly deps: ShopDeps,
    private readonly catalogue: readonly ShopItemDef[] = SHOP_ITEMS,
  ) {}

  /** Why the item cannot be bought right now, or null if it can. */
  private denial(it: ShopItemDef): string | null {
    const w = this.deps.weapons();
    if (it.kind === 'armor') {
      const h = this.deps.health();
      if (!h) return 'Coming soon';
      if (h.armor >= ARMOR_MAX) return 'Armor full';
    } else {
      if (!w) return 'Coming soon';
      const owned = w.owned().includes(it.weaponId as string);
      if (it.kind === 'weapon' && owned) return 'Owned';
      if (it.kind === 'ammo' && !owned && it.weaponId !== 'bomb') return 'Buy the weapon first';
    }
    if (this.deps.fish() < it.price) return 'Not enough fish';
    return null;
  }

  /** Panel rows for the current state. */
  items(): ShopRow[] {
    const w = this.deps.weapons();
    return this.catalogue.map((it) => {
      const why = this.denial(it);
      let note = why ?? undefined;
      if (!why && it.kind === 'ammo' && w) note = `have ${w.ammoOf(it.weaponId as string)}`;
      if (why === 'Owned' && w) note = `Owned · ${w.ammoOf(it.weaponId as string)} ammo`;
      const row: ShopRow = { id: it.id, label: it.label, price: it.price, disabled: why !== null };
      if (note) row.note = note;
      return row;
    });
  }

  /** Try to buy; applies the effect only when the wallet accepts the price. */
  buy(id: string): BuyResult {
    const it = this.catalogue.find((c) => c.id === id);
    if (!it) return { ok: false, message: 'Not for sale' };
    const why = this.denial(it);
    if (why) return { ok: false, message: why === 'Not enough fish' ? 'Not enough fish!' : why };
    if (!this.deps.spend(it.price)) return { ok: false, message: 'Not enough fish!' };
    const w = this.deps.weapons();
    if (it.kind === 'armor') {
      const h = this.deps.health() as PlayerHealthService;
      h.setArmor(Math.min(ARMOR_MAX, h.armor + it.amount));
      return { ok: true, message: 'Armor on!' };
    }
    const svc = w as WeaponService;
    const wid = it.weaponId as string;
    if (it.kind === 'weapon') {
      svc.give(wid, it.amount);
      return { ok: true, message: `${it.label} acquired` };
    }
    if (svc.owned().includes(wid)) svc.addAmmo(wid, it.amount);
    else svc.give(wid, it.amount);
    return { ok: true, message: `+${it.amount} ${it.label.replace(/ \(.*\)$/, '')}` };
  }
}
