#!/usr/bin/env node
/**
 * Downloads Poly Haven CC0 HDRIs (1k .hdr, kept as-is) and PBR textures (1k diffuse/nor_gl/rough -> webp) into
 * public/assets/env/ and public/assets/texture/ph/. Writes public/assets/env/CREDITS.json. Data only, nothing is executed.
 *   node scripts/assets/fetch-env.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const envDir = join(root, 'public', 'assets', 'env'), texDir = join(root, 'public', 'assets', 'texture', 'ph');
mkdirSync(envDir, { recursive: true }); mkdirSync(texDir, { recursive: true });
const H = { 'user-agent': 'whisker-city-asset-fetch' };
const get = async (u) => { const r = await fetch(u, { headers: H }); if (!r.ok) throw new Error(`${r.status} ${u}`); return r; };
const HDRIS = [['kloofendal_48d_partly_cloudy_puresky', 'sunny_day'], ['belfast_sunset_puresky', 'sunset'], ['shanghai_bund', 'night_city']];
const TEXTURES = [['asphalt_02', 'asphalt'], ['brushed_concrete_03', 'concrete'], ['coast_sand_01', 'sand'], ['grass_path_2', 'grass']];
const credits = [];
for (const [id, name] of HDRIS) {
  const files = await (await get(`https://api.polyhaven.com/files/${id}`)).json();
  const info = await (await get(`https://api.polyhaven.com/info/${id}`)).json();
  writeFileSync(join(envDir, `${name}_1k.hdr`), Buffer.from(await (await get(files.hdri['1k'].hdr.url)).arrayBuffer()));
  credits.push({ file: `env/${name}_1k.hdr`, polyhaven: id, name: info.name, authors: Object.keys(info.authors), licence: 'CC0 1.0', page: `https://polyhaven.com/a/${id}` });
  console.log('hdri', name);
}
for (const [id, name] of TEXTURES) {
  const files = await (await get(`https://api.polyhaven.com/files/${id}`)).json();
  const info = await (await get(`https://api.polyhaven.com/info/${id}`)).json();
  for (const [map, key] of [['diff', 'Diffuse'], ['nor_gl', 'nor_gl'], ['rough', 'Rough']]) {
    const buf = Buffer.from(await (await get(files[key]['1k'].jpg.url)).arrayBuffer());
    await sharp(buf).resize(1024, 1024, { fit: 'inside' }).webp({ quality: 80 }).toFile(join(texDir, `${name}_${map}.webp`));
  }
  credits.push({ file: `texture/ph/${name}_{diff,nor_gl,rough}.webp`, polyhaven: id, name: info.name, authors: Object.keys(info.authors), licence: 'CC0 1.0', page: `https://polyhaven.com/a/${id}`, note: 'normal map is the OpenGL (nor_gl) variant' });
  console.log('texture', name);
}
writeFileSync(join(envDir, 'CREDITS.json'), JSON.stringify(credits, null, 1));
