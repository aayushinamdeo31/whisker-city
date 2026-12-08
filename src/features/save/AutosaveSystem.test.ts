// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { makeTestContext, FakeBus, MemoryStorage } from '../../testing/fakes';
import { AutosaveSystem } from './AutosaveSystem';
import { SaveServiceImpl } from './SaveService';

const setup = (over: { stars?: number; mission?: string | null; onGround?: boolean } = {}) => {
	const bus = new FakeBus();
	const svc = new SaveServiceImpl(new MemoryStorage(), bus, () => 0);
	const spy = vi.spyOn(svc, 'save');
	const sys = new AutosaveSystem(svc);
	const wanted = { stars: over.stars ?? 0 };
	const missions = { active: over.mission ?? null };
	const cat = { pos: new THREE.Vector3(3, 0, 4), onGround: over.onGround ?? true, car: null };
	const ctx = makeTestContext({ bus, wanted, missions, cat } as never);
	sys.init(ctx);
	sys.onStart(ctx);
	return { sys, ctx, spy, wanted, missions, bus };
};

describe('AutosaveSystem policy', () => {
	it('saves every 30 s when safe', () => {
		const { sys, ctx, spy } = setup();
		sys.update(29, ctx);
		expect(spy).not.toHaveBeenCalled();
		sys.update(1.5, ctx);
		expect(spy).toHaveBeenCalledWith('auto');
	});
	it('no autosave while wanted', () => {
		const { sys, ctx, spy } = setup({ stars: 2 });
		sys.update(31, ctx);
		expect(spy).not.toHaveBeenCalled();
	});
	it('no autosave while a mission is active', () => {
		const { sys, ctx, spy } = setup({ mission: 'frenzy' });
		sys.update(31, ctx);
		expect(spy).not.toHaveBeenCalled();
	});
	it('mission:completed and save:request save; hidden skipped while wanted', () => {
		const { ctx, spy, bus, wanted } = setup();
		bus.emit('mission:completed', { id: 'frenzy' });
		expect(spy).toHaveBeenLastCalledWith('mission');
		bus.emit('save:request', { reason: 'manual' });
		expect(spy).toHaveBeenLastCalledWith('manual');
		spy.mockClear();
		wanted.stars = 1;
		window.dispatchEvent(new Event('pagehide'));
		expect(spy).not.toHaveBeenCalled();
		wanted.stars = 0;
		window.dispatchEvent(new Event('pagehide'));
		expect(spy).toHaveBeenCalledWith('hidden');
		void ctx;
	});
	it('samples last safe position every 2 s only when safe', () => {
		const a = setup();
		a.sys.update(2.1, a.ctx);
		expect(a.ctx.player.lastSafePos.x).toBe(3);
		const b = setup({ stars: 1 });
		b.sys.update(2.1, b.ctx);
		expect(b.ctx.player.lastSafePos.x).toBe(0);
	});
});
