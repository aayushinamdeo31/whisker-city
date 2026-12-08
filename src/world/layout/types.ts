import type { Vec3 } from '../../core/math';
import type { ColliderKind } from '../../systems/CollisionSystem';

/** Quality tier (mirrors core/Quality without importing the browser-dependent module). */
export type LayoutTier = 'low' | 'medium' | 'high';
/** District ids (same strings as CityBuilder's District). */
export type LayoutDistrict = 'downtown' | 'warrens' | 'heights' | 'docks' | 'beach';

/** Axis-aligned collider in world space, derived from the AssetDef box. */
export interface LayoutCollider {
  kind: ColliderKind;
  min: Vec3;
  max: Vec3;
}

/** One model to put in the world. Engine-neutral: any renderer can consume it through its RenderPort. */
export interface Placement {
  assetId: string;
  /** Base position (y = ground or slab height; negative for boats on the water). */
  pos: Vec3;
  /** Radians, 0 = model front towards +Z. */
  yaw: number;
  scale: number;
  /** Multiplicative colour (district palette). Tinted placements are rendered as single models, the rest instanced. */
  tint?: number;
  collider?: LayoutCollider;
  /** Wall-mounted piece (neon sign): allowed to float above the ground because a building collider must be within reach. */
  hanging?: boolean;
  district: LayoutDistrict;
}

/** Straight road tile data (the renderer owns textures and kerbs). */
export interface LayoutRoadTile {
  c: number;
  r: number;
  x: number;
  z: number;
  type: 'straight' | 'corner' | 'tjunction' | 'intersection';
  /** Connections N, E, S, W. */
  open: [boolean, boolean, boolean, boolean];
}

export interface LayoutLandmark {
  id: 'safehouse' | 'armory' | 'vet' | 'garage';
  label: string;
  pos: Vec3;
}

/** A way up to a rooftop-style fish spot: the cat jumps along `steps` (collider tops) to `top`. */
export interface ClimbRoute {
  steps: Vec3[];
  top: Vec3;
}

/** A light source of the street dressing (renderers pick the nearest few for real lights and draw glow sprites for the rest). */
export interface LayoutLight {
  kind: 'lamp' | 'neon';
  x: number;
  y: number;
  z: number;
  /** 0xRRGGBB. */
  color: number;
  /** Reach of the light pool on the ground, metres. */
  radius: number;
}

/** A small piece of quay ironwork rendered procedurally by the engine (one merged mesh): mooring bollard, cleat or a plank pier. */
export interface QuayFitting {
  kind: 'bollard' | 'cleat' | 'pier';
  x: number;
  z: number;
  /** Radians about +Y (cleats lie along their local X axis). */
  yaw: number;
  /** Pier length in metres along the local +X axis (kind 'pier' only). */
  len?: number;
}

/** Everything the asset-based city consists of, produced deterministically from (seed, tier). */
export interface CityLayout {
  seed: number;
  tier: LayoutTier;
  placements: Placement[];
  /** Mooring bollards and cleats along the docks quay (engine-drawn, no asset). */
  quay: QuayFitting[];
  /** Street lamps and neon signs (night lighting). */
  lights: LayoutLight[];
  /** Untinted placements grouped by asset id: each group is one instanced batch (renderers may chunk it spatially). */
  instancedGroups: Record<string, Placement[]>;
  roads: LayoutRoadTile[];
  landmarks: LayoutLandmark[];
  carSpawns: { x: number; z: number; heading: number }[];
  playerSpawn: Vec3;
  fishSpots: Vec3[];
  climbRoutes: ClimbRoute[];
  /** Asset ids used (for preloading). */
  assetIds: string[];
}
