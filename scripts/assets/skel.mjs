// Dev tool: prints the skeleton tree, mesh nodes and clips of a GLB. Usage: node scripts/assets/skel.mjs <file.glb>
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const d = await io.read(process.argv[2]); const R = d.getRoot();
for (const s of R.listSkins()) { console.log('skin joints', s.listJoints().length);
 const js = new Set(s.listJoints());
 const pr = (n, dep) => { console.log(' '.repeat(dep*2)+n.getName(), n.getTranslation().map(v=>+v.toFixed(2)).join(','), n.getRotation().map(v=>+v.toFixed(2)).join(','), n.getScale().map(v=>+v.toFixed(2)).join(',')); n.listChildren().forEach(c=>{ if (js.has(c)) pr(c,dep+1); }); };
 s.listJoints().filter((n)=>!js.has(n.getParentNode())).forEach(n=>pr(n,0)); }
for (const n of R.listNodes()) if (n.getMesh()) console.log('meshnode', n.getName(), n.getMesh().listPrimitives().map(p=>p.getAttribute('POSITION').getCount()+'v '+Object.keys(p.listSemantics?p.listSemantics():{}).join('/')).join(';'), 'skin', !!n.getSkin(), n.getScale().join(','));
for (const a of R.listAnimations()) console.log('anim', a.getName(), a.listChannels().length);
