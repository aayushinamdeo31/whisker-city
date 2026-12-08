import type { LoadedAssets } from '../assets/AssetLoader';
import { GROUP_CREDITS, buildCredits } from './credits';
import { GRID, HALF, ISLAND_HALF, MAX_STARS, TILE } from '../core/constants';
import type { QualityTier } from '../core/Quality';
import { forwardOf, makeCanvas } from '../core/util';
import { tileCenterX, tileCenterZ, type RoadGraph } from '../world/RoadGraph';

export interface MinimapBlip {
  x: number;
  z: number;
  kind: 'fish' | 'cop' | 'ring' | 'target' | 'hostile' | 'npc' | 'shop' | 'safe' | 'vet' | 'garage' | 'car';
  /** cops only: currently chasing (flashes red/blue) */
  flashing?: boolean;
  color?: string;
}

/** Modal list (shops etc.) shown by `HUDManager.openPanel`. */
export interface PanelSpec {
  title: string;
  items: { id: string; label: string; price?: number; disabled?: boolean; note?: string }[];
  /** Called when an enabled item is chosen (click / tap / Enter). The panel stays open. */
  onPick(id: string): void;
  /** Called when the player dismisses the panel (Escape / close button). */
  onClose(): void;
}

/** Callbacks wired to the pause overlay. */
export interface PauseHandlers {
  onResume(): void;
  onSave(): void;
  onNewGame(): void;
  onQuality(t: QualityTier | 'auto'): void;
}

/** Options for the splash main menu. */
export interface MainMenuOptions {
  hasSave: boolean;
  summary: string | null;
  onContinue(): void;
  onNewGame(): void;
}

/** Appends this frame's blips to `out` (no allocation of the array; objects may be reused by the provider). */
export type MinimapBlipProvider = (out: MinimapBlip[]) => void;

export interface MinimapState {
  playerX: number;
  playerZ: number;
  facingX: number;
  facingZ: number;
  camYaw: number;
  time: number;
  blips: MinimapBlip[];
}

const RADAR_RANGE = 54; // world units from centre to edge of the radar
// static map covers the whole city plus the beach
const MAP = { x0: -ISLAND_HALF - 30, z0: -ISLAND_HALF - 30, w: ISLAND_HALF * 2 + 60, h: ISLAND_HALF * 2 + 60, px: 3 };

/**
 * DOM + canvas HUD. Every image comes from the pre-sliced hud atlas pieces
 * (`scripts/prepare_assets.py` cuts them out of hud_atlas.png by connected-component analysis);
 * bar fills are drawn live with CSS so 100 % health really looks like 100 %.
 */
export class HUDManager {
  private readonly el = (id: string): HTMLElement => document.getElementById(id) as HTMLElement;
  private readonly stars: HTMLElement[] = [];
  private readonly minimap: HTMLCanvasElement;
  private readonly mctx: CanvasRenderingContext2D;
  private readonly mapLayer: HTMLCanvasElement;
  private toastTimer = 0;
  private cache = new Map<string, string>();
  private districtTimer = 0;
  private reticleKey = '';
  private panelSpec: PanelSpec | null = null;
  private panelIndex = 0;
  private panelButtons: HTMLButtonElement[] = [];
  private pauseHandlers: PauseHandlers | null = null;
  private menuStartHandler: (() => void) | null = null;
  private menuNewHandler: (() => void) | null = null;

  /** True while the modal list is open; the game should skip simulation (like pause). */
  panelOpen = false;

  constructor(
    assets: LoadedAssets,
    private readonly roads: RoadGraph,
  ) {
    const set = (id: string, img: HTMLImageElement): void => {
      (this.el(id) as HTMLImageElement).src = img.src;
    };
    set('icon-heart', assets.ui.heart);
    set('icon-bolt', assets.ui.bolt);
    set('minimap-bezel', assets.ui.bezel);
    this.el('fish-counter').style.backgroundImage = `url("${assets.ui.fishCounter.src}")`;
    this.el('bone-counter').style.backgroundImage = `url("${assets.ui.boneCounter.src}")`;

    const starsEl = this.el('stars');
    for (let i = 0; i < MAX_STARS; i++) {
      const s = document.createElement('div');
      s.className = 'star';
      s.style.backgroundImage = `url("${assets.ui.star.src}")`;
      starsEl.appendChild(s);
      this.stars.push(s);
    }

    // line the live radar canvas up with the transparent window punched into the bezel art
    this.minimap = this.el('minimap') as HTMLCanvasElement;
    const g = assets.minimap;
    const m = this.minimap.style;
    m.width = `${(g.r * 2 + 0.012) * 100}%`;
    m.aspectRatio = '1';
    m.left = `${g.cx * 100}%`;
    m.top = `${g.cy * 100}%`;
    m.transform = 'translate(-50%, -50%)';
    const ctx = this.minimap.getContext('2d');
    if (!ctx) throw new Error('minimap canvas unavailable');
    this.mctx = ctx;
    this.mapLayer = this.renderMapLayer();
    this.wirePause();
    this.wireCredits();
  }

  show(): void {
    this.el('hud').classList.remove('hidden');
    if (document.body.classList.contains('touch')) this.el('touch').classList.remove('hidden');
  }

  // -------------------------------------------------------------------- simple readouts
  private text(id: string, value: string): void {
    if (this.cache.get(id) === value) return;
    this.cache.set(id, value);
    this.el(id).textContent = value;
  }

  setFish(n: number): void {
    this.text('fish-count', String(n));
  }

  setScore(n: number): void {
    this.text('score-count', String(n));
  }

  setHealth(frac: number): void {
    const f = Math.round(frac * 200) / 2;
    if (this.cache.get('hp') === String(f)) return;
    this.cache.set('hp', String(f));
    this.el('hp-fill').style.width = `${f}%`;
    this.el('hp-fill').parentElement?.classList.toggle('low', frac < 0.28);
  }

  setStamina(frac: number, boosted: boolean): void {
    const f = Math.round(frac * 200) / 2;
    const key = `${f}${boosted}`;
    if (this.cache.get('st') === key) return;
    this.cache.set('st', key);
    this.el('st-fill').style.width = `${f}%`;
    this.el('st-fill').parentElement?.classList.toggle('boost', boosted);
  }

  setStars(n: number, flashing: boolean): void {
    const key = `${n}${flashing}`;
    if (this.cache.get('stars') === key) return;
    this.cache.set('stars', key);
    this.stars.forEach((s, i) => s.classList.toggle('on', i < n));
    this.el('stars').classList.toggle('flashing', flashing && n > 0);
    this.el('wanted-banner').classList.toggle('hidden', n === 0);
  }

  setMission(title: string | null, text = '', timer = '', urgent = false): void {
    const panel = this.el('mission-panel');
    if (!title) {
      panel.classList.add('hidden');
      return;
    }
    panel.classList.remove('hidden');
    this.text('mission-title', title);
    this.text('mission-text', text);
    this.text('mission-timer', timer);
    this.el('mission-timer').classList.toggle('urgent', urgent);
  }

  toast(msg: string, ms = 2200): void {
    const t = this.el('toast');
    t.textContent = msg;
    t.classList.add('show');
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => t.classList.remove('show'), ms);
  }

  hint(text: string | null): void {
    const h = this.el('hint');
    if (this.cache.get('hint') !== (text ?? '')) {
      this.cache.set('hint', text ?? '');
      if (text) h.textContent = text;
      h.classList.toggle('show', !!text);
    }
  }

  flashHit(): void {
    const f = this.el('flash');
    f.classList.add('hit');
    window.setTimeout(() => f.classList.remove('hit'), 90);
  }

  showPause(on: boolean): void {
    this.el('pause').classList.toggle('hidden', !on);
    if (!on) this.el('pause-confirm').classList.add('hidden');
  }

  // ------------------------------------------------------------- extended HUD (LLD 3.2)
  /** Armor bar under health; hidden at 0. */
  setArmor(frac: number): void {
    const f = Math.round(Math.min(1, Math.max(0, frac)) * 200) / 2;
    if (this.cache.get('ar') === String(f)) return;
    this.cache.set('ar', String(f));
    this.el('ar-fill').style.width = `${f}%`;
    this.el('armor-row').classList.toggle('hidden', f <= 0);
  }

  /** Weapon panel under the counters. `icon` is an emoji/char; empty name hides the panel. */
  setWeapon(name: string, ammo: string | null, icon: string): void {
    const key = `${name}|${ammo ?? ''}|${icon}`;
    if (this.cache.get('weapon') === key) return;
    this.cache.set('weapon', key);
    this.el('weapon-panel').classList.toggle('hidden', name === '');
    this.el('weapon-icon').textContent = icon;
    this.el('weapon-name').textContent = name;
    const a = this.el('weapon-ammo');
    a.textContent = ammo ?? '';
    a.classList.toggle('hidden', ammo === null);
  }

  /** Lock-on reticle at screen px (x, y); `x === null` hides it. */
  setReticle(x: number | null, y: number, locked: boolean): void {
    const r = this.el('reticle');
    if (x === null) {
      if (this.reticleKey !== 'hidden') {
        this.reticleKey = 'hidden';
        r.classList.add('hidden');
      }
      return;
    }
    const px = Math.round(x);
    const py = Math.round(y);
    const key = `${px},${py},${locked}`;
    if (key === this.reticleKey) return;
    if (this.reticleKey === 'hidden') r.classList.remove('hidden');
    this.reticleKey = key;
    r.style.transform = `translate(${px}px, ${py}px)`;
    r.classList.toggle('locked', locked);
  }

  /** Clock text ("21:40") beside the minimap; null hides it. */
  setClock(text: string | null): void {
    const key = text ?? '';
    if (this.cache.get('clock') === key) return;
    this.cache.set('clock', key);
    const c = this.el('clock');
    c.classList.toggle('hidden', text === null);
    if (text !== null) c.textContent = text;
  }

  /** Big district-name banner that fades after 2.5 s. */
  showDistrict(name: string): void {
    const b = this.el('district-banner');
    b.textContent = name;
    b.classList.remove('show');
    void b.offsetWidth; // restart the CSS transition if it was already showing
    b.classList.add('show');
    window.clearTimeout(this.districtTimer);
    this.districtTimer = window.setTimeout(() => b.classList.remove('show'), 2500);
  }

  /** Contextual bottom-centre prompt ("E  Save game"); null hides it. */
  prompt(text: string | null): void {
    const key = text ?? '';
    if (this.cache.get('prompt') === key) return;
    this.cache.set('prompt', key);
    const p = this.el('prompt');
    p.classList.toggle('hidden', text === null);
    if (text !== null) p.textContent = text;
  }

  // ---------------------------------------------------------------------- modal panel
  /** Open (or refresh) the modal list. Mouse, touch and keyboard (arrows / Enter / Escape). */
  openPanel(spec: PanelSpec): void {
    const keep = this.panelOpen ? this.panelIndex : 0;
    this.panelSpec = spec;
    this.el('panel-title').textContent = spec.title;
    const list = this.el('panel-list');
    list.textContent = '';
    this.panelButtons = [];
    spec.items.forEach((it, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'panel-item';
      b.setAttribute('role', 'option');
      b.disabled = !!it.disabled;
      const label = document.createElement('span');
      label.className = 'pi-label';
      label.textContent = it.label;
      b.appendChild(label);
      if (it.note) {
        const n = document.createElement('span');
        n.className = 'pi-note';
        n.textContent = it.note;
        b.appendChild(n);
      }
      if (it.price !== undefined) {
        const p = document.createElement('span');
        p.className = 'pi-price';
        p.textContent = String(it.price);
        b.appendChild(p);
      }
      b.addEventListener('click', () => {
        this.panelIndex = i;
        this.panelPick();
      });
      b.addEventListener('pointerenter', () => this.panelSelect(i));
      list.appendChild(b);
      this.panelButtons.push(b);
    });
    if (!document.getElementById('panel-close')) {
      const close = document.createElement('button');
      close.id = 'panel-close';
      close.type = 'button';
      close.textContent = 'CLOSE';
      close.addEventListener('click', () => this.panelDismiss());
      this.el('panel-card').appendChild(close);
    }
    this.panelSelect(Math.min(keep, Math.max(0, spec.items.length - 1)));
    this.el('panel').classList.remove('hidden');
    if (!this.panelOpen) {
      this.panelOpen = true;
      window.addEventListener('keydown', this.onPanelKey, true);
    }
  }

  /** Close the modal list without invoking `onClose`. */
  closePanel(): void {
    if (!this.panelOpen) return;
    this.panelOpen = false;
    this.panelSpec = null;
    window.removeEventListener('keydown', this.onPanelKey, true);
    this.el('panel').classList.add('hidden');
  }

  private panelSelect(i: number): void {
    this.panelIndex = i;
    this.panelButtons.forEach((b, k) => b.classList.toggle('sel', k === i));
    this.panelButtons[i]?.scrollIntoView({ block: 'nearest' });
  }

  private panelStep(dir: number): void {
    const n = this.panelButtons.length;
    if (n === 0) return;
    let i = this.panelIndex;
    for (let k = 0; k < n; k++) {
      i = (i + dir + n) % n;
      if (!this.panelButtons[i].disabled) break;
    }
    this.panelSelect(i);
  }

  private panelPick(): void {
    const spec = this.panelSpec;
    if (!spec) return;
    const it = spec.items[this.panelIndex];
    if (it && !it.disabled) spec.onPick(it.id);
  }

  private panelDismiss(): void {
    const spec = this.panelSpec;
    this.closePanel();
    spec?.onClose();
  }

  /** Capture-phase on window: swallows every keydown so nothing leaks into InputManager / main.ts. */
  private readonly onPanelKey = (e: KeyboardEvent): void => {
    e.stopPropagation(); // keyup is deliberately NOT swallowed so held keys can't get stuck
    switch (e.code) {
      case 'ArrowUp': case 'KeyW': e.preventDefault(); this.panelStep(-1); break;
      case 'ArrowDown': case 'KeyS': e.preventDefault(); this.panelStep(1); break;
      case 'Enter': case 'NumpadEnter': case 'Space': e.preventDefault(); this.panelPick(); break;
      case 'Escape': case 'KeyP': e.preventDefault(); this.panelDismiss(); break;
      default: if (e.code === 'Tab') e.preventDefault();
    }
  };

  // ------------------------------------------------------------------------ main menu
  /** Splash menu. `#start-btn` stays primary: CONTINUE with a save, else NEW GAME. */
  showMainMenu(opts: MainMenuOptions): void {
    const start = this.el('start-btn');
    const other = this.el('newgame-btn');
    const sum = this.el('menu-summary');
    start.textContent = opts.hasSave ? 'CONTINUE' : 'NEW GAME';
    if (this.menuStartHandler) start.removeEventListener('click', this.menuStartHandler);
    if (this.menuNewHandler) other.removeEventListener('click', this.menuNewHandler);
    this.menuStartHandler = opts.hasSave ? opts.onContinue : opts.onNewGame;
    this.menuNewHandler = opts.onNewGame;
    start.addEventListener('click', this.menuStartHandler);
    other.addEventListener('click', this.menuNewHandler);
    other.classList.toggle('hidden', !opts.hasSave);
    sum.textContent = opts.summary ?? '';
    sum.classList.toggle('hidden', !opts.summary);
  }

  // ------------------------------------------------------------------- pause overlay
  /** Wire the pause overlay buttons. May be called again to replace the handlers. */
  setPauseHandlers(h: PauseHandlers): void {
    this.pauseHandlers = h;
  }

  /** Reflect the current quality choice in the pause menu without firing `onQuality`. */
  setQualityChoice(t: QualityTier | 'auto'): void {
    (this.el('quality-select') as HTMLSelectElement).value = t;
  }

  private wirePause(): void {
    const confirm = this.el('pause-confirm');
    this.el('pause').addEventListener('click', (e) => {
      const act = (e.target as HTMLElement).closest<HTMLElement>('[data-pause]')?.dataset.pause;
      const h = this.pauseHandlers;
      if (!act) return;
      if (act === 'resume') h?.onResume();
      else if (act === 'save') {
        h?.onSave();
        this.toast('Game saved', 1200);
      } else if (act === 'new') confirm.classList.remove('hidden');
      else if (act === 'credits') this.showCredits();
      else if (act === 'new-no') confirm.classList.add('hidden');
      else if (act === 'new-yes') {
        confirm.classList.add('hidden');
        h?.onNewGame();
      }
    });
    (this.el('quality-select') as HTMLSelectElement).addEventListener('change', (e) => {
      this.pauseHandlers?.onQuality((e.target as HTMLSelectElement).value as QualityTier | 'auto');
    });
  }

  // ----------------------------------------------------------------------- credits
  private creditsOpener: HTMLElement | null = null;

  /** True while the Credits panel is open. */
  get creditsOpen(): boolean {
    return !this.el('credits').classList.contains('hidden');
  }

  /** Open the Credits panel (main menu + pause menu). Esc / BACK / tap on the backdrop closes it; focus returns to the opener. */
  showCredits(): void {
    if (this.creditsOpen) return;
    const body = this.el('credits-body');
    if (!body.firstChild) this.renderCredits(body);
    this.creditsOpener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.el('credits').classList.remove('hidden');
    window.addEventListener('keydown', this.onCreditsKey, true);
    this.el('credits-close').focus();
  }

  /** Close the Credits panel. */
  closeCredits(): void {
    if (!this.creditsOpen) return;
    this.el('credits').classList.add('hidden');
    window.removeEventListener('keydown', this.onCreditsKey, true);
    this.creditsOpener?.focus();
    this.creditsOpener = null;
  }

  private wireCredits(): void {
    this.el('credits-btn').addEventListener('click', () => this.showCredits());
    this.el('credits-close').addEventListener('click', () => this.closeCredits());
    this.el('credits').addEventListener('click', (e) => {
      if (e.target === this.el('credits')) this.closeCredits();
    });
  }

  /** Capture-phase: keeps Esc/P/Enter from reaching the pause toggle or the splash start shortcut; Tab is trapped on the two controls. */
  private readonly onCreditsKey = (e: KeyboardEvent): void => {
    const body = this.el('credits-body');
    const close = this.el('credits-close');
    if (e.code === 'Escape' || e.code === 'KeyP') { e.stopPropagation(); e.preventDefault(); this.closeCredits(); return; }
    if (e.code === 'Tab') {
      e.stopPropagation();
      e.preventDefault();
      (document.activeElement === close ? body : close).focus();
      return;
    }
    e.stopPropagation(); // keyup is not swallowed so held keys cannot stick
    if (e.code === 'ArrowDown' || e.code === 'PageDown') { body.scrollBy({ top: e.code === 'PageDown' ? body.clientHeight * 0.9 : 60 }); e.preventDefault(); }
    else if (e.code === 'ArrowUp' || e.code === 'PageUp') { body.scrollBy({ top: e.code === 'PageUp' ? -body.clientHeight * 0.9 : -60 }); e.preventDefault(); }
    else if ((e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter') && document.activeElement !== close) e.preventDefault();
  };

  private renderCredits(root: HTMLElement): void {
    const add = (tag: string, text: string, cls?: string): HTMLElement => {
      const n = document.createElement(tag);
      n.textContent = text;
      if (cls) n.className = cls;
      root.appendChild(n);
      return n;
    };
    const link = (p: HTMLElement, url: string, label = url): void => {
      const a = document.createElement('a');
      a.href = url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = label;
      p.appendChild(a);
    };
    add('h3', 'GAME');
    add('p', 'Whisker City. Tim Tim and the city are original to this game.');
    add('h3', 'MODELS THAT NEED ATTRIBUTION');
    const all = buildCredits();
    for (const c of all.filter((x) => x.attribution)) {
      const p = add('p', `"${c.title}" by ${c.author} (${c.licence}, ${c.uses} model${c.uses === 1 ? '' : 's'}). `);
      link(p, c.page);
      if (c.changes) p.appendChild(document.createTextNode(` Changes: ${c.changes}`));
    }
    add('h3', 'FREE-TO-USE ASSET PACKS (CC0)');
    for (const g of GROUP_CREDITS) {
      const p = add('p', `${g.name}: ${g.note}. `);
      link(p, g.url);
    }
    add('h3', 'MORE CC0 MODELS');
    for (const c of all.filter((x) => !x.attribution)) {
      const p = add('p', `${c.title} by ${c.author} `);
      const lic = document.createElement('span');
      lic.className = 'cr-lic';
      lic.textContent = `(${c.licence}) `;
      p.appendChild(lic);
      link(p, c.page, 'source');
    }
  }

  // ----------------------------------------------------------------------- death screen
  /** Full-screen fade + title ("KNOCKED OUT" / "BUSTED"); resolves after ~2 s. */
  showDeath(kind: 'ko' | 'busted', detail: string): Promise<void> {
    const d = this.el('death');
    this.el('death-title').textContent = kind === 'ko' ? 'KNOCKED OUT' : 'BUSTED';
    this.el('death-detail').textContent = detail;
    d.className = kind;
    void d.offsetWidth;
    d.classList.add('show');
    return new Promise((resolve) => {
      window.setTimeout(() => {
        resolve();
        d.classList.remove('show');
        window.setTimeout(() => d.classList.add('hidden'), 600);
      }, 2000);
    });
  }

  // ------------------------------------------------------------------------- minimap
  /** Pre-render roads / blocks / beach once; the radar just blits a moving window of it. */
  private renderMapLayer(): HTMLCanvasElement {
    const [c, g] = makeCanvas(MAP.w * MAP.px, MAP.h * MAP.px);
    const X = (x: number): number => (x - MAP.x0) * MAP.px;
    const Z = (z: number): number => (z - MAP.z0) * MAP.px;
    // sea all round, then the sand island, then the city
    g.fillStyle = '#1b5f7a';
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#6b6a5a';
    g.fillRect(X(-ISLAND_HALF), Z(-ISLAND_HALF), ISLAND_HALF * 2 * MAP.px, ISLAND_HALF * 2 * MAP.px);
    g.fillStyle = '#10202e';
    g.fillRect(X(-HALF), Z(-HALF), HALF * 2 * MAP.px, HALF * 2 * MAP.px);
    // blocks
    g.fillStyle = '#1d3a4c';
    for (let r = 0; r < GRID; r++) {
      for (let col = 0; col < GRID; col++) {
        const x = tileCenterX(col) - TILE / 2;
        const z = tileCenterZ(r) - TILE / 2;
        g.fillRect(X(x) + 2, Z(z) + 2, TILE * MAP.px - 4, TILE * MAP.px - 4);
      }
    }
    // roads
    g.fillStyle = '#7b8aa6';
    const hw = 3.2 * MAP.px;
    for (const t of this.roads.tiles) {
      const cx = X(tileCenterX(t.c));
      const cz = Z(tileCenterZ(t.r));
      g.fillRect(cx - hw, cz - hw, hw * 2, hw * 2);
      if (t.open[0]) g.fillRect(cx - hw, cz - (TILE / 2) * MAP.px, hw * 2, (TILE / 2) * MAP.px);
      if (t.open[2]) g.fillRect(cx - hw, cz, hw * 2, (TILE / 2) * MAP.px);
      if (t.open[1]) g.fillRect(cx, cz - hw, (TILE / 2) * MAP.px, hw * 2);
      if (t.open[3]) g.fillRect(cx - (TILE / 2) * MAP.px, cz - hw, (TILE / 2) * MAP.px, hw * 2);
    }
    return c;
  }

  private readonly blipProviders: MinimapBlipProvider[] = [];

  /**
   * Register a blip source (landmarks, NPCs, traffic ...). Providers run inside `drawMinimap` after the
   * blips already in `MinimapState`. Returns an unsubscribe function.
   */
  addBlipProvider(fn: MinimapBlipProvider): () => void {
    this.blipProviders.push(fn);
    return () => {
      const i = this.blipProviders.indexOf(fn);
      if (i >= 0) this.blipProviders.splice(i, 1);
    };
  }

  drawMinimap(s: MinimapState): void {
    for (const p of this.blipProviders) p(s.blips);
    const g = this.mctx;
    const size = this.minimap.width;
    const half = size / 2;
    const scale = half / RADAR_RANGE;
    const f = forwardOf(s.camYaw);
    // rotate so the camera's forward direction points to the top of the radar
    const theta = -Math.PI / 2 - Math.atan2(f.y, f.x);

    g.save();
    g.clearRect(0, 0, size, size);
    g.beginPath();
    g.arc(half, half, half, 0, Math.PI * 2);
    g.clip();
    g.fillStyle = '#0a1520';
    g.fillRect(0, 0, size, size);

    g.translate(half, half);
    g.rotate(theta);
    g.scale(scale, scale);
    g.translate(-s.playerX, -s.playerZ);
    g.globalAlpha = 0.95;
    g.drawImage(this.mapLayer, MAP.x0, MAP.z0, MAP.w, MAP.h);
    g.globalAlpha = 1;

    const dotR = 2.4; // world units -> constant on-screen size via scale
    const flash = Math.floor(s.time * 6) % 2 === 0;
    for (const b of s.blips) {
      let { x, z } = b;
      const dx = x - s.playerX;
      const dz = z - s.playerZ;
      const d = Math.hypot(dx, dz);
      const edge = RADAR_RANGE - 4;
      if (d > edge) {
        // only nearby fish / people / traffic; cops, targets and landmarks pin to the rim as direction markers
        if (b.kind === 'fish' || b.kind === 'npc' || b.kind === 'hostile' || b.kind === 'car') continue;
        x = s.playerX + (dx / d) * edge;
        z = s.playerZ + (dz / d) * edge;
      }
      g.beginPath();
      switch (b.kind) {
        case 'fish':
          g.fillStyle = '#ffd34a';
          g.arc(x, z, dotR * 0.8, 0, Math.PI * 2);
          break;
        case 'cop':
          g.fillStyle = b.flashing ? (flash ? '#ff2a4a' : '#2a7bff') : '#c04a58';
          g.arc(x, z, b.flashing ? dotR * 1.25 : dotR, 0, Math.PI * 2);
          break;
        case 'ring':
        case 'target':
          g.fillStyle = b.color ?? '#3de8ff';
          g.arc(x, z, dotR * 1.5, 0, Math.PI * 2);
          g.lineWidth = 0.7;
          g.strokeStyle = '#ffffff';
          g.stroke();
          break;
        case 'npc':
          g.fillStyle = b.color ?? '#b9c4d6';
          g.arc(x, z, dotR * 0.6, 0, Math.PI * 2);
          break;
        case 'hostile': // red triangle
          g.fillStyle = b.color ?? '#ff3b3b';
          g.moveTo(x, z - dotR * 1.3);
          g.lineTo(x + dotR * 1.2, z + dotR);
          g.lineTo(x - dotR * 1.2, z + dotR);
          g.closePath();
          break;
        case 'car': // small blue-grey rectangle
          g.fillStyle = b.color ?? '#7fa8ff';
          g.rect(x - dotR * 0.7, z - dotR * 1.1, dotR * 1.4, dotR * 2.2);
          break;
        case 'shop': // orange diamond
          g.fillStyle = b.color ?? '#ff9d2b';
          this.diamond(g, x, z, dotR * 1.6);
          break;
        case 'safe': // cyan house
          g.fillStyle = b.color ?? '#3de8ff';
          g.moveTo(x, z - dotR * 1.6);
          g.lineTo(x + dotR * 1.5, z - dotR * 0.1);
          g.lineTo(x + dotR * 1.1, z - dotR * 0.1);
          g.lineTo(x + dotR * 1.1, z + dotR * 1.2);
          g.lineTo(x - dotR * 1.1, z + dotR * 1.2);
          g.lineTo(x - dotR * 1.1, z - dotR * 0.1);
          g.lineTo(x - dotR * 1.5, z - dotR * 0.1);
          g.closePath();
          break;
        case 'vet': // green plus
          g.fillStyle = b.color ?? '#46e07a';
          g.rect(x - dotR * 0.5, z - dotR * 1.5, dotR, dotR * 3);
          g.rect(x - dotR * 1.5, z - dotR * 0.5, dotR * 3, dotR);
          break;
        case 'garage': // violet hexagon
          g.fillStyle = b.color ?? '#b07cff';
          for (let k = 0; k < 6; k++) {
            const a = (k * Math.PI) / 3;
            const hx = x + Math.cos(a) * dotR * 1.5;
            const hz = z + Math.sin(a) * dotR * 1.5;
            if (k === 0) g.moveTo(hx, hz);
            else g.lineTo(hx, hz);
          }
          g.closePath();
          break;
      }
      g.fill();
      if (b.kind === 'shop' || b.kind === 'safe' || b.kind === 'vet' || b.kind === 'garage') {
        g.lineWidth = 0.5;
        g.strokeStyle = '#0a1520';
        g.stroke();
      }
    }
    g.restore();

    // player arrow (always centre; rotated relative to the camera)
    const ang = Math.atan2(s.facingZ, s.facingX) + theta;
    g.save();
    g.translate(half, half);
    g.rotate(ang + Math.PI / 2);
    g.beginPath();
    g.moveTo(0, -size * 0.045);
    g.lineTo(size * 0.032, size * 0.036);
    g.lineTo(0, size * 0.018);
    g.lineTo(-size * 0.032, size * 0.036);
    g.closePath();
    g.fillStyle = '#ff6ec0';
    g.strokeStyle = '#fff';
    g.lineWidth = 2;
    g.fill();
    g.stroke();
    g.restore();
  }

  private diamond(g: CanvasRenderingContext2D, x: number, z: number, r: number): void {
    g.moveTo(x, z - r);
    g.lineTo(x + r, z);
    g.lineTo(x, z + r);
    g.lineTo(x - r, z);
    g.closePath();
  }
}
