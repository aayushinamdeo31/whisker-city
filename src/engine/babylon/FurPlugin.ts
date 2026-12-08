import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { Material } from '@babylonjs/core/Materials/material';
import type { MaterialDefines } from '@babylonjs/core/Materials/materialDefines';

/** One tabby marking rule set (ported 1:1 from the three CatModel fur shader). */
export interface FurRule {
  axis: 'x' | 'y' | 'z';
  freq: number;
  amount: number;
  white?: string;
  noStripe?: string;
}

/** The six fur-painted parts of Tim Tim. Index = FUR_TYPE define. */
export const FUR_RULES: Record<'torso' | 'head' | 'cheek' | 'leg' | 'thigh' | 'tail', FurRule> = {
  torso: { axis: 'z', freq: 46, amount: 0.2, white: '(p.y < 0.36) || (p.z > 0.3 && p.y < 0.5 && abs(p.x) < 0.1)', noStripe: 'p.y < 0.4' },
  head: { axis: 'x', freq: 62, amount: 0.2, white: '(abs(p.x) < 0.035 + max(0.0, 0.06 - p.y) * 0.9 && p.z > 0.05 && p.y < 0.1) || (p.y < -0.06 && p.z > 0.02)', noStripe: 'p.y < 0.06 || (abs(p.x) < 0.05 && p.z > 0.0)' },
  cheek: { axis: 'y', freq: 58, amount: 0.18, noStripe: 'p.z > 0.05' },
  leg: { axis: 'y', freq: 52, amount: 0.2, white: 'p.y < -0.34' },
  thigh: { axis: 'y', freq: 48, amount: 0.2 },
  tail: { axis: 'y', freq: 44, amount: 0.24 },
};

const KEYS = Object.keys(FUR_RULES) as (keyof typeof FUR_RULES)[];

/** Linear-space constants (sRGB #33251a, #f6f1e6, #9e714f converted). */
const STRIPE = 'vec3(0.0331, 0.0185, 0.0103)';
const WHITE = 'vec3(0.9216, 0.8796, 0.7913)';
const DARK = 'vec3(0.3419, 0.1651, 0.0782)';

function glsl(rule: FurRule): string {
  const o = rule;
  const k2 = o.axis === 'y' ? 'x' : 'y';
  const k3 = o.axis === 'x' ? 'z' : 'x';
  return `
    vec3 p = vObj;
    float a = p.${o.axis} * ${o.freq.toFixed(2)} + sin(p.${k2} * 21.0) * 1.1 + sin(p.${k3} * 31.0) * 0.6 + sin(p.${o.axis} * 7.0) * 1.3;
    float s = smoothstep(${(1 - o.amount * 2).toFixed(2)}, ${(1 - o.amount * 2 + 0.25).toFixed(2)}, sin(a));
    bool noS = ${o.noStripe ?? 'false'};
    bool wh = ${o.white ?? 'false'};
    vec3 col = mix(surfaceAlbedo, ${DARK}, 0.25 * (0.5 + 0.5 * sin(a * 0.5)));
    if (!noS) col = mix(col, ${STRIPE}, s * 0.88);
    if (wh) col = ${WHITE};
    surfaceAlbedo = col;`;
}

/**
 * PBR material plugin painting tabby stripes and white markings in object space: the Babylon port of the three
 * CatModel fur shader. `type` selects one of the six rule sets (kept as a define so each compiles separately).
 */
export class FurPlugin extends MaterialPluginBase {
  constructor(material: Material, private readonly type: keyof typeof FUR_RULES) {
    super(material, 'WcFur', 250, { WC_FUR: false, WC_FUR_TYPE: 0 });
    this._enable(true);
  }

  override getClassName(): string {
    return 'WcFurPlugin';
  }

  override prepareDefines(defines: MaterialDefines): void {
    (defines as Record<string, unknown>)['WC_FUR'] = true;
    (defines as Record<string, unknown>)['WC_FUR_TYPE'] = KEYS.indexOf(this.type) + 1;
  }

  override getCustomCode(shaderType: string): { [pointName: string]: string } | null {
    if (shaderType === 'vertex') {
      return {
        CUSTOM_VERTEX_DEFINITIONS: 'varying vec3 vObj;',
        CUSTOM_VERTEX_MAIN_END: 'vObj = position;',
      };
    }
    const blocks = KEYS.map((key, i) => `#if WC_FUR_TYPE == ${i + 1}\n${glsl(FUR_RULES[key])}\n#endif`).join('\n');
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: 'varying vec3 vObj;',
      CUSTOM_FRAGMENT_UPDATE_ALPHA: `#ifdef WC_FUR\n${blocks}\n#endif`,
    };
  }
}
