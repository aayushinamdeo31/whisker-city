import type { RingView } from '../engine/ports/ViewPort';

/** Mission trigger / checkpoint ring: engine-neutral logic around a RingView (the glow, beam and label are drawn by the engine). */
export class RingMarker {
  constructor(
    private readonly view: RingView,
    readonly x: number,
    readonly z: number,
    readonly radius: number,
  ) {}

  setVisible(v: boolean): void {
    this.view.setVisible(v);
  }

  /** Lift the ring onto raised ground. */
  setGroundY(y: number): void {
    this.view.setGroundY(y);
  }

  update(t: number): void {
    this.view.update(t);
  }

  /** Is (x,z) inside the ring? */
  contains(x: number, z: number, extra = 0): boolean {
    return Math.hypot(x - this.x, z - this.z) <= this.radius + extra;
  }

  dispose(): void {
    this.view.dispose();
  }
}
