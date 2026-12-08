import type { Vec3 } from '../../core/math';

/** Named locomotion/action states every character asset maps to its own clips. */
export type CharacterAnim = 'idle' | 'walk' | 'run' | 'jump' | 'fall' | 'land' | 'attack' | 'shoot' | 'hit' | 'death' | 'sit' | 'drive';

/** A skinned, animated actor (Tim Tim, NPCs, cops). */
export interface CharacterHandle {
  readonly assetId: string;
  setPose(pos: Vec3, yaw: number): void;
  /** Cross-fades to the state's clip; speedScale scales playback (e.g. walk cycle by velocity). */
  play(anim: CharacterAnim, speedScale?: number): void;
  setVisible(v: boolean): void;
  setTint?(hex: number): void;
  /** Attach another asset (weapon, collar, box) to a named socket ('hand_r', 'back', 'head'). */
  attach(socket: string, assetId: string | null, offset?: { pos?: Vec3; yaw?: number; scale?: number }): void;
  /** Ragdoll-ish fall / KO pose. */
  knockOut(dirYaw: number): void;
  dispose(): void;
}

/** Character factory: maps generic CharacterAnim → asset clip names via AssetDef.anims/clipMap. */
export interface CharacterPort {
  spawn(assetId: string, pos: Vec3, yaw: number): CharacterHandle;
  update(dt: number): void;
}
