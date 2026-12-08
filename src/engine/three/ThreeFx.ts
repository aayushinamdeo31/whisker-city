import * as THREE from 'three';
import type { Vec3 } from '../../core/math';
import { radialTexture } from './textures';
import type { FxPort, PuffSpec } from '../ports/FxPort';
import { Particles } from './Particles';
import { SkidMarks } from './SkidMarks';

const MAX_TRACERS = 32;
const TRACER_LIFE = 0.09;
const FLASHES = 4;
const BLASTS = 4;
const BLAST_LIFE = 0.45;

/**
 * three implementation of FxPort: pooled tracers (one LineSegments buffer), muzzle flash and blast sprites,
 * billboard particles (sparks, dust, bursts) and tyre marks. All pooled; no per-call allocation.
 */
export class ThreeFx implements FxPort {
  readonly particles: Particles;
  private readonly skids: SkidMarks;
  private readonly lines: THREE.LineSegments;
  private readonly pos = new Float32Array(MAX_TRACERS * 6);
  private readonly col = new Float32Array(MAX_TRACERS * 6);
  private readonly base = new Float32Array(MAX_TRACERS * 3);
  private readonly age = new Float32Array(MAX_TRACERS).fill(TRACER_LIFE);
  private tracerCursor = 0;
  private readonly flashes: { s: THREE.Sprite; t: number }[] = [];
  private flashCursor = 0;
  private readonly blasts: { s: THREE.Sprite; t: number; r: number }[] = [];
  private blastCursor = 0;

  constructor(scene: THREE.Scene) {
    this.particles = new Particles(scene);
    this.skids = new SkidMarks(scene);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 8;
    scene.add(this.lines);

    const tex = radialTexture('rgba(255,236,170,1)', 'rgba(255,140,40,0)');
    for (let i = 0; i < FLASHES; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
      s.visible = false;
      s.renderOrder = 9;
      scene.add(s);
      this.flashes.push({ s, t: 0 });
    }
    const btex = radialTexture('rgba(255,230,160,0.95)', 'rgba(255,90,20,0)');
    for (let i = 0; i < BLASTS; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: btex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
      s.visible = false;
      s.renderOrder = 9;
      scene.add(s);
      this.blasts.push({ s, t: 0, r: 1 });
    }
  }

  tracer(a: Vec3, b: Vec3, color = 0xffe8a0): void {
    const i = this.tracerCursor;
    this.tracerCursor = (i + 1) % MAX_TRACERS;
    const p = this.pos;
    p[i * 6] = a.x;
    p[i * 6 + 1] = a.y;
    p[i * 6 + 2] = a.z;
    p[i * 6 + 3] = b.x;
    p[i * 6 + 4] = b.y;
    p[i * 6 + 5] = b.z;
    this.base[i * 3] = ((color >> 16) & 255) / 255;
    this.base[i * 3 + 1] = ((color >> 8) & 255) / 255;
    this.base[i * 3 + 2] = (color & 255) / 255;
    this.age[i] = 0;
  }

  muzzleFlash(at: Vec3, _dirYaw: number, size = 0.55): void {
    const f = this.flashes[this.flashCursor] as { s: THREE.Sprite; t: number };
    this.flashCursor = (this.flashCursor + 1) % FLASHES;
    f.s.position.set(at.x, at.y, at.z);
    f.s.scale.setScalar(size);
    f.s.visible = true;
    f.t = 0.07;
  }

  sparks(at: Vec3, count: number, color: number): void {
    this.particles.burst(at, count, color, 2.6, true, 10);
  }

  explosion(at: Vec3, radius: number): void {
    const b = this.blasts[this.blastCursor] as { s: THREE.Sprite; t: number; r: number };
    this.blastCursor = (this.blastCursor + 1) % BLASTS;
    b.s.position.set(at.x, at.y, at.z);
    b.s.visible = true;
    b.t = BLAST_LIFE;
    b.r = radius;
    b.s.scale.setScalar(0.5);
  }

  dust(at: Vec3, count: number): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      this.particles.trail(at, { x: Math.cos(a) * 0.6, y: 0.4, z: Math.sin(a) * 0.6 }, 0xc8c0b0);
    }
  }

  skid(at: Vec3, yaw: number, width: number, _strength: number, length = 0.6): void {
    this.skids.stamp(at.x, at.z, yaw, width, length);
  }

  burst(at: Vec3, count: number, color: number, speed = 3, additive = false, gravity = 9): void {
    this.particles.burst(at, count, color, speed, additive, gravity);
  }

  puff(p: PuffSpec): void {
    this.particles.emit(p);
  }

  update(dt: number): void {
    this.particles.update(dt);
    let dirty = false;
    for (let i = 0; i < MAX_TRACERS; i++) {
      const a = this.age[i] as number;
      if (a >= TRACER_LIFE) {
        if (this.col[i * 6] !== 0 || this.col[i * 6 + 3] !== 0) {
          this.col.fill(0, i * 6, i * 6 + 6);
          dirty = true;
        }
        continue;
      }
      this.age[i] = a + dt;
      const k = Math.max(0, 1 - (a + dt) / TRACER_LIFE);
      for (let v = 0; v < 2; v++) {
        // the muzzle end is dimmer, so the streak reads as moving away
        const fade = v === 0 ? k * 0.35 : k;
        this.col[i * 6 + v * 3] = (this.base[i * 3] as number) * fade;
        this.col[i * 6 + v * 3 + 1] = (this.base[i * 3 + 1] as number) * fade;
        this.col[i * 6 + v * 3 + 2] = (this.base[i * 3 + 2] as number) * fade;
      }
      dirty = true;
    }
    if (dirty) {
      this.lines.geometry.attributes['position']!.needsUpdate = true;
      this.lines.geometry.attributes['color']!.needsUpdate = true;
    }
    for (const f of this.flashes) {
      if (!f.s.visible) continue;
      f.t -= dt;
      if (f.t <= 0) f.s.visible = false;
    }
    for (const b of this.blasts) {
      if (!b.s.visible) continue;
      b.t -= dt;
      if (b.t <= 0) {
        b.s.visible = false;
        continue;
      }
      const k = 1 - b.t / BLAST_LIFE;
      b.s.scale.setScalar(0.5 + b.r * 1.6 * Math.sqrt(k));
      (b.s.material as THREE.SpriteMaterial).opacity = 1 - k;
    }
  }
}
