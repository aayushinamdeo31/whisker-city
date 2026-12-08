/** Weapon table (SPEC F2). Pure data: also read by the Claw & Order Arms shop. */
export type WeaponKind = 'melee' | 'hitscan' | 'thrown';

export interface WeaponDef {
  id: string;
  name: string;
  kind: WeaponKind;
  /** Damage per hit (per pellet for the shotgun). */
  damage: number;
  /** Shots per second. */
  rate: number;
  /** Metres. */
  range: number;
  pellets: number;
  /** Half-angle of the random cone in radians. */
  spread: number;
  /** Magazine size (display only: there is no reload). */
  mag: number;
  startAmmo: number;
  maxAmmo: number;
  /** Fish to buy the weapon (0 = owned from the start). */
  price: number;
  /** Fish per ammo pack. */
  ammoPrice: number;
  /** Rounds per pack. */
  ammoPack: number;
  auto: boolean;
  icon: string;
  /** Synth sfx: base frequency (Hz) and noise-burst volume. */
  sfx: { freq: number; noise: number };
}

/** Slot order = keys 1..5. */
export const WEAPONS: readonly WeaponDef[] = [
  { id: 'claws', name: 'Claws', kind: 'melee', damage: 25, rate: 2.8, range: 1.8, pellets: 1, spread: 0, mag: 0, startAmmo: 0, maxAmmo: 0, price: 0, ammoPrice: 0, ammoPack: 0, auto: true, icon: '\u{1F43E}', sfx: { freq: 0, noise: 0.14 } },
  { id: 'pistol', name: 'Pea Shooter', kind: 'hitscan', damage: 18, rate: 3, range: 40, pellets: 1, spread: 0.012, mag: 12, startAmmo: 36, maxAmmo: 120, price: 25, ammoPrice: 8, ammoPack: 12, auto: false, icon: '\u{1F52B}', sfx: { freq: 520, noise: 0.18 } },
  { id: 'smg', name: 'Hairball SMG', kind: 'hitscan', damage: 9, rate: 10, range: 30, pellets: 1, spread: 0.045, mag: 30, startAmmo: 90, maxAmmo: 300, price: 70, ammoPrice: 20, ammoPack: 30, auto: true, icon: '⚡', sfx: { freq: 420, noise: 0.14 } },
  { id: 'shotgun', name: 'Scatter-Paw', kind: 'hitscan', damage: 8, rate: 1.1, range: 14, pellets: 8, spread: 0.11, mag: 6, startAmmo: 18, maxAmmo: 60, price: 90, ammoPrice: 18, ammoPack: 6, auto: false, icon: '\u{1F4A2}', sfx: { freq: 220, noise: 0.3 } },
  { id: 'bomb', name: 'Catnip Bomb', kind: 'thrown', damage: 80, rate: 1, range: 18, pellets: 1, spread: 0, mag: 1, startAmmo: 3, maxAmmo: 12, price: 15, ammoPrice: 15, ammoPack: 1, auto: false, icon: '\u{1F4A3}', sfx: { freq: 300, noise: 0.1 } },
];

const BY_ID = new Map(WEAPONS.map((w) => [w.id, w]));

/** Definition by id (undefined when unknown). */
export const weaponById = (id: string): WeaponDef | undefined => BY_ID.get(id);

/** Bomb blast radius (m) and fuse (s), SPEC F2. */
export const BOMB = { radius: 5, fuse: 1.6, damage: 80 } as const;
