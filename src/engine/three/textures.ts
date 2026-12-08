import * as THREE from 'three';
import { makeCanvas } from '../../core/util';

/** Canvas-drawn texture helpers shared by three-side visuals. */
export function radialTexture(inner: string, outer: string, size = 128): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(size, size);
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, inner);
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Text label sprite texture (mission rings, signs). */
export function labelTexture(text: string, color = '#ffffff', glow = '#ff4fa3'): { tex: THREE.CanvasTexture; aspect: number } {
  const [c, ctx] = makeCanvas(512, 128);
  let size = 54;
  ctx.font = `900 ${size}px "Trebuchet MS", system-ui, sans-serif`;
  while (ctx.measureText(text).width > 480 && size > 18) {
    size -= 2;
    ctx.font = `900 ${size}px "Trebuchet MS", system-ui, sans-serif`;
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = glow;
  ctx.shadowBlur = 18;
  ctx.fillStyle = color;
  ctx.fillText(text, 256, 64);
  ctx.shadowBlur = 0;
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(0,0,0,0.55)';
  ctx.strokeText(text, 256, 64);
  ctx.fillText(text, 256, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return { tex, aspect: 4 };
}
