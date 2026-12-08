// Browser-side half of scripts/env/bake-env.mjs: converts an equirectangular .hdr into a prefiltered Babylon .env (RGBD webp cube + mips).
import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import { HDRCubeTexture } from '@babylonjs/core/Materials/Textures/hdrCubeTexture';
import { CreateEnvTextureAsync } from '@babylonjs/core/Misc/environmentTextureTools';
import '@babylonjs/core/Engines/Extensions/engine.cubeTexture';
import '@babylonjs/core/Engines/Extensions/engine.renderTarget';
import '@babylonjs/core/Engines/Extensions/engine.rawTexture';
import '@babylonjs/core/Materials/Textures/hdrCubeTexture';

/** Bake `url` (an .hdr) at `size` px per cube face; resolves with the .env bytes as a base64 string. */
export async function bake(url: string, size: number): Promise<string> {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const engine = new Engine(canvas, false, { preserveDrawingBuffer: true }, false);
  const scene = new Scene(engine);
  const tex = await new Promise<HDRCubeTexture>((resolve, reject) => {
    const t = new HDRCubeTexture(url, scene, size, false, true, false, true, () => resolve(t), (m) => reject(new Error(String(m))));
  });
  const buf = await CreateEnvTextureAsync(tex, { imageType: 'image/png', imageQuality: 0.9 });
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  engine.dispose();
  return btoa(s);
}
