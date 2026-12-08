import type { Physics } from '../../systems/Physics';
import type { GameWorld } from '../../world/GameWorld';
import type { QualityProfile } from '../../core/Quality';
import type { CameraPort } from './CameraPort';
import type { CharacterPort } from './CharacterPort';
import type { FxPort } from './FxPort';
import type { LightingPort } from './LightingPort';
import type { RenderPort } from './RenderPort';
import type { ViewPort } from './ViewPort';

/** Engine identifier selected in main.ts (`?engine=`). */
export type EngineId = 'three' | 'babylon';

/** Registers one async loading job with the shared loading bar (rejecting = recorded as a failure, never fatal). */
export type AssetTask = (name: string, job: () => Promise<void>) => void;

/** Everything Game needs from a rendering engine (ADR-002). */
export interface EngineAdapter {
  readonly id: EngineId;
  readonly render: RenderPort;
  readonly camera: CameraPort;
  readonly fx: FxPort;
  readonly lighting: LightingPort;
  readonly characters: CharacterPort;
  /** Entity views: Tim Tim, cars, cops, NPCs, Lumo, bombs, rings (M1b). */
  readonly views: ViewPort;
  /** Draw calls of the last frame (main + shadow passes). */
  readonly drawCalls: number;
  /** Queue the engine's own textures/models on the shared loading bar. Called once, before the world is built. */
  loadAssets(task: AssetTask): void;
  /** Build the static city (procedural builders today, glTF CityLayout in M3) and bind camera collision/lighting. */
  buildWorld(physics: Physics): GameWorld;
  /** Ambient traffic cars (cruising NPC vehicles). */
  createTraffic(world: GameWorld): AmbientTrafficHandle;
  /** Apply a quality profile (pixel ratio, shadows). Returns true when a reload is needed for it to fully apply. */
  applyQuality(q: QualityProfile): boolean;
  /** Drive the render loop; `cb` gets the time in ms. */
  setAnimationLoop(cb: (nowMs: number) => void): void;
  /** Render one frame. */
  frame(dt: number): void;
  resize(width: number, height: number): void;
  dispose(): void;
}

/** The ambient-traffic surface TrafficSystem drives (three: AmbientTraffic; Babylon: TrafficFleet over glTF cars). */
export type AmbientTrafficHandle = import('../../world/TrafficFleet').TrafficHandle;
