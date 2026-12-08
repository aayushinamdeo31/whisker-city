import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryStorage } from '../../testing/fakes';
import { SETTINGS_KEY, SettingsSlice, resolveQuality } from './Settings';

describe('SettingsSlice', () => {
	it('defaults, write/load round-trip', () => {
		const st = new MemoryStorage();
		const s = new SettingsSlice(st);
		expect(s.serialize()).toEqual({ muted: false, quality: 'auto', camSens: 1 });
		s.muted = true;
		s.quality = 'low';
		s.camSens = 2;
		s.write();
		const t = new SettingsSlice(st);
		t.load();
		expect(t.serialize()).toEqual({ muted: true, quality: 'low', camSens: 2 });
	});
	it('validates and clamps', () => {
		const s = new SettingsSlice(new MemoryStorage());
		s.deserialize({ muted: 'yes', quality: 'ultra', camSens: 99 });
		expect(s.muted).toBe(false);
		expect(s.quality).toBe('auto');
		expect(s.camSens).toBe(3);
		s.deserialize({ camSens: NaN });
		expect(s.camSens).toBe(3);
		s.deserialize({ camSens: 0 });
		expect(s.camSens).toBe(0.25);
	});
	it('corrupt storage keeps defaults; reset restores them', () => {
		const st = new MemoryStorage();
		st.set(SETTINGS_KEY, '{nope');
		const s = new SettingsSlice(st);
		s.load();
		expect(s.quality).toBe('auto');
		s.muted = true;
		s.reset();
		expect(s.muted).toBe(false);
	});
});

describe('resolveQuality', () => {
	afterEach(() => vi.unstubAllGlobals());
	const stub = (search: string) =>
		vi.stubGlobal('window', { location: { search }, matchMedia: () => ({ matches: false }), devicePixelRatio: 2 });
	it('URL param wins over the persisted choice', () => {
		vi.stubGlobal('navigator', { hardwareConcurrency: 8 });
		stub('?quality=medium');
		const s = new SettingsSlice(new MemoryStorage());
		s.quality = 'low';
		expect(resolveQuality(s).tier).toBe('medium');
	});
	it('persisted choice then desktop auto = high', () => {
		vi.stubGlobal('navigator', { hardwareConcurrency: 8 });
		stub('');
		const s = new SettingsSlice(new MemoryStorage());
		s.quality = 'low';
		expect(resolveQuality(s).tier).toBe('low');
		s.quality = 'auto';
		expect(resolveQuality(s).tier).toBe('high');
	});
});
