import type { Vec3 } from './math';
import type { GameContext } from './GameContext';

/** Something Tim Tim can use with the interact action (E / touch ACT). */
export interface Interactable {
  readonly id: string;
  readonly pos: Vec3;
  readonly radius: number;
  /** Prompt text if usable right now (e.g. "E  Buy weapons"), else null. */
  prompt(ctx: GameContext): string | null;
  activate(ctx: GameContext): void;
}

/** Token INTERACT, provided by the interact feature. */
export interface InteractionService {
  register(i: Interactable): () => void;
  /** True while a prompt is showing (E then means interact, not melee). */
  readonly hasPrompt: boolean;
}
