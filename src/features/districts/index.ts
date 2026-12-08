import type { FeatureInstaller } from '../../core/System';
import { DistrictSystem } from './DistrictSystem';

/** Feature "districts": banner + `district:entered`. */
export const install: FeatureInstaller = () => [new DistrictSystem()];
