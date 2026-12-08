// Re-colours the Poly Haven ground albedos (luminance kept, hue replaced) so asphalt/concrete read neutral grey and grass green.
// usage: node scripts/env/neutral-ground-textures.mjs   (writes public/assets/texture/ph/<kind>_albedo_n.webp)
import { createRequire } from 'node:module';
const sharp = createRequire(import.meta.url)('sharp');
const DIR = new URL('../../public/assets/texture/ph/', import.meta.url).pathname;
/** Target mean colour (sRGB 0-255) and contrast multiplier per surface. */
const TARGETS = {
  asphalt: { mean: [62, 64, 70], contrast: 1.0 },
  concrete: { mean: [172, 172, 176], contrast: 0.9 },
  grass: { mean: [82, 128, 54], contrast: 1.0 },
  sand: { mean: [190, 164, 122], contrast: 0.8 },
};
for (const [name, t] of Object.entries(TARGETS)) {
  const src = sharp(`${DIR}${name}_diff.webp`);
  const { width, height } = await src.metadata();
  const gray = await src.clone().greyscale().raw().toBuffer();
  let sum = 0;
  for (let i = 0; i < gray.length; i++) sum += gray[i];
  const mean = sum / gray.length;
  const out = Buffer.alloc(gray.length * 3);
  for (let i = 0; i < gray.length; i++) {
    const k = 1 + ((gray[i] / mean) - 1) * t.contrast;
    for (let c = 0; c < 3; c++) out[i * 3 + c] = Math.max(0, Math.min(255, Math.round(t.mean[c] * k)));
  }
  await sharp(out, { raw: { width, height, channels: 3 } }).webp({ quality: 82 }).toFile(`${DIR}${name}_albedo_n.webp`);
  console.log(name, 'ok');
}
