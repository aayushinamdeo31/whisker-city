import { CAT } from '../../core/constants';
import { V3 } from '../../core/math';
import type { GameContext } from '../../core/GameContext';
import { bustedPenalty, koPenalty, type DeathOutcome } from './DeathRouter';

/** Nearest unblocked spot to `p` (spiral search) so a respawn never lands inside a collider. */
function freeSpot(ctx: GameContext, p: V3): V3 {
  const c = ctx.world.collision;
  if (!c.pointBlocked(p.x, p.z, CAT.radius)) return p.clone();
  for (let r = 1; r <= 8; r += 1) {
    for (let a = 0; a < 12; a++) {
      const x = p.x + Math.cos((a / 12) * Math.PI * 2) * r;
      const z = p.z + Math.sin((a / 12) * Math.PI * 2) * r;
      if (!c.pointBlocked(x, z, CAT.radius)) return new V3(x, p.y, z);
    }
  }
  return p.clone();
}

/**
 * Engine side of the death router (SPEC F4): KNOCKED OUT -> fade, respawn at Nine Lives Vet, -10 % fish;
 * BUSTED -> fade, then Game's bust flow (-15 % fish, ammo stripped, respawn at spawn).
 * `done` runs once the respawn happened.
 */
export function runDeath(ctx: GameContext, outcome: DeathOutcome, done: () => void): void {
  const { player, hud, cat } = ctx;
  cat.invulnerable = 60; // no further hits (and no passive healing) while the fade plays
  if (outcome === 'busted') {
    const lost = bustedPenalty(player.fish);
    void hud.showDeath('busted', lost > 0 ? `-${lost} fish` : 'Caught by the Bulldogs').then(() => {
      ctx.busted();
      done();
    });
    return;
  }
  const lost = koPenalty(player.fish);
  const vet = ctx.world.landmarks.find((l) => l.id === 'vet')?.pos ?? ctx.world.playerSpawn;
  ctx.bus.emit('player:knockedOut', {});
  player.stats.kos++;
  ctx.missions.fail('Knocked out!');
  if (lost > 0) player.addFish(-lost);
  void hud.showDeath('ko', lost > 0 ? `-${lost} fish` : 'Nine Lives Vet patches you up').then(() => {
    ctx.respawnAt(freeSpot(ctx, vet), 'ko');
    done();
  });
}
