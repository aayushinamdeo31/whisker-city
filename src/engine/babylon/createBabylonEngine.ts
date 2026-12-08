import type { QualityProfile } from '../../core/Quality';
import { BabylonEngine } from './BabylonEngine';

/** Builds the Babylon app + adapter (called by `createEngine('babylon', ...)`). */
export function createBabylonEngine(canvas: HTMLCanvasElement, quality: QualityProfile): BabylonEngine {
  return new BabylonEngine(canvas, quality);
}
