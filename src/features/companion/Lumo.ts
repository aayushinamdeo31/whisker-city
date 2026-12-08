import { V3 } from '../../core/math';
import type { LumoView, LumoViewState } from '../../engine/ports/ViewPort';
import type { GameContext } from '../../core/GameContext';
import type { GameSystem } from '../../core/System';
import { CLOCK, type LightSourceService } from '../../core/tokens';
import { clamp, damp } from '../../core/util';
import { lampOn } from '../time/ClockModel';
import { ChatterGate, chatterLine } from './Chatter';
import { LOOK_HEIGHT, fadeForDistance, pointSegmentDistance, shoulderTarget } from './LumoRules';

const LAMP_INTENSITY = 38;
const _target = new V3();
const _base = new V3();
const _spot = { x: 0, y: 0, z: 0 };

/**
 * Lumo, the floating paper-lantern drone (SPEC F8): bobs at Tim Tim's shoulder with spring lag,
 * lights up 19:00-06:00 (one shared PointLight, not created on the low tier), points toward the
 * active mission objective and comments when entering a district (at most once a minute).
 */
export class Lumo implements GameSystem, LightSourceService {
  readonly id = 'lumo';
  readonly order = 510;
  private view: LumoView | null = null;
  private glow = 0;
  private fade = 1;
  private rotY = 0;
  private rotorY = 0;
  /** LightSourceService: the lantern is lit once it has warmed up at night; omnidirectional (dir stays zero). */
  readonly pos = new V3();
  readonly dir = new V3();
  get lit(): boolean {
    return this.glow > 0.5;
  }
  private readonly state: LumoViewState = {
    x: 0, y: 0, z: 0, rotY: 0, rotZ: 0, rotorY: 0, fade: 1, glow: 0, lightIntensity: 0,
    arrow: { visible: false, x: 0, y: 0, z: 0, lookX: 0, lookZ: 0, scale: 1 },
  };
  private placed = false;
  private skipNext = true;
  private lines = 0;
  private readonly gate = new ChatterGate(60);
  private offs: (() => void)[] = [];

  init(ctx: GameContext): void {
    this.view = ctx.engine.views.lumo(ctx.quality.tier !== 'low'); // one shared PointLight, not created on the low tier

    this.offs.push(
      ctx.bus.on('district:entered', ({ district }) => {
        if (this.skipNext) {
          this.skipNext = false;
          return;
        }
        if (this.gate.tryFire(ctx.time)) ctx.bus.emit('ui:toast', { text: chatterLine(district, this.lines++), ms: 3200 });
      }),
    );
  }

  onStart(): void {
    // the banner for the starting district is not worth a quip
    this.skipNext = true;
    this.placed = false;
    this.gate.reset();
  }

  update(dt: number, ctx: GameContext): void {
    const { cat, time } = ctx;
    const car = cat.car;
    const basePos = car ? { x: car.view.x, z: car.view.z } : cat.pos;
    _base.set(basePos.x, 0, basePos.z);
    // Camera-relative shoulder spot (WP9): above Tim Tim's shoulder on the camera's right, so the lantern never
    // sits on the camera-to-cat line (it used to hide Tim Tim). Hovering is expressed in camera axes, not cat facing.
    const bob = Math.sin(time * 2.1) * 0.14;
    shoulderTarget(_base.x, _base.z, ctx.engine.camera.yaw, car ? 1.7 : 0.95, 0.15, (car ? 2.6 : 1.75) + bob, _spot);
    _target.set(_spot.x, _spot.y, _spot.z);
    if (!this.placed || this.pos.distanceToSquared(_target) > 64) {
      this.pos.copy(_target);
      this.placed = true;
    } else {
      this.pos.lerp(_target, damp(car ? 7 : 4.5, dt));
    }
    // fade when the (lagging) lantern still drifts within 0.6 m of the camera -> cat line
    const cam = ctx.engine.camera.position;
    const dLine = pointSegmentDistance(
      this.pos.x, this.pos.y, this.pos.z,
      cam.x, cam.y, cam.z,
      _base.x, _base.y + LOOK_HEIGHT, _base.z,
    );
    this.fade += (fadeForDistance(dLine) - this.fade) * damp(12, dt);
    this.rotY += dt * 0.7;
    this.rotorY += dt * 28;

    const hour = ctx.services.tryGet(CLOCK)?.hour ?? 12;
    this.glow += ((lampOn(hour) ? 1 : 0) - this.glow) * damp(1.2, dt);

    // pointer toward the mission objective
    const tgt = ctx.missions.target();
    const a = this.state.arrow;
    a.visible = false;
    if (tgt) {
      const dx = tgt.x - this.pos.x;
      const dz = tgt.z - this.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > 6) {
        const k = 1.05 / d;
        a.x = this.pos.x + dx * k;
        a.y = this.pos.y - 0.05 + bob * 0.3;
        a.z = this.pos.z + dz * k;
        a.lookX = this.pos.x + dx * 4;
        a.lookZ = this.pos.z + dz * 4;
        a.scale = clamp(1 + Math.sin(time * 6) * 0.12, 0.8, 1.2);
        a.visible = true;
      }
    }
    const st = this.state;
    st.x = this.pos.x; st.y = this.pos.y; st.z = this.pos.z;
    st.rotY = this.rotY;
    st.rotZ = Math.sin(time * 1.6) * 0.06;
    st.rotorY = this.rotorY;
    st.fade = this.fade;
    st.glow = this.glow;
    st.lightIntensity = this.glow * LAMP_INTENSITY;
    this.view?.update(st);
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.offs = [];
    this.view?.dispose();
    this.view = null;
  }
}
