import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import { Color4 } from '@babylonjs/core/Maths/math.color';
import { MeshoptCompression } from '@babylonjs/core/Meshes/Compression/meshoptCompression';
import type { QualityProfile } from '../../core/Quality';
import './imports';

/** Boot options for the Babylon app. */
export interface BabylonAppOptions {
  canvas: HTMLCanvasElement;
  quality: QualityProfile;
}

/**
 * Babylon engine + scene owner (ADR-002 M3a). WebGL2 only for now: `createEngine` is synchronous and WebGPU needs an
 * async init, so it is a later opt-in (reported as a deviation). The scene is RIGHT-HANDED so gameplay maths
 * (yaw 0 = +Z, camera yaw, glTF winding) stays identical to the three adapter.
 */
export class BabylonApp {
  readonly engine: Engine;
  readonly scene: Scene;
  private calls = 0;

  constructor(opts: BabylonAppOptions) {
    // the decoder ships in public/assets/vendor (scripts/env/vendor-meshopt.mjs): never hit the Babylon CDN
    const base = (import.meta.env?.BASE_URL as string | undefined) ?? '/';
    MeshoptCompression.Configuration = { decoder: { url: `${base}assets/vendor/meshopt_decoder.js` } };

    this.engine = new Engine(opts.canvas, false, { powerPreference: 'high-performance', stencil: false, antialias: false, preserveDrawingBuffer: false }, false);
    this.engine.setHardwareScalingLevel(1 / opts.quality.pixelRatio);
    this.scene = new Scene(this.engine);
    this.scene.useRightHandedSystem = true;
    this.scene.clearColor = new Color4(0.55, 0.7, 0.9, 1);
    this.scene.skipPointerMovePicking = true;
    this.scene.autoClear = true;
    this.scene.performancePriority = 0; // Intermediate; explicit freezes are done per static chunk
  }

  /** Draw calls of the last rendered frame, shadow passes and post-process quads included. */
  get drawCalls(): number {
    return this.calls;
  }

  /** Render one frame and capture its draw-call count (works outside runRenderLoop, e.g. `step=fixed`). */
  render(): void {
    const counter = this.engine._drawCalls;
    counter.fetchNewFrame();
    this.scene.render();
    this.calls = counter.current;
  }

  /** Re-read the canvas size (pixel ratio is applied by hardware scaling). */
  resize(): void {
    this.engine.resize();
  }

  /** Apply a new pixel ratio. */
  setPixelRatio(pr: number): void {
    this.engine.setHardwareScalingLevel(1 / pr);
    this.engine.resize();
  }

  /** Drive `cb` every display frame (ms timestamp). */
  setAnimationLoop(cb: (nowMs: number) => void): void {
    this.engine.stopRenderLoop();
    this.engine.runRenderLoop(() => cb(performance.now()));
  }

  dispose(): void {
    this.scene.dispose();
    this.engine.dispose();
  }
}
