import type { LoadedAssets, SfxKey } from '../assets/AssetLoader';

export type MusicMode = 'roam' | 'chase';

interface Track {
  buffer: AudioBuffer;
  loopStart: number;
  loopEnd: number;
  volume: number;
}

/** Section boundaries of "Nine Lives at Speed" (soundtrack.mp3), in seconds. */
const ROAM_SECTION: [number, number] = [0, 48];
const CHASE_SECTION: [number, number] = [48, 112];
const FADE = 1.6;

/**
 * Web Audio manager.
 *  - Music: ONE decoded soundtrack buffer, two looping AudioBufferSourceNodes (loopStart/loopEnd =
 *    0-48 s roam, 48-112 s chase), each through its own GainNode, crossfaded on wanted-level changes.
 *    If the soundtrack file is missing/undecodable the manager falls back to the traffic bed (roam)
 *    and "upbeat opener" (chase) so the game is never silent.
 *  - A lowpass BiquadFilter on the music bus muffles the mix while driving ("radio in the car").
 *  - SFX: file based (meow, fish, bonus, horn, siren loop) plus tiny procedural blips/noise.
 */
export class AudioManager {
  readonly ctx: AudioContext;
  usingFallback = false;
  muted = false;

  private readonly master: GainNode;
  private readonly musicFilter: BiquadFilterNode;
  private readonly musicBus: GainNode;
  private readonly sfxBus: GainNode;
  private readonly modeGain: Record<MusicMode, GainNode>;
  private readonly modeSource: Partial<Record<MusicMode, AudioBufferSourceNode>> = {};
  private tracks: Partial<Record<MusicMode, Track>> = {};
  private mode: MusicMode | null = null;
  private buffers: LoadedAssets['sfx'] = {};
  private noiseBuf: AudioBuffer | null = null;

  private sirenGain: GainNode | null = null;
  private sirenSource: AudioBufferSourceNode | null = null;
  private engineOsc: OscillatorNode[] = [];
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;

  constructor() {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.connect(this.ctx.destination);
    this.musicFilter = this.ctx.createBiquadFilter();
    this.musicFilter.type = 'lowpass';
    this.musicFilter.frequency.value = 22000;
    this.musicFilter.Q.value = 0.7;
    this.musicBus = this.ctx.createGain();
    this.musicBus.gain.value = 0.62;
    this.musicBus.connect(this.musicFilter).connect(this.master);
    this.sfxBus = this.ctx.createGain();
    this.sfxBus.gain.value = 0.9;
    this.sfxBus.connect(this.master);
    this.modeGain = { roam: this.ctx.createGain(), chase: this.ctx.createGain() };
    for (const g of Object.values(this.modeGain)) {
      g.gain.value = 0;
      g.connect(this.musicBus);
    }
  }

  /** Decoded buffers come from the AssetLoader; picks the real soundtrack or the fallback pair. */
  attach(assets: LoadedAssets): void {
    this.buffers = assets.sfx;
    const st = assets.soundtrack;
    if (st && st.duration > ROAM_SECTION[1] + 4) {
      this.tracks.roam = { buffer: st, loopStart: ROAM_SECTION[0], loopEnd: ROAM_SECTION[1], volume: 1 };
      this.tracks.chase = {
        buffer: st,
        loopStart: CHASE_SECTION[0],
        loopEnd: Math.min(CHASE_SECTION[1], st.duration),
        volume: 1,
      };
    } else {
      this.usingFallback = true;
      const bed = assets.sfx.traffic;
      const up = assets.sfx.upbeat;
      if (bed) this.tracks.roam = { buffer: bed, loopStart: 0, loopEnd: bed.duration, volume: 0.8 };
      if (up) this.tracks.chase = { buffer: up, loopStart: 0, loopEnd: up.duration, volume: 1 };
      // a single usable file serves both states
      this.tracks.roam ??= this.tracks.chase;
      this.tracks.chase ??= this.tracks.roam;
    }
    const siren = assets.sfx.siren;
    if (siren) {
      this.sirenGain = this.ctx.createGain();
      this.sirenGain.gain.value = 0;
      this.sirenGain.connect(this.sfxBus);
      this.sirenSource = this.ctx.createBufferSource();
      this.sirenSource.buffer = siren;
      this.sirenSource.loop = true;
      this.sirenSource.connect(this.sirenGain);
    }
  }

  /** Must be called from a user gesture (the GAME START click). */
  async unlock(): Promise<void> {
    if (this.ctx.state !== 'running') await this.ctx.resume();
    this.sirenSource?.start();
    this.setupEngine();
  }

  startMusic(): void {
    this.setMode('roam', true);
  }

  setMode(mode: MusicMode, immediate = false): void {
    if (mode === this.mode) return;
    const prev = this.mode;
    this.mode = mode;
    const track = this.tracks[mode];
    const now = this.ctx.currentTime;
    const fade = immediate ? 0.05 : FADE;

    if (track) {
      const old = this.modeSource[mode];
      if (old) this.stopSource(old, now + fade);
      const src = this.ctx.createBufferSource();
      src.buffer = track.buffer;
      src.loop = true;
      src.loopStart = track.loopStart;
      src.loopEnd = track.loopEnd;
      src.connect(this.modeGain[mode]);
      src.start(0, track.loopStart); // each section always restarts at its own beginning
      this.modeSource[mode] = src;
      this.ramp(this.modeGain[mode], track.volume, fade, now);
    }
    if (prev) {
      this.ramp(this.modeGain[prev], 0, fade, now);
      const s = this.modeSource[prev];
      if (s) this.stopSource(s, now + fade + 0.1);
      this.modeSource[prev] = undefined;
    }
  }

  /** Muffle the music while Tim Tim is behind the wheel. */
  setDriving(driving: boolean): void {
    const f = this.musicFilter.frequency;
    f.cancelScheduledValues(this.ctx.currentTime);
    f.setTargetAtTime(driving ? 1100 : 22000, this.ctx.currentTime, 0.25);
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    this.master.gain.setTargetAtTime(this.muted ? 0 : 1, this.ctx.currentTime, 0.05);
    return this.muted;
  }

  setPaused(paused: boolean): void {
    if (paused) void this.ctx.suspend();
    else void this.ctx.resume();
  }

  /** 0..1 siren loudness (distance based). */
  setSiren(level: number): void {
    if (this.sirenGain) this.sirenGain.gain.setTargetAtTime(level * 0.55, this.ctx.currentTime, 0.12);
  }

  setEngine(on: boolean, speedNorm: number): void {
    if (!this.engineGain || !this.engineFilter) return;
    const t = this.ctx.currentTime;
    this.engineGain.gain.setTargetAtTime(on ? 0.05 + speedNorm * 0.07 : 0, t, 0.1);
    const base = 48 + speedNorm * 120;
    this.engineOsc[0]?.frequency.setTargetAtTime(base, t, 0.08);
    this.engineOsc[1]?.frequency.setTargetAtTime(base * 1.5, t, 0.08);
    this.engineFilter.frequency.setTargetAtTime(380 + speedNorm * 900, t, 0.1);
  }

  play(key: SfxKey, volume = 1, rate = 1): void {
    const buf = this.buffers[key];
    if (!buf || this.ctx.state !== 'running') return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const g = this.ctx.createGain();
    g.gain.value = volume;
    src.connect(g).connect(this.sfxBus);
    src.start();
  }

  blip(freq: number, dur = 0.12, type: OscillatorType = 'square', volume = 0.12, slideTo?: number): void {
    if (this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(volume, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.sfxBus);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  noise(dur = 0.2, volume = 0.25, highpass = 600): void {
    if (this.ctx.state !== 'running') return;
    if (!this.noiseBuf) {
      this.noiseBuf = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = highpass;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(volume, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(hp).connect(g).connect(this.sfxBus);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  // ------------------------------------------------------------------------- internals
  private setupEngine(): void {
    if (this.engineGain) return;
    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineFilter = this.ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 400;
    this.engineFilter.connect(this.engineGain).connect(this.sfxBus);
    for (const type of ['sawtooth', 'square'] as OscillatorType[]) {
      const o = this.ctx.createOscillator();
      o.type = type;
      o.frequency.value = 50;
      o.connect(this.engineFilter);
      o.start();
      this.engineOsc.push(o);
    }
  }

  private ramp(g: GainNode, to: number, dur: number, now: number): void {
    g.gain.cancelScheduledValues(now);
    g.gain.setValueAtTime(g.gain.value, now);
    g.gain.linearRampToValueAtTime(to, now + dur);
  }

  private stopSource(src: AudioBufferSourceNode, at: number): void {
    try {
      src.stop(at);
    } catch {
      /* already stopped */
    }
  }
}
