import { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { GroundBuilder } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import type { Scene } from '@babylonjs/core/scene';
import type { LightingState } from '../ports/LightingPort';
import { srgb } from './color';

Effect.ShadersStore['wcOceanVertexShader'] = `
precision highp float;
attribute vec3 position;
uniform mat4 world;
uniform mat4 viewProjection;
uniform float uTime;
uniform float uIsland;
varying vec3 vWorldPos;
varying vec3 vWaveN;
void main() {
  vec4 wp = world * vec4(position, 1.0);
  float edgeV = max(abs(wp.x), abs(wp.z)) - uIsland;
  float mask = smoothstep(0.0, 12.0, edgeV);
  float a1 = wp.x * 0.04 + uTime * 1.2, b1 = wp.z * 0.06 + uTime * 0.8;
  float a2 = wp.x * 0.12 - uTime * 1.8, b2 = wp.z * 0.09 + uTime * 1.4;
  float a3 = wp.x * 0.25 + wp.z * 0.2 + uTime * 2.5;
  wp.y += mask * (sin(a1) * cos(b1) * 0.5 + sin(a2) * sin(b2) * 0.25 + cos(a3) * 0.12);
  float dX = mask * (0.02 * cos(a1) * cos(b1) + 0.03 * cos(a2) * sin(b2) - 0.03 * sin(a3));
  float dZ = mask * (-0.03 * sin(a1) * sin(b1) + 0.0225 * sin(a2) * cos(b2) - 0.024 * sin(a3));
  vWaveN = normalize(vec3(-dX, 1.0, -dZ));
  vWorldPos = wp.xyz;
  gl_Position = viewProjection * wp;
}`;

Effect.ShadersStore['wcOceanFragmentShader'] = `
precision highp float;
varying vec3 vWorldPos;
varying vec3 vWaveN;
uniform float uTime;
uniform float uIsland;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSky;
uniform vec3 uCam;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uNight;
void main() {
  float edge = max(abs(vWorldPos.x), abs(vWorldPos.z)) - uIsland;
  vec3 shallow = vec3(0.05, 0.62, 0.58);
  vec3 deep = vec3(0.004, 0.035, 0.14);
  vec3 water = mix(shallow, deep, smoothstep(0.0, 55.0, edge));
  float foamLine = 1.0 - smoothstep(0.0, 2.5 + sin(uTime * 1.6 + vWorldPos.x * 0.05) * 1.0, edge);
  float foamBand = 1.0 - smoothstep(0.0, 1.2, abs(edge - 4.0 - sin(uTime * 0.9 + vWorldPos.z * 0.03) * 2.0));
  vec3 viewDir = normalize(uCam - vWorldPos);
  vec3 n = normalize(vWaveN);
  float fres = pow(1.0 - max(dot(n, viewDir), 0.0), 4.0) * 0.6;
  water = mix(water, uSky, fres);
  water = mix(water, vec3(0.9, 0.95, 1.0) * (1.0 - uNight * 0.7), clamp(foamLine * 0.9 + foamBand * 0.4, 0.0, 1.0));
  float spec = pow(max(dot(n, normalize(uSunDir + viewDir)), 0.0), 220.0);
  water += uSunColor * spec * 0.9 * (1.0 - uNight);
  float caustic = sin(vWorldPos.x * 0.3 + uTime * 2.0) * sin(vWorldPos.z * 0.3 - uTime * 1.7);
  water += vec3(0.03, 0.05, 0.04) * caustic * smoothstep(10.0, 0.0, edge);
  water *= mix(1.0, 0.35, uNight);
  float d = length(vWorldPos - uCam);
  float f = clamp(1.0 / exp(d * d * uFogDensity * uFogDensity), 0.0, 1.0);
  gl_FragColor = vec4(mix(uFogColor, water, f), 1.0);
}`;

/** Animated tropical ocean (port of the three OceanSystem shader): swells masked under the island, foam, depth tint, glints. */
export class BabylonOcean {
  readonly mesh: Mesh;
  private readonly mat: ShaderMaterial;
  private readonly sun = new Vector3(0.45, 0.6, 0.3);

  constructor(private readonly scene: Scene, islandHalf: number) {
    this.mat = new ShaderMaterial('ocean', scene, { vertex: 'wcOcean', fragment: 'wcOcean' }, {
      attributes: ['position'],
      uniforms: ['world', 'viewProjection', 'uTime', 'uIsland', 'uSunDir', 'uSunColor', 'uSky', 'uCam', 'uFogColor', 'uFogDensity', 'uNight'],
    });
    this.mat.backFaceCulling = false;
    this.mat.setFloat('uIsland', islandHalf);
    this.mat.onBindObservable.add(() => {
      this.mat.setFloat('uTime', performance.now() / 1000);
      const cam = this.scene.activeCamera;
      if (cam) this.mat.setVector3('uCam', cam.globalPosition);
    });
    this.mesh = GroundBuilder.CreateGround('ocean', { width: 4000, height: 4000, subdivisions: 200 }, scene);
    this.mesh.position.y = -0.55;
    this.mesh.material = this.mat;
    this.mesh.isPickable = false;
    this.mesh.alwaysSelectAsActiveMesh = true;
    this.mesh.freezeWorldMatrix();
  }

  /** Time-of-day tint, fog and sun glint. */
  apply(s: LightingState, sunDirection: Vector3): void {
    this.mat.setFloat('uNight', s.night);
    this.sun.copyFrom(sunDirection);
    this.mat.setVector3('uSunDir', this.sun);
    this.mat.setColor3('uSunColor', srgb(s.sunColor));
    this.mat.setColor3('uSky', srgb(s.skyHorizon));
    this.mat.setColor3('uFogColor', srgb(s.fogColor));
    this.mat.setFloat('uFogDensity', s.fogDensity);
  }
}
