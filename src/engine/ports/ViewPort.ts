import type { Vec3 } from '../../core/math';

/**
 * Entity views (ADR-002 M1b). Gameplay classes (CatPlayer, PlayerCar, PoliceAI, NpcSystem, Lumo, Bombs, missions)
 * keep pure logic and push a small state struct into a view each frame; the engine adapter owns everything visible.
 * Views are created through `EngineAdapter.views`, so a Babylon adapter only has to implement this file.
 */

/** Receives a (physics-interpolated) pose: position + quaternion. Implemented by car views and prop meshes. */
export interface PoseTarget {
  setPose(px: number, py: number, pz: number, qx: number, qy: number, qz: number, qw: number): void;
}

/** Locomotion pose of the player cat. */
export type ActorPose = 'idle' | 'walk' | 'sprint' | 'jump' | 'swipe' | 'box' | 'drive';

/** Per-frame input of a Tim Tim view. */
export interface CatViewState {
  /** Feet position. */
  pos: Vec3;
  state: ActorPose;
  /** Facing yaw in radians (forward = (sin, cos)). */
  facingYaw: number;
  /** Horizontal speed, m/s. */
  speed: number;
  /** Vertical speed, m/s. */
  vy: number;
  /** Claw swipe progress 0..1 (0 when not swiping). */
  swipeT: number;
  boxed: boolean;
  /** True on the frame the cat touched down (squash). */
  landed: boolean;
  /** False while driving or in the invulnerability blink-off frames. */
  visible: boolean;
}

/** The held weapon on Tim Tim's paw. */
export interface WeaponView {
  /** Show the mesh for a weapon id (null/claws = nothing). */
  show(id: string | null, visible: boolean): void;
  /** World-space muzzle position of the current weapon. */
  muzzle(out: Vec3): Vec3;
}

/** Tim Tim on foot. The weapon rides on his paw so it lives with the cat view. */
export interface CatView {
  readonly weapon: WeaponView;
  /** Whether the cat is currently drawn (blink / driving). */
  readonly visible: boolean;
  update(s: CatViewState, dt: number, time: number): void;
  dispose(): void;
}

/** What a car view shows. 'convertible' = the player car, 'cruiser' = police. */
export type CarKind = 'convertible' | 'cruiser';

/** A car body with wheels (and Tim Tim at the wheel for the convertible). Also a physics pose target. */
export interface CarView extends PoseTarget {
  /** Last pose given to the view (interpolated render transform; the camera follows this). */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Heading of the last pose (yaw, 0 = +Z). */
  readonly heading: number;
  /** Arcade pose (police / traffic): ground position + heading. */
  setArcadePose(x: number, y: number, z: number, heading: number): void;
  /** Arcade wheel animation: spin angle and front-wheel steer. */
  setWheelsArcade(spin: number, steer: number): void;
  /** Physics wheel animation: how far wheel i sits below its rest height (m), steer and rotation (rad). */
  setWheel(i: number, drop: number, steer: number, rotation: number): void;
  setVisible(v: boolean): void;
  setDriverVisible(v: boolean): void;
  /** Re-spray the body (garage). */
  setPaint(hex: number): void;
  /** Police light bar: lit/flashing and which side is on. */
  setSiren(flashing: boolean, phase: boolean): void;
  /** Per-frame upkeep (seated driver's idle clip). */
  update(dt: number): void;
  dispose(): void;
}

/** A foot cop's per-frame inputs. */
export interface CopViewState {
  x: number;
  /** Ground height under the unit. */
  groundY: number;
  z: number;
  facingX: number;
  facingZ: number;
  /** Right vector of the camera on XZ (for sprite flipping). */
  camRightX: number;
  camRightZ: number;
  ko: boolean;
  stunned: boolean;
  chasing: boolean;
  searching: boolean;
  moved: boolean;
  walkPhase: number;
  /** Wanted flash (chase with stars). */
  flashing: boolean;
  time: number;
}

/** A foot cop (glTF bulldog when present, billboard sprite otherwise). */
export interface CopView {
  update(s: CopViewState, dt: number): void;
  dispose(): void;
}

/** NPC archetypes that have a pooled pose-able visual (Gloomites use the instanced field). */
export type NpcViewKind = 'citizen' | 'tinker' | 'bilge_rat';

/** A pooled NPC visual. */
export interface NpcView {
  setVisible(v: boolean): void;
  /** Feet position, roll about Z (KO fall) and uniform scale. */
  setPose(x: number, y: number, z: number, roll: number, scale: number): void;
  /** Speed m/s, yaw = facing (forward = (sin, cos)). */
  animate(dt: number, time: number, speed: number, yaw: number): void;
}

/** All Gloomites in one instanced batch: begin, push each swarmling, end. */
export interface SwarmView {
  begin(): void;
  push(x: number, y: number, z: number, yaw: number, scale: number, bob: number): void;
  end(): void;
}

/** NPC visual factory with pooling. */
export interface NpcViews {
  acquire(kind: NpcViewKind, variant: number, hero: boolean): { key: string; view: NpcView };
  release(key: string, view: NpcView): void;
  swarm(capacity: number): SwarmView;
}

/** Per-frame state of Lumo, the lantern drone. */
export interface LumoViewState {
  x: number;
  y: number;
  z: number;
  rotY: number;
  rotZ: number;
  rotorY: number;
  /** Paper/cap opacity 0..1. */
  fade: number;
  /** Lantern warm-up 0..1. */
  glow: number;
  lightIntensity: number;
  arrow: { visible: boolean; x: number; y: number; z: number; lookX: number; lookZ: number; scale: number };
}

/** Lumo's mesh + lantern light + objective arrow. */
export interface LumoView {
  update(s: LumoViewState): void;
  dispose(): void;
}

/** A thrown catnip bomb ball. */
export interface BombView {
  setVisible(v: boolean): void;
  setPosition(x: number, y: number, z: number): void;
  setBlink(on: boolean): void;
}

/** Mission / checkpoint ring on the ground. */
export interface RingView {
  setVisible(v: boolean): void;
  setGroundY(y: number): void;
  update(t: number): void;
  dispose(): void;
}

/** Everything gameplay may ask the engine to draw besides RenderPort models and CharacterPort actors. */
export interface ViewPort {
  /** Tim Tim on foot (procedural CatModel, or the drop-in tim_tim.glb when present). */
  cat(): CatView;
  car(kind: CarKind, paint?: number): CarView;
  cop(): CopView;
  readonly npcs: NpcViews;
  lumo(withLight: boolean): LumoView;
  bomb(): BombView;
  ring(x: number, z: number, radius: number, color: number, label?: string): RingView;
}
