// Wraps the npm meshoptimizer decoder as a classic script exposing `MeshoptDecoder` globally, so Babylon's glTF
// loader (EXT_meshopt_compression) uses a local copy instead of its CDN. Output: public/assets/vendor/meshopt_decoder.js
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const src = readFileSync('node_modules/meshoptimizer/meshopt_decoder.cjs', 'utf8');
mkdirSync('public/assets/vendor', { recursive: true });
writeFileSync('public/assets/vendor/meshopt_decoder.js', `(function(){var module={exports:{}};var exports=module.exports;\n${src}\nglobalThis.MeshoptDecoder=module.exports;})();\n`);
console.log('wrote public/assets/vendor/meshopt_decoder.js');
