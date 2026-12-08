import { CAT, GRAVITY } from '../core/constants';
import { V2, V3, type Vec3 } from '../core/math';
import { clamp, damp, forwardOf, rightOf } from '../core/util';
import type { Collider, CollisionSystem } from '../systems/CollisionSystem';
import type { FxPort } from '../engine/ports/FxPort';
import type { ActorPose, CatViewState } from '../engine/ports/ViewPort';
import type { PlayerCar as Car } from './PlayerCar';

/** Locomotion state of Tim Tim (also what his view animates from). */
export type CatState = ActorPose;

export interface CatControls {
	move: V2;
	sprint: boolean;
	jump: boolean;
	/** Jump button held this frame: releasing early cuts the jump short. */
	jumpHeld: boolean;
	swipe: boolean;
	toggleBox: boolean;
}

export interface CatEvents {
	swiped: boolean;
	jumped: boolean;
	landed: boolean;
	boxToggled: boolean;
	exhausted: boolean;
}

const pushable = (c: Collider): boolean => c.kind === 'crate' || c.kind === 'prop';

function sampleGround(collision: CollisionSystem, x: number, z: number, feetY: number): number {
	let best = 0;
	for (const off of [0, 0.25, -0.25]) {
		const rx = x + off;
		const rz = z + off;
		for (const c of collision.query(rx - 0.3, rz - 0.3, rx + 0.3, rz + 0.3)) {
			const b = c.box;
			if (rx < b.min.x || rx > b.max.x || rz < b.min.z || rz > b.max.z) continue;
			const top = b.max.y;
			if (top <= feetY + 0.18 && top > best) best = top;
		}
	}
	return best;
}

/**
 * Tim Tim's gameplay logic (movement, stamina, jump, swipe, stealth box). Pure: all visuals live in a CatView
 * (engine/ports/ViewPort) which the Game feeds with `viewState()` after every update; dust goes through FxPort.
 */
export class CatPlayer {
	readonly pos = new V3();
	readonly velXZ = new V2();
	readonly facing = new V2(0, 1);
	readonly events: CatEvents = { swiped: false, jumped: false, landed: false, boxToggled: false, exhausted: false };

	state: CatState = 'idle';
	health: number = CAT.healthMax;
	stamina: number = CAT.staminaMax;
	boost = 0;
	boxed = false;
	car: Car | null = null;
	onGround = false;
	invulnerable = 0;
	/** Height above the surface below (for blob shadow). */
	heightAboveGround = 0;

	private vy = 0;
	private swipeTimer = 0;
	private swipeCooldown = 0;
	private exhausted = false;
	private staminaDelay = 0;
	private dustTimer = 0;
	private coyoteTimer = 0;
	private jumpBufferTimer = 0;
	private jumpCut = true;

	/** Whether the view should draw the cat (false while driving and on invulnerability blink-off frames). */
	viewVisible = true;
	private lastSpeed = 0;

	constructor(private readonly fx: FxPort) {}

	teleport(p: Vec3): void {
		this.pos.set(p.x, p.y, p.z);
		this.vy = 0;
		this.velXZ.set(0, 0);
		this.coyoteTimer = 0;
		this.jumpBufferTimer = 0;
	}

	get speedXZ(): number { return this.velXZ.length(); }
	get driving(): boolean { return this.car !== null; }

	enterCar(car: Car): void {
		this.car = car;
		this.state = 'drive';
		this.boxed = false;
		this.viewVisible = false;
		car.occupied = true;
	}

	exitCar(world: CollisionSystem, camYaw: number): Car | null {
		const car = this.car;
		if (!car) return null;
		const r = rightOf(camYaw);
		const candidates = [
			{ x: car.pos.x + r.x * 2.6, z: car.pos.z + r.y * 2.6 },
			{ x: car.pos.x - r.x * 2.6, z: car.pos.z - r.y * 2.6 },
			{ x: car.pos.x + Math.sin(car.heading) * 3, z: car.pos.z + Math.cos(car.heading) * 3 },
			{ x: car.pos.x - Math.sin(car.heading) * 3, z: car.pos.z - Math.cos(car.heading) * 3 },
		];
		const spot = candidates.find((c) => !world.pointBlocked(c.x, c.z, CAT.radius)) ?? candidates[0];
		this.pos.set(spot?.x ?? car.pos.x, 0, spot?.z ?? car.pos.z);
		car.occupied = false;
		this.car = null;
		this.state = 'idle';
		this.viewVisible = true;
		this.velXZ.set(0, 0);
		this.vy = 0;
		this.invulnerable = 0.5;
		return car;
	}

	hurt(amount: number): boolean {
		if (this.invulnerable > 0) return false;
		this.health = Math.max(0, this.health - amount);
		this.invulnerable = 0.7;
		return true;
	}

	heal(amount: number): void {
		this.health = Math.min(CAT.healthMax, this.health + amount);
	}

	addYarnBoost(): void {
		this.stamina = CAT.staminaMax;
		this.boost = 8;
		this.exhausted = false;
	}

	respawn(p: Vec3): void {
		this.health = CAT.healthMax;
		this.stamina = CAT.staminaMax;
		this.boxed = false;
		this.invulnerable = 2.5;
		this.teleport(p);
		this.state = 'idle';
	}

	/**
	 * Start a claw swipe now if allowed (not boxed/driving, off cooldown). Sets `events.swiped` for the rest of
	 * this frame. Called by combat (WeaponSystem, after `update`) or via `CatControls.swipe`. Returns whether it started.
	 */
	trySwipe(): boolean {
		if (this.boxed || this.car || this.swipeCooldown > 0) return false;
		this.swipeTimer = CAT.swipeTime;
		this.swipeCooldown = CAT.swipeCooldown;
		this.events.swiped = true;
		return true;
	}

	update(dt: number, ctl: CatControls, camYaw: number, world: CollisionSystem, time: number): void {
		const ev = this.events;
		ev.swiped = ev.jumped = ev.landed = ev.boxToggled = ev.exhausted = false;
		this.invulnerable = Math.max(0, this.invulnerable - dt);
		this.swipeCooldown = Math.max(0, this.swipeCooldown - dt);
		this.boost = Math.max(0, this.boost - dt);

		if (this.car) {
			this.pos.set(this.car.pos.x, 0, this.car.pos.z);
			this.regenStamina(dt, true);
			return;
		}

		// ---- stealth box toggle
		if (ctl.toggleBox && this.onGround && this.swipeTimer <= 0) {
			this.boxed = !this.boxed;
			ev.boxToggled = true;
			this.velXZ.set(0, 0);
			this.fx.burst({ x: this.pos.x, y: 0.4, z: this.pos.z }, 8, 0xc9a27a, 2.4, false, 8);
		}

		// ---- claw swipe
		if (ctl.swipe) this.trySwipe();
		this.swipeTimer = Math.max(0, this.swipeTimer - dt);

		// ---- horizontal movement (camera-relative)
		const f = forwardOf(camYaw, _f);
		const r = rightOf(camYaw, _r);
		const wish = _w.set(f.x * ctl.move.y + r.x * ctl.move.x, f.y * ctl.move.y + r.y * ctl.move.x);
		const rawMag = wish.length();
		const moving = rawMag > 0.05;
		if (moving) wish.normalize();
		if (rawMag < 0.12) wish.set(0, 0);

		const wantsSprint = ctl.sprint && moving && !this.boxed;
		const canSprint = wantsSprint && (this.boost > 0 || (!this.exhausted && this.stamina > 0));
		let targetSpeed = this.boxed ? CAT.walk * CAT.boxFactor : canSprint ? CAT.sprint : CAT.walk;
		if (this.swipeTimer > 0) targetSpeed *= 0.55;
		targetSpeed *= clamp(rawMag, 0, 1);

		const accelRate = moving ? 16 : 10;
		const k = damp(accelRate, dt);
		this.velXZ.x += (wish.x * targetSpeed - this.velXZ.x) * k;
		this.velXZ.y += (wish.y * targetSpeed - this.velXZ.y) * k;
		if (moving && !this.boxed) this.facing.lerp(wish, damp(20, dt)).normalize();

		// ---- stamina
		if (canSprint && this.onGround) {
			if (this.boost <= 0) this.stamina = Math.max(0, this.stamina - CAT.staminaDrain * dt);
			this.staminaDelay = 0.6;
			if (this.stamina <= 0) { this.exhausted = true; ev.exhausted = true; }
		} else {
			this.regenStamina(dt, false);
		}
		if (this.exhausted && this.stamina > 22) this.exhausted = false;

		// ---- jump with coyote time + jump buffering
		if (ctl.jump) this.jumpBufferTimer = 0.12;
		this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - dt);

		if (this.onGround) {
			this.coyoteTimer = 0.10;
		} else {
			this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
		}

		const canJumpNow = !this.boxed && this.jumpBufferTimer > 0 && this.coyoteTimer > 0;
		if (canJumpNow) {
			this.vy = CAT.jumpV;
			this.jumpBufferTimer = 0;
			this.coyoteTimer = 0;
			this.onGround = false;
			this.jumpCut = false;
			ev.jumped = true;
		}

		// Variable-height jump: letting go while still rising cuts the jump once (frame-rate independent)
		if (!this.jumpCut && !ctl.jumpHeld && this.vy > 0) {
			this.vy *= 0.55;
			this.jumpCut = true;
		}
		if (this.vy <= 0) this.jumpCut = true;

		// ---- move + physics
		world.moveCircle(this.pos, this.velXZ.x * dt, this.velXZ.y * dt, CAT.radius, this.pos.y, pushable);

		// Slight air drag for control
		if (!this.onGround) {
			this.velXZ.x *= 0.997;
			this.velXZ.y *= 0.997;
		}

		this.vy -= GRAVITY * dt;
		this.pos.y += this.vy * dt;

		// Ground check with multi-sample
		const gH = sampleGround(world, this.pos.x, this.pos.z, this.pos.y);
		if (this.pos.y <= gH + 0.001) {
			if (!this.onGround && this.vy < -3) {
				ev.landed = true;
				const intensity = clamp(Math.abs(this.vy) / CAT.jumpV, 0.3, 1);
				if (intensity > 0.3) {
					this.fx.burst(
						{ x: this.pos.x, y: gH + 0.05, z: this.pos.z },
						Math.floor(4 + intensity * 6), 0xd4c5b0, 1.5 * intensity, false, 3,
					);
				}
			}
			this.pos.y = gH;
			this.vy = this.vy < -1.5 ? this.vy * -0.15 : 0;
			this.onGround = true;
		} else if (this.pos.y > gH + 0.04) {
			this.onGround = false;
		}

		this.heightAboveGround = Math.max(0, this.pos.y - gH);

		// ---- state machine
		const speedNow = this.velXZ.length();
		if (this.boxed) this.state = 'box';
		else if (!this.onGround) this.state = 'jump';
		else if (this.swipeTimer > 0) this.state = 'swipe';
		else if (canSprint && speedNow > CAT.walk * 0.9) this.state = 'sprint';
		else if (speedNow > 0.4) this.state = 'walk';
		else this.state = 'idle';

		// ---- sprint dust
		if (this.state === 'sprint') {
			this.dustTimer -= dt;
			if (this.dustTimer <= 0) {
				this.dustTimer = 0.07;
				this.fx.puff({
					pos: { x: this.pos.x - this.facing.x * 0.5, y: this.pos.y + 0.12, z: this.pos.z - this.facing.y * 0.5 },
					vel: { x: -this.facing.x * 0.8, y: 0.6, z: -this.facing.y * 0.8 },
					life: 0.55, size0: 0.35, size1: 1.1, color: 0xe9d6b8, opacity: 0.45,
				});
			}
		}

		// ---- fall dust trail
		if (!this.onGround && Math.abs(this.vy) > 3) {
			this.dustTimer -= dt;
			if (this.dustTimer <= 0) {
				this.dustTimer = 0.1;
				this.fx.puff({
					pos: { x: this.pos.x, y: this.pos.y - 0.05, z: this.pos.z },
					vel: { x: (Math.random() - 0.5) * 0.4, y: 0.15, z: (Math.random() - 0.5) * 0.4 },
					life: 0.3, size0: 0.18, size1: 0.45, color: 0xe9d6b8, opacity: 0.2,
				});
			}
		}

		this.lastSpeed = speedNow;
		this.viewVisible = this.invulnerable <= 0 || Math.floor(time * 16) % 2 === 0;
		void camYaw;
	}

	private regenStamina(dt: number, free: boolean): void {
		this.staminaDelay = Math.max(0, this.staminaDelay - dt);
		if (free || this.staminaDelay <= 0) {
			this.stamina = Math.min(CAT.staminaMax, this.stamina + CAT.staminaRegen * dt * (this.boxed ? 1.5 : 1));
		}
	}

	/** Fill the per-frame input of the cat's view (call after `update`). */
	viewState(out: CatViewState): CatViewState {
		out.pos = this.pos;
		out.state = this.state;
		out.facingYaw = Math.atan2(this.facing.x, this.facing.y);
		out.speed = this.lastSpeed;
		out.vy = this.vy;
		out.swipeT = this.swipeTimer > 0 ? 1 - this.swipeTimer / CAT.swipeTime : 0;
		out.boxed = this.boxed;
		out.landed = this.events.landed;
		out.visible = this.viewVisible;
		return out;
	}

	get swipeOrigin(): V3 {
		return _o.set(this.pos.x + this.facing.x * 0.7, this.pos.y, this.pos.z + this.facing.y * 0.7);
	}
}

const _f = new V2();
const _r = new V2();
const _w = new V2();
const _o = new V3();
