import type { QualityProfile } from '../core/Quality';
import type { EngineAdapter, EngineId } from './ports/EngineAdapter';
import { createBabylonEngine } from './babylon/createBabylonEngine';
import { createThreeEngine } from './three/createThreeEngine';

/**
 * Engine factory (ADR-002): the single place main.ts touches an engine implementation. `?engine=babylon` selects the
 * Babylon adapter (M3a); anything else (including a missing param) stays on three until the M4 cut-over.
 */
export function createEngine(id: EngineId | string | null, canvas: HTMLCanvasElement, quality: QualityProfile): EngineAdapter {
  if (id === 'babylon') return createBabylonEngine(canvas, quality);
  if (id && id !== 'three') console.warn(`[Whisker City] unknown ?engine=${id}; using three.`);
  return createThreeEngine(canvas, quality);
}
