import type { FxPort } from '../engine/ports/FxPort';

const MIN_SEGMENT = 0.35;
const WIDTH = 0.26;

/**
 * Per-wheel tyre-mark trail logic (engine-neutral): remembers the last sliding point of each wheel and
 * stamps one `FxPort.skid` segment per >= 0.35 m of travel.
 */
export class SkidTrail {
  private readonly lastX = new Float64Array(4);
  private readonly lastZ = new Float64Array(4);
  private readonly has: boolean[] = [false, false, false, false];
  private readonly at = { x: 0, y: 0.025, z: 0 };

  constructor(private readonly fx: FxPort) {}

  /** Report wheel `i` at (x, z); a non-sliding wheel breaks its trail. */
  add(i: number, x: number, z: number, sliding: boolean): void {
    if (!sliding) {
      this.has[i] = false;
      return;
    }
    if (!this.has[i]) {
      this.has[i] = true;
      this.lastX[i] = x;
      this.lastZ[i] = z;
      return;
    }
    const dx = x - (this.lastX[i] as number);
    const dz = z - (this.lastZ[i] as number);
    const len = Math.hypot(dx, dz);
    if (len < MIN_SEGMENT) return;
    this.at.x = (x + (this.lastX[i] as number)) / 2;
    this.at.z = (z + (this.lastZ[i] as number)) / 2;
    this.fx.skid(this.at, Math.atan2(dx, dz), WIDTH, 1, len + 0.05);
    this.lastX[i] = x;
    this.lastZ[i] = z;
  }
}
