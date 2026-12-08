import type { Vec3 } from '../../core/math';

/** Placement of a spawned model. Yaw in radians (0 = +Z), uniform scale multiplies the asset's own scale. */
export interface Transform {
  pos: Vec3;
  yaw?: number;
  scale?: number;
}

/** Named material presets implemented per engine (ADR-001 rule 4). */
export type MaterialPreset = 'toon' | 'ocean' | 'grassSway' | 'fadeable' | 'glow';

/** A live single model instance. */
export interface ModelHandle {
  readonly assetId: string;
  setTransform(t: Transform): void;
  setVisible(v: boolean): void;
  /** Plays a glTF animation clip by name; returns false if the clip doesn't exist. */
  playAnim(name: string, loop?: boolean, fade?: number): boolean;
  /** Multiplies base color (e.g. citizen fur, car paint). */
  setTint?(hex: number): void;
  dispose(): void;
}

/** A batch of static copies of one asset drawn with instancing. */
export interface InstanceBatch {
  readonly assetId: string;
  readonly count: number;
  setTransform(i: number, t: Transform): void;
  setVisible(i: number, v: boolean): void;
  dispose(): void;
}

/** Engine-neutral rendering API for gameplay/world code. */
export interface RenderPort {
  /** Resolves when the listed assets are loaded (or failed → fallback). */
  preload(assetIds: readonly string[], onProgress?: (f: number) => void): Promise<void>;
  has(assetId: string): boolean;
  spawn(assetId: string, t: Transform): ModelHandle;
  spawnInstanced(assetId: string, transforms: readonly Transform[]): InstanceBatch;
  /** World-space axis-aligned bounds of an asset at scale 1, yaw 0 (for colliders/placement). */
  bounds(assetId: string): { min: Vec3; max: Vec3 } | null;
  update(dt: number): void;
}
