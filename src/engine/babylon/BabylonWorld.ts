import type { Vec3 } from '../../core/math';
import { V3 } from '../../core/math';
import { ISLAND_HALF, SIDEWALK_OFFSET, WORLD_MAX_X } from '../../core/constants';
import { mulberry32 } from '../../core/util';
import { CollisionSystem } from '../../systems/CollisionSystem';
import type { Physics } from '../../systems/Physics';
import type { CarSpawn, District, MissionId } from '../../world/CityBuilder';
import { districtOf } from '../../world/districts';
import type { GameLandmark, GamePickups, GameProps, GameWorld } from '../../world/GameWorld';
import { RingMarker } from '../../world/RingMarker';
import { RoadGraph, tileCenterX, tileCenterZ, worldToTile } from '../../world/RoadGraph';
import { buildGroundPlan, type GroundPlan } from '../../world/layout/groundPlan';
import type { CityLayout } from '../../world/layout/types';
import { GRID, HALF } from '../../core/constants';
import type { FxPort } from '../ports/FxPort';
import type { ViewPort } from '../ports/ViewPort';
import { BabylonGround } from './BabylonGround';
import { BabylonOcean } from './BabylonOcean';
import type { BabylonRenderPort } from './BabylonRenderPort';
import { CityRenderer } from './CityRenderer';
import type { BabylonApp } from './BabylonApp';
import { BabylonPickups } from './views/BabylonPickups';
import { BabylonProps } from './views/BabylonProps';

/** Everything BabylonWorld needs from the engine adapter. */
export interface BabylonWorldDeps {
  app: BabylonApp;
  port: BabylonRenderPort;
  views: ViewPort;
  fx: FxPort;
  layout: CityLayout;
  tier: 'low' | 'medium' | 'high';
  baseUrl: string;
}

/** Chunk hide radius per tier (same numbers as the three AssetKit). */
const VIEW_RADIUS = { low: 75, medium: 95, high: 115 } as const;

/**
 * The Babylon world (ADR-002 M3a/M3b): a `GameWorld` whose static content is rendered from the engine-neutral CityLayout +
 * GroundPlan. Colliders come from layout placements, sidewalk slabs and the sea walls and feed the shared CollisionSystem /
 * Rapier mirror unchanged. Pickups are thin-instanced glTFs; knockable props need Rapier and are created by `attachPhysics`.
 */
export class BabylonWorld implements GameWorld {
  readonly collision = new CollisionSystem(10);
  readonly roads = new RoadGraph();
  readonly fishSpots: V3[] = [];
  readonly carSpawns: CarSpawn[] = [];
  readonly landmarks: GameLandmark[] = [];
  readonly playerSpawn = new V3(tileCenterX(5) - 7, 0, tileCenterZ(6) + 5);
  readonly rings = {} as Record<MissionId, RingMarker>;
  readonly boulevardZ = tileCenterZ(GRID - 1);
  groundAtXZ: (x: number, z: number) => number = () => 0;
  props: GameProps = NO_PROPS;
  readonly pickups: GamePickups;
  readonly ground: BabylonGround;
  readonly city: CityRenderer;
  readonly oceanView: BabylonOcean;
  readonly plan: GroundPlan;
  private readonly deps: BabylonWorldDeps;

  constructor(deps: BabylonWorldDeps) {
    this.deps = deps;
    const { layout } = deps;
    const { app, port } = deps;

    // ---- ground, sidewalks, kerbs, beach
    this.plan = buildGroundPlan(this.roads);
    for (const c of this.plan.colliders) this.collision.add(c.min, c.max, 'furniture', { blocksSight: false });
    this.groundAtXZ = this.plan.groundAt;
    this.ground = new BabylonGround(app.scene, this.plan, deps.tier, deps.baseUrl);
    this.oceanView = new BabylonOcean(app.scene, ISLAND_HALF);

    // ---- placements: instanced render + colliders
    this.city = new CityRenderer(port, layout, this.collision, VIEW_RADIUS[deps.tier]);

    // ---- sea walls (the beach ring is drivable, the sea is not)
    const big = 60;
    const e = WORLD_MAX_X;
    const wall = (x0: number, z0: number, x1: number, z1: number): void => {
      this.collision.add({ x: x0, y: 0, z: z0 }, { x: x1, y: 80, z: z1 }, 'wall', { blocksSight: false });
    };
    wall(-e - big, -e - big, -e, e + big);
    wall(e, -e - big, e + big, e + big);
    wall(-e - big, -e - big, e + big, -e);
    wall(-e - big, e, e + big, e + big);

    // ---- spawns, landmarks, fish spots (three.js Vector3 instances come from cloning playerSpawn)
    const v = (p: Vec3): V3 => new V3(p.x, p.y, p.z);
    this.playerSpawn.set(layout.playerSpawn.x, layout.playerSpawn.y, layout.playerSpawn.z);
    for (const l of layout.landmarks) this.landmarks.push({ id: l.id, label: l.label, pos: v(l.pos) });
    for (const s of layout.carSpawns) this.carSpawns.push({ ...s });
    for (const f of layout.fishSpots) this.fishSpots.push(v(f));

    // ---- pickups / props
    this.pickups = new BabylonPickups(port, this.collision, deps.fx);
    this.populatePickups();

    // ---- mission rings (positions as in CityBuilder.buildRings)
    const ring = (x: number, z: number, radius: number, color: number, label: string): RingMarker => {
      const r = new RingMarker(deps.views.ring(x, z, radius, color, label), x, z, radius);
      r.setGroundY(this.groundAtXZ(x, z));
      return r;
    };
    this.rings.frenzy = ring(tileCenterX(5) + 4, tileCenterZ(6) + SIDEWALK_OFFSET, 2.5, 0xff4fa3, 'GOLDEN FISH FRENZY');
    this.rings.getaway = ring(tileCenterX(7), tileCenterZ(6) - SIDEWALK_OFFSET, 2.5, 0x3de8ff, 'ALLEY CAT GETAWAY');
    this.rings.drift = ring(tileCenterX(1), this.boulevardZ + SIDEWALK_OFFSET, 3.1, 0xffcf4a, 'COASTAL DRIFT RUN');
  }

  /** Random sidewalk spots (slab, off asphalt, not blocked) used for extra fish / milk / yarn. */
  private sidewalkSpots(n: number, rnd: () => number, avoid: { x: number; z: number }[], gap: number): { x: number; z: number }[] {
    const straight = this.roads.tiles.filter((t) => t.type === 'straight');
    const out: { x: number; z: number }[] = [];
    for (let i = 0; i < n; i++) {
      for (let tries = 0; tries < 40; tries++) {
        const t = straight[Math.floor(rnd() * straight.length)];
        if (!t) continue;
        const horizontal = t.rotation % 2 === 1;
        const along = (rnd() - 0.5) * 14;
        const lat = (rnd() < 0.5 ? -1 : 1) * (SIDEWALK_OFFSET + (rnd() - 0.5) * 1.2);
        const x = tileCenterX(t.c) + (horizontal ? along : lat);
        const z = tileCenterZ(t.r) + (horizontal ? lat : along);
        if (this.roads.onAsphalt(x, z) || !this.plan.onSlab(x, z)) continue;
        if (this.collision.pointBlocked(x, z, 0.9)) continue;
        if (avoid.some((a) => Math.abs(a.x - x) < gap && Math.abs(a.z - z) < gap)) continue;
        const p = { x, z };
        avoid.push(p);
        out.push(p);
        break;
      }
    }
    return out;
  }

  private populatePickups(): void {
    const rnd = mulberry32(0xf15b);
    const avoid: { x: number; z: number }[] = [{ x: this.playerSpawn.x, z: this.playerSpawn.z }];
    for (const s of this.sidewalkSpots(60, rnd, avoid, 4)) this.fishSpots.push(new V3(s.x, 0, s.z));
    for (const s of this.sidewalkSpots(12, rnd, avoid, 4)) this.pickups.add('milk', s.x, s.z);
    for (const s of this.sidewalkSpots(12, rnd, avoid, 4)) this.pickups.add('yarn', s.x, s.z);
    const roofs = this.fishSpots.filter((p) => p.y > 0.5);
    const ground = this.fishSpots.filter((p) => p.y <= 0.5).sort(() => rnd() - 0.5);
    for (const p of roofs) this.pickups.add('fish', p.x, p.z, 'ambient', p.y);
    for (const p of ground.slice(0, 40)) this.pickups.add('fish', p.x, p.z, 'ambient');
  }

  /** Districts by road-grid tile (beach outside the grid). */
  districtAt(x: number, z: number): District {
    if (Math.max(Math.abs(x), Math.abs(z)) > HALF) return 'beach';
    return districtOf(worldToTile(x), worldToTile(z));
  }

  /** Rapier exists once the game builds its Physics: create the knockable crates / cans / cones now. */
  attachPhysics(physics: Physics): void {
    if (this.props !== NO_PROPS) return;
    const { port, app, fx } = this.deps;
    const props = new BabylonProps(app.scene, port, port.meshHook, this.collision, fx, physics);
    this.props = props;
    const rnd = mulberry32(0x9209);
    const avoid: { x: number; z: number }[] = [{ x: this.playerSpawn.x, z: this.playerSpawn.z }];
    for (const [kind, n] of [['crate', 10], ['can', 8], ['cone', 8]] as const) {
      for (const s of this.sidewalkSpots(n, rnd, avoid, 6)) props.add(kind, s.x, s.z);
    }
  }

  update(dt: number, t: number, _focus: Vec3, cam: Vec3, playerPos: Vec3 | null): void {
    this.props.update(dt, playerPos);
    this.pickups.update(dt, t, playerPos);
    for (const ring of Object.values(this.rings)) ring.update(t);
    this.city.update(dt, cam);
  }
}

/** Placeholder until `attachPhysics` runs (the world is built behind the loading bar, before Physics exists). */
const NO_PROPS: GameProps = {
  smashed: [],
  list: [],
  add: () => null,
  onImpact: () => false,
  swipe: () => ({ broken: [], tipped: 0 }),
  update: () => {},
  randomKind: () => 'crate',
};
