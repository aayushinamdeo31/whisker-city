import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { findRightPaw, HELD_SCALE, WeaponModel } from './WeaponModel';

/** Root with four leg pivots like CatModel (front z=+0.26, right side = -X). */
function proceduralCat(): { root: THREE.Group; frontRight: THREE.Group } {
  const root = new THREE.Group();
  let fr = new THREE.Group();
  for (const [front, z] of [[true, 0.26], [false, -0.29]] as const) {
    for (const side of [1, -1] as const) {
      const g = new THREE.Group();
      g.position.set(0.1 * side, 0.42, z);
      g.add(new THREE.Mesh(), new THREE.Mesh());
      root.add(g);
      if (front && side === -1) fr = g;
    }
  }
  const body = new THREE.Group();
  body.add(new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.9, 0.9)));
  root.add(body);
  return { root, frontRight: fr };
}

describe('findRightPaw', () => {
  it('picks the front-right leg pivot on the procedural cat', () => {
    const { root, frontRight } = proceduralCat();
    const m = findRightPaw(root);
    expect(m?.node).toBe(frontRight);
    expect(m?.swings).toBe(true);
  });
  it('prefers a right-paw bone when the rig has one', () => {
    const root = new THREE.Group();
    const bone = new THREE.Bone();
    bone.name = 'Paw_R';
    root.add(bone);
    expect(findRightPaw(root)).toEqual({ node: bone, swings: false });
  });
  it('returns null for an unknown rig', () => {
    expect(findRightPaw(new THREE.Group())).toBeNull();
  });
});

describe('WeaponModel', () => {
  it('mounts in the paw at 0.35 scale, hidden for claws, counter-rotating the swing', () => {
    const { root, frontRight } = proceduralCat();
    const w = new WeaponModel(root);
    expect(w.holder.parent).toBe(frontRight);
    expect(w.holder.scale.x).toBeGreaterThan(0);
    expect(w.holder.scale.x / HELD_SCALE).toBeGreaterThan(0.9);
    w.show('pistol', true);
    expect(w.holder.visible).toBe(true);
    frontRight.rotation.x = 0.5;
    w.show('pistol', true);
    expect(w.holder.rotation.x).toBeCloseTo(-0.5);
    w.show('claws', true);
    expect(w.holder.visible).toBe(false);
    w.show('pistol', false);
    expect(w.holder.visible).toBe(false);
  });
});
