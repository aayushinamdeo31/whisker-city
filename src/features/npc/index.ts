import type { FeatureInstaller } from '../../core/System';
import { NPCS } from '../../core/tokens';
import { NpcSystem } from './NpcSystem';

/** Feature "npc": citizens, Tinkers, Bilge Rats, Gloomites (provides NPCS). See docs/LLD.md §6. */
export const install: FeatureInstaller = (ctx) => {
  const sys = new NpcSystem();
  ctx.services.provide(NPCS, sys);
  return [sys];
};
