import { Color3 } from '@babylonjs/core/Maths/math.color';

/** sRGB 0xRRGGBB -> linear Color3 (what lights, shader uniforms and PBR factors expect). */
export function srgb(hex: number, out: Color3 = new Color3()): Color3 {
  out.r = ((hex >> 16) & 255) / 255;
  out.g = ((hex >> 8) & 255) / 255;
  out.b = (hex & 255) / 255;
  return out.toLinearSpaceToRef(out);
}

/** sRGB 0xRRGGBB -> display-space Color3 (no conversion; for fog/clear colours that bypass lighting). */
export function display(hex: number, out: Color3 = new Color3()): Color3 {
  out.r = ((hex >> 16) & 255) / 255;
  out.g = ((hex >> 8) & 255) / 255;
  out.b = (hex & 255) / 255;
  return out;
}
