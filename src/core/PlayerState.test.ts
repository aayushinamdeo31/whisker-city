import { describe, expect, it } from 'vitest';
import { PlayerState } from './PlayerState';
import { FakeBus } from '../testing/fakes';

const make = () => {
	const bus = new FakeBus();
	return { bus, p: new PlayerState(bus) };
};

describe('PlayerState', () => {
	it('addFish clamps at 0, floors, counts collected and emits', () => {
		const { p, bus } = make();
		p.addFish(5);
		p.addFish(-100);
		expect(p.fish).toBe(0);
		expect(p.stats.fishCollected).toBe(5);
		expect(bus.of('currency:changed').map((e) => e.fish)).toEqual([5, 0]);
	});
	it('spend only when affordable', () => {
		const { p } = make();
		p.addFish(10);
		expect(p.spend(11)).toBe(false);
		expect(p.fish).toBe(10);
		expect(p.spend(4)).toBe(true);
		expect(p.fish).toBe(6);
	});
	it('addScore emits', () => {
		const { p, bus } = make();
		p.addScore(50);
		expect(p.score).toBe(50);
		expect(bus.of('score:changed')[0]).toEqual({ score: 50, delta: 50 });
	});
	it('serialize/deserialize round-trips', () => {
		const { p } = make();
		p.addFish(12);
		p.addScore(7);
		p.armor = 40;
		p.lastSafePos.set(1, 0, 2);
		p.bind({ health: () => 55, yaw: () => 1.5 });
		const data = JSON.parse(JSON.stringify(p.serialize()));
		const q = make().p;
		q.deserialize(data);
		expect(q.fish).toBe(12);
		expect(q.score).toBe(7);
		expect(q.armor).toBe(40);
		expect(q.stats.fishCollected).toBe(12);
		expect(q.loaded).toEqual({ pos: [1, 0, 2], yaw: 1.5, health: 55 });
	});
	it('deserialize sanitises garbage', () => {
		const { p } = make();
		p.deserialize({ fish: -5, score: 'x', armor: 999, pos: [NaN, 0, 1], health: 0, stats: { kos: Infinity } });
		expect(p.fish).toBe(0);
		expect(p.score).toBe(0);
		expect(p.armor).toBe(100);
		expect(p.stats.kos).toBe(0);
		expect(Number.isNaN(p.loaded!.pos[0])).toBe(true);
		expect(p.loaded!.health).toBe(1);
	});
	it('non-object data resets; reset restores spawn', () => {
		const { p } = make();
		p.spawn.set(9, 0, 9);
		p.addFish(3);
		p.deserialize(null);
		expect(p.fish).toBe(0);
		expect(p.lastSafePos.x).toBe(9);
		expect(p.loaded).toBeNull();
	});
});
