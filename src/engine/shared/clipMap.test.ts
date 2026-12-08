import { describe, expect, it } from 'vitest';
import { resolveClip } from './clipMap';

describe('resolveClip', () => {
  const clips = ['Armature|Idle', 'Armature|Walk', 'Armature|Death'];
  it('maps generic states to clip names', () => {
    expect(resolveClip(clips, 'idle')).toBe('Armature|Idle');
    expect(resolveClip(clips, 'run')).toBe('Armature|Walk');
    expect(resolveClip(clips, 'death')).toBe('Armature|Death');
  });
  it('returns null when nothing fits', () => {
    expect(resolveClip(clips, 'shoot')).toBeNull();
    expect(resolveClip(undefined, 'idle')).toBeNull();
  });
});
