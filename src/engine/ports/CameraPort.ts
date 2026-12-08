import type { Vec2, Vec3 } from '../../core/math';

/** Follow-camera inputs per frame (pure data; the camera math lives in systems/cameraMath.ts). */
export interface CameraFrame {
  target: Vec3;
  targetVel: Vec2;
  sprinting: boolean;
  driving: boolean;
  carHeading: number;
  carSpeed: number;
  /** Q/R orbit request, -1..1. */
  turn: number;
  /** Look delta this frame, already scaled by sensitivity/invert. */
  look: Vec2;
  lookActive: boolean;
  moveDir: Vec2 | null;
}

/** Engine camera. Implementations own the projection; gameplay reads yaw for camera-relative movement. */
export interface CameraPort {
  readonly yaw: number;
  readonly pitch: number;
  readonly position: Vec3;
  setYaw(yaw: number): void;
  update(dt: number, f: CameraFrame): void;
  /** Idle orbit on the menu. */
  idle(dt: number, target: Vec3): void;
  addShake(amount: number): void;
  /** World → screen pixels; null when behind the camera. */
  project(p: Vec3, out: Vec2): Vec2 | null;
  resize(width: number, height: number): void;
}
