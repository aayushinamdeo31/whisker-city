import { describe, expect, it } from 'vitest';
import { applyArmor, bustedPenalty, koPenalty, routeDeath } from './DeathRouter';
import { EMPTY_SWITCH_DELAY, Loadout } from './WeaponRules';

describe('Loadout', () => {
  it('starts with claws only; give selects and grants start ammo', () => {
    const l = new Loadout();
    expect(l.owned()).toEqual(['claws']);
    l.give('pistol');
    expect(l.current).toBe('pistol');
    expect(l.ammoOf('pistol')).toBe(36);
    l.give('pistol'); // already owned: tops up one pack
    expect(l.ammoOf('pistol')).toBe(48);
  });
  it('clamps ammo to maxAmmo', () => {
    const l = new Loadout();
    l.give('bomb');
    l.addAmmo('bomb', 999);
    expect(l.ammoOf('bomb')).toBe(12);
  });
  it('semi-auto fires on edge only and respects the cadence', () => {
    const l = new Loadout();
    l.give('pistol');
    expect(l.trigger(false, true)).toBe('none'); // held does not repeat a pistol
    expect(l.trigger(true, false)).toBe('fired');
    expect(l.trigger(true, false)).toBe('none'); // cooling down
    l.tick(0.2);
    expect(l.trigger(true, false)).toBe('none'); // 1/3 s cadence
    l.tick(0.2);
    expect(l.trigger(true, false)).toBe('fired');
    expect(l.ammoOf('pistol')).toBe(34);
  });
  it('auto weapons repeat while held at their rate', () => {
    const l = new Loadout();
    l.give('smg');
    let shots = 0;
    for (let t = 0; t < 1; t += 1 / 60) {
      l.tick(1 / 60);
      if (l.trigger(false, true) === 'fired') shots++;
    }
    expect(shots).toBeGreaterThanOrEqual(9);
    expect(shots).toBeLessThanOrEqual(11);
  });
  it('dry fire clicks, then falls back to claws after 0.5 s', () => {
    const l = new Loadout();
    l.give('pistol', 1);
    expect(l.trigger(true, false)).toBe('fired');
    l.tick(0.4);
    expect(l.trigger(true, false)).toBe('empty');
    l.tick(EMPTY_SWITCH_DELAY - 0.1);
    expect(l.current).toBe('pistol');
    l.tick(0.2);
    expect(l.current).toBe('claws');
  });
  it('bomb throw works from any weapon and uses ammo', () => {
    const l = new Loadout();
    l.give('bomb', 2);
    l.select('claws');
    expect(l.tryThrow()).toBe(true);
    expect(l.tryThrow()).toBe(false); // cooldown
    l.tick(1.1);
    expect(l.tryThrow()).toBe(true);
    l.tick(1.1);
    expect(l.tryThrow()).toBe(false); // out of bombs
  });
  it('stripAmmo keeps the listed weapons and drops to claws if empty', () => {
    const l = new Loadout();
    l.give('smg');
    l.give('pistol');
    l.stripAmmo(['pistol']);
    expect(l.ammoOf('smg')).toBe(0);
    expect(l.ammoOf('pistol')).toBe(36);
    l.select('smg');
    l.stripAmmo(['pistol']);
    expect(l.current).toBe('claws');
  });
  it('cycles and selects slots over owned weapons only', () => {
    const l = new Loadout();
    l.give('pistol');
    l.give('shotgun');
    expect(l.selectSlot(3)).toBe(false); // smg not owned
    l.select('claws');
    l.cycle(1);
    expect(l.current).toBe('pistol');
    l.cycle(1);
    expect(l.current).toBe('shotgun');
    l.cycle(1);
    expect(l.current).toBe('claws');
  });
  it('round-trips through serialize/deserialize and ignores junk', () => {
    const l = new Loadout();
    l.give('smg');
    const data = l.serialize();
    const m = new Loadout();
    m.deserialize(data);
    expect(m.owned()).toEqual(['claws', 'smg']);
    expect(m.ammoOf('smg')).toBe(90);
    expect(m.current).toBe('smg');
    m.deserialize({ owned: ['laser', 5], ammo: { smg: 'x' }, current: 'laser' });
    expect(m.owned()).toEqual(['claws']);
    expect(m.current).toBe('claws');
    m.deserialize(null);
    expect(m.owned()).toEqual(['claws']);
  });
});

describe('armor + death routing', () => {
  it('armor absorbs 60 % until depleted', () => {
    expect(applyArmor(10, 100)).toEqual({ hp: 4, absorbed: 6, armor: 94 });
    const r = applyArmor(10, 2);
    expect(r.absorbed).toBe(2);
    expect(r.hp).toBe(8);
    expect(r.armor).toBe(0);
    expect(applyArmor(10, 0).hp).toBe(10);
  });
  it('police + stars -> busted, anything else -> ko', () => {
    expect(routeDeath('police', 2)).toBe('busted');
    expect(routeDeath('police', 0)).toBe('ko');
    expect(routeDeath('gang', 3)).toBe('ko');
    expect(routeDeath('swarm', 0)).toBe('ko');
  });
  it('penalties round down', () => {
    expect(koPenalty(99)).toBe(9);
    expect(bustedPenalty(99)).toBe(14);
    expect(koPenalty(0)).toBe(0);
  });
});

import { wantsClawSwipe } from './WeaponRules';

describe('wantsClawSwipe (input routing)', () => {
  const none = { swipeEdge: false, interactEdge: false, fireEdge: false, fireHeld: false, clawsOut: false };
  it('does nothing without input', () => {
    expect(wantsClawSwipe(none)).toBe(false);
    expect(wantsClawSwipe({ ...none, clawsOut: true })).toBe(false);
  });
  it('a leftover interact edge is a swipe, whichever weapon is out', () => {
    expect(wantsClawSwipe({ ...none, interactEdge: true })).toBe(true);
  });
  it('fire swipes only while claws are selected (edge or held)', () => {
    expect(wantsClawSwipe({ ...none, fireEdge: true })).toBe(false);
    expect(wantsClawSwipe({ ...none, fireEdge: true, clawsOut: true })).toBe(true);
    expect(wantsClawSwipe({ ...none, fireHeld: true, clawsOut: true })).toBe(true);
  });
  it('the touch swipe button always swipes', () => {
    expect(wantsClawSwipe({ ...none, swipeEdge: true })).toBe(true);
  });
});
