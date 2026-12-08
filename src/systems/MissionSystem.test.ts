import { describe, expect, it } from 'vitest';
import { MissionSystem } from './MissionSystem';

// persistence methods never touch the host
const make = () => new MissionSystem({} as never);

describe('MissionSystem persistence', () => {
	it('round-trips completed + best', () => {
		const m = make();
		m.completed.add('frenzy');
		m.best.frenzy = 33.5;
		const data = JSON.parse(JSON.stringify(m.serialize()));
		const n = make();
		n.deserialize(data);
		expect(n.completed.has('frenzy')).toBe(true);
		expect(n.best.frenzy).toBe(33.5);
	});
	it('ignores junk and reset clears', () => {
		const m = make();
		m.deserialize({ completed: ['nope', 'drift'], best: { drift: -1, frenzy: 'x', getaway: 12 } });
		expect([...m.completed]).toEqual(['drift']);
		expect(m.best).toEqual({ getaway: 12 });
		m.deserialize(5);
		expect(m.completed.size).toBe(0);
	});
});
