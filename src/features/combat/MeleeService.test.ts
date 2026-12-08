import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { Melee, type MeleePorts } from './MeleeService';

function ports(over: Partial<MeleePorts> = {}): MeleePorts {
  return {
    swingSfx: vi.fn(),
    propSfx: vi.fn(),
    props: vi.fn(() => ({ broken: [], tipped: 0 })),
    dropLoot: vi.fn(),
    swatPickups: vi.fn(),
    police: vi.fn(() => ({ cop: false, car: false })),
    policeHit: vi.fn(),
    ...over,
  };
}
const o = new THREE.Vector3();
const f = new THREE.Vector2(0, 1);

describe('Melee.swing', () => {
  it('plays the swing and swats pickups', () => {
    const p = ports();
    expect(new Melee(p).swing(o, f, 1.5)).toEqual({ broken: 0, hitCar: false });
    expect(p.swingSfx).toHaveBeenCalledOnce();
    expect(p.swatPickups).toHaveBeenCalledOnce();
    expect(p.policeHit).not.toHaveBeenCalled();
  });
  it('drops loot for every smashed crate', () => {
    const p = ports({ props: vi.fn(() => ({ broken: [new THREE.Vector3(), new THREE.Vector3()], tipped: 1 })) });
    expect(new Melee(p).swing(o, f, 1.5).broken).toBe(2);
    expect(p.dropLoot).toHaveBeenCalledTimes(2);
    expect(p.propSfx).toHaveBeenCalledWith(true, true);
  });
  it('reports police hits and cruisers', () => {
    const p = ports({ police: vi.fn(() => ({ cop: false, car: true })) });
    expect(new Melee(p).swing(o, f, 1.5).hitCar).toBe(true);
    expect(p.policeHit).toHaveBeenCalledWith(false);
  });
});
