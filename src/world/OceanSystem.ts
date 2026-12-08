import * as THREE from 'three';

/**
 * Animated tropical ocean: three summed swells (masked to zero under the island so the sea never
 * pokes through the streets), shore foam, turquoise-to-deep-blue depth tint, sun glints and caustics.
 */
export class OceanSystem {
  readonly mesh: THREE.Mesh;
  private readonly uTime = { value: 0 };
  /** 0 = day, 1 = night: dims the water and the glints. */
  private readonly uNight = { value: 0 };

  constructor(scene: THREE.Scene, islandHalf: number) {
    const uTime = this.uTime;
    const uNight = this.uNight;
    const uIsland = { value: islandHalf };
    const uSunDir = { value: new THREE.Vector3(0.45, 0.6, 0.3).normalize() };

    const mat = new THREE.MeshStandardMaterial({ color: 0x1f8fb0, roughness: 0.18, metalness: 0.05, emissive: 0x0a2030, emissiveIntensity: 0.35 });
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { uTime, uIsland, uSunDir, uNight });
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uIsland;\nvarying vec3 vWorldPos;\nvarying vec3 vWaveN;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vec4 wp = modelMatrix * vec4(position, 1.0);
          float edgeV = max(abs(wp.x), abs(wp.z)) - uIsland;
          float mask = smoothstep(0.0, 12.0, edgeV); // flat under the island, full swell offshore
          float a1 = wp.x * 0.04 + uTime * 1.2, b1 = wp.z * 0.06 + uTime * 0.8;
          float a2 = wp.x * 0.12 - uTime * 1.8, b2 = wp.z * 0.09 + uTime * 1.4;
          float a3 = wp.x * 0.25 + wp.z * 0.2 + uTime * 2.5;
          transformed.y += mask * (sin(a1) * cos(b1) * 0.5 + sin(a2) * sin(b2) * 0.25 + cos(a3) * 0.12);
          float dX = mask * (0.02 * cos(a1) * cos(b1) + 0.03 * cos(a2) * sin(b2) - 0.03 * sin(a3));
          float dZ = mask * (-0.03 * sin(a1) * sin(b1) + 0.0225 * sin(a2) * cos(b2) - 0.024 * sin(a3));
          vWaveN = normalize(vec3(-dX, 1.0, -dZ));
          vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uIsland;\nuniform vec3 uSunDir;\nuniform float uNight;\nvarying vec3 vWorldPos;\nvarying vec3 vWaveN;')
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          float edge = max(abs(vWorldPos.x), abs(vWorldPos.z)) - uIsland;
          vec3 shallow = vec3(0.28, 0.88, 0.82);
          vec3 deep = vec3(0.02, 0.14, 0.36);
          vec3 water = mix(shallow, deep, smoothstep(0.0, 55.0, edge));
          float foamLine = 1.0 - smoothstep(0.0, 2.5 + sin(uTime * 1.6 + vWorldPos.x * 0.05) * 1.0, edge);
          float foamBand = 1.0 - smoothstep(0.0, 1.2, abs(edge - 4.0 - sin(uTime * 0.9 + vWorldPos.z * 0.03) * 2.0));
          water = mix(water, vec3(0.9, 0.95, 1.0), clamp(foamLine * 0.9 + foamBand * 0.4, 0.0, 1.0));
          vec3 viewDir = normalize(cameraPosition - vWorldPos);
          float spec = pow(max(dot(vWaveN, normalize(uSunDir + viewDir)), 0.0), 220.0);
          water += vec3(1.0, 0.9, 0.7) * spec * 0.9 * (1.0 - uNight);
          float caustic = sin(vWorldPos.x * 0.3 + uTime * 2.0) * sin(vWorldPos.z * 0.3 - uTime * 1.7);
          water += vec3(0.05, 0.08, 0.06) * caustic * smoothstep(10.0, 0.0, edge);
          diffuseColor.rgb = water * mix(1.0, 0.35, uNight);`,
        );
    };

    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000, 200, 200).rotateX(-Math.PI / 2), mat);
    this.mesh.position.y = -0.55;
    this.mesh.receiveShadow = true;
    this.mesh.onBeforeRender = () => {
      uTime.value = performance.now() / 1000;
    };
    scene.add(this.mesh);
  }

  setNight(n: number): void {
    this.uNight.value = n;
  }
}
