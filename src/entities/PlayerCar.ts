import { CAR } from '../core/constants';
import { clamp } from '../core/util';
import type { Collider, CollisionSystem } from '../systems/CollisionSystem';
import { RAPIER, STEP, type Body, type Physics } from '../systems/Physics';
import type { CarView } from '../engine/ports/ViewPort';
import { V2, V3 } from '../core/math';
import { GROUND_Y, WHEEL_POS, WHEEL_RADIUS } from './carSpec';

type VehicleController = ReturnType<Physics['world']['createVehicleController']>;

export interface DriveInput {
  throttle: number; // -1..1 (negative = brake, then reverse)
  steer: number; // -1..1 (positive = right)
  handbrake: boolean;
}

const MASS = 320;
const ENGINE = 1250; // N per wheel at full throttle (all-wheel drive)
const BRAKE = 15;
const MAX_STEER = 0.55;
const SUSP_REST = 0.35;

/**
 * Red convertible driven by Rapier's ray-cast vehicle: real suspension, wheel grip, weight transfer and
 * collisions with everything else in the physics world. Exposes the same surface the rest of the game
 * used for the old arcade car (pos, vel, heading, speed, occupied, setParked) so missions/police/cat work as before.
 */
export class PlayerCar {
  readonly body: Body;
  /** Engine-drawn body; its interpolated render transform is what the camera follows (`view.x/z/heading`). */
  readonly view: CarView;
  /** Physics position (y = 0 plane), updated every fixed step. */
  readonly pos = new V3();
  readonly vel = new V2();
  heading = 0;
  occupied = false;
  maxSpeed: number = CAR.maxSpeed;
  readonly radius = CAR.radius;
  /** Largest sideways wheel slip this step (drives skid marks / smoke). */
  slip = 0;
  /** Per-wheel contact point + slip for effects. */
  readonly contacts: { x: number; y: number; z: number; slip: number; inContact: boolean }[] = WHEEL_POS.map(() => ({ x: 0, y: 0, z: 0, slip: 0, inContact: false }));

  private readonly vc: VehicleController;
  private steerAngle = 0;
  private parkCollider: Collider | null = null;
  private lastSpeed = 0;
  private upsideDown = 0;

  constructor(
    private readonly physics: Physics,
    view: CarView,
    x: number,
    z: number,
    heading: number,
  ) {
    this.view = view;
    view.setDriverVisible(false);
    const q = yawQuat(heading);
    this.body = physics.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(x, -GROUND_Y, z)
        .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
        .setLinearDamping(0.05)
        .setAngularDamping(0.8)
        .setCcdEnabled(true),
    );
    // low centre of mass keeps it planted through hard corners
    physics.world.createCollider(
      RAPIER.ColliderDesc.cuboid(0.9, 0.32, 1.85)
        .setMassProperties(MASS, { x: 0, y: -0.38, z: 0 }, { x: 380, y: 420, z: 110 }, { x: 0, y: 0, z: 0, w: 1 })
        .setFriction(0.3)
        .setRestitution(0.15)
        .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
        .setContactForceEventThreshold(9000),
      this.body,
    );
    this.vc = physics.world.createVehicleController(this.body);
    this.vc.setIndexForwardAxis = 2;
    WHEEL_POS.forEach((p, i) => {
      this.vc.addWheel({ x: p[0], y: p[1], z: p[2] }, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, SUSP_REST, WHEEL_RADIUS);
      this.vc.setWheelSuspensionStiffness(i, 34);
      this.vc.setWheelSuspensionCompression(i, 2.6);
      this.vc.setWheelSuspensionRelaxation(i, 3.0);
      this.vc.setWheelMaxSuspensionTravel(i, 0.45);
      this.vc.setWheelMaxSuspensionForce(i, 40000);
      this.vc.setWheelFrictionSlip(i, 3.4);
      this.vc.setWheelSideFrictionStiffness(i, 1.15);
    });
    physics.sync(this.body, this.view);
    this.heading = heading;
    this.readState();
  }

  get speed(): number {
    return this.vc.currentVehicleSpeed();
  }

  /** Heading of the interpolated render transform (smooth camera). */
  get visualHeading(): number {
    return this.view.heading;
  }

  setDriver(visible: boolean): void {
    this.view.setDriverVisible(visible);
  }

  /** While parked the car keeps an AABB in the gameplay collision grid so the cat and cops bump into it. */
  setParked(parked: boolean, world: CollisionSystem): void {
    if (parked && !this.parkCollider) {
      const r = 1.3;
      this.parkCollider = world.add({ x: this.pos.x - r, y: 0, z: this.pos.z - r }, { x: this.pos.x + r, y: 1.4, z: this.pos.z + r }, 'vehicle', { blocksSight: false, ref: this });
    } else if (!parked && this.parkCollider) {
      world.remove(this.parkCollider);
      this.parkCollider = null;
    }
  }

  teleport(x: number, z: number, heading: number): void {
    const q = yawQuat(heading);
    this.body.setTranslation({ x, y: -GROUND_Y + 0.1, z }, true);
    this.body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.physics.snap(this.body);
    this.readState();
  }

  /** Instant velocity change (used when a cruiser rams us). */
  applyImpulse(dvx: number, dvz: number): void {
    this.body.applyImpulse({ x: dvx * MASS, y: 0, z: dvz * MASS }, true);
  }

  /** Called once per fixed physics step, before world.step(). `input` null = parked (handbrake on). */
  fixedUpdate(input: DriveInput | null): void {
    const vc = this.vc;
    const speed = vc.currentVehicleSpeed();
    const throttle = input?.throttle ?? 0;
    const steer = input?.steer ?? 0;

    // speed-sensitive steering: full lock when slow, gentler at speed
    const limit = MAX_STEER * (1 - 0.55 * clamp(Math.abs(speed) / this.maxSpeed, 0, 1));
    const target = -steer * limit; // positive wheel steering turns left; our input is positive = right
    this.steerAngle += clamp(target - this.steerAngle, -STEP * 4, STEP * 4);

    let engine = 0;
    let brake = 0;
    if (!input) {
      brake = 2.5;
    } else if (throttle > 0.02) {
      if (speed < -1) brake = BRAKE * throttle;
      else if (speed < this.maxSpeed) engine = ENGINE * throttle * (1 - 0.45 * (speed / this.maxSpeed) ** 2);
    } else if (throttle < -0.02) {
      if (speed > 1) brake = BRAKE * -throttle;
      else if (speed > -CAR.reverseMax) engine = ENGINE * 0.6 * throttle;
    } else {
      brake = 0.35; // rolling resistance
    }

    const hand = !!input?.handbrake;
    for (let i = 0; i < 4; i++) {
      const front = i < 2;
      vc.setWheelSteering(i, front ? this.steerAngle : 0);
      vc.setWheelEngineForce(i, engine);
      vc.setWheelBrake(i, hand && !front ? 6 : brake);
      // handbrake unloads the rear grip -> controllable drift
      vc.setWheelFrictionSlip(i, hand && !front ? 1.25 : 3.4);
      vc.setWheelSideFrictionStiffness(i, hand && !front ? 0.55 : 1.15);
    }

    // a little downforce with speed keeps the car glued at the top end
    const v = this.body.linvel();
    const sp2 = v.x * v.x + v.z * v.z;
    this.body.applyImpulse({ x: 0, y: -0.9 * sp2 * STEP, z: 0 }, true);

    vc.updateVehicle(STEP);
  }

  /** Called after world.step(). Returns impact strength (sudden loss of speed) for camera shake/sounds. */
  afterStep(): number {
    this.readState();
    const vc = this.vc;
    let maxSlip = 0;
    const p = new RAPIER.Vector3(0, 0, 0);
    for (let i = 0; i < 4; i++) {
      const c = this.contacts[i] as (typeof this.contacts)[number];
      c.inContact = vc.wheelIsInContact(i);
      const cp = vc.wheelContactPoint(i, p);
      if (cp) {
        c.x = cp.x;
        c.y = cp.y;
        c.z = cp.z;
      }
      c.slip = Math.abs(vc.wheelSideImpulse(i) ?? 0) / 120 + (vc.wheelBrake(i) ?? 0) * Math.min(1, Math.abs(this.speed) / 8) * 0.12;
      if (c.inContact) maxSlip = Math.max(maxSlip, c.slip);
    }
    this.slip = maxSlip;

    // auto-right if we end up on the roof or side
    const r = this.body.rotation();
    const upY = 1 - 2 * (r.x * r.x + r.z * r.z);
    this.upsideDown = upY < 0.35 ? this.upsideDown + STEP : 0;
    if (this.upsideDown > 1.4) {
      this.upsideDown = 0;
      this.teleport(this.pos.x, this.pos.z, this.heading);
    }

    const s = Math.hypot(this.vel.x, this.vel.y);
    const drop = this.lastSpeed - s; // m/s lost in one step; > 2.5 (~150 m/s^2) is a crash, not braking
    const impact = drop > 2.5 ? drop : 0;
    this.lastSpeed = s;
    return impact;
  }

  /** Flip the car upright (R key). */
  reset(): void {
    this.teleport(this.pos.x, this.pos.z, this.heading);
  }

  /** Per render frame: wheel visuals from the controller state, parked collider follows the body. */
  syncVisual(world: CollisionSystem): void {
    const vc = this.vc;
    this.view.update(1 / 60);
    for (let i = 0; i < WHEEL_POS.length; i++) {
      const susp = vc.wheelSuspensionLength(i) ?? SUSP_REST;
      this.view.setWheel(i, SUSP_REST - susp, vc.wheelSteering(i) ?? 0, vc.wheelRotation(i) ?? 0);
    }
    if (this.parkCollider && this.parkCollider.box.min.distanceToSquared(_v.set(this.pos.x - 1.3, 0, this.pos.z - 1.3)) > 0.01) {
      world.moveBox(this.parkCollider, { x: this.pos.x - 1.3, y: 0, z: this.pos.z - 1.3 }, { x: this.pos.x + 1.3, y: 1.4, z: this.pos.z + 1.3 });
    }
  }

  private readState(): void {
    const t = this.body.translation();
    const v = this.body.linvel();
    const r = this.body.rotation();
    this.pos.set(t.x, 0, t.z);
    this.vel.set(v.x, v.z);
    this.heading = Math.atan2(2 * (r.x * r.z + r.w * r.y), 1 - 2 * (r.x * r.x + r.y * r.y));
  }
}

const _v = new V3();

/** Quaternion of a rotation about +Y. */
function yawQuat(yaw: number): { x: number; y: number; z: number; w: number } {
  return { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
}
