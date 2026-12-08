import type { QualityProfile } from '../core/Quality';
import type { EngineAdapter } from './ports/EngineAdapter';
import { createBabylonEngine } from './babylon/createBabylonEngine';

/**
 * Engine factory (ADR-002): the single place main.ts touches an engine implementation. Babylon is the only engine
 * (M4 cut-over); a legacy `?engine=` value is ignored with a console warning unless it is `babylon`.
 */
export function createEngine(legacyParam: string | null, canvas: HTMLCanvasElement, quality: QualityProfile): EngineAdapter {
  if (legacyParam && legacyParam !== 'babylon') console.warn(`[Whisker City] ?engine=${legacyParam} is no longer supported; Babylon is the only engine.`);
  return createBabylonEngine(canvas, quality);
}
