import type { FeatureInstaller } from '../../core/System';
import { LIGHT_SOURCES } from '../../core/tokens';
import { Lumo } from './Lumo';

/** Feature "companion": Lumo, the lantern drone (also the LIGHT_SOURCES provider). */
export const install: FeatureInstaller = (ctx) => {
  const lumo = new Lumo();
  ctx.services.provide(LIGHT_SOURCES, lumo); // Gloomites flee the lantern at night
  return [lumo];
};
