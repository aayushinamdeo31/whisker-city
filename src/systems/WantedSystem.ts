import { MAX_STARS } from '../core/constants';

/**
 * Paw-star wanted level (0..5). Stars rise from crimes (claw-swiping cops, speeding past patrols)
 * and fall when the player stays out of sight; sitting in the cardboard box out of any cop's
 * line of sight for 4 s makes them drain rapidly.
 */
export class WantedSystem {
  stars = 0;
  /** Missions can pin a minimum level (Alley Cat Getaway holds 3 stars). */
  minStars = 0;
  /** Seconds the player has been continuously unseen. */
  unseen = 0;
  /** Seconds hidden in the box while unseen. */
  hidden = 0;
  /** True while stars are rapidly draining because of box stealth. */
  draining = false;

  private decayTimer = 0;
  onChange: ((stars: number, previous: number) => void) | null = null;

  add(n = 1): void {
    this.set(Math.min(MAX_STARS, this.stars + n));
    this.unseen = 0;
    this.hidden = 0;
  }

  set(n: number): void {
    const next = Math.max(this.minStars, Math.min(MAX_STARS, Math.round(n)));
    if (next === this.stars) return;
    const prev = this.stars;
    this.stars = next;
    this.decayTimer = 0;
    this.onChange?.(next, prev);
  }

  clear(): void {
    this.minStars = 0;
    this.set(0);
    this.unseen = 0;
    this.hidden = 0;
  }

  update(dt: number, seenByCop: boolean, hiddenInBox: boolean): void {
    this.draining = false;
    if (this.stars <= this.minStars) {
      this.unseen = seenByCop ? 0 : this.unseen + dt;
      return;
    }
    if (seenByCop) {
      this.unseen = 0;
      this.hidden = 0;
      this.decayTimer = 0;
      return;
    }
    this.unseen += dt;
    this.hidden = hiddenInBox ? this.hidden + dt : 0;

    if (hiddenInBox && this.hidden >= 4) {
      this.draining = true;
      this.decayTimer += dt;
      if (this.decayTimer >= 1.1) {
        this.decayTimer = 0;
        this.set(this.stars - 1);
      }
    } else if (this.unseen >= 14) {
      this.decayTimer += dt;
      if (this.decayTimer >= 6) {
        this.decayTimer = 0;
        this.set(this.stars - 1);
      }
    } else {
      this.decayTimer = 0;
    }
  }
}
