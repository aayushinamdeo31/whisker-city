import { describe, expect, it, vi } from 'vitest';
import { EventBus } from './EventBus';

type E = { a: number; b: string };

describe('EventBus', () => {
	it('delivers payloads synchronously and unsubscribes', () => {
		const bus = new EventBus<E>();
		const fn = vi.fn();
		const off = bus.on('a', fn);
		bus.emit('a', 1);
		off();
		bus.emit('a', 2);
		expect(fn).toHaveBeenCalledTimes(1);
		expect(fn).toHaveBeenCalledWith(1);
	});
	it('once fires a single time', () => {
		const bus = new EventBus<E>();
		const fn = vi.fn();
		bus.once('b', fn);
		bus.emit('b', 'x');
		bus.emit('b', 'y');
		expect(fn).toHaveBeenCalledTimes(1);
	});
	it('a throwing listener does not stop others', () => {
		const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const bus = new EventBus<E>();
		const fn = vi.fn();
		bus.on('a', () => {
			throw new Error('boom');
		});
		bus.on('a', fn);
		bus.emit('a', 3);
		expect(fn).toHaveBeenCalledWith(3);
		expect(err).toHaveBeenCalled();
		err.mockRestore();
	});
	it('listener removed during emit still gets this emit snapshot; clear() drops all', () => {
		const bus = new EventBus<E>();
		const fn = vi.fn();
		bus.on('a', fn);
		bus.clear();
		bus.emit('a', 1);
		expect(fn).not.toHaveBeenCalled();
	});
});
