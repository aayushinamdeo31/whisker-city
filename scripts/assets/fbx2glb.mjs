#!/usr/bin/env node
/**
 * Converts one FBX (data only) to GLB using three's FBXLoader + GLTFExporter in Node.
 * Usage: node scripts/assets/fbx2glb.mjs <in.fbx> <out.glb>
 * The FBX is parsed as data; nothing from it is executed.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';

globalThis.window ??= { innerWidth: 1, innerHeight: 1 };
// GLTFExporter wants FileReader in the browser; polyfill the bit it uses.
globalThis.FileReader = class {
  readAsArrayBuffer(blob) { blob.arrayBuffer().then((b) => { this.result = b; this.onloadend?.(); }); }
  readAsDataURL(blob) { blob.arrayBuffer().then((b) => { this.result = 'data:application/octet-stream;base64,' + Buffer.from(b).toString('base64'); this.onloadend?.(); }); }
};

const [inp, out, paletteJson = '[]'] = process.argv.slice(2);
const palette = JSON.parse(paletteJson);
const buf = readFileSync(inp);
const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
const root = new FBXLoader().parse(ab, '');
// Drop textures (Quaternius FBX are flat-coloured); keep colours.
root.traverse((o) => {
  if (!o.isMesh) return;
  let pi = 0;
  const conv = (m) => new THREE.MeshStandardMaterial({ name: m.name, color: m.color && m.color.getHex() !== 0xffffff ? m.color : (palette[pi++] ?? 0xffffff), roughness: 0.9, metalness: 0, vertexColors: !!m.vertexColors, skinning: undefined });
  o.material = Array.isArray(o.material) ? o.material.map(conv) : conv(o.material);
});
const animations = root.animations ?? [];
const glb = await new Promise((res, rej) => new GLTFExporter().parse(root, res, rej, { binary: true, animations, onlyVisible: false }));
writeFileSync(out, Buffer.from(glb));
console.log(`${out}: ${(glb.byteLength / 1024).toFixed(0)} KB, ${animations.map((a) => a.name).join(',')}`);
