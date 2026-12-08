import { describe, expect, it } from 'vitest';
import { glbImageHashes } from './glbInfo';

function makeGlb(image: number[]): ArrayBuffer {
  const json = JSON.stringify({ asset: { version: '2.0' }, images: [{ bufferView: 0 }], bufferViews: [{ byteOffset: 0, byteLength: image.length }] });
  const jb = new TextEncoder().encode(json.padEnd(Math.ceil(json.length / 4) * 4, ' '));
  const bin = new Uint8Array(Math.ceil(image.length / 4) * 4);
  bin.set(image);
  const total = 12 + 8 + jb.length + 8 + bin.length;
  const buf = new ArrayBuffer(total);
  const dv = new DataView(buf);
  dv.setUint32(0, 0x46546c67, true);
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, jb.length, true);
  dv.setUint32(16, 0x4e4f534a, true);
  new Uint8Array(buf).set(jb, 20);
  dv.setUint32(20 + jb.length, bin.length, true);
  dv.setUint32(24 + jb.length, 0x004e4942, true);
  new Uint8Array(buf).set(bin, 28 + jb.length);
  return buf;
}

describe('glbImageHashes', () => {
  it('hashes embedded images by content', () => {
    const a = glbImageHashes(makeGlb([1, 2, 3, 4, 5]));
    const b = glbImageHashes(makeGlb([1, 2, 3, 4, 5]));
    const c = glbImageHashes(makeGlb([1, 2, 3, 4, 6]));
    expect(a).toHaveLength(1);
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
  });
  it('ignores non-GLB data', () => {
    expect(glbImageHashes(new ArrayBuffer(64))).toEqual([]);
  });
});
