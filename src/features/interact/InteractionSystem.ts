import { CAT } from '../../core/constants';
import type { GameContext } from '../../core/GameContext';
import type { Interactable, InteractionService } from '../../core/interact';
import type { GameSystem } from '../../core/System';
import { CLOCK, PLAYER_HEALTH, SAVE, WEAPONS } from '../../core/tokens';
import { GARAGE_PRICE, VET_PRICE } from '../../data/shops';
import type { MinimapBlip } from '../../ui/HUDManager';
import type { GameLandmark as Landmark } from '../../world/GameWorld';
import { nextPaint, garageCheck, sleepTarget, vetCheck } from './ServiceRules';
import { selectNearest, type Selection } from './selection';
import { ShopRules } from './ShopRules';

const BLIP_KIND: Record<Landmark['id'], MinimapBlip['kind']> = { safehouse: 'safe', armory: 'shop', vet: 'vet', garage: 'garage' };

/**
 * Interact feature (LLD §5, order 90: selects the prompt and consumes 'interact' only when it has one; combat then treats a leftover edge as a claw swipe): keeps the nearest usable Interactable's prompt on the HUD and
 * activates it on the `interact` edge. Registers the four service landmarks (safehouse, armory,
 * vet, garage) and their minimap blips. `hasPrompt` tells combat that E means interact, not claws.
 */
export class InteractionSystem implements GameSystem, InteractionService {
  readonly id = 'interact';
  /** Runs BEFORE combat (100) so `hasPrompt` is known when weapons decide what a leftover 'interact' edge means (WP9). */
  readonly order = 90;
  private readonly items: Interactable[] = [];
  private readonly sel: Selection<Interactable> = { item: null, prompt: null };
  private shop: ShopRules | null = null;
  private lastPaint: number | null = null;
  private _hasPrompt = false;

  get hasPrompt(): boolean {
    return this._hasPrompt;
  }

  register(i: Interactable): () => void {
    this.items.push(i);
    return () => {
      const k = this.items.indexOf(i);
      if (k >= 0) this.items.splice(k, 1);
    };
  }

  init(ctx: GameContext): void {
    this.shop = new ShopRules({
      fish: () => ctx.player.fish,
      spend: (n) => ctx.player.spend(n),
      weapons: () => ctx.services.tryGet(WEAPONS),
      health: () => ctx.services.tryGet(PLAYER_HEALTH),
    });
    const blips: MinimapBlip[] = [];
    for (const lm of ctx.world.landmarks) {
      this.register(this.makeLandmark(lm));
      blips.push({ x: lm.pos.x, z: lm.pos.z, kind: BLIP_KIND[lm.id] });
    }
    ctx.hud.addBlipProvider((out) => {
      for (const b of blips) out.push(b);
    });
    ctx.debug.register('landmarks', () => ctx.world.landmarks.map((l) => ({ id: l.id, label: l.label, x: l.pos.x, z: l.pos.z })));
    ctx.debug.register('interactPrompt', () => this.sel.prompt);
  }

  update(_dt: number, ctx: GameContext): void {
    if (ctx.hud.panelOpen) return;
    const { cat, hud, input } = ctx;
    selectNearest(this.items, cat.pos.x, cat.pos.z, (i) => i.prompt(ctx), this.sel);
    hud.prompt(this.sel.prompt);
    this._hasPrompt = this.sel.item !== null;
    if (this.sel.item && input.consume('interact')) this.sel.item.activate(ctx);
  }

  // ------------------------------------------------------------------ landmarks
  private makeLandmark(lm: Landmark): Interactable {
    const pos = lm.pos;
    switch (lm.id) {
      case 'safehouse':
        return { id: lm.id, pos, radius: 3.4, prompt: (c) => (c.cat.car ? null : "E  Rest & save (Tim Tim's Box)"), activate: (c) => this.useSafehouse(c) };
      case 'armory':
        return { id: lm.id, pos, radius: 3.4, prompt: (c) => (c.cat.car ? null : 'E  Claw & Order Arms'), activate: (c) => this.openShop(c, lm.label) };
      case 'vet':
        return { id: lm.id, pos, radius: 3.4, prompt: (c) => (c.cat.car ? null : `E  Nine Lives Vet: heal (${VET_PRICE} fish)`), activate: (c) => this.useVet(c) };
      case 'garage':
        return { id: lm.id, pos, radius: 6.5, prompt: (c) => (c.cat.car ? `E  Fresh Coat Garage: respray (${GARAGE_PRICE} fish)` : null), activate: (c) => this.useGarage(c) };
    }
  }

  private useSafehouse(ctx: GameContext): void {
    ctx.cat.heal(CAT.healthMax);
    const clock = ctx.services.tryGet(CLOCK);
    const wake = clock ? sleepTarget(clock.hour) : null;
    if (clock && wake !== null) clock.setHour(wake);
    ctx.player.lastSafePos.copy(ctx.cat.pos);
    const ok = ctx.services.tryGet(SAVE)?.save('manual') ?? false;
    const slept = wake !== null ? ' Slept until 08:00.' : '';
    ctx.hud.toast(ok ? `Game saved. Tim Tim is rested.${slept}` : `Tim Tim is rested.${slept} (couldn't save)`, 2600);
    ctx.audio.play('bonus', 0.5);
  }

  private useVet(ctx: GameContext): void {
    const verdict = vetCheck({ health: ctx.cat.health, maxHealth: CAT.healthMax, fish: ctx.player.fish });
    if (verdict === 'full') ctx.hud.toast('Tim Tim is already in purr-fect health', 1800);
    else if (verdict === 'broke') ctx.hud.toast(`Treatment costs ${VET_PRICE} fish`, 1800);
    else if (ctx.player.spend(VET_PRICE)) {
      ctx.cat.heal(CAT.healthMax);
      ctx.hud.toast('Patched up by Nine Lives Vet!', 1800);
      ctx.audio.play('bonus', 0.5);
    }
  }

  private useGarage(ctx: GameContext): void {
    const car = ctx.cat.car;
    const seen = ctx.police.units.some((u) => u.canSeePlayer);
    const verdict = garageCheck({ driving: !!car, seen, pinned: ctx.wanted.minStars > 0, fish: ctx.player.fish });
    if (!car || verdict === 'not_driving') return;
    if (verdict === 'seen') ctx.hud.toast('The cops can see you! Lose them first', 2000);
    else if (verdict === 'pinned') ctx.hud.toast('No time for a respray right now', 1800);
    else if (verdict === 'broke') ctx.hud.toast(`A respray costs ${GARAGE_PRICE} fish`, 1800);
    else if (ctx.player.spend(GARAGE_PRICE)) {
      const paint = nextPaint(this.lastPaint);
      this.lastPaint = paint;
      car.view.setPaint(paint);
      ctx.wanted.clear();
      ctx.hud.toast('Fresh coat! Wanted level cleared', 2200);
      ctx.audio.play('bonus', 0.5, 1.2);
    }
  }

  private openShop(ctx: GameContext, title: string): void {
    const shop = this.shop as ShopRules;
    const spec = {
      title,
      items: shop.items(),
      onPick: (id: string): void => {
        const r = shop.buy(id);
        ctx.hud.toast(r.message, 1400);
        if (r.ok) ctx.audio.play('bonus', 0.5);
        spec.items = shop.items();
        ctx.hud.openPanel(spec);
      },
      onClose: (): void => {},
    };
    ctx.hud.openPanel(spec);
  }
}
