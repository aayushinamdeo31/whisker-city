import { SAVE } from '../../core/tokens';
import type { FeatureInstaller } from '../../core/System';
import { AutosaveSystem } from './AutosaveSystem';
import { SaveServiceImpl } from './SaveService';
import { createStorage } from './StorageAdapter';

export { SaveServiceImpl, SAVE_KEY, type SaveEnvelope } from './SaveService';
export { createStorage, type StorageAdapter } from './StorageAdapter';
export { SettingsSlice, SETTINGS_KEY, resolveQuality, type SettingsData, type QualityChoice } from './Settings';
export { AutosaveSystem } from './AutosaveSystem';

/** Feature "save": storage, SaveService (token SAVE), autosave policy. See docs/LLD.md §1.9. */
export const install: FeatureInstaller = (ctx) => {
  const svc = new SaveServiceImpl(createStorage(), ctx.bus, () => ctx.time);
  ctx.services.provide(SAVE, svc);
  svc.register(ctx.player);
  svc.register(ctx.missions);
  return [new AutosaveSystem(svc)];
};
