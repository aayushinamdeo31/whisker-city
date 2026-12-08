import { describe, expect, it } from 'vitest';
import { CollisionSystem } from '../systems/CollisionSystem';
import type { CarView } from '../engine/ports/ViewPort';
import { RoadGraph } from './RoadGraph';
import { TrafficFleet } from './TrafficFleet';

function fakeView(log: string[], id: string): CarView {
  return {
    x: 0, y: 0, z: 0, heading: 0,
    setPose() {}, setArcadePose() {}, setWheelsArcade() {}, setWheel() {},
    setVisible(v: boolean) { log.push(`${id}:vis:${v}`); },
    setDriverVisible() {}, setPaint() {}, setSiren() {}, update() {},
    dispose() { log.push(`${id}:dispose`); },
  };
}

describe('TrafficFleet (engine-neutral traffic)', () => {
  const make = (log: string[]) => new TrafficFleet(new RoadGraph(), new CollisionSystem(10), (id) => fakeView(log, id), ['veh.a', 'veh.b']);

  it('spawns up to the cap around a point, drives, and hides units beyond the cap', () => {
    const log: string[] = [];
    const t = make(log);
    t.setCap(4, { x: 0, y: 0, z: 0 });
    expect(t.units.length).toBeGreaterThan(0);
    expect(t.units.length).toBeLessThanOrEqual(4);
    for (let i = 0; i < 120; i++) t.update(1 / 60, { x: 0, y: 0, z: 0 }, []);
    t.setCap(1, { x: 0, y: 0, z: 0 });
    expect(t.units.filter((u) => u.active).length).toBe(1);
  });

  it('remove() disposes the unit view and nearest() finds a unit', () => {
    const log: string[] = [];
    const t = make(log);
    t.setCap(2, { x: 0, y: 0, z: 0 });
    const u = t.units[0];
    expect(u).toBeDefined();
    if (!u) return;
    expect(t.nearest(u.car.pos.x, u.car.pos.z, 1)).toBe(u);
    t.remove(u);
    expect(log.some((l) => l.endsWith(':dispose'))).toBe(true);
    expect(t.units.includes(u)).toBe(false);
  });
});
