// Leaves for the trees. The Velna's stand bare, which from this game's height is no tree at all,
// and here a wood is cover: it has to be seen for one. Cards of leaves in clumps round the crown.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Where a tree's leaves are: the crown's middle, its half width and height, clumps and cards. */
const CROWNS: Record<string, { y: number; r: number; h: number; clumps: number; cards: number }> = {
  lime: { y: 10, r: 5.4, h: 5.6, clumps: 13, cards: 9 },
  birch: { y: 8.7, r: 3, h: 5, clumps: 10, cards: 6 },
  poplar: { y: 12.6, r: 2.9, h: 9, clumps: 13, cards: 8 },
  fruit: { y: 4.4, r: 2.7, h: 2.3, clumps: 8, cards: 6 },
  bush: { y: 0.9, r: 1.7, h: 1.2, clumps: 6, cards: 4 },
};

/** `_part` of a leaf: this, and up to 0.9 more the further out in the light it hangs. */
export const LEAF = 5;

/** The tree called `name` (or its far self) with its leaves on, if it is one that has any. */
export function leafy(geo: THREE.BufferGeometry, name: string): THREE.BufferGeometry {
  const far = name.endsWith('_far');
  const crown = CROWNS[far ? name.slice(0, -4) : name];
  if (!crown) return geo;
  // The same clumps near and far, so that a tree keeps its shape as the eye comes in.
  let seed = name.charCodeAt(0) * 7 + name.charCodeAt(1);
  const rnd = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    return (seed >>> 8) / 16777216;
  };
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const part: number[] = [];
  const idx: number[] = [];
  const v = new THREE.Vector3();
  const [ax, ay, n] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const card = (x: number, y: number, z: number, size: number, turn: number, tilt: number) => {
    n.set(Math.cos(turn) * Math.cos(tilt), Math.sin(tilt), Math.sin(turn) * Math.cos(tilt));
    ax.set(-Math.sin(turn), 0, Math.cos(turn));
    ay.crossVectors(ax, n);
    const o = pos.length / 3;
    for (const [a, b] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      v.set(x, y, z)
        .addScaledVector(ax, a * size)
        .addScaledVector(ay, b * size);
      pos.push(v.x, v.y, v.z);
      uv.push(a / 2 + 0.5, b / 2 + 0.5);
      // Lit as the round of the crown is, not as so many sheets of paper.
      const out = [v.x / crown.r, (v.y - crown.y) / crown.h + 0.25, v.z / crown.r];
      const l = Math.hypot(out[0], out[1], out[2]) || 1;
      nor.push(out[0] / l, out[1] / l, out[2] / l);
      const lit = THREE.MathUtils.clamp(0.2 + 0.45 * l + (0.35 * (v.y - crown.y)) / crown.h, 0, 1);
      part.push(LEAF + lit * 0.9);
    }
    idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  };
  const golden = 2.399963;
  for (let i = 0; i < crown.clumps; i++) {
    const t = (i + 0.5) / crown.clumps;
    const up = 1 - 2 * t;
    const round = Math.sqrt(1 - up * up);
    const k = 0.62 + rnd() * 0.16;
    const [cx, cz] = [Math.cos(i * golden) * round * k, Math.sin(i * golden) * round * k];
    const [x, y, z] = [cx * crown.r, crown.y + up * k * crown.h, cz * crown.r];
    const size = (0.42 + rnd() * 0.14) * Math.min(crown.r, crown.h) * (crown.r > 4 ? 0.9 : 1.15);
    const turn = i * golden;
    // Drawn whatever the distance, so that both take the same numbers.
    const [r0, r1] = [rnd(), rnd()];
    if (far) {
      card(x, y, z, size * 1.12, turn + r0, 0.9);
      card(x, y, z, size * 1.12, turn + 1.9 + r1, 0.25);
      continue;
    }
    for (let c = 0; c < crown.cards; c++) {
      const a = turn + c * golden;
      const e = 1 - (2 * (c + 0.5)) / crown.cards;
      const q = Math.sqrt(1 - e * e) * size * 0.72;
      const s = size * (0.42 + ((c * 0.37 + r0) % 1) * 0.2);
      card(
        x + Math.cos(a) * q,
        y + e * size * 0.72,
        z + Math.sin(a) * q,
        s * 1.25,
        a + 0.4,
        0.35 + e * 0.6,
      );
    }
  }
  const g = new THREE.BufferGeometry();
  g.setIndex(idx);
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('_part', new THREE.Float32BufferAttribute(part, 1));
  const wood = new THREE.BufferGeometry();
  const index = geo.index!;
  wood.setIndex([...(index.array as Uint16Array)]);
  for (const [key, size] of [
    ['position', 3],
    ['normal', 3],
    ['uv', 2],
    ['_part', 1],
  ] as const) {
    const a = geo.getAttribute(key);
    const plain = new Float32Array(a.count * size);
    for (let i = 0; i < a.count; i++)
      for (let c = 0; c < size; c++) plain[i * size + c] = a.getComponent(i, c);
    wood.setAttribute(key, new THREE.BufferAttribute(plain, size));
  }
  return mergeGeometries([wood, g]);
}

/** A spray of leaves: grey, the shader gives them their colour. */
export function spray(): THREE.Texture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  let seed = 5;
  const rnd = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    return (seed >>> 8) / 16777216;
  };
  for (let i = 0; i < 330; i++) {
    const a = rnd() * 6.283;
    const r = Math.pow(rnd(), 0.62) * size * (0.4 + 0.06 * Math.sin(a * 5));
    const shade = Math.round(95 + (i / 330) * 95 + rnd() * 50);
    g.fillStyle = `rgb(${shade},${shade},${shade})`;
    g.beginPath();
    g.ellipse(
      size / 2 + Math.cos(a) * r,
      size / 2 + Math.sin(a) * r,
      5 + rnd() * 6,
      3 + rnd() * 3.4,
      rnd() * 3.14,
      0,
      6.283,
    );
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 4;
  return t;
}
