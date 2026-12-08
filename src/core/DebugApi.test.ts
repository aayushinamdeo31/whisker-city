import { describe, expect, it } from 'vitest';
import { DebugApi } from './DebugApi';

describe('DebugApi', () => {
	it('registers, calls with args, lists sorted', () => {
		const d = new DebugApi();
		d.register('zeta', () => 1);
		d.register('add', ((a: number, b: number) => a + b) as (...a: never[]) => unknown);
		expect(d.call('add', 2, 3)).toBe(5);
		expect(d.list()).toEqual(['add', 'zeta']);
	});
	it('throws for unknown fn', () => {
		expect(() => new DebugApi().call('nope')).toThrow(/not registered/);
	});
});
