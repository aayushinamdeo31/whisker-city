/** Shop / service catalogue (SPEC F2 prices; ammo and service prices chosen by WP3). Pure data. */

/** What a purchase does. */
export type ShopItemKind = 'weapon' | 'ammo' | 'armor';

/** One row in Claw & Order Arms. */
export interface ShopItemDef {
  id: string;
  kind: ShopItemKind;
  /** weapon / ammo rows: the weapon id */
  weaponId?: string;
  label: string;
  price: number;
  /** weapon: starting ammo; ammo: rounds added; armor: points added */
  amount: number;
}

/** Armor ceiling (PlayerState.armor is 0..100). */
export const ARMOR_MAX = 100;

/** Claw & Order Arms stock, in display order. Catnip Bombs are sold one at a time (SPEC F2). */
export const SHOP_ITEMS: readonly ShopItemDef[] = [
  { id: 'buy:pistol', kind: 'weapon', weaponId: 'pistol', label: 'Pea Shooter', price: 25, amount: 36 },
  { id: 'buy:smg', kind: 'weapon', weaponId: 'smg', label: 'Hairball SMG', price: 70, amount: 90 },
  { id: 'buy:shotgun', kind: 'weapon', weaponId: 'shotgun', label: 'Scatter-Paw', price: 90, amount: 18 },
  { id: 'ammo:bomb', kind: 'ammo', weaponId: 'bomb', label: 'Catnip Bomb (1)', price: 15, amount: 1 },
  { id: 'ammo:pistol', kind: 'ammo', weaponId: 'pistol', label: 'Pea Shooter ammo (+12)', price: 8, amount: 12 },
  { id: 'ammo:smg', kind: 'ammo', weaponId: 'smg', label: 'Hairball SMG ammo (+30)', price: 18, amount: 30 },
  { id: 'ammo:shotgun', kind: 'ammo', weaponId: 'shotgun', label: 'Scatter-Paw shells (+6)', price: 12, amount: 6 },
  { id: 'armor', kind: 'armor', label: 'Body armor (+50)', price: 30, amount: 50 },
];

/** Nine Lives Vet: heal to full. */
export const VET_PRICE = 10;
/** Fresh Coat Garage: respray + clear wanted. */
export const GARAGE_PRICE = 20;
/** Respray colours (all clearly saturated so the body paint can be told apart from trim). */
export const GARAGE_PAINTS: readonly number[] = [0x2f7bff, 0xffc21a, 0x19c48a, 0x9b5cff, 0xff5fa8, 0xff7a1a, 0x16c8d8, 0x6fd02a];
/** Ambient traffic palette. */
export const TRAFFIC_PAINTS: readonly number[] = [0x2f7bff, 0xffc21a, 0x19c48a, 0x9b5cff, 0xff5fa8, 0xff7a1a, 0x16c8d8, 0x6fd02a, 0xe8283c, 0xd9344f];
