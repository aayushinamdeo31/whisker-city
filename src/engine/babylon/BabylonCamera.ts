import { Viewport } from '@babylonjs/core/Maths/math.viewport';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import type { Scene } from '@babylonjs/core/scene';
import type { Vec2, Vec3 } from '../../core/math';
import { clamp, damp, wrapAngle } from '../../core/util';
import { PITCH_MAX, applyLook, clampPitch, followYawStep, orbitOffset, pullInDistance, rayBoxEntry, smoothDistance } from '../../systems/cameraMath';
import type { CollisionSystem } from '../../systems/CollisionSystem';
import type { CameraFrame, CameraPort } from '../ports/CameraPort';

// Same tuning as the three CameraRig (systems/cameraMath.ts holds the shared pure maths).
const FOOT_DIST = 4.28;
const FOOT_PITCH = 0.21;
const DRIVE_DIST = 8.6;
const DRIVE_PITCH = 0.26;
const AUTO_FOLLOW_DELAY = 1.2;
const MIN_DIST = 0.5;
const CAM_RADIUS = 0.3;

const _zero: Vec2 = { x: 0, y: 0 };
const _o: [number, number, number] = [0, 0, 0];
const _d: [number, number, number] = [0, 0, 0];
const _min: [number, number, number] = [0, 0, 0];
const _max: [number, number, number] = [0, 0, 0];
const _vp = new Matrix();
const _out = new Vector3();
const _fwd = new Vector3();

/**
 * Babylon third-person orbit camera. A line-for-line port of CameraRig: same constants, same pure cameraMath
 * functions, same AABB pull-in against the engine-neutral CollisionSystem, so the feel matches the three build.
 */
export class BabylonCamera implements CameraPort {
  readonly camera: FreeCamera;
  yaw = Math.PI;
  pitch = FOOT_PITCH;
  private width = 1;
  private height = 1;
  private dist = FOOT_DIST;
  private fov = 55;
  private shake = 0;
  private pull = FOOT_DIST;
  private idleTime = 0;
  private driving = false;
  private recenterPitch = false;
  private initialised = false;
  private readonly pivot = new Vector3();
  private readonly goal = new Vector3();
  private readonly pos = new Vector3();
  private readonly viewport = new Viewport(0, 0, 1, 1);
  private collision: CollisionSystem | null = null;

  constructor(scene: Scene) {
    this.camera = new FreeCamera('main', new Vector3(0, 5, -10), scene);
    this.camera.minZ = 0.3;
    this.camera.maxZ = 700;
    this.camera.fov = (55 * Math.PI) / 180;
    this.camera.inputs.clear();
    scene.activeCamera = this.camera;
  }

  /** Scenery to pull in against; until bound the camera never collides. */
  bindCollision(c: CollisionSystem): void {
    this.collision = c;
  }

  /** Camera world position (live reference). */
  get position(): Vec3 {
    return this.camera.position;
  }

  setYaw(yaw: number): void {
    this.yaw = yaw;
  }

  project(p: Vec3, out: Vec2): Vec2 | null {
    const cam = this.camera;
    cam.getViewMatrix().multiplyToRef(cam.getProjectionMatrix(), _vp);
    _fwd.set(p.x - cam.position.x, p.y - cam.position.y, p.z - cam.position.z);
    const f = cam.getDirection(Vector3.Forward());
    if (Vector3.Dot(_fwd, f) <= 0) return null;
    this.viewport.width = this.width;
    this.viewport.height = this.height;
    Vector3.ProjectToRef(_out.set(p.x, p.y, p.z), Matrix.IdentityReadOnly, _vp, this.viewport, _out);
    out.x = _out.x;
    out.y = _out.y;
    return out;
  }

  addShake(amount: number): void {
    this.shake = Math.min(1, this.shake + amount);
  }

  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
  }

  idle(dt: number, target: Vec3): void {
    this.yaw = wrapAngle(this.yaw + dt * 0.12);
    const keep = this.pitch;
    this.pitch = 0.5;
    this.place(dt, target, _zero, 18, 55, false);
    this.pitch = keep;
  }

  update(dt: number, opts: CameraFrame): void {
    const target = opts.target;
    const vel = opts.targetVel;
    if (opts.driving !== this.driving) {
      this.driving = opts.driving;
      this.recenterPitch = true;
    }
    const look = opts.look;
    const hasLook = look.x !== 0 || look.y !== 0;
    if (hasLook) {
      const r = applyLook(this.yaw, this.pitch, look.x, look.y);
      this.yaw = r.yaw;
      this.pitch = r.pitch;
      this.recenterPitch = false;
    }
    if (opts.turn !== 0) this.yaw = wrapAngle(this.yaw + opts.turn * 1.9 * dt);
    this.idleTime = hasLook || opts.turn !== 0 ? 0 : this.idleTime + dt;

    const pitchGoal = opts.driving ? DRIVE_PITCH : FOOT_PITCH;
    if (this.recenterPitch) {
      this.pitch += (pitchGoal - this.pitch) * damp(3, dt);
      if (Math.abs(pitchGoal - this.pitch) < 0.01) this.recenterPitch = false;
    }

    if (this.idleTime > AUTO_FOLLOW_DELAY) {
      if (opts.driving) {
        if (opts.carSpeed > 3) this.yaw = followYawStep(this.yaw, opts.carHeading, 2.2, dt, 1.8);
      } else {
        const speed = Math.hypot(vel.x, vel.y);
        const md = opts.moveDir;
        if (speed > 1 && (!md || md.y > -0.3)) {
          const sideways = md ? Math.abs(md.x) > Math.abs(md.y) : false;
          this.yaw = followYawStep(this.yaw, Math.atan2(vel.x, vel.y), sideways ? 1.6 : 2.4, dt, sideways ? 1.3 : 1.8);
        }
      }
    }

    const tDist = opts.driving ? DRIVE_DIST + Math.min(2.5, Math.abs(opts.carSpeed) * 0.1) : opts.sprinting ? FOOT_DIST + 0.7 : FOOT_DIST;
    const tFov = opts.driving ? 50 + Math.min(14, Math.abs(opts.carSpeed) * 0.55) : opts.sprinting ? 60 : 55;
    this.place(dt, target, vel, tDist, tFov, true);
  }

  private place(dt: number, target: Vec3, vel: Vec2, tDist: number, tFov: number, collide: boolean): void {
    this.dist += (tDist - this.dist) * damp(3, dt);
    this.fov += (tFov - this.fov) * damp(2.2, dt);
    this.camera.fov = (this.fov * Math.PI) / 180;

    const ax = vel.x * 0.12;
    const az = vel.y * 0.12;
    const al = Math.hypot(ax, az);
    const cap = al > 1.2 ? 1.2 / al : 1;
    this.goal.set(target.x + ax * cap, target.y + 0.9, target.z + az * cap);
    const snap = !this.initialised;
    if (snap) this.pivot.copyFrom(this.goal);
    else Vector3.LerpToRef(this.pivot, this.goal, damp(9, dt), this.pivot);

    this.pitch = clampPitch(this.pitch);
    const squeeze = collide ? clamp(1 - this.pull / this.dist, 0, 0.6) : 0;
    const pitch = Math.min(PITCH_MAX, this.pitch + squeeze * 0.6);
    const off = orbitOffset(this.yaw, pitch, this.dist);

    if (collide) {
      const hit = this.castToCamera(off, this.dist);
      const goalDist = pullInDistance(this.dist, hit, 0.05, MIN_DIST);
      this.pull = snap ? goalDist : smoothDistance(this.pull, goalDist, dt);
    } else {
      this.pull = this.dist;
    }
    const k = this.pull / this.dist;
    this.pos.set(this.pivot.x + off.x * k, this.pivot.y + off.y * k, this.pivot.z + off.z * k);
    if (this.pos.y < 0.35) this.pos.y = 0.35;
    this.initialised = true;

    this.shake = Math.max(0, this.shake - dt * 2.4);
    const s = this.shake * this.shake * 0.45;
    this.camera.position.copyFrom(this.pos);
    this.camera.position.x += (Math.random() - 0.5) * s;
    this.camera.position.y += (Math.random() - 0.5) * s;
    this.camera.setTarget(this.pivot);
  }

  /** Distance along the pivot -> camera ray at which solid scenery is first met (boxes grown by the camera radius), or null. */
  private castToCamera(off: { x: number; y: number; z: number }, len: number): number | null {
    const p = this.pivot;
    const dx = off.x / len;
    const dy = off.y / len;
    const dz = off.z / len;
    const ex = p.x + off.x;
    const ez = p.z + off.z;
    if (!this.collision) return null;
    const near = this.collision.query(Math.min(p.x, ex) - 1, Math.min(p.z, ez) - 1, Math.max(p.x, ex) + 1, Math.max(p.z, ez) + 1);
    let best: number | null = null;
    _o[0] = p.x; _o[1] = p.y; _o[2] = p.z;
    _d[0] = dx; _d[1] = dy; _d[2] = dz;
    for (const c of near) {
      if (!c.active) continue;
      const k = c.kind;
      if (k !== 'building' && k !== 'storefront' && k !== 'wall' && k !== 'kiosk' && k !== 'furniture') continue;
      const b = c.box;
      _min[0] = b.min.x - CAM_RADIUS; _min[1] = b.min.y - CAM_RADIUS; _min[2] = b.min.z - CAM_RADIUS;
      _max[0] = b.max.x + CAM_RADIUS; _max[1] = b.max.y + CAM_RADIUS; _max[2] = b.max.z + CAM_RADIUS;
      let t = rayBoxEntry(_o, _d, _min, _max, len);
      if (t === 0) {
        _min[0] = b.min.x; _min[1] = b.min.y; _min[2] = b.min.z;
        _max[0] = b.max.x; _max[1] = b.max.y; _max[2] = b.max.z;
        t = rayBoxEntry(_o, _d, _min, _max, len);
      }
      if (t !== null && (best === null || t < best)) best = t;
    }
    return best;
  }
}
