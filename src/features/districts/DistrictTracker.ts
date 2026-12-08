/** Pure district-transition detector (no world import): polls on an interval, reports changes. */
export class DistrictTracker<D extends string> {
  private current: D | null = null;
  private timer = 0;

  /** @param interval seconds between samples */
  constructor(private readonly interval = 0.5) {}

  /** Forget the current district so the next sample reports an entry (call on game start). */
  reset(): void {
    this.current = null;
    this.timer = this.interval;
  }

  /**
   * Advance by dt. Returns the district just entered, or null when nothing changed (or it is not
   * time to sample yet). `at` is only called when sampling.
   */
  update(dt: number, at: () => D): D | null {
    this.timer += dt;
    if (this.timer < this.interval) return null;
    this.timer = 0;
    const d = at();
    if (d === this.current) return null;
    this.current = d;
    return d;
  }
}
