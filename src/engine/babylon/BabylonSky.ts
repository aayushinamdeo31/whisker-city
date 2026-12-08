import { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';

import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { SphereBuilder } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import type { Scene } from '@babylonjs/core/scene';
import type { LightingState } from '../ports/LightingPort';
import { srgb } from './color';

Effect.ShadersStore['wcSkyVertexShader'] = `
precision highp float;
attribute vec3 position;
uniform mat4 worldViewProjection;
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = worldViewProjection * vec4(position, 1.0);
}`;

Effect.ShadersStore['wcSkyFragmentShader'] = `
precision highp float;
varying vec3 vDir;
uniform vec3 cTop;
uniform vec3 cMid;
uniform vec3 cHorizon;
uniform vec3 cBottom;
uniform vec3 sunDir;
uniform vec3 sunColor;
uniform float night;
float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
void main() {
  vec3 d = normalize(vDir);
  float e = d.y;
  vec3 c = mix(cHorizon, cMid, smoothstep(0.0, 0.28, e));
  c = mix(c, cTop, smoothstep(0.22, 0.95, e));
  c = mix(c, cBottom, smoothstep(0.0, -0.25, e));
  float sd = max(dot(d, normalize(sunDir)), 0.0);
  float glow = pow(sd, 18.0) * 0.35 + pow(sd, 220.0) * 1.2;
  c += sunColor * glow * (1.0 - night * 0.8);
  // stars
  vec3 sp = floor(d * 140.0);
  float s = step(0.9965, hash(sp)) * smoothstep(0.05, 0.4, e) * night;
  c += vec3(s);
  gl_FragColor = vec4(c, 1.0);
}`;

/** Gradient sky dome driven by the time-of-day palette (horizon band, sun glow, stars at night). */
export class BabylonSky {
  readonly mesh: Mesh;
  private readonly mat: ShaderMaterial;
  private readonly sunDir = new Vector3(0, 1, 0);

  constructor(scene: Scene) {
    this.mat = new ShaderMaterial('sky', scene, { vertex: 'wcSky', fragment: 'wcSky' }, {
      attributes: ['position'],
      uniforms: ['worldViewProjection', 'cTop', 'cMid', 'cHorizon', 'cBottom', 'sunDir', 'sunColor', 'night'],
    });
    this.mat.backFaceCulling = false;
    this.mat.disableDepthWrite = true;
    this.mesh = SphereBuilder.CreateSphere('sky', { diameter: 1200, segments: 16, sideOrientation: Mesh.BACKSIDE }, scene);
    this.mesh.material = this.mat;
    this.mesh.infiniteDistance = true;
    this.mesh.isPickable = false;
    this.mesh.renderingGroupId = 0;
    this.mesh.applyFog = false;
    this.mesh.alwaysSelectAsActiveMesh = true;
  }

  /** Apply the palette. `sunDirection` points from the ground to the sun. */
  apply(s: LightingState, sunDirection: Vector3): void {
    const set = (name: string, hex: number): void => {
      this.mat.setColor3(name, srgb(hex));
    };
    set('cTop', s.skyTop);
    set('cMid', s.skyMid);
    set('cHorizon', s.skyHorizon);
    set('cBottom', s.skyBottom);
    this.sunDir.copyFrom(sunDirection);
    this.mat.setVector3('sunDir', this.sunDir);
    this.mat.setColor3('sunColor', srgb(s.sunColor));
    this.mat.setFloat('night', s.night);
  }
}

