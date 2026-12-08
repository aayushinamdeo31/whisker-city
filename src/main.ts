import './style.css';
import { AssetLoader, PROMO_VIDEO_FILE, POSTER_FILE, assetUrl, type LoadedAssets } from './assets/AssetLoader';
import { Game, type StartMode } from './core/Game';
import { mulberry32 } from './core/util';
import { createEngine } from './engine';
import { SettingsSlice, resolveQuality } from './features/save';
import { AudioManager } from './systems/AudioManager';
import { InputManager } from './systems/InputManager';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

/**
 * Boot flow:
 *   poster + promo preview -> loading progress bar -> world is built behind the splash
 *   -> pulsing GAME START (click unlocks the AudioContext, fades the splash, starts the roam loop).
 */
async function boot(): Promise<void> {
  // ---- test mode (docs/LLD.md §12.2): ?test=1 = fast & deterministic; ?step=fixed = frame loop paused, drive via debug 'advance'
  const qs = new URLSearchParams(window.location.search);
  const testMode = qs.get('test') === '1';
  const stepFixed = qs.get('step') === 'fixed';
  if (testMode) {
    if (!qs.get('quality')) {
      qs.set('quality', 'low'); // low tier: no shadows, no antialias, small caps (resolveQuality reads the URL)
      history.replaceState(null, '', `${window.location.pathname}?${qs.toString()}`);
    }
    const rng = mulberry32(20260101); // Math.random is used widely; one seeded source makes runs repeatable
    Math.random = rng;
  }
  const canvas = $<HTMLCanvasElement>('game');
  const settings = new SettingsSlice();
  settings.load();
  const quality = resolveQuality(settings);
  // ?engine= selects the rendering backend (ADR-002); only 'three' exists until M3 (createEngine warns + falls back)
  const engine = createEngine(qs.get('engine'), canvas, quality);

  // splash art shows immediately (it is also preloaded through the manager below)
  $('splash-poster').style.backgroundImage = `url("${assetUrl(POSTER_FILE)}")`;

  const audio = new AudioManager();
  const input = new InputManager(canvas);

  const bar = $('load-bar');
  const text = $('load-text');
  const setProgress = (f: number): void => {
    const pct = Math.round(Math.min(1, f) * 100);
    bar.style.width = `${pct}%`;
    text.textContent = `Loading… ${pct}%`;
  };

  const loader = new AssetLoader(audio.ctx, (f) => setProgress(f));
  const assets = await loader.load(engine);
  setProgress(1);
  if (!testMode) setupPromo(assets); // test mode: no promo video playback
  audio.attach(assets);
  if (!testMode) reportProblems(assets, audio); // test mode skips media on purpose

  text.textContent = 'Building Whisker City…';
  await new Promise((r) => requestAnimationFrame(() => r(null))); // let the bar paint before the heavy build
  const game = new Game(engine, assets, audio, input, settings);
  (window as unknown as { __whisker?: Game }).__whisker = game; // handy for debugging in the console
  (game as unknown as { ready: Promise<boolean> }).ready = Promise.resolve(true); // test mode: world is built

  const onResize = (): void => game.resize(window.innerWidth, window.innerHeight);
  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', onResize);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) game.setPaused(true);
  });
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyM' && game.running) {
      game.hud.toast(audio.toggleMute() ? 'Sound off' : 'Sound on', 900);
      game.persistSettings();
    }
  });

  let lastNow = -1;
  engine.setAnimationLoop((now: number) => {
    if (stepFixed) return; // tests step the simulation with debug.call('advance', seconds)
    const dt = lastNow < 0 ? 0 : (now - lastNow) / 1000;
    lastNow = now;
    game.frame(Math.min(dt, 0.05));
  });

  // ready: enable + pulse GAME START
  $('loading').style.opacity = '0.65';
  text.textContent = 'Ready!';
  const start = $<HTMLButtonElement>('start-btn');
  start.disabled = false;
  start.classList.add('ready');
  let started = false;
  // one owner of the start flow: the menu buttons (HUDManager.showMainMenu) and Enter/Space all land here
  const begin = async (mode: StartMode): Promise<void> => {
    if (started) return;
    started = true;
    start.disabled = true;
    await audio.unlock(); // a user gesture: unlocks the browser AudioContext
    audio.startMusic(); // free-roam loop (0:00-0:48 of the soundtrack)
    const splash = $('splash');
    if (testMode) splash.classList.add('hidden'); // no splash animation
    splash.classList.add('fade');
    window.setTimeout(() => {
      splash.classList.add('hidden');
      assets.video?.pause();
    }, 950);
    game.start(mode);
    canvas.focus();
  };
  game.showMenu((mode) => void begin(mode));
  window.addEventListener('keydown', (e) => {
    if ((e.target as HTMLElement | null)?.tagName === 'BUTTON') return; // a focused button handles its own click
    if (!started && (e.code === 'Enter' || e.code === 'Space') && !start.disabled) {
      e.preventDefault();
      void begin(game.defaultStartMode);
    }
  });
}

/** Promo banner: shipped as an .mp4, shown as a small toggleable preview card in the corner. */
function setupPromo(assets: LoadedAssets): void {
  const card = $('promo-card');
  const toggle = $<HTMLButtonElement>('promo-toggle');
  const slot = $<HTMLVideoElement>('promo-video');
  const video = assets.video;
  if (!video) {
    toggle.classList.add('hidden');
    return;
  }
  video.id = 'promo-video';
  slot.replaceWith(video);
  const show = (on: boolean): void => {
    card.classList.toggle('hidden', !on);
    toggle.setAttribute('aria-pressed', String(on));
    toggle.textContent = on ? '■ Hide promo' : '▶ Promo';
    if (on) void video.play().catch(() => undefined);
    else video.pause();
  };
  toggle.addEventListener('click', () => show(card.classList.contains('hidden')));
  show(true);
}

/** Never block GAME START on a failed asset, but tell the player (and the console) what is missing. */
function reportProblems(assets: LoadedAssets, audio: AudioManager): void {
  const notes: string[] = [];
  if (audio.usingFallback) {
    notes.push('soundtrack.mp3 is missing or not valid audio: using the fallback city bed + upbeat opener instead.');
  }
  const failed = assets.failures.filter((f) => !/soundtrack/.test(f));
  if (failed.length) notes.push(`Could not load: ${failed.map((f) => f.split('/').pop()).join(', ')}`);
  if (!assets.video) notes.push(`${PROMO_VIDEO_FILE.split('/').pop()} could not be played.`);
  if (notes.length) {
    $('load-warnings').textContent = notes.join('  ·  ');
    console.warn('[Whisker City]', notes.join('\n'));
  }
}

boot().catch((err: unknown) => {
  console.error(err);
  const t = document.getElementById('load-text');
  if (t) t.textContent = `Failed to start: ${err instanceof Error ? err.message : String(err)}`;
});
