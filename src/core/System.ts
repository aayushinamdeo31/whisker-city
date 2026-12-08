import type { GameContext } from './GameContext';

/** Pipeline order bands (HLD §4). */
export const ORDER = { input: 100, ai: 200, combat: 300, world: 400, meta: 500, hud: 900 } as const;

/** A unit of per-frame game logic contributed by a feature. */
export interface GameSystem {
  readonly id: string;
  /** Lower runs first; use ORDER bands. */
  readonly order: number;
  /** Once, after the world and the legacy entities exist. */
  init(ctx: GameContext): void;
  /** After New Game / Continue is resolved (save already applied). */
  onStart?(ctx: GameContext): void;
  /** Every frame while running and not paused. */
  update(dt: number, ctx: GameContext): void;
  /** Inside the 60 Hz physics loop, before world.step. */
  fixedUpdate?(step: number, ctx: GameContext): void;
  dispose?(): void;
}

/** A feature installs itself by returning its systems (and may provide services on ctx.services). */
export type FeatureInstaller = (ctx: GameContext) => GameSystem[];
