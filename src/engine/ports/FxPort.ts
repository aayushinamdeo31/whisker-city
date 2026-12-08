import type { Vec3 } from '../../core/math';

/** One billboard puff. */
export interface PuffSpec {
  pos: Vec3;
  vel: Vec3;
  life: number;
  size0: number;
  size1: number;
  color: number;
  opacity: number;
}

/** Transient visual effects. All pooled by the implementation; calls must not allocate per frame. */
export interface FxPort {
  tracer(from: Vec3, to: Vec3, color?: number): void;
  /** `size` = flash sprite size in metres (default 0.55). */
  muzzleFlash(at: Vec3, dirYaw: number, size?: number): void;
  sparks(at: Vec3, count: number, color: number): void;
  explosion(at: Vec3, radius: number): void;
  dust(at: Vec3, count: number): void;
  /** One tyre-mark segment centred at `at`; `length` (m) defaults to a short stamp. */
  skid(at: Vec3, yaw: number, width: number, strength: number, length?: number): void;
  /** Generic burst (pickups, smashes). `gravity` pulls the particles down (m/s^2, default 9). */
  burst(at: Vec3, count: number, color: number, speed?: number, additive?: boolean, gravity?: number): void;
  /** One soft smoke/dust puff with explicit motion (tyre smoke, sprint dust). */
  puff(p: PuffSpec): void;
  update(dt: number): void;
}
