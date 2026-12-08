import { describe, expect, it, vi } from 'vitest';
import type { GameContext } from '../../core/GameContext';
import { runDeath } from './DeathFlow';

function fakeCtx(fish: number) {
  const shown: string[] = [];
  const toasts: string[] = [];
  const busted = vi.fn();
  const ctx = {
    player: { fish, stats: { kos: 0 }, addFish: vi.fn() },
    cat: { invulnerable: 0 },
    hud: {
      showDeath: (kind: string) => {
        shown.push(kind);
        return Promise.resolve();
      },
      toast: (t: string) => toasts.push(t),
    },
    busted,
    bus: { emit: vi.fn() },
    missions: { fail: vi.fn() },
    world: { landmarks: [], playerSpawn: { x: 0, y: 0, z: 0, clone: () => ({ x: 0, y: 0, z: 0 }) } },
    respawnAt: vi.fn(),
  };
  return { ctx: ctx as unknown as GameContext, shown, toasts, busted };
}

describe('runDeath busted', () => {
  it('shows the busted screen exactly once, then busts once, with no extra toast', async () => {
    const { ctx, shown, toasts, busted } = fakeCtx(100);
    const done = vi.fn();
    runDeath(ctx, 'busted', done);
    await Promise.resolve();
    await Promise.resolve();
    expect(shown).toEqual(['busted']);
    expect(busted).toHaveBeenCalledTimes(1);
    expect(done).toHaveBeenCalledTimes(1);
    expect(toasts).toEqual([]);
  });
});
