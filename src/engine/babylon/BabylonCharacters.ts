import type { Vec3 } from '../../core/math';
import { assetById } from '../../data/assets';
import type { CharacterAnim, CharacterHandle, CharacterPort } from '../ports/CharacterPort';
import type { ModelHandle, RenderPort } from '../ports/RenderPort';
import { resolveClip } from '../shared/clipMap';

/**
 * Minimal CharacterPort over the RenderPort (M1a): spawns AssetDef characters through the RenderPort (its AnimationMixers
 * are advanced by the RenderPort). Sockets are approximated by a second model that follows the pose with a
 * fixed offset; real bone sockets arrive with M1b/M3. Tim Tim stays on CatModel for now.
 */
export class BabylonCharacters implements CharacterPort {
  constructor(private readonly render: () => RenderPort) {}

  spawn(assetId: string, pos: Vec3, yaw: number): CharacterHandle {
    return new Handle(this.render(), assetId, pos, yaw);
  }

  /** Mixers are updated by the RenderPort; nothing to do per frame. */
  update(_dt: number): void {}
}

class Handle implements CharacterHandle {
  private readonly model: ModelHandle;
  private readonly clips: readonly string[] | undefined;
  private readonly pos = { x: 0, y: 0, z: 0 };
  private yaw: number;
  private current: CharacterAnim | null = null;
  private attached: ModelHandle | null = null;
  private attachOffset: { pos?: Vec3; yaw?: number; scale?: number } = {};

  constructor(private readonly render: RenderPort, readonly assetId: string, pos: Vec3, yaw: number) {
    this.clips = assetById(assetId)?.anims;
    this.yaw = yaw;
    this.pos.x = pos.x; this.pos.y = pos.y; this.pos.z = pos.z;
    this.model = render.spawn(assetId, { pos: this.pos, yaw });
  }

  setPose(pos: Vec3, yaw: number): void {
    this.pos.x = pos.x; this.pos.y = pos.y; this.pos.z = pos.z;
    this.yaw = yaw;
    this.model.setTransform({ pos: this.pos, yaw });
    this.followAttached();
  }

  play(anim: CharacterAnim, speedScale = 1): void {
    void speedScale; // playback speed is not exposed by ModelHandle yet
    if (anim === this.current) return;
    const clip = resolveClip(this.clips, anim);
    if (!clip) return;
    this.current = anim;
    this.model.playAnim(clip, anim !== 'death' && anim !== 'jump' && anim !== 'land' && anim !== 'attack' && anim !== 'hit');
  }

  setVisible(v: boolean): void {
    this.model.setVisible(v);
    this.attached?.setVisible(v);
  }

  setTint(hex: number): void {
    this.model.setTint?.(hex);
  }

  attach(_socket: string, assetId: string | null, offset: { pos?: Vec3; yaw?: number; scale?: number } = {}): void {
    this.attached?.dispose();
    this.attached = assetId ? this.render.spawn(assetId, { pos: this.pos }) : null;
    this.attachOffset = offset;
    this.followAttached();
  }

  knockOut(dirYaw: number): void {
    this.yaw = dirYaw;
    this.model.setTransform({ pos: this.pos, yaw: dirYaw });
    this.play('death');
  }

  dispose(): void {
    this.attached?.dispose();
    this.model.dispose();
  }

  private followAttached(): void {
    if (!this.attached) return;
    const o = this.attachOffset;
    this.attached.setTransform({
      pos: { x: this.pos.x + (o.pos?.x ?? 0), y: this.pos.y + (o.pos?.y ?? 0), z: this.pos.z + (o.pos?.z ?? 0) },
      yaw: this.yaw + (o.yaw ?? 0),
      scale: o.scale,
    });
  }
}
