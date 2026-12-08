import { describe, expect, it, vi } from 'vitest';
import type { Persistable } from '../../core/Persistable';
import { PlayerState } from '../../core/PlayerState';
import { FakeBus, MemoryStorage } from '../../testing/fakes';
import { SAVE_KEY, SaveServiceImpl } from './SaveService';

class Slice implements Persistable<{ n: number }> {
	saveVersion = 1;
	n = 0;
	constructor(readonly saveKey: string) {}
	serialize() {
		return { n: this.n };
	}
	deserialize(d: unknown) {
		this.n = (d as { n: number }).n;
	}
	reset() {
		this.n = 0;
	}
}

const setup = () => {
	const storage = new MemoryStorage();
	const bus = new FakeBus();
	const svc = new SaveServiceImpl(storage, bus, () => 42);
	return { storage, bus, svc };
};

describe('SaveService', () => {
	it('round-trips slices and emits save:completed', () => {
		const { svc, bus, storage } = setup();
		const a = new Slice('a');
		svc.register(a);
		a.n = 7;
		expect(svc.hasSave()).toBe(false);
		expect(svc.save('manual')).toBe(true);
		expect(bus.of('save:completed')).toEqual([{ reason: 'manual', ok: true }]);
		a.n = 0;
		const svc2 = new SaveServiceImpl(storage, bus, () => 0);
		svc2.register(a);
		expect(svc2.load()).toBe(true);
		expect(a.n).toBe(7);
		expect(svc2.peek()?.playTime).toBe(42);
	});
	it('round-trips real PlayerState and peek reports fish', () => {
		const { svc, bus } = setup();
		const p = new PlayerState(bus);
		svc.register(p);
		p.addFish(33);
		svc.save('auto');
		p.reset();
		svc.load();
		expect(p.fish).toBe(33);
		expect(svc.peek()?.fish).toBe(33);
	});
	it('slice missing from the save is reset on load', () => {
		const { svc, storage, bus } = setup();
		const a = new Slice('a');
		svc.register(a);
		a.n = 5;
		svc.save('auto');
		const b = new Slice('b');
		b.n = 99;
		const svc2 = new SaveServiceImpl(storage, bus, () => 0);
		svc2.register(a);
		svc2.register(b);
		svc2.load();
		expect(a.n).toBe(5);
		expect(b.n).toBe(0);
	});
	it('newer slice version resets; throwing deserialize resets', () => {
		const { svc, storage } = setup();
		const a = new Slice('a');
		a.n = 3;
		svc.register(a);
		svc.save('auto');
		const env = JSON.parse(storage.get(SAVE_KEY)!);
		env.slices.a.v = 5;
		storage.set(SAVE_KEY, JSON.stringify(env));
		a.n = 9;
		svc.load();
		expect(a.n).toBe(0);
		env.slices.a.v = 1;
		env.slices.a.d = null;
		storage.set(SAVE_KEY, JSON.stringify(env));
		const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		a.n = 9;
		expect(svc.load()).toBe(true);
		expect(a.n).toBe(0);
		err.mockRestore();
	});
	it('corrupt save is moved to .bak, treated as no save, notice raised once', () => {
		const { svc, storage } = setup();
		storage.set(SAVE_KEY, '{"format":1,"slices":');
		expect(svc.hasSave()).toBe(false);
		expect(storage.get(SAVE_KEY + '.bak')).toBe('{"format":1,"slices":');
		expect(storage.get(SAVE_KEY)).toBeNull();
		expect(svc.takeCorruptNotice()).toBe(true);
		expect(svc.takeCorruptNotice()).toBe(false);
	});
	it('unknown format is treated as corrupt', () => {
		const { svc, storage } = setup();
		const raw = JSON.stringify({ format: 2, savedAt: 1, slices: {} });
		storage.set(SAVE_KEY, raw);
		const a = new Slice('a');
		a.n = 4;
		svc.register(a);
		expect(svc.load()).toBe(false);
		expect(a.n).toBe(0);
		expect(storage.get(SAVE_KEY + '.bak')).toBe(raw);
	});
	it('storage write failure returns false and emits ok:false', () => {
		const { svc, storage, bus } = setup();
		storage.failWrites = true;
		expect(svc.save('manual')).toBe(false);
		expect(bus.of('save:completed')[0]).toEqual({ reason: 'manual', ok: false });
		expect(svc.lastSavedAt).toBe(0);
	});
	it('serialize throwing does not crash save', () => {
		const { svc } = setup();
		const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const a = new Slice('a');
		a.serialize = () => {
			throw new Error('x');
		};
		svc.register(a);
		expect(svc.save('auto')).toBe(false);
		err.mockRestore();
	});
	it('newGame resets slices and deletes the save', () => {
		const { svc } = setup();
		const a = new Slice('a');
		svc.register(a);
		a.n = 2;
		svc.save('auto');
		svc.newGame();
		expect(a.n).toBe(0);
		expect(svc.hasSave()).toBe(false);
	});
});
