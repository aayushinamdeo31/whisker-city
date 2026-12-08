import type { FeatureInstaller } from '../core/System';
import { install as save } from './save';
import { install as combat } from './combat';
import { install as npc } from './npc';
import { install as time } from './time';
import { install as districts } from './districts';
import { install as interact } from './interact';
import { install as traffic } from './traffic';
import { install as companion } from './companion';

/**
 * Every feature module, in install order. Services a feature provides are available to features
 * installed after it during install, and to everyone from init() on.
 * Adding a feature = one folder + one line here.
 */
export const FEATURES: readonly { id: string; install: FeatureInstaller }[] = [
  { id: 'save', install: save },
  { id: 'combat', install: combat },
  { id: 'time', install: time },
  { id: 'interact', install: interact },
  { id: 'npc', install: npc },
  { id: 'districts', install: districts },
  { id: 'traffic', install: traffic },
  { id: 'companion', install: companion },
];
