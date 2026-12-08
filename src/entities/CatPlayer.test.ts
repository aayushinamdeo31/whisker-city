import { V2 } from '../core/math';
import { describe, expect, it } from 'vitest';
import { forwardOf, rightOf } from '../core/util';
import { CollisionSystem } from '../systems/CollisionSystem';
import { fakeFx } from '../testing/fakes';
import { CatPlayer, type CatControls } from './CatPlayer';

const ctl = (x: number, y: number, extra: Partial<CatControls> = {}): CatControls => ({
	move: new V2(x, y), sprint: false, jump: false, jumpHeld: false, swipe: false, toggleBox: false, ...extra,
});

function run(x: number, y: number, camYaw: number, seconds = 1) {
	const cat = new CatPlayer(fakeFx());
	cat.teleport({ x: 0, y: 0, z: 0 });
	const world = new CollisionSystem();
	const c = ctl(x, y);
	for (let i = 0; i < seconds * 60; i++) cat.update(1 / 60, c, camYaw, world, i / 60);
	return cat;
}

describe('CatPlayer movement axes (camera-relative)', () => {
	for (const yaw of [0, 0.7, Math.PI / 2, 2.5, -1.2]) {
		it(`yaw ${yaw.toFixed(2)}: forward goes along camera-forward`, () => {
			const cat = run(0, 1, yaw);
			const f = forwardOf(yaw);
			const r = rightOf(yaw);
			expect(cat.pos.x * f.x + cat.pos.z * f.y).toBeGreaterThan(2);
			expect(Math.abs(cat.pos.x * r.x + cat.pos.z * r.y)).toBeLessThan(0.05);
		});
		it(`yaw ${yaw.toFixed(2)}: right/left strafe along camera-right, not forward`, () => {
			const right = run(1, 0, yaw);
			const left = run(-1, 0, yaw);
			const f = forwardOf(yaw);
			const r = rightOf(yaw);
			expect(right.pos.x * r.x + right.pos.z * r.y).toBeGreaterThan(2);
			expect(Math.abs(right.pos.x * f.x + right.pos.z * f.y)).toBeLessThan(0.05);
			expect(left.pos.x * r.x + left.pos.z * r.y).toBeLessThan(-2);
		});
	}
	it('back moves opposite to forward', () => {
		const cat = run(0, -1, 0);
		expect(cat.pos.z).toBeLessThan(-2);
	});
	it('no input stays put and idles', () => {
		const cat = run(0, 0, 0);
		expect(cat.pos.length()).toBeLessThan(1e-6);
		expect(cat.state).toBe('idle');
	});
	it('jump leaves the ground and lands again (apex about 1.7 m)', () => {
		const cat = new CatPlayer(fakeFx());
		const world = new CollisionSystem();
		cat.update(1 / 60, ctl(0, 0), 0, world, 0); // settle onGround
		expect(cat.onGround).toBe(true);
		let max = 0;
		for (let i = 0; i < 120; i++) {
			cat.update(1 / 60, ctl(0, 0, { jump: i === 0, jumpHeld: true }), 0, world, i / 60);
			max = Math.max(max, cat.pos.y);
		}
		expect(max).toBeGreaterThan(1.4);
		expect(cat.onGround).toBe(true);
	});
});
