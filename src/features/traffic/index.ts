import type { FeatureInstaller } from '../../core/System';
import { CARJACK } from '../../core/tokens';
import { TrafficSystem } from './TrafficSystem';

/** Feature "traffic": ambient cars + carjacking (provides CARJACK). */
export const install: FeatureInstaller = (ctx) => {
  const sys = new TrafficSystem();
  ctx.services.provide(CARJACK, sys);
  return [sys];
};
