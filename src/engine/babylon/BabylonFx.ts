import { Constants } from '@babylonjs/core/Engines/constants';
import { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { PlaneBuilder } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import type { Scene } from '@babylonjs/core/scene';
import type { Vec3 } from '../../core/math';
import type { FxPort, PuffSpec } from '../ports/FxPort';
import './imports';

Effect.ShadersStore['wcFxVertexShader'] = `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
attribute vec4 color;
uniform mat4 viewProjection;
varying vec2 vUv;
varying vec4 vColor;
void main() {
  vUv = uv;
  vColor = color;
  gl_Position = viewProjection * vec4(position, 1.0);
}`;
Effect.ShadersStore['wcFxFragmentShader'] = `
precision highp float;
varying vec2 vUv;
varying vec4 vColor;
uniform float uSoft;
void main() {
  vec2 c = vUv - 0.5;
  float r = length(c) * 2.0;
  float a = mix(1.0, smoothstep(1.0, 0.0, r), uSoft);
  gl_FragColor = vec4(vColor.rgb, vColor.a * a);
}`;

const MAX_TRACERS = 32;
const TRACER_LIFE = 0.09;
const BLAST_LIFE = 0.45;
const SKIDS = 900;

/** One pool of camera-facing quads drawn in a single call (CPU-updated each frame, no allocation). */
class QuadPool {
  readonly mesh: Mesh;
  readonly pos: Float32Array;
  readonly col: Float32Array;
  private readonly px: Float32Array;
  private readonly py: Float32Array;
  private readonly pz: Float32Array;
  private readonly vx: Float32Array;
  private readonly vy: Float32Array;
  private readonly vz: Float32Array;
  private readonly life: Float32Array;
  private readonly maxLife: Float32Array;
  private readonly s0: Float32Array;
  private readonly s1: Float32Array;
  private readonly op: Float32Array;
  private readonly grav: Float32Array;
  private readonly cr: Float32Array;
  private readonly cg: Float32Array;
  private readonly cb: Float32Array;
  private cursor = 0;

  constructor(scene: Scene, readonly size: number, additive: boolean, soft: number) {
    this.pos = new Float32Array(size * 12);
    this.col = new Float32Array(size * 16);
    const uv = new Float32Array(size * 8);
    const idx = new Uint32Array(size * 6);
    for (let i = 0; i < size; i++) {
      uv.set([0, 0, 1, 0, 1, 1, 0, 1], i * 8);
      idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
    }
    this.px = new Float32Array(size); this.py = new Float32Array(size); this.pz = new Float32Array(size);
    this.vx = new Float32Array(size); this.vy = new Float32Array(size); this.vz = new Float32Array(size);
    this.life = new Float32Array(size); this.maxLife = new Float32Array(size).fill(1);
    this.s0 = new Float32Array(size); this.s1 = new Float32Array(size); this.op = new Float32Array(size);
    this.grav = new Float32Array(size);
    this.cr = new Float32Array(size); this.cg = new Float32Array(size); this.cb = new Float32Array(size);
    this.mesh = new Mesh('fxquads', scene);
    const vd = new VertexData();
    vd.positions = this.pos;
    vd.uvs = uv;
    vd.colors = this.col;
    vd.indices = idx;
    vd.applyToMesh(this.mesh, true);
    const mat = new ShaderMaterial('fxmat', scene, { vertex: 'wcFx', fragment: 'wcFx' }, {
      attributes: ['position', 'uv', 'color'],
      uniforms: ['viewProjection', 'uSoft'],
      needAlphaBlending: true,
    });
    mat.setFloat('uSoft', soft);
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    mat.alphaMode = additive ? Constants.ALPHA_ADD : Constants.ALPHA_COMBINE;
    this.mesh.material = mat;
    this.mesh.isPickable = false;
    this.mesh.alwaysSelectAsActiveMesh = true;
    this.mesh.renderingGroupId = 1;
    this.mesh.applyFog = false;
  }

  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size0: number, size1: number, color: number, opacity: number, gravity: number): void {
    const i = this.cursor;
    this.cursor = (i + 1) % this.size;
    this.px[i] = x; this.py[i] = y; this.pz[i] = z;
    this.vx[i] = vx; this.vy[i] = vy; this.vz[i] = vz;
    this.life[i] = this.maxLife[i] = life;
    this.s0[i] = size0; this.s1[i] = size1; this.op[i] = opacity; this.grav[i] = gravity;
    this.cr[i] = ((color >> 16) & 255) / 255;
    this.cg[i] = ((color >> 8) & 255) / 255;
    this.cb[i] = (color & 255) / 255;
  }

  /** Advance, then rebuild quads facing the camera (right/up in world space). */
  update(dt: number, rx: number, ry: number, rz: number, ux: number, uy: number, uz: number): void {
    const pos = this.pos;
    const col = this.col;
    for (let i = 0; i < this.size; i++) {
      const o = i * 12;
      const c = i * 16;
      if (this.life[i]! <= 0) {
        if (col[c + 3] !== 0) {
          for (let k = 0; k < 4; k++) col[c + k * 4 + 3] = 0;
          pos.fill(0, o, o + 12);
        }
        continue;
      }
      this.life[i]! -= dt;
      const life = this.life[i]!;
      if (life <= 0) {
        for (let k = 0; k < 4; k++) col[c + k * 4 + 3] = 0;
        pos.fill(0, o, o + 12);
        continue;
      }
      const t = 1 - life / this.maxLife[i]!;
      this.vy[i]! -= this.grav[i]! * dt;
      this.px[i]! += this.vx[i]! * dt;
      this.py[i]! += this.vy[i]! * dt;
      this.pz[i]! += this.vz[i]! * dt;
      if (this.py[i]! < 0.05 && this.grav[i]! > 0) {
        this.py[i] = 0.05;
        this.vx[i]! *= 0.3; this.vy[i]! *= 0.3; this.vz[i]! *= 0.3;
      }
      const e = t * t;
      const s = (this.s0[i]! + (this.s1[i]! - this.s0[i]!) * e) * 0.5;
      const a = this.op[i]! * (1 - t) * (1 - t * 0.3);
      const x = this.px[i]!;
      const y = this.py[i]!;
      const z = this.pz[i]!;
      // corners: (-1,-1) (1,-1) (1,1) (-1,1)
      pos[o] = x + (-rx - ux) * s; pos[o + 1] = y + (-ry - uy) * s; pos[o + 2] = z + (-rz - uz) * s;
      pos[o + 3] = x + (rx - ux) * s; pos[o + 4] = y + (ry - uy) * s; pos[o + 5] = z + (rz - uz) * s;
      pos[o + 6] = x + (rx + ux) * s; pos[o + 7] = y + (ry + uy) * s; pos[o + 8] = z + (rz + uz) * s;
      pos[o + 9] = x + (-rx + ux) * s; pos[o + 10] = y + (-ry + uy) * s; pos[o + 11] = z + (-rz + uz) * s;
      for (let k = 0; k < 4; k++) {
        col[c + k * 4] = this.cr[i]!;
        col[c + k * 4 + 1] = this.cg[i]!;
        col[c + k * 4 + 2] = this.cb[i]!;
        col[c + k * 4 + 3] = a;
      }
    }
    this.mesh.updateVerticesData(VertexBuffer.PositionKind, pos, false, false);
    this.mesh.updateVerticesData(VertexBuffer.ColorKind, col, false, false);
  }
}

const _right = new Vector3();
const _up = new Vector3();
const _q = new Quaternion();
const _m = new Matrix();
const _ps = new Vector3();
const _pp = new Vector3();
const Y = new Vector3(0, 1, 0);

/**
 * Babylon implementation of FxPort: two pooled billboard-quad meshes (soft additive + soft alpha) cover sparks, dust,
 * smoke, muzzle flashes and blasts; tracers are stretched quads in the additive pool; tyre marks are one thin-instanced plane.
 */
export class BabylonFx implements FxPort {
  private readonly add: QuadPool;
  private readonly alpha: QuadPool;
  private readonly tracers: QuadPool;
  private readonly tA = new Float32Array(MAX_TRACERS * 3);
  private readonly tB = new Float32Array(MAX_TRACERS * 3);
  private readonly tAge = new Float32Array(MAX_TRACERS).fill(TRACER_LIFE);
  private readonly tCol = new Float32Array(MAX_TRACERS * 3);
  private tCursor = 0;
  private readonly skidMesh: Mesh;
  private readonly skidBuf = new Float32Array(SKIDS * 16);
  private skidCursor = 0;

  constructor(private readonly scene: Scene) {
    this.add = new QuadPool(scene, 200, true, 1);
    this.alpha = new QuadPool(scene, 140, false, 1);
    this.tracers = new QuadPool(scene, MAX_TRACERS, true, 0);
    const base = PlaneBuilder.CreatePlane('skid', { size: 1 }, scene);
    base.rotation.x = Math.PI / 2; // lie flat
    base.bakeCurrentTransformIntoVertices();
    const mat = new StandardMaterial('skidmat', scene);
    mat.diffuseColor = new Color3(0.14, 0.1, 0.1);
    mat.specularColor = Color3.Black();
    mat.alpha = 0.32;
    mat.disableLighting = true;
    mat.emissiveColor = new Color3(0.03, 0.02, 0.02);
    mat.zOffset = -2;
    mat.disableDepthWrite = true;
    base.material = mat;
    base.isPickable = false;
    base.alwaysSelectAsActiveMesh = true;
    base.thinInstanceSetBuffer('matrix', this.skidBuf, 16, false);
    this.skidMesh = base;
    // all slots start collapsed
    for (let i = 0; i < SKIDS; i++) this.skidBuf[i * 16] = this.skidBuf[i * 16 + 5] = this.skidBuf[i * 16 + 10] = 0;
    for (let i = 0; i < SKIDS; i++) this.skidBuf[i * 16 + 15] = 1;
  }

  tracer(a: Vec3, b: Vec3, color = 0xffe8a0): void {
    const i = this.tCursor;
    this.tCursor = (i + 1) % MAX_TRACERS;
    this.tA[i * 3] = a.x; this.tA[i * 3 + 1] = a.y; this.tA[i * 3 + 2] = a.z;
    this.tB[i * 3] = b.x; this.tB[i * 3 + 1] = b.y; this.tB[i * 3 + 2] = b.z;
    this.tCol[i * 3] = ((color >> 16) & 255) / 255;
    this.tCol[i * 3 + 1] = ((color >> 8) & 255) / 255;
    this.tCol[i * 3 + 2] = (color & 255) / 255;
    this.tAge[i] = 0;
  }

  muzzleFlash(at: Vec3, _dirYaw: number, size = 0.55): void {
    this.add.emit(at.x, at.y, at.z, 0, 0, 0, 0.07, size, size, 0xffd070, 1.4, 0);
  }

  sparks(at: Vec3, count: number, color: number): void {
    this.burst(at, count, color, 2.6, true, 10);
  }

  explosion(at: Vec3, radius: number): void {
    this.add.emit(at.x, at.y, at.z, 0, 0, 0, BLAST_LIFE, 0.5, 0.5 + radius * 1.6, 0xffa040, 1.2, 0);
    this.add.emit(at.x, at.y + 0.3, at.z, 0, 0.5, 0, BLAST_LIFE * 0.8, 0.3, radius * 1.1, 0xffe8b0, 1.2, 0);
  }

  dust(at: Vec3, count: number): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      this.alpha.emit(at.x, at.y, at.z, Math.cos(a) * 0.6, 0.4, Math.sin(a) * 0.6, 0.35, 0.18, 0.45, 0xc8c0b0, 0.35, 0);
    }
  }

  skid(at: Vec3, yaw: number, width: number, _strength: number, length = 0.6): void {
    Quaternion.RotationAxisToRef(Y, yaw, _q);
    _ps.set(width, 1, length);
    _pp.set(at.x, 0.025, at.z);
    Matrix.ComposeToRef(_ps, _q, _pp, _m);
    this.skidMesh.thinInstanceSetMatrixAt(this.skidCursor, _m, true);
    this.skidCursor = (this.skidCursor + 1) % SKIDS;
  }

  burst(at: Vec3, count: number, color: number, speed = 3, additive = false, gravity = 9): void {
    const pool = additive ? this.add : this.alpha;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.4 + Math.random() * 0.8);
      pool.emit(at.x, at.y, at.z, Math.cos(a) * s, 1.5 + Math.random() * speed * 0.6, Math.sin(a) * s, 0.5 + Math.random() * 0.4, 0.45, 0.12, color, 0.95, gravity);
    }
  }

  puff(p: PuffSpec): void {
    this.alpha.emit(p.pos.x, p.pos.y, p.pos.z, p.vel.x, p.vel.y, p.vel.z, p.life, p.size0, p.size1, p.color, p.opacity, 0);
  }

  update(dt: number): void {
    const cam = this.scene.activeCamera;
    if (!cam) return;
    cam.getViewMatrix().invertToRef(_m);
    // camera basis from the inverse view matrix: row 0 = right, row 1 = up
    const m = _m.m;
    _right.set(m[0]!, m[1]!, m[2]!);
    _up.set(m[4]!, m[5]!, m[6]!);
    this.add.update(dt, _right.x, _right.y, _right.z, _up.x, _up.y, _up.z);
    this.alpha.update(dt, _right.x, _right.y, _right.z, _up.x, _up.y, _up.z);
    this.updateTracers(dt, cam.globalPosition);
  }

  private updateTracers(dt: number, eye: Vector3): void {
    const pool = this.tracers;
    // tracers re-emit every frame as one-frame quads (life > 0 only for this frame): feed the pool arrays directly
    const posArr = pool.pos;
    const colArr = pool.col;
    for (let i = 0; i < MAX_TRACERS; i++) {
      const o = i * 12;
      const c = i * 16;
      const age = this.tAge[i]!;
      if (age >= TRACER_LIFE) {
        if (colArr[c + 3] !== 0) {
          for (let k = 0; k < 4; k++) colArr[c + k * 4 + 3] = 0;
          posArr.fill(0, o, o + 12);
        }
        continue;
      }
      this.tAge[i] = age + dt;
      const k = Math.max(0, 1 - (age + dt) / TRACER_LIFE);
      const ax = this.tA[i * 3]!, ay = this.tA[i * 3 + 1]!, az = this.tA[i * 3 + 2]!;
      const bx = this.tB[i * 3]!, by = this.tB[i * 3 + 1]!, bz = this.tB[i * 3 + 2]!;
      // side vector = normalize(cross(dir, toEye)) * halfWidth
      const dx = bx - ax, dy = by - ay, dz = bz - az;
      const ex = eye.x - (ax + bx) / 2, ey = eye.y - (ay + by) / 2, ez = eye.z - (az + bz) / 2;
      let sx = dy * ez - dz * ey, sy = dz * ex - dx * ez, sz = dx * ey - dy * ex;
      const sl = Math.hypot(sx, sy, sz) || 1;
      const w = 0.025 / sl;
      sx *= w; sy *= w; sz *= w;
      posArr[o] = ax - sx; posArr[o + 1] = ay - sy; posArr[o + 2] = az - sz;
      posArr[o + 3] = ax + sx; posArr[o + 4] = ay + sy; posArr[o + 5] = az + sz;
      posArr[o + 6] = bx + sx; posArr[o + 7] = by + sy; posArr[o + 8] = bz + sz;
      posArr[o + 9] = bx - sx; posArr[o + 10] = by - sy; posArr[o + 11] = bz - sz;
      for (let v = 0; v < 4; v++) {
        const fade = v < 2 ? k * 0.35 : k; // the muzzle end is dimmer
        colArr[c + v * 4] = this.tCol[i * 3]!;
        colArr[c + v * 4 + 1] = this.tCol[i * 3 + 1]!;
        colArr[c + v * 4 + 2] = this.tCol[i * 3 + 2]!;
        colArr[c + v * 4 + 3] = fade;
      }
    }
    pool.mesh.updateVerticesData(VertexBuffer.PositionKind, posArr, false, false);
    pool.mesh.updateVerticesData(VertexBuffer.ColorKind, colArr, false, false);
  }
}
