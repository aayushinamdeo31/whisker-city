import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CollisionSystem } from './CollisionSystem';

describe('CollisionSystem.moveCircle', () => {
  const wall = (): CollisionSystem => {
    const w = new CollisionSystem();
    w.add({ x: 2, y: 0, z: -5 }, { x: 3, y: 3, z: 5 }, 'building');
    return w;
  };
  it('stops at a wall and reports the normal', () => {
    const w = wall();
    const pos = new THREE.Vector3(0, 0, 0);
    const r = w.moveCircle(pos, 3, 0, 0.3, 0);
    expect(r.hit).toBe(true);
    expect(pos.x).toBeLessThanOrEqual(1.7 + 1e-6);
    expect(r.nx).toBeLessThan(0);
  });
  it('reuses one result object (no per-call allocation) unless an out param is given', () => {
    const w = wall();
    const a = w.moveCircle(new THREE.Vector3(0, 0, 0), 0.1, 0, 0.3, 0);
    const b = w.moveCircle(new THREE.Vector3(0, 0, 0), 3, 0, 0.3, 0);
    expect(a).toBe(b);
    const mine = { hit: false, nx: 0, nz: 0 };
    const c = w.moveCircle(new THREE.Vector3(0, 0, 0), 3, 0, 0.3, 0, undefined, mine);
    expect(c).toBe(mine);
    expect(mine.hit).toBe(true);
  });
});
