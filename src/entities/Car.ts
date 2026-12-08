import { CAR } from '../core/constants';
import { angleDiff, clamp, wrapAngle } from '../core/util';
import type { CollisionSystem, Collider } from '../systems/CollisionSystem';
import type { FxPort } from '../engine/ports/FxPort';
import type { CarView } from '../engine/ports/ViewPort';
import { V2, V3 } from '../core/math';
import { WHEEL_RADIUS } from './carSpec';

export interface CarOptions {
  /** The engine-drawn body (wheels, lamps); Car pushes its arcade pose into it. */
  view: CarView;
  maxSpeed?: number;
  x?: number;
  z?: number;
  heading?: number;
}

/**
 * Arcade car: forward speed + lateral slip with a grip term. Low grip (handbrake / hard
 * cornering) lets the velocity vector lag the heading, which is what produces drifts and smoke.
 * The same body is driven by the player (input) or by the police AI (throttle/steer outputs).
 */
export class Car {
  readonly view: CarView;
  readonly pos = new V3();
  readonly vel = new V2();
  heading = 0;
  slip = 0;
  maxSpeed: number;
  occupied = false;
  readonly radius = CAR.radius;

  private wheelSpin = 0;
  private lastSteer = 0;
  private parkCollider: Collider | null = null;
  private smokeTimer = 0;

  constructor(opts: CarOptions) {
    this.maxSpeed = opts.maxSpeed ?? CAR.maxSpeed;
    this.view = opts.view;
    this.pos.set(opts.x ?? 0, 0, opts.z ?? 0);
    this.heading = opts.heading ?? 0;
    this.syncVisual(0);
  }

  get forward(): V2 {
    return _f.set(Math.sin(this.heading), Math.cos(this.heading));
  }

  /** Signed speed along the heading. */
  get speed(): number {
    return this.vel.x * Math.sin(this.heading) + this.vel.y * Math.cos(this.heading);
  }

  /** Static collider while parked so the cat (and cops) cannot walk through it. */
  setParked(parked: boolean, world: CollisionSystem): void {
    if (parked && !this.parkCollider) {
      const r = 1.25;
      this.parkCollider = world.add(
        { x: this.pos.x - r, y: 0, z: this.pos.z - r },
        { x: this.pos.x + r, y: 1.3, z: this.pos.z + r },
        'vehicle',
        { blocksSight: false, ref: this },
      );
    } else if (!parked && this.parkCollider) {
      world.remove(this.parkCollider);
      this.parkCollider = null;
    }
  }

  /**
   * @param throttle -1..1 (negative = brake, then reverse)
   * @param steer    -1..1 (positive = turn right)
   * @returns impact speed if we hit something this frame, otherwise 0
   */
  update(dt: number, throttle: number, steer: number, handbrake: boolean, world: CollisionSystem, camYaw: number, fx?: FxPort): number {
    const sinH = Math.sin(this.heading);
    const cosH = Math.cos(this.heading);
    let vF = this.vel.x * sinH + this.vel.y * cosH;
    let vL = this.vel.x * cosH - this.vel.y * sinH;

    if (throttle > 0.02) {
      vF += CAR.accel * throttle * (1 - clamp(vF / this.maxSpeed, 0, 1) ** 2) * dt;
    } else if (throttle < -0.02) {
      if (vF > 0.8) vF -= CAR.brake * -throttle * dt;
      else vF -= CAR.accel * 0.55 * -throttle * dt;
    } else {
      vF *= Math.exp(-0.65 * dt);
    }
    if (handbrake) vF *= Math.exp(-0.7 * dt);
    vF = clamp(vF, -CAR.reverseMax, this.maxSpeed);

    const grip = handbrake ? CAR.gripDrift : CAR.gripNormal;
    vL *= Math.exp(-grip * dt);

    this.vel.set(sinH * vF + cosH * vL, cosH * vF - sinH * vL);

    const auth = clamp(Math.abs(vF) / 5, 0, 1) * (1 - 0.35 * clamp(Math.abs(vF) / this.maxSpeed, 0, 1));
    const turn = steer * CAR.turnRate * auth * Math.sign(vF || 1) * (handbrake ? 1.55 : 1);
    this.heading = wrapAngle(this.heading - turn * dt);

    const moved = world.moveCircle(this.pos, this.vel.x * dt, this.vel.y * dt, this.radius, 0);
    let impact = 0;
    if (moved.hit) {
      const nl = Math.hypot(moved.nx, moved.nz) || 1;
      const nx = moved.nx / nl;
      const nz = moved.nz / nl;
      const vn = this.vel.x * nx + this.vel.y * nz;
      if (vn < 0) {
        impact = -vn;
        this.vel.x -= 1.45 * vn * nx;
        this.vel.y -= 1.45 * vn * nz;
        this.vel.multiplyScalar(0.82);
      }
    }

    this.slip = Math.abs(vL);
    if (fx && (this.slip > 3.2 || (handbrake && Math.abs(vF) > 7))) {
      this.smokeTimer -= dt;
      if (this.smokeTimer <= 0) {
        this.smokeTimer = 0.035;
        const f = this.forward;
        for (const side of [-0.7, 0.7]) {
          fx.puff({
            pos: { x: this.pos.x - f.x * 1.3 + cosH * side, y: 0.35, z: this.pos.z - f.y * 1.3 - sinH * side },
            vel: { x: (Math.random() - 0.5) * 0.8, y: 0.8 + Math.random() * 0.6, z: (Math.random() - 0.5) * 0.8 },
            life: 0.9,
            size0: 0.7,
            size1: 2.6,
            color: 0xdedbe8,
            opacity: 0.5,
          });
        }
      }
    }
    this.lastSteer = steer;
    this.syncVisual(dt);
    void camYaw;
    return impact;
  }

  /** Glue the 3D body to the arcade physics: heading, wheel spin from speed, front-wheel steer. */
  syncVisual(dt: number): void {
    this.view.setArcadePose(this.pos.x, this.pos.y, this.pos.z, this.heading);
    this.wheelSpin += (this.speed * dt) / WHEEL_RADIUS;
    this.view.setWheelsArcade(this.wheelSpin, this.lastSteer);
  }

  /** Steering input that turns the heading toward `targetAngle` (AI helper). */
  steerToward(targetAngle: number): number {
    return -clamp(angleDiff(this.heading, targetAngle) * 2.4, -1, 1);
  }

  dispose(): void {
    this.view.dispose();
  }
}

const _f = new V2();
