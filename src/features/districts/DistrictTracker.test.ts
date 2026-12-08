import { describe, expect, it } from 'vitest';
import { DistrictTracker } from './DistrictTracker';

describe('DistrictTracker', () => {
  it('reports the first sample and then only changes, sampling every 0.5 s', () => {
    const t = new DistrictTracker<string>(0.5);
    let where = 'downtown';
    const at = (): string => where;
    expect(t.update(0.2, at)).toBeNull(); // not time yet
    expect(t.update(0.4, at)).toBe('downtown'); // first sample counts as an entry
    expect(t.update(0.5, at)).toBeNull(); // unchanged
    where = 'warrens';
    expect(t.update(0.3, at)).toBeNull(); // changed but sampling not due
    expect(t.update(0.3, at)).toBe('warrens');
    expect(t.update(0.6, at)).toBeNull();
  });

  it('does not re-announce when returning is the same district; announces coming back', () => {
    const t = new DistrictTracker<string>(0.5);
    let where = 'a';
    t.update(1, () => where);
    where = 'b';
    expect(t.update(1, () => where)).toBe('b');
    where = 'a';
    expect(t.update(1, () => where)).toBe('a');
  });

  it('reset makes the next sample an entry again and samples immediately', () => {
    const t = new DistrictTracker<string>(0.5);
    t.update(1, () => 'a');
    t.reset();
    expect(t.update(0.01, () => 'a')).toBe('a');
  });
});
