import type { V3, Vec2, Vec3 } from '../core/math';
import type { Body } from '../systems/Physics';
import type { CollisionSystem } from '../systems/CollisionSystem';
import type { CarSpawn, District, Landmark, MissionId } from './CityBuilder';
import type { RingMarker } from './RingMarker';
import type { RoadGraph } from './RoadGraph';

/** Mutable position with clone/copy helpers (core V3; THREE.Vector3 satisfies it structurally). */
export type SpawnPoint = V3;

/** Engine-neutral pickup record as gameplay reads it (the three field adds a sprite/shadow, Babylon a thin-instance slot). */
export interface PickupRecord {
  kind: 'fish' | 'milk' | 'yarn';
  tag: 'ambient' | 'frenzy' | 'loot';
  /** Rest position (y = hover height). */
  base: Vec3;
  active: boolean;
  respawnIn: number;
  attracted: boolean;
  phase: number;
}

/** Collectible field surface used by Game, missions and combat. */
export interface GamePickups {
  readonly list: PickupRecord[];
  add(kind: PickupRecord['kind'], x: number, z: number, tag?: PickupRecord['tag'], groundOverride?: number): PickupRecord;
  update(dt: number, t: number, target: Vec3 | null): void;
  collect(pos: Vec3, radius?: number): PickupRecord[];
  swat(origin: Vec3, facing: Vec2, reach: number): number;
  remove(p: PickupRecord): void;
  removeByTag(tag: PickupRecord['tag']): void;
  count(tag: PickupRecord['tag']): number;
}

/** Named service place (safehouse, armory...). */
export interface GameLandmark {
  id: Landmark['id'];
  label: string;
  pos: SpawnPoint;
}

/** The slice of a prop gameplay reads (bomb blast pushes). */
export interface PropRecord {
  kind: 'crate' | 'can' | 'cone';
  colliderHandle: number;
  broken: boolean;
  body: Body;
}

/** Knockable props (crates / cans / cones) surface used by Game, melee and bombs. */
export interface GameProps {
  /** Crates smashed by physics this frame (Game turns them into loot, then clears it). */
  readonly smashed: SpawnPoint[];
  /** Live props (read by bombs for blast pushes). */
  readonly list: readonly PropRecord[];
  add(kind: 'crate' | 'can' | 'cone', x: number, z: number): unknown;
  onImpact(h1: number, h2: number, force: number): boolean;
  swipe(origin: Vec3, facing: Vec2, reach: number): { broken: SpawnPoint[]; tipped: number };
  update(dt: number, player: Vec3 | null): void;
  randomKind(): 'crate' | 'can' | 'cone';
}

/**
 * What Game and the feature modules need from "the city" (ADR-002 M3b). Implemented by the three `World` (procedural
 * builders) and by `BabylonWorld` (CityLayout renderer), so gameplay is typed against neither engine.
 */
export interface GameWorld {
  readonly collision: CollisionSystem;
  readonly roads: RoadGraph;
  readonly fishSpots: SpawnPoint[];
  readonly carSpawns: CarSpawn[];
  readonly landmarks: GameLandmark[];
  readonly playerSpawn: SpawnPoint;
  readonly rings: Record<MissionId, RingMarker>;
  readonly boulevardZ: number;
  /** Ground height of raised sidewalks (0.15) or 0 for gameplay code that spawns things at y = 0. */
  groundAtXZ: (x: number, z: number) => number;
  props: GameProps;
  pickups: GamePickups;
  districtAt(x: number, z: number): District;
  /** Per-frame upkeep: props, pickups, rings, culling. `focus` = what the camera looks at, `cam` its position. */
  update(dt: number, t: number, focus: Vec3, cam: Vec3, playerPos: Vec3 | null): void;
}
