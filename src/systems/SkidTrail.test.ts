import { describe, expect, it } from 'vitest';
import type { FxPort } from '../engine/ports/FxPort';
import { SkidTrail } from './SkidTrail';

describe('SkidTrail', () => {
  it('stamps one segment per 0.35 m of sliding and breaks when not sliding', () => {
    const calls: number[] = [];
    const fx = { skid: (_a: unknown, _y: number, _w: number, _s: number, len?: number) => calls.push(len ?? 0) } as unknown as FxPort;
    const t = new SkidTrail(fx);
    t.add(0, 0, 0, true);
    t.add(0, 0, 0.2, true);
    expect(calls).toHaveLength(0);
    t.add(0, 0, 0.5, true);
    expect(calls).toEqual([0.55]);
    t.add(0, 0, 1, false);
    t.add(0, 0, 2, true);
    expect(calls).toHaveLength(1);
  });
});
