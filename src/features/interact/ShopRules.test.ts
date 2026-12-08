import { describe, expect, it } from 'vitest';
import type { PlayerHealthService, WeaponService } from '../../core/combat';
import { GARAGE_PAINTS, GARAGE_PRICE, SHOP_ITEMS, VET_PRICE } from '../../data/shops';
import { garageCheck, nextPaint, sleepTarget, vetCheck } from './ServiceRules';
import { ShopRules } from './ShopRules';

class FakeWeapons implements WeaponService {
  have = new Map<string, number>([['claws', 0]]);
  give(id: string, ammo = 0): void {
    this.have.set(id, (this.have.get(id) ?? 0) + ammo);
  }
  addAmmo(id: string, n: number): void {
    this.have.set(id, (this.have.get(id) ?? 0) + n);
  }
  owned(): readonly string[] {
    return [...this.have.keys()];
  }
  current(): string {
    return 'claws';
  }
  ammoOf(id: string): number {
    return this.have.get(id) ?? 0;
  }
  stripAmmo(): void {}
}

function rig(fish: number, opts: { weapons?: boolean; health?: boolean; armor?: number } = {}) {
  const wallet = { fish };
  const weapons = opts.weapons === false ? undefined : new FakeWeapons();
  const health = opts.health === false ? undefined : ({ armor: opts.armor ?? 0, hurt() {}, setArmor(v: number) { (this as { armor: number }).armor = v; } } as PlayerHealthService);
  const shop = new ShopRules({
    fish: () => wallet.fish,
    spend: (n) => {
      if (wallet.fish < n) return false;
      wallet.fish -= n;
      return true;
    },
    weapons: () => weapons,
    health: () => health,
  });
  return { wallet, weapons, health, shop };
}

const row = (r: ReturnType<typeof rig>, id: string) => r.shop.items().find((i) => i.id === id);

describe('prices (SPEC F2)', () => {
  it('match the spec table', () => {
    const price = (id: string) => SHOP_ITEMS.find((i) => i.id === id)?.price;
    expect(price('buy:pistol')).toBe(25);
    expect(price('buy:smg')).toBe(70);
    expect(price('buy:shotgun')).toBe(90);
    expect(price('ammo:bomb')).toBe(15);
    expect(price('armor')).toBe(30);
    expect(SHOP_ITEMS.find((i) => i.id === 'armor')?.amount).toBe(50);
  });
});

describe('ShopRules', () => {
  it('buys a weapon: spends, gives start ammo, then shows it as owned', () => {
    const r = rig(100);
    expect(r.shop.buy('buy:pistol')).toMatchObject({ ok: true });
    expect(r.wallet.fish).toBe(75);
    expect(r.weapons?.ammoOf('pistol')).toBe(36);
    expect(row(r, 'buy:pistol')?.disabled).toBe(true);
    expect(r.shop.buy('buy:pistol').ok).toBe(false);
    expect(r.wallet.fish).toBe(75);
  });

  it('denies what you cannot afford without touching anything', () => {
    const r = rig(24);
    expect(row(r, 'buy:pistol')?.disabled).toBe(true);
    expect(r.shop.buy('buy:pistol')).toEqual({ ok: false, message: 'Not enough fish!' });
    expect(r.wallet.fish).toBe(24);
    expect(r.weapons?.owned()).toEqual(['claws']);
  });

  it('ammo needs the weapon, except bombs which are bought one at a time', () => {
    const r = rig(200);
    expect(r.shop.buy('ammo:smg').ok).toBe(false);
    expect(row(r, 'ammo:smg')?.note).toBe('Buy the weapon first');
    r.shop.buy('ammo:bomb');
    expect(r.weapons?.ammoOf('bomb')).toBe(1);
    r.shop.buy('ammo:bomb');
    expect(r.weapons?.ammoOf('bomb')).toBe(2);
    expect(r.wallet.fish).toBe(170);
    r.shop.buy('buy:smg');
    const before = r.weapons?.ammoOf('smg') ?? 0;
    expect(r.shop.buy('ammo:smg').ok).toBe(true);
    expect(r.weapons?.ammoOf('smg')).toBe(before + 30);
  });

  it('armor adds 50 up to 100 and is refused when full', () => {
    const r = rig(100, { armor: 70 });
    expect(r.shop.buy('armor').ok).toBe(true);
    expect(r.health?.armor).toBe(100);
    expect(r.wallet.fish).toBe(70);
    expect(r.shop.buy('armor')).toEqual({ ok: false, message: 'Armor full' });
    expect(r.wallet.fish).toBe(70);
  });

  it('shows "Coming soon" when combat services are missing', () => {
    const r = rig(500, { weapons: false, health: false });
    const rows = r.shop.items();
    expect(rows.every((x) => x.disabled && x.note === 'Coming soon')).toBe(true);
    expect(r.shop.buy('buy:pistol')).toEqual({ ok: false, message: 'Coming soon' });
    expect(r.wallet.fish).toBe(500);
  });

  it('unknown item', () => {
    expect(rig(10).shop.buy('nope').ok).toBe(false);
  });
});

describe('service rules', () => {
  it('vet: heals only when hurt and affordable', () => {
    expect(vetCheck({ health: 100, maxHealth: 100, fish: 50 })).toBe('full');
    expect(vetCheck({ health: 40, maxHealth: 100, fish: VET_PRICE - 1 })).toBe('broke');
    expect(vetCheck({ health: 40, maxHealth: 100, fish: VET_PRICE })).toBe('ok');
    expect(VET_PRICE).toBe(10);
  });

  it('garage: only while driving, unseen, not pinned, with 20 fish', () => {
    const ok = { driving: true, seen: false, pinned: false, fish: GARAGE_PRICE };
    expect(GARAGE_PRICE).toBe(20);
    expect(garageCheck(ok)).toBe('ok');
    expect(garageCheck({ ...ok, driving: false })).toBe('not_driving');
    expect(garageCheck({ ...ok, seen: true })).toBe('seen');
    expect(garageCheck({ ...ok, pinned: true })).toBe('pinned');
    expect(garageCheck({ ...ok, fish: 19 })).toBe('broke');
  });

  it('safehouse sleeps to 08:00 only at night', () => {
    expect(sleepTarget(23)).toBe(8);
    expect(sleepTarget(3)).toBe(8);
    expect(sleepTarget(12)).toBeNull();
  });

  it('respray picks a different colour', () => {
    for (const p of GARAGE_PAINTS) expect(nextPaint(p, () => 0)).not.toBe(p);
  });
});
