import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Damageable, HitResult } from '../../core/combat';
import type { Team } from '../../core/events';
import { FakeBus } from '../../testing/fakes';
import { rayCylinder, TargetRegistryImpl } from './TargetRegistryImpl';

class Dummy implements Damageable {
  readonly pos: THREE.Vector3;
  readonly radius = 0.5;
  readonly height = 2;
  hp: number;
  constructor(
    readonly id: string,
    readonly team: Team,
    readonly archetype: string,
    x: number,
    z: number,
    readonly maxHp = 60,
  ) {
    this.pos = new THREE.Vector3(x, 0, z);
    this.hp = maxHp;
  }
  get alive(): boolean {
    return this.hp > 0;
  }
  takeDamage(amount: number): void {
    this.hp = Math.max(0, this.hp - amount);
  }
}

function make(wallAt = Infinity) {
  const bus = new FakeBus();
  const reg = new TargetRegistryImpl({
    bus,
    sightBlocked: () => false,
    blockerDistance: (_o, _d, max) => (wallAt <= max ? wallAt : Infinity),
  });
  return { bus, reg };
}
const out = (): HitResult => ({ target: null, point: new THREE.Vector3(), distance: 0 });
const O = new THREE.Vector3(0, 0.5, 0);
const FWD = new THREE.Vector3(0, 0, 1);

describe('rayCylinder', () => {
  it('hits the front face and misses to the side / above', () => {
    expect(rayCylinder(O, FWD, 0, 10, 0.5, 0, 2, 40)).toBeCloseTo(9.5);
    expect(rayCylinder(O, FWD, 3, 10, 0.5, 0, 2, 40)).toBe(-1);
    expect(rayCylinder(new THREE.Vector3(0, 3, 0), FWD, 0, 10, 0.5, 0, 2, 40)).toBe(-1);
    expect(rayCylinder(O, FWD, 0, 50, 0.5, 0, 2, 40)).toBe(-1);
  });
});

describe('TargetRegistryImpl', () => {
  it('hitscan hits the first target and respects exclude', () => {
    const { reg } = make();
    const near = new Dummy('a', 'police', 'cop', 0, 8);
    const far = new Dummy('b', 'police', 'cop', 0, 15);
    reg.add(far);
    reg.add(near);
    reg.add(new Dummy('me', 'player', 'player', 0, 3));
    const r = reg.hitscan(O, FWD, 40, 'player', out());
    expect(r.target).toBe(near);
    expect(r.distance).toBeCloseTo(7.5);
  });
  it('a wall in front blocks the shot', () => {
    const { reg } = make(5);
    reg.add(new Dummy('a', 'police', 'cop', 0, 8));
    const r = reg.hitscan(O, FWD, 40, 'player', out());
    expect(r.target).toBeNull();
    expect(r.distance).toBe(5);
  });
  it('acquire picks the nearest in the cone and skips dead/excluded', () => {
    const { reg } = make();
    const side = new Dummy('side', 'police', 'cop', 8, 1); // ~83 degrees off
    const near = new Dummy('near', 'police', 'cop', 1, 6);
    const far = new Dummy('far', 'citizen', 'citizen', 0, 12);
    const dead = new Dummy('dead', 'police', 'cop', 0, 2);
    dead.hp = 0;
    [side, far, dead, near].forEach((d) => reg.add(d));
    const t = reg.acquire(O, FWD, 30, (35 * Math.PI) / 180, 'player');
    expect(t).toBe(near);
    expect(reg.acquire(O, FWD, 5, (35 * Math.PI) / 180, 'player')).toBeNull();
  });
  it('inRadius and remove', () => {
    const { reg } = make();
    const a = new Dummy('a', 'police', 'cop', 3, 0);
    const rm = reg.add(a);
    reg.add(new Dummy('b', 'police', 'cop', 30, 0));
    const seen: string[] = [];
    reg.inRadius(new THREE.Vector3(0, 0, 0), 5, (d) => seen.push(d.id));
    expect(seen).toEqual(['a']);
    rm();
    seen.length = 0;
    reg.inRadius(new THREE.Vector3(0, 0, 0), 5, (d) => seen.push(d.id));
    expect(seen).toEqual([]);
  });
  it('damage emits events and player crimes (cop: assault, then ko_cop on the kill)', () => {
    const { reg, bus } = make();
    const cop = new Dummy('c', 'police', 'cop', 0, 5, 30);
    const cit = new Dummy('z', 'citizen', 'citizen', 4, 4, 30);
    reg.damage(cop, 18, 'player', FWD);
    reg.damage(cop, 18, 'player', FWD);
    reg.damage(cit, 5, 'player', FWD);
    reg.damage(cit, 5, 'gang', FWD); // not a player crime
    expect(bus.of('crime').map((c) => c.kind)).toEqual(['assault_cop', 'ko_cop', 'assault_citizen']);
    expect(bus.of('entity:damaged')).toHaveLength(4);
    expect(bus.of('entity:killed').map((k) => k.targetId)).toEqual(['c']);
    reg.damage(cop, 5, 'player', FWD); // already down: ignored
    expect(bus.of('entity:damaged')).toHaveLength(4);
  });
});
