import * as THREE from 'three/webgpu';
import source from './figure.mesh?raw';
import { dress } from './shape';

export type Parts = Record<string, THREE.BufferGeometry>;
// Compact local coordinates in 0.2 mm steps. See art/bake.py.
export async function unpack(text: string): Promise<Parts> {
  const bin = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  const bytes = await new Response(
    new Blob([bin]).stream().pipeThrough(new DecompressionStream('gzip')),
  ).arrayBuffer();
  const out: Parts = {},
    v = new DataView(bytes);
  let offset = 0;
  const u32 = () => {
    offset += 4;
    return v.getUint32(offset - 4, true);
  };
  const c = new THREE.Color();
  while (offset < bytes.byteLength) {
    const name = new TextDecoder().decode(new Uint8Array(bytes, offset, 16)).split('\0')[0];
    offset += 16;
    const count = u32(),
      len = u32(),
      p = new Float32Array(count * 3),
      n = new Float32Array(count * 3),
      rgb = new Float32Array(count * 3),
      idx = new Uint32Array(len),
      uv = new Float32Array(count * 2);
    for (let i = 0; i < count; i++, offset += 13) {
      for (let j = 0; j < 3; j++) {
        p[i * 3 + j] = v.getInt16(offset + j * 2, true) / 5000;
        n[i * 3 + j] = v.getInt8(offset + 6 + j) / 127;
      }
      c.setRGB(
        v.getUint8(offset + 9) / 255,
        v.getUint8(offset + 10) / 255,
        v.getUint8(offset + 11) / 255,
        THREE.SRGBColorSpace,
      );
      c.toArray(rgb, i * 3);
      uv[i * 2] = p[i * 3] + p[i * 3 + 2] * 0.74;
      uv[i * 2 + 1] = p[i * 3 + 1] + p[i * 3 + 2] * 0.45;
    }
    for (let i = 0; i < len; i++) idx[i] = u32();
    const g = new THREE.BufferGeometry();
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
    g.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    out[name] = g;
  }
  return out;
}
let loaded: Promise<Parts> | undefined;
export function figure() {
  return (loaded ??= unpack(source));
}
export let uniforms: Parts | undefined;
export async function issueUniforms() {
  if (uniforms) return;
  const shapes = await figure();
  const ready: Parts = {};
  for (const [name, geo] of Object.entries(shapes)) {
    const g = dress(geo.clone(), { cloth: true });
    const pos = g.attributes.position;
    const mask = g.attributes.teamMask;
    for (let i = 0; i < pos.count; i++)
      if (name === 'upper' && pos.getY(i) < -0.102 && pos.getY(i) > -0.18) mask.setX(i, 0.85);
    ready[name] = g;
  }
  uniforms = ready;
}
