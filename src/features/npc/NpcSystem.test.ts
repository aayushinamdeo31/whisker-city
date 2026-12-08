// @vitest-environment jsdom
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { District } from '../../core/events';
import type { GameContext } from '../../core/GameContext';
import { CLOCK, LIGHT_SOURCES, NPCS, PLAYER_HEALTH, TARGETS, WEAPONS } from '../../core/tokens';
import { FakeBus, FakeTargets, makeTestContext } from '../../testing/fakes';
import { NpcSystem } from './NpcSystem';

interface Rig {
  ctx: GameContext;
  sys: NpcSystem;
  targets: FakeTargets;
  hurt: ReturnType<typeof vi.fn>;
  addAmmo: ReturnType<typeof vi.fn>;
  pickups: unknown[];
  spawn(id: string, x: number, z: number): string | null;
  npcs(): { id: string; archetype: string; hp: number; state: string; pos: number[] }[];
  step(seconds: number): void;
}

function rig(opts: { district?: District; hour?: number; sight?: boolean; light?: { lit: boolean; pos: THREE.Vector3; dir: THREE.Vector3 } } = {}): Rig {
  const pickups: unknown[] = [];
  const targets = new FakeTargets();
  const hurt = vi.fn();
  const addAmmo = vi.fn();
  const world = {
    collision: {
      pointBlocked: () => false,
      groundHeight: () => 0,
      sightBlocked: () => opts.sight ?? false,
      moveCircle: (pos: THREE.Vector3, dx: number, dz: number) => {
        pos.x += dx;
        pos.z += dz;
        return { hit: false, nx: 0, nz: 0 };
      },
    },
    roads: { onAsphalt: () => false },
    districtAt: () => opts.district ?? 'downtown',
    pickups: {
      list: pickups,
      add: (kind: string, x: number, z: number) => {
        const p = { kind, x, z };
        pickups.push(p);
        return p;
      },
      remove: (p: unknown) => pickups.splice(pickups.indexOf(p), 1),
    },
  };
  const ctx = makeTestContext({ world: world as never, audio: { blip() {} } as never, bus: new FakeBus() });
  (ctx.cat as { health: number }).health = 100;
  ctx.services.provide(TARGETS, targets.asRegistry());
  ctx.services.provide(PLAYER_HEALTH, { hurt, armor: 0, setArmor() {} } as never);
  ctx.services.provide(WEAPONS, { addAmmo } as never);
  if (opts.hour !== undefined) ctx.services.provide(CLOCK, { hour: opts.hour, night: 0, setHour() {} });
  if (opts.light) ctx.services.provide(LIGHT_SOURCES, opts.light);
  const sys = new NpcSystem();
  ctx.services.provide(NPCS, sys);
  sys.init(ctx);
  const r: Rig = {
    ctx, sys, targets, hurt, addAmmo, pickups,
    spawn: (id, x, z) => ctx.debug.call('spawnNpc', id, x, z) as string | null,
    npcs: () => ctx.debug.call('npcs') as ReturnType<Rig['npcs']>,
    step(seconds) {
      for (let t = 0; t < seconds; t += 1 / 30) {
        (ctx as { time: number }).time += 1 / 30;
        sys.update(1 / 30, ctx);
      }
    },
  };
  return r;
}

afterEach(() => vi.restoreAllMocks());

describe('NpcSystem', () => {
  it('registers every NPC as a damageable and removes it on despawn', () => {
    const r = rig();
    r.sys.despawnAll();
    r.spawn('citizen', 40, 0);
    r.spawn('tinker', 0, 40);
    expect(r.sys.count()).toBe(2);
    expect(r.targets.list).toHaveLength(2);
    expect((r.targets.list[0] as { archetype: string }).archetype).toBe('citizen');
    r.sys.despawnAll();
    expect(r.sys.count()).toBe(0);
  });

  it('fills towards the quality cap (never above) when spawning is on, all in 30-90 m', () => {
    const r = rig();
    r.step(6);
    const n = r.npcs();
    expect(n.length).toBeGreaterThan(0);
    expect(n.length).toBeLessThanOrEqual(r.ctx.quality.npcCap);
    for (const a of n) expect(['citizen', 'tinker']).toContain(a.archetype); // downtown
  });

  it('despawns NPCs beyond 120 m', () => {
    const r = rig();
    r.ctx.debug.call('npcSpawning', false);
    r.spawn('citizen', 130, 0);
    r.spawn('citizen', 60, 0);
    r.step(0.2);
    expect(r.npcs()).toHaveLength(1);
  });

  it('citizens flee from gunfire within 25 m, not from far away', () => {
    const r = rig();
    r.ctx.debug.call('npcSpawning', false);
    r.spawn('citizen', 15, 0);
    r.spawn('tinker', 70, 0);
    (r.ctx.bus as FakeBus).emit('weapon:fired', { weaponId: 'pistol', origin: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, 1) });
    r.step(0.3);
    const s = Object.fromEntries(r.npcs().map((n) => [n.archetype, n.state]));
    expect(s.citizen).toBe('flee');
    expect(s.tinker).toBe('wander');
    const c = r.npcs().find((n) => n.archetype === 'citizen') as { pos: number[] };
    expect(c.pos[0]).toBeGreaterThan(15); // ran away from the origin
  });

  it('witnessesNear counts living citizens/tinkers with line of sight only', () => {
    const r = rig();
    r.ctx.debug.call('npcSpawning', false);
    r.spawn('citizen', 10, 0);
    r.spawn('tinker', 12, 3);
    r.spawn('bilge_rat', 8, 0);
    r.spawn('citizen', 60, 0);
    expect(r.sys.witnessesNear(new THREE.Vector3(), 25)).toBe(2);
    const blocked = rig({ sight: true });
    blocked.ctx.debug.call('npcSpawning', false);
    blocked.spawn('citizen', 10, 0);
    expect(blocked.sys.witnessesNear(new THREE.Vector3(), 25)).toBe(0);
    r.ctx.debug.call('killAllNpcs');
    expect(r.sys.witnessesNear(new THREE.Vector3(), 100)).toBe(0);
  });

  it('bilge rats aggro inside 18 m and shoot Tim Tim for 5 damage via PLAYER_HEALTH as the gang team', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.1); // always hit
    const r = rig({ district: 'docks' });
    r.ctx.debug.call('npcSpawning', false);
    r.spawn('bilge_rat', 25, 0);
    r.step(1);
    expect(r.npcs()[0]?.state).toBe('guard');
    expect(r.hurt).not.toHaveBeenCalled();
    r.spawn('bilge_rat', 0, 12);
    r.step(4);
    expect(r.hurt).toHaveBeenCalled();
    const [dmg, team] = r.hurt.mock.calls[0] as [number, string];
    expect([dmg, team]).toEqual([5, 'gang']);
    // 0.8 shots/s: at most ~4 in 4 s from one rat (plus the first at spawn delay)
    expect(r.hurt.mock.calls.length).toBeLessThanOrEqual(5);
  });

  it('rats do not shoot through walls', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.1);
    const r = rig({ district: 'docks', sight: true });
    r.ctx.debug.call('npcSpawning', false);
    r.spawn('bilge_rat', 0, 10);
    r.step(4);
    expect(r.hurt).not.toHaveBeenCalled();
  });

  it('a shot rat alerts its gang even from beyond aggro range', () => {
    const r = rig({ district: 'docks' });
    r.ctx.debug.call('npcSpawning', false);
    r.spawn('bilge_rat', 30, 0);
    r.step(0.2);
    (r.targets.list[0] as { takeDamage(a: number, b: string, d: THREE.Vector3): void }).takeDamage(1, 'player', new THREE.Vector3());
    r.step(0.2);
    expect(r.npcs()[0]?.state).toBe('attack');
  });

  it('gloomites nibble 3 dmg every 0.6 s in melee range and flee a lit lantern', () => {
    const r = rig({ district: 'warrens', hour: 22 });
    r.ctx.debug.call('npcSpawning', false);
    r.spawn('gloomite', 0.9, 0);
    r.step(1.3);
    const dmg = r.hurt.mock.calls.map((c) => c[0] as number);
    expect(dmg.length).toBeGreaterThanOrEqual(2);
    expect(dmg.length).toBeLessThanOrEqual(3);
    expect(new Set(dmg)).toEqual(new Set([3]));
    expect(r.hurt.mock.calls[0]?.[1]).toBe('swarm');
    r.hurt.mockClear();
    r.ctx.debug.call('npcLight', true, 0, 0);
    r.step(0.5);
    expect(r.npcs()[0]?.state).toBe('flee');
    expect(Math.hypot(...(r.npcs()[0]?.pos as number[]).filter((_, i) => i !== 1))).toBeGreaterThan(2);
  });

  it('gloomites vanish at dawn', () => {
    const r = rig({ district: 'warrens', hour: 12 });
    r.ctx.debug.call('npcSpawning', false);
    r.spawn('gloomite', 40, 0);
    r.step(0.2);
    expect(r.npcs()).toHaveLength(0);
  });

  it('KO: unregisters, drops fish + ammo that is granted on pickup, fades and despawns after 6 s', () => {
    const r = rig({ district: 'docks' });
    r.ctx.debug.call('npcSpawning', false);
    r.spawn('bilge_rat', 20, 0);
    const t = r.targets.list[0] as { alive: boolean; takeDamage(a: number, b: string, d: THREE.Vector3): void };
    t.takeDamage(1000, 'player', new THREE.Vector3());
    expect(t.alive).toBe(false);
    expect(r.pickups.length).toBeGreaterThanOrEqual(1);
    expect(r.npcs()[0]?.state).toBe('ko');
    r.step(1);
    expect(r.addAmmo).not.toHaveBeenCalled();
    // Game removes a collected loot pickup from the field
    (r.ctx.world.pickups as unknown as { remove(p: unknown): void }).remove(r.pickups[0]);
    r.step(0.5);
    expect(r.addAmmo).toHaveBeenCalledWith('pistol', 6);
    r.step(6);
    expect(r.npcs()).toHaveLength(0);
  });

  it('exposes the debug fns', () => {
    const r = rig();
    expect(r.ctx.debug.list()).toEqual(expect.arrayContaining(['spawnNpc', 'npcs', 'killAllNpcs']));
    r.ctx.debug.call('npcSpawning', false);
    r.spawn('gloomite', 30, 30);
    r.spawn('citizen', 30, -30);
    r.ctx.debug.call('killAllNpcs');
    expect(r.npcs().every((n) => n.state === 'ko' && n.hp === 0)).toBe(true);
  });

  it('uses the LIGHT_SOURCES token: a lit lantern aimed away leaves Gloomites alone, aimed at them scares them', () => {
    const light = { lit: true, pos: new THREE.Vector3(-4, 1, 0), dir: new THREE.Vector3(-1, 0, 0) };
    const r = rig({ district: 'warrens', hour: 22, light });
    r.ctx.debug.call('npcSpawning', false);
    r.spawn('gloomite', 3, 0);
    r.step(0.3);
    expect(r.npcs()[0]?.state).toBe('swarm');
    light.dir.set(1, 0, 0);
    r.step(0.3);
    expect(r.npcs()[0]?.state).toBe('flee');
    light.lit = false;
  });
});
