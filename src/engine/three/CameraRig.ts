import * as THREE from 'three';
import type { Vec2, Vec3 } from '../../core/math';
import { clamp, damp, wrapAngle } from '../../core/util';
import { PITCH_MAX, applyLook, clampPitch, followYawStep, orbitOffset, pullInDistance, rayBoxEntry, smoothDistance } from '../../systems/cameraMath';
import type { CollisionSystem } from '../../systems/CollisionSystem';
import type { CameraFrame, CameraPort } from '../ports/CameraPort';

const FOOT_DIST = 4.28; // orbit radius: ~4.2 m behind, ~1.7 m above the cat at the default pitch
const FOOT_PITCH = 0.21; // ~12 degrees down
const DRIVE_DIST = 8.6; // ~8 m behind, ~3 m up
const DRIVE_PITCH = 0.26;
const AUTO_FOLLOW_DELAY = 1.2; // s without look input
const MIN_DIST = 0.5; // spec says 1.2, but a cat hugging a wall needs the camera closer than that to stay outside the wall
const CAM_RADIUS = 0.3;

/**
 * Third-person orbit camera: sits behind and above the cat, mouse/touch look, auto-follow behind the
 * movement direction, and AABB-based collision pull-in against buildings / walls / kiosks / furniture.
 */
export class CameraRig implements CameraPort {
	readonly camera: THREE.PerspectiveCamera;
	yaw = Math.PI;
	private width = 1;
	private height = 1;
	private readonly projV = new THREE.Vector3();
	/** Radians, + = looking down. */
	pitch = FOOT_PITCH;

	private dist = FOOT_DIST;
	private fov = 55;
	private shake = 0;
	private pull = FOOT_DIST; // collision-limited orbit radius
	private idleTime = 0;
	private driving = false;
	private recenterPitch = false;
	private initialised = false;
	private readonly pivot = new THREE.Vector3();
	private readonly goal = new THREE.Vector3();
	private readonly pos = new THREE.Vector3();

	private collision: CollisionSystem | null = null;

	constructor(aspect: number) {
		this.camera = new THREE.PerspectiveCamera(55, aspect, 0.3, 700);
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

	/** World -> screen pixels (viewport size from the last resize); null when behind the camera. */
	project(p: Vec3, out: Vec2): Vec2 | null {
		const v = this.projV.set(p.x, p.y, p.z).project(this.camera);
		if (v.z > 1 || v.z < -1) return null;
		out.x = (v.x * 0.5 + 0.5) * this.width;
		out.y = (-v.y * 0.5 + 0.5) * this.height;
		return out;
	}

	addShake(amount: number): void {
		this.shake = Math.min(1, this.shake + amount);
	}

	resize(width: number, height: number): void {
		this.width = width;
		this.height = height;
		this.camera.aspect = width / height;
		this.camera.updateProjectionMatrix();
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

		// default pitch for the mode, eased in after entering/leaving a car until the player looks
		const pitchGoal = opts.driving ? DRIVE_PITCH : FOOT_PITCH;
		if (this.recenterPitch) {
			this.pitch += (pitchGoal - this.pitch) * damp(3, dt);
			if (Math.abs(pitchGoal - this.pitch) < 0.01) this.recenterPitch = false;
		}

		// auto-follow (shortest arc, frame-rate independent, speed capped so it never snaps)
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
		if (Math.abs(this.camera.fov - this.fov) > 0.01) {
			this.camera.fov = this.fov;
			this.camera.updateProjectionMatrix();
		}

		// pivot = point above the cat plus a small look-ahead (<= 1.2 m)
		const ax = vel.x * 0.12;
		const az = vel.y * 0.12;
		const al = Math.hypot(ax, az);
		const cap = al > 1.2 ? 1.2 / al : 1;
		this.goal.set(target.x + ax * cap, target.y + 0.9, target.z + az * cap);
		const snap = !this.initialised;
		if (snap) this.pivot.copy(this.goal);
		else this.pivot.lerp(this.goal, damp(9, dt));

		this.pitch = clampPitch(this.pitch);
		// raise the camera a little when squeezed against geometry so it looks down over the obstacle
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

		this.camera.position.copy(this.pos);
		this.shake = Math.max(0, this.shake - dt * 2.4);
		const s = this.shake * this.shake * 0.45;
		this.camera.position.x += (Math.random() - 0.5) * s;
		this.camera.position.y += (Math.random() - 0.5) * s;
		this.camera.lookAt(this.pivot);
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
		const o = _o;
		const d = _d;
		o[0] = p.x; o[1] = p.y; o[2] = p.z;
		d[0] = dx; d[1] = dy; d[2] = dz;
		for (const c of near) {
			if (!c.active) continue;
			const k = c.kind;
			if (k !== 'building' && k !== 'storefront' && k !== 'wall' && k !== 'kiosk' && k !== 'furniture') continue;
			const b = c.box;
			_min[0] = b.min.x - CAM_RADIUS; _min[1] = b.min.y - CAM_RADIUS; _min[2] = b.min.z - CAM_RADIUS;
			_max[0] = b.max.x + CAM_RADIUS; _max[1] = b.max.y + CAM_RADIUS; _max[2] = b.max.z + CAM_RADIUS;
			let t = rayBoxEntry(o, d, _min, _max, len);
			if (t === 0) {
				// pivot is within the camera-radius margin (hugging a wall): only count a real hit on the bare box
				_min[0] = b.min.x; _min[1] = b.min.y; _min[2] = b.min.z;
				_max[0] = b.max.x; _max[1] = b.max.y; _max[2] = b.max.z;
				t = rayBoxEntry(o, d, _min, _max, len);
			}
			if (t !== null && (best === null || t < best)) best = t;
		}
		return best;
	}
}

const _zero: Vec2 = { x: 0, y: 0 };
const _o: [number, number, number] = [0, 0, 0];
const _d: [number, number, number] = [0, 0, 0];
const _min: [number, number, number] = [0, 0, 0];
const _max: [number, number, number] = [0, 0, 0];
