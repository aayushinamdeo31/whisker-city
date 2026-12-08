import type { FeatureInstaller } from '../../core/System';
import { WeaponSystem } from './WeaponSystem';

/** Feature "combat": weapons, hit registry, police combat, armor, KO/BUSTED routing (docs/LLD.md §4). */
export const install: FeatureInstaller = (ctx) => [new WeaponSystem(ctx)];
