import { describe, expect, it } from 'vitest';
import type { DeathOutcome } from './DeathRouter';
import { PlayerHealthCore } from './PlayerHealth';

function make(stars = 0) {
  const cat = {
    health: 100,
    invulnerable: 0,
    hurt(n: number) {
      if (this.invulnerable > 0) return false;
      this.health = Math.max(0, this.health - n);
      this.invulnerable = 0.7;
      return true;
    },
  };
  const player = { armor: 0 };
  const deaths: DeathOutcome[] = [];
  const dmg: { amount: number; absorbed: number }[] = [];
  const h = new PlayerHealthCore({
    cat,
    player,
    stars: () => stars,
    damaged: (amount, _by, absorbed) => dmg.push({ amount, absorbed }),
    died: (o) => deaths.push(o),
  });
  return { cat, player, h, deaths, dmg };
}

describe('PlayerHealthCore', () => {
  it('applies armor and reports the absorbed part', () => {
    const { h, cat, player, dmg } = make();
    h.setArmor(50);
    h.hurt(10, 'gang');
    expect(cat.health).toBe(96);
    expect(player.armor).toBe(44);
    expect(dmg).toEqual([{ amount: 4, absorbed: 6 }]);
  });
  it('clamps setArmor to 0..100', () => {
    const { h } = make();
    h.setArmor(500);
    expect(h.armor).toBe(100);
    h.setArmor(-4);
    expect(h.armor).toBe(0);
  });
  it('ignores hits while invulnerable', () => {
    const { h, cat } = make();
    cat.invulnerable = 1;
    h.hurt(50, 'gang');
    expect(cat.health).toBe(100);
  });
  it('lethal police damage with stars -> busted, exactly once', () => {
    const { h, cat, deaths } = make(3);
    cat.health = 5;
    h.hurt(10, 'police');
    cat.invulnerable = 0;
    h.hurt(10, 'police');
    expect(deaths).toEqual(['busted']);
  });
  it('lethal damage without stars, or from others -> ko', () => {
    const a = make(0);
    a.cat.health = 5;
    a.h.hurt(10, 'police');
    expect(a.deaths).toEqual(['ko']);
    const b = make(4);
    b.cat.health = 5;
    b.h.hurt(10, 'gang');
    expect(b.deaths).toEqual(['ko']);
  });
});
