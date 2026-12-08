// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { InputManager } from './InputManager';

let input: InputManager;
const key = (type: 'keydown' | 'keyup', code: string) => window.dispatchEvent(new KeyboardEvent(type, { code, cancelable: true }));
const down = (c: string) => key('keydown', c);
const up = (c: string) => key('keyup', c);

beforeEach(() => {
	Object.defineProperty(window, 'matchMedia', {
		configurable: true,
		value: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
	});
	input = new InputManager(document.createElement('canvas'));
});

describe('InputManager keyboard mapping', () => {
	it.each([
		['KeyW', 0, 1], ['ArrowUp', 0, 1], ['KeyS', 0, -1], ['ArrowDown', 0, -1],
		['KeyD', 1, 0], ['ArrowRight', 1, 0], ['KeyA', -1, 0], ['ArrowLeft', -1, 0],
	])('%s -> move (%i, %i)', (code, x, y) => {
		down(code);
		input.poll();
		expect([input.move.x, input.move.y]).toEqual([x, y]);
		up(code);
		input.poll();
		expect(input.move.length()).toBe(0);
	});
	it('diagonal is normalised', () => {
		down('KeyW');
		down('KeyD');
		input.poll();
		expect(input.move.length()).toBeCloseTo(1);
		up('KeyW');
		up('KeyD');
	});
	it('opposite keys cancel', () => {
		down('KeyA');
		down('ArrowRight');
		input.poll();
		expect(input.move.x).toBe(0);
		up('KeyA');
		up('ArrowRight');
	});
	it('shift sprints', () => {
		down('ShiftLeft');
		input.poll();
		expect(input.sprint).toBe(true);
		up('ShiftLeft');
		input.poll();
		expect(input.sprint).toBe(false);
	});
	it.each([
		['KeyE', 'interact'], ['KeyJ', 'fire'], ['Space', 'jump'], ['KeyC', 'box'], ['KeyF', 'car'], ['KeyH', 'horn'],
		['KeyG', 'throw'], ['Tab', 'weaponNext'], ['Digit3', 'weapon3'], ['KeyP', 'pause'], ['Escape', 'pause'],
	] as const)('%s fires edge "%s" exactly once', (code, action) => {
		down(code);
		up(code);
		expect(input.consume(action)).toBe(true);
		expect(input.consume(action)).toBe(false);
	});
	it('J held sets fireHeld; Space sets jumpHeld', () => {
		down('KeyJ');
		down('Space');
		input.poll();
		expect(input.fireHeld).toBe(true);
		expect(input.jumpHeld).toBe(true);
		up('KeyJ');
		up('Space');
		input.poll();
		expect(input.fireHeld).toBe(false);
		expect(input.jumpHeld).toBe(false);
	});
	it('Q/R set cameraTurn', () => {
		down('KeyR');
		input.poll();
		expect(input.cameraTurn).toBe(1);
		up('KeyR');
		down('KeyQ');
		input.poll();
		expect(input.cameraTurn).toBe(-1);
		up('KeyQ');
	});
	it('clearEdges drops pending edges', () => {
		down('KeyE');
		input.clearEdges();
		expect(input.consume('interact')).toBe(false);
	});
});
