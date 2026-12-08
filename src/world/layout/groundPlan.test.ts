import { describe, expect, it } from 'vitest';
import { ROAD_HALF_W } from '../../core/constants';
import { tileCenterX, tileCenterZ } from '../RoadGraph';
import { KERB, buildGroundPlan } from './groundPlan';

describe('groundPlan', () => {
  const plan = buildGroundPlan();
  it('has surfaces of every kind', () => {
    const kinds = new Set(plan.surfaces.map((s) => s.kind));
    for (const k of ['asphalt', 'slab', 'kerb', 'concrete', 'grass', 'sand', 'mark', 'markY']) expect(kinds.has(k as never)).toBe(true);
  });
  it('slab on the sidewalk beside a straight road, asphalt in the lane', () => {
    // tile (3,1): column road line 3, row 1 -> straight N-S tile
    const cx = tileCenterX(3);
    const cz = tileCenterZ(1);
    expect(plan.onSlab(cx + ROAD_HALF_W + 1, cz)).toBe(true);
    expect(plan.onSlab(cx, cz)).toBe(false);
    expect(plan.groundAt(cx + ROAD_HALF_W + 1, cz)).toBe(KERB);
  });
  it('colliders are the slab height and non-overlapping count is bounded', () => {
    expect(plan.colliders.length).toBeGreaterThan(50);
    for (const c of plan.colliders) {
      expect(c.max.y).toBe(KERB);
      expect(c.max.x).toBeGreaterThan(c.min.x);
      expect(c.max.z).toBeGreaterThan(c.min.z);
    }
  });
  it('marks lanes: double-yellow centre on straights, zebra stripes and stop lines on junction arms', () => {
    const inTile = (c: number, r: number) => plan.surfaces.filter((q) => (q.kind === 'mark' || q.kind === 'markY') && Math.abs((q.p[0]! + q.p[6]!) / 2 - tileCenterX(c)) < 10 && Math.abs((q.p[2]! + q.p[8]!) / 2 - tileCenterZ(r)) < 10);
    const straight = inTile(3, 1);
    expect(straight.filter((q) => q.kind === 'markY').length).toBe(4); // two arms x two lines
    expect(straight.filter((q) => q.kind === 'mark').length).toBe(4); // edge lines
    const junction = inTile(3, 3);
    expect(junction.filter((q) => q.kind === 'mark').length).toBeGreaterThan(30); // 4 arms of zebra + stop lines + edges
    for (const q of plan.surfaces.filter((s) => s.kind === 'mark' || s.kind === 'markY')) expect(q.p[1]).toBeGreaterThan(0.01);
  });
  it('turns some downtown lots into yards', () => {
    expect(plan.surfaces.filter((q) => q.kind === 'grass').length).toBeGreaterThan(40);
  });
});
