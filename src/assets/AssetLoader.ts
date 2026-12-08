import { RAPIER } from '../systems/Physics';
import type { EngineAdapter } from '../engine/ports/EngineAdapter';

/** Resolve a path relative to the app root (works with Vite `base: './'`). */
export const assetUrl = (path: string): string => `${import.meta.env.BASE_URL}${path}`;

/*
 * ASSET MANIFEST
 * --------------
 * The shipped art is JPEG data with baked black backgrounds, so `scripts/prepare_assets.py`
 * converts it into real transparent PNGs under /game-assets (clean folder names, 512px sprites).
 * Everything here is preloaded through ONE LoadTracker (the engine adds its own textures/models as tasks); `scripts/check_assets.mjs`
 * scans this file and verifies every path exists on disk.
 */
const G = 'game-assets/';
export const TEXTURE_FILES = {
  // Tim Tim
  catFront: `${G}sprites/cat/walk_front_1.png`,
  catThreeQuarter: `${G}sprites/cat/walk_side_1.png`, // the shipped "side_1" art is actually the 3/4 view
  catSide: `${G}sprites/cat/walk_side_2.png`,
  catRear: `${G}sprites/cat/walk_rear.png`,
  catSprint: `${G}sprites/cat/action_sprint.png`,
  catJump: `${G}sprites/cat/action_jump.png`,
  catSwipe: `${G}sprites/cat/action_swipe.png`,
  catBox: `${G}sprites/cat/action_box_hide.png`,
  catDrive: `${G}sprites/cat/action_drive_car.png`,
  // vehicles / npcs
  carRed: `${G}sprites/npcs_vehicles/car_convertible_red.png`,
  carPolice: `${G}sprites/npcs_vehicles/car_police_cruiser.png`,
  copBulldog: `${G}sprites/npcs_vehicles/npc_bulldog_cop.png`,
  // world + collectibles
  diner: `${G}sprites/world_collectibles/building_fish_diner.png`,
  pawStore: `${G}sprites/world_collectibles/building_paw_store.png`,
  palm: `${G}sprites/world_collectibles/prop_palm_tree.png`,
  goldenFish: `${G}sprites/world_collectibles/item_golden_fish.png`,
  yarn: `${G}sprites/world_collectibles/item_yarn_ball.png`,
  milk: `${G}sprites/world_collectibles/item_milk_carton.png`,
  // road tiles
  roadStraight: `${G}textures/roads/road_straight.png`,
  roadIntersection: `${G}textures/roads/road_intersection.png`,
  roadTJunction: `${G}textures/roads/road_tjunction.png`,
  roadCorner: `${G}textures/roads/road_corner.png`,
} as const;
export type TexKey = keyof typeof TEXTURE_FILES;

export const UI_FILES = {
  star: `${G}ui/hud_star.png`,
  bezel: `${G}ui/hud_minimap_bezel.png`,
  heart: `${G}ui/hud_heart.png`,
  bolt: `${G}ui/hud_bolt.png`,
  fishCounter: `${G}ui/hud_fish_counter.png`,
  boneCounter: `${G}ui/hud_bone_counter.png`,
} as const;
export type UiKey = keyof typeof UI_FILES;

export const POSTER_FILE = 'assets/branding/poster_splash.png';
export const PROMO_VIDEO_FILE = 'assets/branding/promo_banner.mp4';
export const REPORT_FILE = `${G}asset_report.json`;

/**
 * The brief names soundtrack.mp3. (The shipped soundtrack.mpeg is a saved web page, not audio, so it is
 * deliberately NOT a candidate: it must never be fetched or published.)
 */
export const SOUNDTRACK_CANDIDATES = ['assets/audio/soundtrack.mp3'] as const;
export const SFX_FILES = {
  meow: 'assets/audio/cat_meow.mp3',
  fish: 'assets/audio/get-fish.mp3',
  bonus: 'assets/audio/game-bonus.mp3',
  horn: 'assets/audio/car-horn.mp3',
  siren: 'assets/audio/police-siren-sound-effect.mp3',
  traffic: 'assets/audio/traffic-in-city.mp3',
  upbeat: 'assets/audio/upbeat-opener.mp3',
} as const;
export type SfxKey = keyof typeof SFX_FILES;

export interface MinimapGeometry {
  cx: number;
  cy: number;
  r: number;
}

export interface LoadedAssets {
  ui: Record<UiKey, HTMLImageElement>;
  poster: HTMLImageElement | null;
  video: HTMLVideoElement | null;
  soundtrack: AudioBuffer | null;
  soundtrackFile: string | null;
  sfx: Partial<Record<SfxKey, AudioBuffer>>;
  minimap: MinimapGeometry;
  /** Human readable list of everything that failed (the game still starts). */
  failures: string[];
}

/** Counts started / finished loading jobs (stand-in for THREE.LoadingManager). */
class LoadTracker {
  onProgress: (url: string, loaded: number, total: number) => void = () => undefined;
  onError: (url: string) => void = () => undefined;
  onLoad: () => void = () => undefined;
  private total = 0;
  private loaded = 0;

  itemStart(_url: string): void {
    this.total++;
  }

  itemError(url: string): void {
    this.onError(url);
  }

  itemEnd(url: string): void {
    this.loaded++;
    this.onProgress(url, this.loaded, this.total);
    if (this.loaded === this.total) this.onLoad();
  }
}

export class AssetLoader {
  readonly manager = new LoadTracker();
  private readonly failures: string[] = [];

  constructor(
    private readonly audioCtx: AudioContext,
    private readonly onProgress: (fraction: number, url: string) => void,
    /** `?test=1`: skip the promo video and audio decode (the AudioManager falls back to synthesised sound). */
    private readonly skipMedia: boolean = new URLSearchParams(window.location.search).get('test') === '1',
  ) {}

  /** Loads media, physics and (through `engine.loadAssets`) the engine's own textures and models. */
  load(engine: EngineAdapter): Promise<LoadedAssets> {
    return new Promise((resolve) => {
      const ui = {} as Record<UiKey, HTMLImageElement>;
      const out: LoadedAssets = {
        ui,
        poster: null,
        video: null,
        soundtrack: null,
        soundtrackFile: null,
        sfx: {},
        minimap: { cx: 0.4993, cy: 0.5459, r: 0.3843 },
        failures: this.failures,
      };

      this.manager.onProgress = (url, loaded, total) => this.onProgress(loaded / total, url);
      this.manager.onError = (url) => {
        if (!this.failures.includes(url)) this.failures.push(url);
      };
      // Every item below calls itemStart synchronously (before any can finish), so onLoad
      // cannot fire early; sequential work (decode, fallbacks) stays inside one item.
      this.manager.onLoad = () => resolve(out);

      engine.loadAssets((name, job) => this.task(name, job));

      const loadImage = (url: string): Promise<HTMLImageElement> =>
        new Promise((res, rej) => {
          const img = new Image();
          img.onload = () => res(img);
          img.onerror = () => rej(new Error(`image ${url}`));
          img.src = url;
        });
      for (const key of Object.keys(UI_FILES) as UiKey[]) {
        ui[key] = new Image();
        this.task(assetUrl(UI_FILES[key]), async () => {
          ui[key] = await loadImage(assetUrl(UI_FILES[key]));
        });
      }
      this.task(assetUrl(POSTER_FILE), async () => {
        out.poster = await loadImage(assetUrl(POSTER_FILE));
      });

      this.task(REPORT_FILE, async () => {
        const res = await fetch(assetUrl(REPORT_FILE));
        const json = (await res.json()) as { 'ui/minimap_geometry'?: MinimapGeometry };
        const g = json['ui/minimap_geometry'];
        if (g) out.minimap = g;
      });

      if (!this.skipMedia) this.loadVideo(out);

      // physics engine (WebAssembly) - must be ready before the Game is constructed
      this.task('physics', () => RAPIER.init());

      if (!this.skipMedia) this.task('soundtrack', async () => {
        for (const file of SOUNDTRACK_CANDIDATES) {
          const buf = await this.fetchDecode(assetUrl(file));
          if (buf) {
            out.soundtrack = buf;
            out.soundtrackFile = file;
            return;
          }
        }
        throw new Error('No decodable soundtrack');
      });
      for (const key of this.skipMedia ? [] : (Object.keys(SFX_FILES) as SfxKey[])) {
        this.task(SFX_FILES[key], async () => {
          const buf = await this.fetchDecode(assetUrl(SFX_FILES[key]));
          if (!buf) throw new Error('decode failed');
          out.sfx[key] = buf;
        });
      }
    });
  }

  /** Wraps an async job in manager.itemStart/itemEnd so errors can never block GAME START. */
  private task(name: string, job: () => Promise<void>): void {
    this.manager.itemStart(name);
    job()
      .catch((e: unknown) => {
        console.warn(`[assets] ${name} failed:`, e);
        this.manager.itemError(name);
      })
      .finally(() => this.manager.itemEnd(name));
  }

  private async fetchDecode(url: string): Promise<AudioBuffer | null> {
    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      const data = await res.arrayBuffer();
      return await this.audioCtx.decodeAudioData(data);
    } catch {
      return null; // e.g. an HTML page saved as .mp3 -> EncodingError
    }
  }

  private loadVideo(out: LoadedAssets): void {
    const url = assetUrl(PROMO_VIDEO_FILE);
    this.manager.itemStart(url);
    const video = document.createElement('video');
    video.muted = true;
    video.loop = true;
    video.playsInline = true;
    video.preload = 'auto';
    let finished = false;
    const finish = (ok: boolean): void => {
      if (finished) return;
      finished = true;
      window.clearTimeout(timer);
      if (ok) out.video = video;
      else this.manager.itemError(url);
      this.manager.itemEnd(url);
    };
    // `canplaythrough` can stall on some browsers: `loadeddata` + a timeout is enough for a preview card.
    const timer = window.setTimeout(() => finish(video.readyState >= 2), 4000);
    video.addEventListener('loadeddata', () => finish(true), { once: true });
    video.addEventListener('error', () => finish(false), { once: true });
    video.src = url;
    video.load();
  }
}
