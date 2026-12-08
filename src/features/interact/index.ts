import type { FeatureInstaller } from '../../core/System';
import { INTERACT } from '../../core/tokens';
import { InteractionSystem } from './InteractionSystem';

/** Feature "interact": prompts, shops, safehouse, vet, garage (provides INTERACT). */
export const install: FeatureInstaller = (ctx) => {
  const sys = new InteractionSystem();
  ctx.services.provide(INTERACT, sys);
  return [sys];
};
