import type { FeatureInstaller } from '../../core/System';
import { CLOCK } from '../../core/tokens';
import { TimeOfDaySystem } from './TimeOfDaySystem';

/** Feature "time": day/night cycle, HUD clock, provides CLOCK. */
export const install: FeatureInstaller = (ctx) => {
  const sys = new TimeOfDaySystem();
  ctx.services.provide(CLOCK, sys);
  return [sys];
};
