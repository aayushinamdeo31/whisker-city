import { describe, expect, it } from 'vitest';
import { NPC_ARCHETYPES } from '../../data/npcs';
import {
  archetypeAllowed, budgetsFor, DESPAWN_DIST, hitChance, hourInWindow, inLightCone, initialState, isNightHour, pickArchetype,
  ringPoint, rollGroupSize, rollLoot, shouldDespawn, SPAWN_MAX, SPAWN_MIN, stepBrain, targetCount, type BrainSlot, type Senses,
} from './NpcRules';

const zero = { citizen: 0, tinker: 0, bilge_rat: 0, gloomite: 0 };
const calm: Senses = { playerDist: 50, playerAlive: true, scared: false, shot: false, lit: false };
const seq = (...v: number[]) => { let i = 0; return () => v[i++ % v.length] as number; };

describe('hours and districts', () => {
  it('night is 20..05 with wrap', () => {
    expect([19.9, 20, 23, 0, 4.9].map(isNightHour)).toEqual([false, true, true, true, true]);
    expect([5, 12, 19.99].map(isNightHour)).toEqual([false, false, false]);
    expect(hourInWindow([20, 5], 2)).toBe(true);
    expect(hourInWindow([20, 5], undefined)).toBe(false); // no clock = day
    expect(hourInWindow(undefined, 3)).toBe(true);
  });
  it('rats only in docks, gloomites only in warrens at night', () => {
    const { bilge_rat: rat, gloomite: g, citizen } = NPC_ARCHETYPES;
    expect(archetypeAllowed(rat, 'docks', 12)).toBe(true);
    expect(archetypeAllowed(rat, 'downtown', 12)).toBe(false);
    expect(archetypeAllowed(g, 'warrens', 22)).toBe(true);
    expect(archetypeAllowed(g, 'warrens', 12)).toBe(false);
    expect(archetypeAllowed(g, 'warrens', undefined)).toBe(false);
    expect(archetypeAllowed(g, 'docks', 22)).toBe(false);
    for (const d of ['downtown', 'warrens', 'heights', 'docks', 'beach'] as const) expect(archetypeAllowed(citizen, d, 12)).toBe(true);
  });
});

describe('spawn picking and caps', () => {
  const b = budgetsFor(32);
  it('budgets scale with the quality cap', () => {
    expect(budgetsFor(12).citizen).toBeLessThan(budgetsFor(22).citizen);
    expect(budgetsFor(32).citizen).toBe(8);
    expect(budgetsFor(12).gloomite).toBe(8);
  });
  it('downtown only yields citizens or tinkers', () => {
    for (let i = 0; i < 50; i++) {
      const a = pickArchetype('downtown', 12, zero, b, 0, 32, Math.random);
      expect(['citizen', 'tinker']).toContain(a?.id);
    }
  });
  it('docks can yield rats; warrens at night yield gloomites', () => {
    const ids = new Set<string>();
    for (let i = 0; i < 200; i++) ids.add(pickArchetype('docks', 12, zero, b, 0, 32, Math.random)?.id ?? 'none');
    expect(ids.has('bilge_rat')).toBe(true);
    const n = new Set<string>();
    for (let i = 0; i < 200; i++) n.add(pickArchetype('warrens', 22, zero, b, 0, 32, Math.random)?.id ?? 'none');
    expect(n.has('gloomite')).toBe(true);
    const d = new Set<string>();
    for (let i = 0; i < 200; i++) d.add(pickArchetype('warrens', 12, zero, b, 0, 32, Math.random)?.id ?? 'none');
    expect(d.has('gloomite')).toBe(false);
  });
  it('respects the global cap and per-archetype targets', () => {
    expect(pickArchetype('downtown', 12, zero, b, 12, 12, Math.random)).toBeNull();
    const full = { ...zero, citizen: targetCount(NPC_ARCHETYPES.citizen, b.citizen), tinker: targetCount(NPC_ARCHETYPES.tinker, b.tinker) };
    expect(pickArchetype('downtown', 12, full, b, 12, 32, Math.random)).toBeNull();
    // a rat gang needs room for its minimum size of 2
    expect(pickArchetype('docks', 12, { ...zero, citizen: 99, tinker: 99 }, b, 31, 32, Math.random)).toBeNull();
  });
  it('group sizes stay in range and under the room left', () => {
    const g = NPC_ARCHETYPES.gloomite;
    expect(rollGroupSize(g, 99, () => 0)).toBe(5);
    expect(rollGroupSize(g, 99, () => 0.999)).toBe(8);
    expect(rollGroupSize(g, 6, () => 0.999)).toBe(6);
  });
  it('ring points lie 30..90 m out', () => {
    const o = { x: 0, z: 0 };
    for (let i = 0; i < 200; i++) {
      ringPoint(10, -20, Math.random, o);
      const d = Math.hypot(o.x - 10, o.z + 20);
      expect(d).toBeGreaterThanOrEqual(SPAWN_MIN - 1e-6);
      expect(d).toBeLessThanOrEqual(SPAWN_MAX + 1e-6);
    }
  });
  it('despawns beyond 120 m', () => {
    expect(shouldDespawn(DESPAWN_DIST - 1)).toBe(false);
    expect(shouldDespawn(DESPAWN_DIST + 1)).toBe(true);
  });
});

describe('brains', () => {
  const slot = (a: BrainSlot['archetype']): BrainSlot => ({ archetype: a, state: initialState(a), timer: 0 });
  it('citizens wander, flee when scared, and calm down after 6 s', () => {
    const c = slot('citizen');
    stepBrain(c, calm, 0.1);
    expect(c.state).toBe('wander');
    stepBrain(c, { ...calm, scared: true }, 0.1);
    expect(c.state).toBe('flee');
    stepBrain(c, calm, 5);
    expect(c.state).toBe('flee');
    stepBrain(c, calm, 1.5);
    expect(c.state).toBe('wander');
  });
  it('tinkers flee when shot', () => {
    const t = slot('tinker');
    stepBrain(t, { ...calm, shot: true }, 0.1);
    expect(t.state).toBe('flee');
  });
  it('rats guard until the player is within 18 m or they are shot', () => {
    const r = slot('bilge_rat');
    stepBrain(r, { ...calm, playerDist: 19 }, 0.1);
    expect(r.state).toBe('guard');
    stepBrain(r, { ...calm, playerDist: 17.9 }, 0.1);
    expect(r.state).toBe('attack');
    const r2 = slot('bilge_rat');
    stepBrain(r2, { ...calm, playerDist: 60, shot: true }, 0.1);
    expect(r2.state).toBe('attack');
  });
  it('rats give up only when far and the memory has run out; and stop when Tim Tim is down', () => {
    const r = slot('bilge_rat');
    stepBrain(r, { ...calm, playerDist: 10 }, 0.1);
    stepBrain(r, { ...calm, playerDist: 50 }, 3);
    expect(r.state).toBe('attack');
    stepBrain(r, { ...calm, playerDist: 50 }, 6);
    expect(r.state).toBe('guard');
    stepBrain(r, { ...calm, playerDist: 5 }, 0.1);
    expect(r.state).toBe('attack');
    stepBrain(r, { ...calm, playerDist: 5, playerAlive: false }, 0.1);
    expect(r.state).toBe('guard');
  });
  it('gloomites swarm, flee the light, then resume', () => {
    const g = slot('gloomite');
    expect(g.state).toBe('swarm');
    stepBrain(g, { ...calm, lit: true }, 0.1);
    expect(g.state).toBe('flee');
    stepBrain(g, { ...calm, lit: true }, 5);
    expect(g.state).toBe('flee');
    stepBrain(g, calm, 1.6);
    expect(g.state).toBe('swarm');
  });
  it('ko is terminal', () => {
    const c = slot('citizen');
    c.state = 'ko';
    stepBrain(c, { ...calm, scared: true }, 1);
    expect(c.state).toBe('ko');
  });
});

describe('light cone', () => {
  it('50 degree cone, 9 m', () => {
    // lamp at origin pointing +x
    expect(inLightCone(0, 0, 1, 0, 8, 0)).toBe(true);
    expect(inLightCone(0, 0, 1, 0, 10, 0)).toBe(false);
    expect(inLightCone(0, 0, 1, 0, 6, 2)).toBe(true); // 18 deg
    expect(inLightCone(0, 0, 1, 0, 5, 5)).toBe(false); // 45 deg > 25
    expect(inLightCone(0, 0, 1, 0, -3, 0)).toBe(false);
  });
  it('zero dir is omnidirectional', () => {
    expect(inLightCone(0, 0, 0, 0, -3, 2)).toBe(true);
    expect(inLightCone(0, 0, 0, 0, -9.5, 0)).toBe(false);
  });
});

describe('loot and combat numbers', () => {
  it('rats drop fish and pistol ammo; citizens at most 1 fish', () => {
    const r = rollLoot(NPC_ARCHETYPES.bilge_rat, seq(0.99));
    expect(r.fish).toBe(3);
    expect(r.ammo).toEqual({ weapon: 'pistol', n: 6 });
    expect(rollLoot(NPC_ARCHETYPES.citizen, seq(0.99))).toEqual({ fish: 1, ammo: null });
    expect(rollLoot(NPC_ARCHETYPES.citizen, seq(0)).fish).toBe(0);
  });
  it('rat attack matches the spec (5 dmg, 0.8 shots/s), gloomite nibble 3 dmg / 0.6 s', () => {
    const a = NPC_ARCHETYPES.bilge_rat.attack;
    expect(a?.damage).toBe(5);
    expect(1 / (a?.interval ?? 1)).toBeCloseTo(0.8);
    expect(NPC_ARCHETYPES.gloomite.attack).toMatchObject({ damage: 3, interval: 0.6 });
    expect(hitChance(5)).toBeGreaterThan(hitChance(25));
    expect(hitChance(500)).toBe(0.3);
  });
});
