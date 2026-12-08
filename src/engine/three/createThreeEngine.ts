import * as THREE from 'three';
import type { QualityProfile } from '../../core/Quality';
import { ThreeEngine } from './ThreeEngine';

/** Builds the WebGL renderer + scene and the ThreeEngine adapter (called by `createEngine`). */
export function createThreeEngine(canvas: HTMLCanvasElement, quality: QualityProfile): ThreeEngine {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: quality.antialias, powerPreference: 'high-performance' });
  renderer.setPixelRatio(quality.pixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = quality.shadows;
  // PCFSoftShadowMap was removed in three r18x: PCFShadowMap is now the soft, filtered variant
  renderer.shadowMap.type = THREE.PCFShadowMap;
  return new ThreeEngine({ renderer, scene: new THREE.Scene(), quality });
}
