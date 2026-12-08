import { describe, expect, it } from 'vitest';
import { ServiceRegistry, token } from './Services';

describe('ServiceRegistry', () => {
	const T = token<{ n: number }>('t');
	it('provides and gets', () => {
		const r = new ServiceRegistry();
		r.provide(T, { n: 1 });
		expect(r.get(T).n).toBe(1);
		expect(r.tryGet(T)?.n).toBe(1);
	});
	it('throws on duplicate provide and missing get; tryGet is undefined', () => {
		const r = new ServiceRegistry();
		expect(r.tryGet(T)).toBeUndefined();
		expect(() => r.get(T)).toThrow(/not provided/);
		r.provide(T, { n: 1 });
		expect(() => r.provide(T, { n: 2 })).toThrow(/already provided/);
	});
});
