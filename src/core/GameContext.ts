import type { Vec3 } from './math';
import type { CatView } from '../engine/ports/ViewPort';
import type { LoadedAssets } from '../assets/AssetLoader';
import type { CatPlayer } from '../entities/CatPlayer';
import type { PlayerCar } from '../entities/PlayerCar';
import type { PoliceAI } from '../entities/PoliceAI';
import type { AudioManager } from '../systems/AudioManager';
import type { InputManager } from '../systems/InputManager';
import type { MissionSystem } from '../systems/MissionSystem';
import type { Physics } from '../systems/Physics';
import type { WantedSystem } from '../systems/WantedSystem';
import type { HUDManager } from '../ui/HUDManager';
import type { GameWorld } from '../world/GameWorld';
import type { EngineAdapter } from '../engine/ports/EngineAdapter';
import type { DebugApi } from './DebugApi';
import type { EventBus } from './EventBus';
import type { GameEvents, RespawnReason } from './events';
import type { PlayerState } from './PlayerState';
import type { QualityProfile } from './Quality';
import type { ServiceRegistry } from './Services';

/** Everything a feature may touch. Implemented by Game. */
export interface GameContext {
  readonly world: GameWorld;
  readonly physics: Physics;
  /** Engine adapter: camera, fx, lighting, render, characters (ADR-002). */
  readonly engine: EngineAdapter;
  readonly input: InputManager;
  readonly audio: AudioManager;
  readonly hud: HUDManager;
  readonly cat: CatPlayer;
  /** Tim Tim's engine-drawn body (and his weapon); fed by Game from `cat.viewState`. */
  readonly catView: CatView;
  readonly cars: PlayerCar[];
  readonly police: PoliceAI;
  readonly wanted: WantedSystem;
  readonly missions: MissionSystem;
  readonly assets: LoadedAssets;
  readonly bus: EventBus<GameEvents>;
  readonly services: ServiceRegistry;
  readonly player: PlayerState;
  readonly quality: QualityProfile;
  readonly debug: DebugApi;
  /** Seconds of running game time. */
  readonly time: number;
  /** Teleport cat + physics capsule, clear wanted, scatter police, snap camera; emits player:respawned. */
  respawnAt(p: Vec3, reason: RespawnReason): void;
  /** Roll and spawn loot where a crate broke (+5 score). */
  dropLoot(pos: Vec3): void;
  /** Apply the BUSTED penalties and respawn (call after `hud.showDeath('busted')`; shows no UI itself). */
  busted(): void;
  /** Spawn a drivable car (carjack, respray). */
  addPlayerCar(x: number, z: number, heading: number, paint?: number): PlayerCar;
}
