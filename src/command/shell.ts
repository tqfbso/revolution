// The pieces every house is drawn from: flat faces that carry what the surface shader needs to know,
// and the boxes, drums and roofs made of them. Lengths in metres, in the house's own frame: l along
// the ridge, y up from the ground, w across.
import * as THREE from 'three/webgpu';
import { BARN, CHURCH, CIVIC, FLATS, GARAGES, HALL, TOWNHOUSE, type House } from './town';

/** kinds of surface */
export const WALL = 0;
export const TILES = 1;
export const TRIM = 2;
export const ROOM = 3;
export const BLANK = 4;
export const FLAT = 5;
export const BRICK = 6;
/** The wall with the front door (and the shops, in town), and a gable with a window in its top. */
export const FRONT = 7;
export const GABLE = 8;

/** what a wall is made of */
export const PLASTER = 0;
export const BRICKS = 1;
export const TIMBER = 2; // dark beams with plaster between them
export const BOARDS = 3;
export const PANELS = 4; // concrete, a piece to a window
export const CLAD = 5; // ribbed metal sheets above a concrete foot
export const ASHLAR = 6; // blocks of stone
export const STRIPS = 7; // concrete with windows in long rows
/** what a roof is covered with */
export const PLAIN = 0;
export const PAN = 1; // hollow clay tiles, in rows up the slope
export const SLATES = 2;
export const SEAMS = 3; // metal in long bays with a raised seam
export const RIBS = 4; // corrugated sheets

export const hash = (a: number, b: number) => {
  const r = Math.sin(a * 91.17 + b * 47.63) * 43758.5453;
  return r - Math.floor(r);
};

/** The seed as the surface sees it, and the width of one window's piece of wall. */
export const coarse = (h: { seed: number }) => Math.round(h.seed * 512) / 512;
export const pitchOf = (style: number) =>
  style === TOWNHOUSE || style === CIVIC
    ? 2.45
    : style === FLATS
      ? 2.9
      : style === HALL || style === BARN
        ? 4.6
        : style === GARAGES
          ? 3
          : style === CHURCH
            ? 4.2
            : 3.1;

export const shade = (c: number, k: number) => new THREE.Color(c).multiplyScalar(k).getHex();
export const blend = (a: number, b: number, k: number) =>
  new THREE.Color(a).lerp(new THREE.Color(b), k).getHex();

const UNIT = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];

export type P = number[];

export class Shell {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  wall: number[] = [];
  info: number[] = [];
  idx: number[] = [];
  row = 0;
  /** what the walls and the roof put in from now on are made of */
  skin = PLASTER;
  cover = PLAIN;
  private c = new THREE.Color();
  constructor(private h: House) {}
  at(h: House) {
    this.h = h;
  }
  /** A flat polygon facing `n`. It may bend inwards as long as its first corner sees all others. */
  face(p: P[], n: number[], colour: number, kind: number, uv: P[], len: number) {
    const h = this.h;
    const k = this.pos.length / 3;
    const nx = n[0] * h.c - n[2] * h.s;
    const nz = n[0] * h.s + n[2] * h.c;
    this.c.set(colour);
    p.forEach((q, i) => {
      this.pos.push(h.x + q[0] * h.c - q[2] * h.s, h.base + q[1], h.z + q[0] * h.s + q[2] * h.c);
      this.nor.push(nx, n[1], nz);
      this.col.push(this.c.r, this.c.g, this.c.b);
      this.wall.push(uv[i][0], uv[i][1], len, kind);
      // Whole numbers, rounded again per pixel: a seed that drifts across a wall would flicker.
      this.info.push(
        h.style + this.skin * 16 + this.cover * 256,
        Math.round(h.seed * 512),
        h.floorH,
        this.row * 32 + h.floors,
      );
    });
    // Wind it to face n.
    let d = 0;
    for (let i = 1; i < p.length - 1; i++) {
      const [a, b, c] = [p[0], p[i], p[i + 1]];
      const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const f = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      d +=
        (e[1] * f[2] - e[2] * f[1]) * n[0] +
        (e[2] * f[0] - e[0] * f[2]) * n[1] +
        (e[0] * f[1] - e[1] * f[0]) * n[2];
    }
    for (let i = 1; i < p.length - 1; i++)
      if (d > 0) this.idx.push(k, k + i, k + i + 1);
      else this.idx.push(k, k + i + 1, k + i);
  }
  /** Three or four corners, with the way it faces worked out from `out`, a rough direction. */
  quad(p: P[], out: number[], col: number, kind = TRIM, uv: P[] = UNIT, len = 1) {
    const e = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]];
    const z = p[p.length - 1];
    const f = [z[0] - p[0][0], z[1] - p[0][1], z[2] - p[0][2]];
    const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
    const size = Math.hypot(n[0], n[1], n[2]) || 1;
    const k = (n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0 ? -1 : 1) / size;
    this.face(p, [n[0] * k, n[1] * k, n[2] * k], col, kind, uv, len);
  }
  /** `under`: the bottom shows too. */
  box(
    l0: number,
    y0: number,
    w0: number,
    l1: number,
    y1: number,
    w1: number,
    col: number,
    kind = TRIM,
    under = false,
  ) {
    if (l0 > l1) [l0, l1] = [l1, l0];
    if (w0 > w1) [w0, w1] = [w1, w0];
    const put = (p: P[], n: number[]) => this.face(p, n, col, kind, p.map(flat), 1);
    const flat = (v: P) => [v[0] + v[2], v[1]];
    for (const [w, n] of [
      [w0, -1],
      [w1, 1],
    ])
      put(
        [
          [l0, y0, w],
          [l1, y0, w],
          [l1, y1, w],
          [l0, y1, w],
        ],
        [0, 0, n],
      );
    for (const [l, n] of [
      [l0, -1],
      [l1, 1],
    ])
      put(
        [
          [l, y0, w0],
          [l, y0, w1],
          [l, y1, w1],
          [l, y1, w0],
        ],
        [n, 0, 0],
      );
    for (const [y, n] of under
      ? [
          [y1, 1],
          [y0, -1],
        ]
      : [[y1, 1]])
      put(
        [
          [l0, y, w0],
          [l1, y, w0],
          [l1, y, w1],
          [l0, y, w1],
        ],
        [0, n, 0],
      );
  }
  /** Rings of `n` sides one above the other, as [radius, height] from the bottom up. */
  drum(l: number, w: number, rings: P[], n: number, col: number, kind = TRIM, turn = 0.5) {
    const at = (r: number, y: number, i: number) => {
      const a = ((i + turn) / n) * Math.PI * 2;
      return [l + r * Math.cos(a), y, w + r * Math.sin(a)];
    };
    for (let k = 0; k + 1 < rings.length; k++) {
      const [r0, y0] = rings[k];
      const [r1, y1] = rings[k + 1];
      const side = (2 * Math.PI * Math.max(r0, r1)) / n;
      for (let i = 0; i < n; i++) {
        const a = ((i + 0.5 + turn) / n) * Math.PI * 2;
        const out = [Math.cos(a) * Math.abs(y1 - y0), r0 - r1, Math.sin(a) * Math.abs(y1 - y0)];
        const p = [at(r0, y0, i), at(r0, y0, i + 1), at(r1, y1, i + 1), at(r1, y1, i)];
        const uv = [
          [i * side, y0],
          [(i + 1) * side, y0],
          [(i + 1) * side, y1],
          [i * side, y1],
        ];
        if (r1 < 0.01) this.quad(p.slice(0, 3), out, col, kind, uv, side);
        else if (r0 < 0.01) this.quad([p[0], p[2], p[3]], out, col, kind, [uv[0], uv[2], uv[3]], 1);
        else this.quad(p, out, col, kind, uv, side);
      }
    }
    const [r, y] = rings[rings.length - 1];
    if (r > 0.01) {
      const p = Array.from({ length: n }, (_, i) => at(r, y, i));
      const flat = kind === TILES || kind === BRICK ? FLAT : kind;
      this.face(
        p,
        [0, 1, 0],
        col,
        flat,
        p.map((q) => [q[0], q[2]]),
        1,
      );
    }
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('wall', new THREE.Float32BufferAttribute(this.wall, 4));
    g.setAttribute('info', new THREE.Float32BufferAttribute(this.info, 4));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}
