import type { CopView, CopViewState } from '../../ports/ViewPort';
import type { CharacterAnim } from '../../ports/CharacterPort';
import { resolveClip } from '../../shared/clipMap';
import type { ViewContext } from '../BabylonCatView';
import { BabylonModelHandle } from '../BabylonRenderPort';

const COP_IDS = ['char.cop_dog', 'char.cop_husky', 'char.cop_wolf', 'char.dog'] as const;

/**
 * Foot cop: the smooth bulldog glTF (clips Idle/Walk/Run/Attack/Death/Hit). Yaw is smoothed, the clip follows the AI
 * state, a KO plays Death once and stays down, a stun plays Hit.
 */
export class BabylonCopView implements CopView {
  private readonly model: BabylonModelHandle;
  private yaw = 0;
  private current: CharacterAnim | null = null;
  private readonly xf = { pos: { x: 0, y: 0, z: 0 }, yaw: 0 };
  private readonly clips: readonly string[] | undefined;

  constructor(ctx: ViewContext) {
    const id = COP_IDS.find((i) => ctx.port.has(i)) ?? COP_IDS[0];
    this.model = ctx.port.spawn(id, { pos: { x: 0, y: -50, z: 0 } }) as BabylonModelHandle;
    this.clips = ctx.port.def(id)?.anims;
  }

  update(s: CopViewState, dt: number): void {
    const want = Math.atan2(s.facingX, s.facingZ);
    let d = want - this.yaw;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    this.yaw += d * Math.min(1, dt * 10);
    const t = this.xf;
    t.pos.x = s.x;
    t.pos.y = s.groundY;
    t.pos.z = s.z;
    t.yaw = this.yaw;
    this.model.setTransform(t);
    const moved = s.moved || s.chasing;
    const anim: CharacterAnim = s.ko ? 'death' : s.stunned ? 'hit' : s.chasing && moved ? 'run' : moved && !s.searching ? 'walk' : 'idle';
    if (anim === this.current) return;
    this.current = anim;
    const clip = resolveClip(this.clips, anim);
    if (clip) this.model.playAnim(clip, anim !== 'death' && anim !== 'hit', anim === 'death' ? 0.05 : 0.2);
  }

  dispose(): void {
    this.model.dispose();
  }
}
