import { describe, expect, it } from 'vitest';
import { HALF, ISLAND_HALF } from '../../core/constants';
import { assetByIdAll as assetById } from '../../data/assets';
import { buildGroundPlan } from './groundPlan';
import { buildCityLayout, districtAtXZ, isRoad, tileX, tileZ } from './buildCityLayout';
import type { LayoutDistrict, LayoutTier } from './types';

const tiers: LayoutTier[] = ['low', 'medium', 'high'];
const layouts = Object.fromEntries(tiers.map((t) => [t, buildCityLayout(1234, t)])) as Record<LayoutTier, ReturnType<typeof buildCityLayout>>;
const DISTRICTS: LayoutDistrict[] = ['downtown', 'warrens', 'heights', 'docks', 'beach'];
const plan = buildGroundPlan();
const isWater = (x: number, z: number): boolean => Math.max(Math.abs(x), Math.abs(z)) > ISLAND_HALF - 1;

describe('buildCityLayout', () => {
  it('is deterministic for a seed and differs between seeds', () => {
    expect(JSON.stringify(buildCityLayout(5, 'high'))).toBe(JSON.stringify(buildCityLayout(5, 'high')));
    expect(JSON.stringify(buildCityLayout(5, 'high').placements)).not.toBe(JSON.stringify(buildCityLayout(6, 'high').placements));
  });

  it('only references assets that exist in the manifest', () => {
    for (const l of Object.values(layouts)) {
      for (const id of l.assetIds) expect(assetById(id), id).toBeDefined();
      expect(l.placements.every((p) => assetById(p.assetId))).toBe(true);
    }
  });

  it('covers every district with buildings or props', () => {
    const l = layouts.high;
    for (const d of DISTRICTS) expect(l.placements.filter((p) => p.district === d).length, d).toBeGreaterThan(20);
    for (const d of ['downtown', 'warrens', 'heights', 'docks'] as const) {
      expect(l.placements.some((p) => p.district === d && p.assetId.startsWith('city.building')), d).toBe(true);
    }
    expect(l.placements.some((p) => p.assetId.startsWith('boat.'))).toBe(true);
  });

  it('keeps every grounded asset off the asphalt', () => {
    for (const l of Object.values(layouts)) {
      for (const p of l.placements) {
        if (p.pos.y < 0 || isWater(p.pos.x, p.pos.z)) continue; // boats on the water
        if (p.pos.y >= 0.15 && isRoad(Math.floor((p.pos.x + HALF) / 20), Math.floor((p.pos.z + HALF) / 20))) { // roadside dressing stands on raised pavement, never on asphalt
          expect(plan.onSlab(p.pos.x, p.pos.z), `${p.assetId} roadside at ${p.pos.x.toFixed(1)},${p.pos.z.toFixed(1)}`).toBe(true);
          continue;
        }
        const c = Math.floor((p.pos.x + HALF) / 20);
        const r = Math.floor((p.pos.z + HALF) / 20);
        expect(isRoad(c, r), `${p.assetId} at ${p.pos.x.toFixed(1)},${p.pos.z.toFixed(1)}`).toBe(false);
        if (p.collider) {
          for (const [x, z] of [[p.collider.min.x, p.collider.min.z], [p.collider.max.x, p.collider.max.z]] as const) {
            if (Math.max(Math.abs(x), Math.abs(z)) > HALF) continue;
            expect(isRoad(Math.floor((x + HALF) / 20), Math.floor((z + HALF) / 20)), `${p.assetId} collider`).toBe(false);
          }
        }
      }
    }
  });

  it('has no overlapping building colliders', () => {
    for (const l of Object.values(layouts)) {
      const b = l.placements.filter((p) => p.collider?.kind === 'building').map((p) => p.collider!);
      expect(b.length).toBeGreaterThan(100);
      for (let i = 0; i < b.length; i++) {
        for (let j = i + 1; j < b.length; j++) {
          const a = b[i]!, c = b[j]!;
          const overlap = a.min.x < c.max.x - 0.01 && a.max.x > c.min.x + 0.01 && a.min.z < c.max.z - 0.01 && a.max.z > c.min.z + 0.01 && a.min.y < c.max.y && a.max.y > c.min.y;
          expect(overlap, `building colliders ${i} and ${j}`).toBe(false);
        }
      }
    }
  });

  it('derives colliders from the manifest box', () => {
    const p = layouts.high.placements.find((q) => q.assetId.startsWith('city.building.downtown') && q.collider)!;
    const box = assetById(p.assetId)!.box!;
    const w = p.collider!.max.x - p.collider!.min.x;
    const d = p.collider!.max.z - p.collider!.min.z;
    const [bw, bd] = [box[3] - box[0], box[5] - box[2]];
    expect([w, d].map((v) => Math.round(v * 10)).sort()).toEqual([bw, bd].map((v) => Math.round(v * 10)).sort());
    expect(p.collider!.max.y).toBeCloseTo(box[4], 1);
  });

  it('keeps counts within budget per district and groups statics into instanced batches', () => {
    const budget: Record<LayoutTier, number> = { low: 3300, medium: 3900, high: 4800 };
    for (const t of tiers) {
      const l = layouts[t];
      expect(l.placements.length).toBeLessThan(budget[t]);
      const tinted = l.placements.filter((p) => p.tint !== undefined).length;
      expect(tinted).toBeLessThan(600); // tint is a vertex colour in the merged Babylon chunks, so container colours are cheap
      expect(Object.keys(l.instancedGroups).length).toBeLessThan(120);
      for (const d of DISTRICTS) expect(l.placements.filter((p) => p.district === d).length).toBeLessThan(1800);
      const grouped = Object.values(l.instancedGroups).reduce((s, g) => s + g.length, 0);
      expect(grouped + tinted).toBe(l.placements.length);
    }
    expect(layouts.low.placements.length).toBeLessThan(layouts.high.placements.length);
  });

  it('keeps buildings inside their lot and tints them', () => {
    for (const p of layouts.high.placements) {
      if (!p.assetId.startsWith('city.building')) continue;
      expect(p.tint).toBeDefined();
      const cx = Math.round((p.pos.x + HALF) / 20 - 0.5);
      const cz = Math.round((p.pos.z + HALF) / 20 - 0.5);
      expect(Math.abs(p.collider!.max.x - tileX(cx))).toBeLessThanOrEqual(10.01);
      expect(Math.abs(p.collider!.min.x - tileX(cx))).toBeLessThanOrEqual(10.01);
      expect(Math.abs(p.collider!.max.z - tileZ(cz))).toBeLessThanOrEqual(10.01);
      expect(Math.abs(p.collider!.min.z - tileZ(cz))).toBeLessThanOrEqual(10.01);
    }
  });

  it('provides roads, landmarks, spawns, fish spots and climb routes', () => {
    const l = layouts.high;
    expect(l.roads.length).toBeGreaterThan(100);
    expect(l.landmarks.map((m) => m.id).sort()).toEqual(['armory', 'garage', 'safehouse', 'vet']);
    expect(l.carSpawns.length).toBe(7);
    expect(l.fishSpots.length).toBeGreaterThan(10);
    expect(l.climbRoutes.length).toBeGreaterThan(0);
    expect(districtAtXZ(l.playerSpawn.x, l.playerSpawn.z)).toBe('downtown');
  });
});

describe('street dressing', () => {
  const l = layouts.high;
  const count = (re: RegExp): number => l.placements.filter((p) => re.test(p.assetId)).length;
  it('lines the sidewalks with lamps, benches, bins, hydrants, traffic lights, stalls and neon', () => {
    expect(count(/light_curved|kk_streetlight|retro_light|light_square/)).toBeGreaterThan(200);
    expect(count(/bench/)).toBeGreaterThan(40);
    expect(count(/trash|barrel/)).toBeGreaterThan(30);
    expect(count(/firehydrant/)).toBeGreaterThan(20);
    expect(count(/trafficlight/)).toBeGreaterThan(40);
    expect(count(/food_stall|food_cart/)).toBeGreaterThan(3);
    expect(count(/neon_(bar|open|fish)/)).toBeGreaterThan(10);
    expect(count(/bus_stop/)).toBeGreaterThan(2);
  });
  it('exposes lamp and neon lights above the ground, more in high than in low', () => {
    expect(l.lights.some((x) => x.kind === 'neon')).toBe(true);
    expect(l.lights.filter((x) => x.kind === 'lamp').length).toBeGreaterThan(200);
    for (const x of l.lights) expect(x.y).toBeGreaterThan(1.5);
    expect(layouts.low.lights.length).toBeLessThanOrEqual(l.lights.length);
  });
  it('keeps roadside colliders off the asphalt', () => {
    for (const p of l.placements) {
      if (p.pos.y < 0.15 || !p.collider || !isRoad(Math.floor((p.pos.x + HALF) / 20), Math.floor((p.pos.z + HALF) / 20))) continue;
      const cx = (p.collider.min.x + p.collider.max.x) / 2;
      const cz = (p.collider.min.z + p.collider.max.z) / 2;
      expect(plan.roads.onAsphalt(cx, cz), p.assetId).toBe(false);
    }
  });
});

describe('floating placements (M5: the "orange box" was Lumo, but nothing in the layout may hover either)', () => {
  it('no placement floats more than 0.5 m above ground unless hanging on a wall or resting on another placement', () => {
    for (const l of Object.values(layouts)) {
      for (const p of l.placements) {
        if (p.pos.y <= 0.5) continue; // slab-height (0.15) and boats on water (negative) are fine
        const where = `${p.assetId} at ${p.pos.x.toFixed(1)},${p.pos.y.toFixed(1)},${p.pos.z.toFixed(1)}`;
        if (p.hanging) {
          const wall = l.placements.some((q) => q !== p && q.collider?.kind === 'building' && p.pos.x > q.collider.min.x - 3 && p.pos.x < q.collider.max.x + 3 && p.pos.z > q.collider.min.z - 3 && p.pos.z < q.collider.max.z + 3 && q.collider.max.y >= p.pos.y);
          expect(wall, `${where} hangs without a supporting building`).toBe(true);
        } else {
          const base = l.placements.some((q) => q !== p && Math.abs(q.pos.x - p.pos.x) < 0.2 && Math.abs(q.pos.z - p.pos.z) < 0.2 && q.pos.y < p.pos.y - 0.3);
          expect(base, `${where} floats`).toBe(true);
        }
      }
    }
  });
});

describe('Rustwater Docks reads as an industrial port (M5)', () => {
  const l = layouts.high;
  const docks = l.placements.filter((p) => p.district === 'docks');
  it('has no lawn: every docks lot is port yard', () => {
    const grass = plan.surfaces.filter((s) => s.kind === 'grass' && districtAtXZ(((s.p[0] as number) + (s.p[6] as number)) / 2, ((s.p[2] as number) + (s.p[8] as number)) / 2) === 'docks');
    expect(grass.length).toBe(0);
    expect(plan.surfaces.filter((s) => s.kind === 'yard').length).toBeGreaterThan(20);
  });
  it('stacks containers up to three high in several colours, with cranes, trucks, piers and quay ironwork', () => {
    const containers = docks.filter((p) => /container/.test(p.assetId));
    expect(containers.length).toBeGreaterThan(40);
    expect(containers.some((p) => p.pos.y > 4)).toBe(true);
    expect(new Set(containers.map((p) => p.tint)).size).toBeGreaterThanOrEqual(5);
    expect(l.placements.filter((p) => p.assetId === 'dock.crane').length).toBeGreaterThanOrEqual(2);
    expect(l.placements.some((p) => p.assetId === 'veh.truck_flat')).toBe(true);
    expect(l.placements.filter((p) => p.assetId === 'boat.fishing_small').length).toBeGreaterThanOrEqual(2);
    expect(l.quay.filter((f) => f.kind === 'bollard').length).toBeGreaterThan(15);
    expect(l.quay.filter((f) => f.kind === 'cleat').length).toBeGreaterThan(15);
    expect(l.quay.filter((f) => f.kind === 'pier').length).toBeGreaterThanOrEqual(3);
  });
});

describe('parked cars (M5)', () => {
  const cars = (l: ReturnType<typeof buildCityLayout>) => l.placements.filter((p) => p.assetId.startsWith('veh.') && p.pos.y >= 0.15 && p.pos.y < 0.2 && p.collider && !p.hanging && p.pos.z === p.pos.z && /car_q|sports|suv|sedan|kk_taxi|truck_q|pickup|delivery|van/.test(p.assetId));
  it('line the kerbs of every district except the beach, entirely on the pavement and never overlapping other colliders', () => {
    const l = layouts.high;
    const cs = cars(l);
    expect(cs.length).toBeGreaterThan(40);
    for (const d of ['downtown', 'warrens', 'heights', 'docks'] as const) expect(cs.filter((p) => p.district === d).length, d).toBeGreaterThan(3);
    expect(cs.some((p) => p.district === 'beach')).toBe(false);
    for (const p of cs) {
      const c = p.collider!;
      for (const [x, z] of [[c.min.x, c.min.z], [c.max.x, c.max.z], [c.min.x, c.max.z], [c.max.x, c.min.z]] as const) expect(plan.onSlab(x, z), `${p.assetId} corner ${x.toFixed(1)},${z.toFixed(1)}`).toBe(true);
      for (const q of l.placements) {
        if (q === p || !q.collider) continue;
        const o = q.collider;
        expect(c.min.x < o.max.x && c.max.x > o.min.x && c.min.z < o.max.z && c.max.z > o.min.z && c.min.y < o.max.y && c.max.y > o.min.y, `${p.assetId} overlaps ${q.assetId}`).toBe(false);
      }
    }
  });
  it('are sparser on the low tier', () => expect(cars(layouts.low).length).toBeLessThan(cars(layouts.high).length));
});
