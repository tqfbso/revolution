// The town's houses. Every wall and roof of the survey is real geometry; windows, doors, plaster,
// tiles and damp are worked out per pixel, with the glass set back in the wall by parallax. Houses
// near the fight also have floors and rooms, and can have holes shot through them.
import * as THREE from 'three/webgpu';
import {
  attribute,
  cameraPosition,
  color,
  cross,
  Discard,
  float,
  Fn,
  frontFacing,
  fwidth,
  If,
  int,
  ivec2,
  Loop,
  mix,
  normalWorldGeometry,
  positionLocal,
  positionWorld,
  smoothstep,
  textureLoad,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { fbm, noise } from '../client/noisetex';
import {
  BARN,
  CHURCH,
  CIVIC,
  FLATS,
  GARAGES,
  HALL,
  HOUSE,
  LAND,
  NEAR,
  SHED,
  TOWNHOUSE,
  type House,
  type Town,
} from './town';

type F = THREE.Node<'float'>;

/** Houses this close to the middle of the fight can be broken. */
const BREAK = 420;
const BX = -40;
const BZ = -190;
const HOLES = 7;

const PLASTER: Record<number, number[]> = {
  [HOUSE]: [
    0xada591, 0xa38f62, 0x9b9993, 0xa58763, 0x8a937d, 0x9f7d6c, 0x8b9294, 0x997455, 0xb3aa90,
    0x90806a,
  ],
  [TOWNHOUSE]: [
    0xa98f58, 0x9c7062, 0x848f76, 0xb0a78c, 0x95674a, 0x838d92, 0xa99272, 0x9f8a80, 0x8d7f50,
    0xa6a196,
  ],
  [FLATS]: [0xa3a19b, 0x9f9a8d, 0xaaa79f],
  [HALL]: [0x8f9190, 0x868a87, 0x99958a],
  [BARN]: [0x8d8271, 0x7d7263, 0x938a7c],
  [CHURCH]: [0xb8b1a0],
  [CIVIC]: [0xa89361, 0xa39a88, 0x9a7f70],
  [GARAGES]: [0x908d86, 0x858078],
  [SHED]: [0x6f6558, 0x7b746a, 0x655c52],
};
const ROOF = [0x7d4b36, 0x6b4030, 0x8a5538, 0x5d443b, 0x74493a, 0x4c4b4d, 0x925f43, 0x63392d];

/** kinds of surface */
const WALL = 0;
const TILES = 1;
const TRIM = 2;
const ROOM = 3;
const BLANK = 4;
const FLAT = 5;
const BRICK = 6;
/** The wall with the front door (and the shops, in town), and a gable with a window in its top. */
const FRONT = 7;
const GABLE = 8;

const hash = (a: number, b: number) => {
  const r = Math.sin(a * 91.17 + b * 47.63) * 43758.5453;
  return r - Math.floor(r);
};

/** The seed as the surface sees it, and the width of one window's piece of wall. */
const coarse = (h: House) => Math.round(h.seed * 512) / 512;
const pitchOf = (style: number) =>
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

class Shell {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  wall: number[] = [];
  info: number[] = [];
  idx: number[] = [];
  row = 0;
  private c = new THREE.Color();
  constructor(private h: House) {}
  at(h: House) {
    this.h = h;
  }
  /** A flat polygon in the house's own frame (l along, y up, w across), facing `n`. */
  face(p: number[][], n: number[], colour: number, kind: number, uv: number[][], len: number) {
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
      this.info.push(h.style, Math.round(h.seed * 512), h.floorH, this.row * 32 + h.floors);
    });
    // Wind it to face n.
    const a = p[0];
    const b = p[1];
    const c = p[2];
    const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const f = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const d =
      (e[1] * f[2] - e[2] * f[1]) * n[0] +
      (e[2] * f[0] - e[0] * f[2]) * n[1] +
      (e[0] * f[1] - e[1] * f[0]) * n[2];
    for (let i = 1; i < p.length - 1; i++)
      if (d > 0) this.idx.push(k, k + i, k + i + 1);
      else this.idx.push(k, k + i + 1, k + i);
  }
  box(
    l0: number,
    y0: number,
    w0: number,
    l1: number,
    y1: number,
    w1: number,
    col: number,
    kind = TRIM,
  ) {
    const q = (p: number[][], n: number[]) =>
      this.face(
        p,
        n,
        col,
        kind,
        p.map((v) => [v[0] + v[2], v[1]]),
        1,
      );
    q(
      [
        [l0, y0, w0],
        [l1, y0, w0],
        [l1, y1, w0],
        [l0, y1, w0],
      ],
      [0, 0, -1],
    );
    q(
      [
        [l0, y0, w1],
        [l1, y0, w1],
        [l1, y1, w1],
        [l0, y1, w1],
      ],
      [0, 0, 1],
    );
    q(
      [
        [l0, y0, w0],
        [l0, y0, w1],
        [l0, y1, w1],
        [l0, y1, w0],
      ],
      [-1, 0, 0],
    );
    q(
      [
        [l1, y0, w0],
        [l1, y0, w1],
        [l1, y1, w1],
        [l1, y1, w0],
      ],
      [1, 0, 0],
    );
    q(
      [
        [l0, y1, w0],
        [l1, y1, w0],
        [l1, y1, w1],
        [l0, y1, w1],
      ],
      [0, 1, 0],
    );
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

function build(o: Shell, h: House, rooms: boolean, front: number) {
  o.at(h);
  const { hl, hw, style } = h;
  const H = h.h;
  const R = h.roof;
  const paints = PLASTER[style];
  const paint = paints[Math.floor(h.seed * 997) % paints.length];
  const tile =
    style === BARN || style === HALL
      ? [0x5f5f5d, 0x6a4a3c, 0x55514d][Math.floor(h.seed * 31) % 3]
      : ROOF[Math.floor(h.seed * 577) % ROOF.length];
  const flat = R < 0.05;
  const hip = !flat && !(h.ends & 3) && style !== BARN && hash(h.seed, 3) < 0.34 && hl > hw * 1.15;
  const old = style === TOWNHOUSE || style === CIVIC;
  // Small things nobody can see from the battle are left off the far houses.
  const close = Math.hypot(h.x, h.z) < 750;
  // The end of a town house may stand up past its roof in steps; a roof's end may be drawn in.
  const free = (s: number) => !flat && !hip && !(h.ends & (s < 0 ? 1 : 2));
  const steps = (s: number) => free(s) && old && R > 2 && hash(h.seed, 7) < 0.17;
  const clip = (s: number) =>
    free(s) && (old || style === HOUSE) && R > 2 && !steps(s) && hash(h.seed, 9) < 0.42;
  const CUT = 0.62;
  const DOWN = -1.6; // the wall runs into the ground, so a slope never shows a gap
  // Long walls.
  for (const s of [-1, 1]) {
    const n = [0, 0, s];
    // u runs along cross(up, n)
    const u = (l: number) => (s > 0 ? l + hl : hl - l);
    o.face(
      [
        [-hl, DOWN, s * hw],
        [hl, DOWN, s * hw],
        [hl, H, s * hw],
        [-hl, H, s * hw],
      ],
      n,
      paint,
      style === SHED ? BLANK : s === front ? FRONT : WALL,
      [
        [u(-hl), DOWN],
        [u(hl), DOWN],
        [u(hl), H],
        [u(-hl), H],
      ],
      2 * hl,
    );
  }
  // End walls, with their gables.
  for (const s of [-1, 1]) {
    const joined = h.ends & (s < 0 ? 1 : 2);
    const n = [s, 0, 0];
    const u = (w: number) => (s > 0 ? hw - w : w + hw);
    const p = [
      [s * hl, DOWN, -hw],
      [s * hl, DOWN, hw],
      [s * hl, H, hw],
    ];
    if (clip(s))
      p.push([s * hl, H + R * CUT, hw * (1 - CUT)], [s * hl, H + R * CUT, -hw * (1 - CUT)]);
    else if (!flat && !hip) p.push([s * hl, H + R, 0]);
    p.push([s * hl, H, -hw]);
    o.face(
      p,
      n,
      paint,
      joined || style === SHED
        ? BLANK
        : hash(h.seed, s) < 0.12
          ? BLANK
          : (old || style === HOUSE) && R > 2.6 && !hip
            ? GABLE
            : WALL,
      p.map((q) => [u(q[2]), q[1]]),
      2 * hw,
    );
  }
  // Roof.
  if (flat) {
    const lip = 0.35;
    o.face(
      [
        [-hl, H, -hw],
        [hl, H, -hw],
        [hl, H, hw],
        [-hl, H, hw],
      ],
      [0, 1, 0],
      0x4c4b49,
      FLAT,
      [
        [0, 0],
        [2 * hl, 0],
        [2 * hl, 2 * hw],
        [0, 2 * hw],
      ],
      2 * hl,
    );
    for (const s of [-1, 1]) {
      o.box(-hl - 0.05, H - 0.1, s * hw - 0.14, hl + 0.05, H + lip, s * hw + 0.14, 0x7d7b75);
      o.box(s * hl - 0.14, H - 0.1, -hw, s * hl + 0.14, H + lip, hw, 0x7d7b75);
    }
    if (style === FLATS) o.box(-1.8, H, -1.5, 1.8, H + 2.5, 1.5, 0x8b8983);
  } else {
    const over = style === SHED ? 0.2 : 0.42;
    const k = R / hw;
    const drop = over * k;
    const e0 = h.ends & 1 ? 0 : hip ? over : 0.22;
    const e1 = h.ends & 2 ? 0 : hip ? over : 0.22;
    const slope = Math.hypot(R + drop, hw + over);
    const nn = new THREE.Vector3(0, hw, R).normalize();
    const in_ = hip ? Math.min(hw + over, hl * 0.8 + over) : 0;
    const T = 0.1; // tiles sit on the rafters
    const c0 = clip(-1);
    const c1 = clip(1);
    const back = hw * (1 - CUT) * 0.9;
    for (const s of [-1, 1]) {
      if (!clip(s)) continue;
      const l = s * (hl + (s < 0 ? e0 : e1));
      const y = H + R * CUT + T;
      const m = new THREE.Vector2(R * (1 - CUT), back).normalize();
      const w = hw * (1 - CUT);
      const up = Math.hypot(R * (1 - CUT), back);
      const low = 0.18; // it hangs out a little over the wall below
      const f = 1 + low / up;
      const foot = [l + (s * back * low) / up, y - (R * (1 - CUT) * low) / up];
      o.face(
        [
          [foot[0], foot[1], -w * f],
          [foot[0], foot[1], w * f],
          [l - s * back, H + R + T, 0],
        ],
        [s * m.x, m.y, 0],
        tile,
        TILES,
        [
          [-w, 0],
          [w, 0],
          [0, up],
        ],
        up,
      );
      o.face(
        [
          [foot[0], foot[1], -w * f],
          [foot[0], foot[1], w * f],
          [foot[0], foot[1] - 0.16, w * f],
          [foot[0], foot[1] - 0.16, -w * f],
        ],
        [s, 0, 0],
        0x55504a,
        TRIM,
        [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ],
        1,
      );
    }
    for (const s of [-1, 1]) {
      const p = [
        [-hl - e0, H - drop + T, s * (hw + over)],
        [hl + e1, H - drop + T, s * (hw + over)],
        [hl + e1 - in_ - (c1 ? back : 0), H + R + T, 0],
        [-hl - e0 + in_ + (c0 ? back : 0), H + R + T, 0],
      ];
      const roof = [p[0], p[1]];
      if (c1) roof.push([hl + e1, H + R * CUT + T, s * hw * (1 - CUT)]);
      roof.push(p[2], p[3]);
      if (c0) roof.push([-hl - e0, H + R * CUT + T, s * hw * (1 - CUT)]);
      o.face(
        roof,
        [0, nn.y, s * nn.z],
        tile,
        TILES,
        roof.map((q) => [q[0], (slope * (q[1] - H + drop - T)) / (R + drop)]),
        slope,
      );
      // the edge of the roof seen from below and from the end
      o.face(
        [p[0], p[1], [p[1][0], p[1][1] - 0.2, p[1][2]], [p[0][0], p[0][1] - 0.2, p[0][2]]],
        [0, 0, s],
        0x55504a,
        TRIM,
        [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ],
        1,
      );
      if (!hip)
        for (const e of [-1, 1]) {
          const l = e < 0 ? p[0][0] : p[1][0];
          const cut = e < 0 ? c0 : c1;
          const ty = cut ? H + R * CUT : H + R;
          const tw = cut ? s * hw * (1 - CUT) : 0;
          o.face(
            [
              [l, p[0][1], p[0][2]],
              [l, ty + T, tw],
              [l, ty - 0.12, tw],
              [l, p[0][1] - 0.22, p[0][2]],
            ],
            [e, 0, 0],
            0x5d564d,
            TRIM,
            [
              [0, 0],
              [1, 0],
              [1, 1],
              [0, 1],
            ],
            1,
          );
        }
      // soffit
      o.face(
        [
          [p[0][0], p[0][1] - 0.2, p[0][2]],
          [p[1][0], p[1][1] - 0.2, p[1][2]],
          [p[1][0], H - 0.1, s * hw],
          [p[0][0], H - 0.1, s * hw],
        ],
        [0, -1, 0],
        0x6e685e,
        TRIM,
        [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ],
        1,
      );
      if (hip) {
        const m = new THREE.Vector3(R + drop, in_, 0).normalize();
        const l0 = s * (hl + over);
        const l1 = s * (hl + over - in_);
        const sl = Math.hypot(in_, R + drop);
        o.face(
          [
            [l0, H - drop + T, -hw - over],
            [l0, H - drop + T, hw + over],
            [l1, H + R + T, 0],
          ],
          [s * m.x, m.y, 0],
          tile,
          TILES,
          [
            [-hw, 0],
            [hw, 0],
            [0, sl],
          ],
          sl,
        );
      }
    }
    if (!hip)
      o.box(
        -hl - e0 + (c0 ? back : 0),
        H + R + T - 0.03,
        -0.13,
        hl + e1 - (c1 ? back : 0),
        H + R + T + 0.09,
        0.13,
        new THREE.Color(tile).multiplyScalar(0.85).getHex(),
      );
    // Chimneys.
    if (style === HOUSE || style === TOWNHOUSE || style === CIVIC) {
      const n = Math.min(5, hl > 7 ? Math.round(hl / 5) + 1 : 1);
      for (let i = 0; i < n; i++) {
        const l = (((i + 0.5 + (hash(h.seed, 11 + i) - 0.5) * 0.7) / n) * 2 - 1) * (hl - 0.8);
        const w = (hash(h.seed, 21 + i) - 0.5) * hw * 0.5;
        if ((hip && Math.abs(l) > hl - hw) || (Math.abs(l) > hl - 3 && (c0 || c1))) continue;
        const tall = 0.8 + hash(h.seed, 25 + i) * 0.7;
        const y = H + R * (1 - Math.abs(w) / hw);
        o.box(
          l - 0.42,
          y - 0.5,
          w - 0.3,
          l + 0.42,
          H + R + tall,
          w + 0.3,
          paint,
          hash(h.seed, 27 + i) < 0.75 ? BRICK : BLANK,
        );
        o.box(l - 0.5, H + R + tall, w - 0.38, l + 0.5, H + R + tall + 0.12, w + 0.38, 0x77736b);
        for (const e of close ? [-0.2, 0.2] : [])
          o.box(
            l + e - 0.11,
            H + R + tall + 0.12,
            w - 0.11,
            l + e + 0.11,
            H + R + tall + 0.42,
            w + 0.11,
            0x7a4a35,
          );
      }
    }
    // Dormers.
    const lit = (old || style === HOUSE) && R > 2.6;
    const dormers = lit && hash(h.seed, 5) < (old ? 0.62 : 0.35);
    if (close && lit && !dormers) {
      // Roof windows, flat in the tiles.
      const n = Math.max(1, Math.floor(hl / 2.6));
      for (let i = 0; i < n; i++)
        for (const s of [-1, 1]) {
          if (hash(h.seed, 61 + i * 2 + s) < 0.55) continue;
          const l = -hl + ((i + 0.5) * 2 * hl) / n;
          if ((hip || c0 || c1) && Math.abs(l) > hl - hw) continue;
          for (const [a, t0, t1, up, col] of [
            [0.48, 0.3, 0.3 + 1.3 / slope, 0.06, 0x55585a],
            [0.38, 0.3 + 0.1 / slope, 0.3 + 1.2 / slope, 0.075, 0x1f262b],
          ]) {
            const q = (x: number, t: number) => [
              x,
              H + R * t + T + up * nn.y,
              s * (hw * (1 - t) + up * nn.z),
            ];
            o.face(
              [q(l - a, t0), q(l + a, t0), q(l + a, t1), q(l - a, t1)],
              [0, nn.y, s * nn.z],
              col,
              TRIM,
              [
                [0, 0],
                [1, 0],
                [1, 1],
                [0, 1],
              ],
              1,
            );
          }
        }
    }
    if (dormers) {
      const n = Math.max(1, Math.floor(hl / 4));
      for (let i = 0; i < n; i++)
        for (const s of [-1, 1]) {
          if (hash(h.seed, 31 + s) < 0.3) continue;
          const l = -hl + ((i + 0.5) * 2 * hl) / n;
          if ((hip || c0 || c1) && Math.abs(l) > hl - hw) continue;
          const y0 = H + R * 0.2;
          const w0 = s * hw * 0.8;
          const y1 = y0 + 1.35;
          const w1 = s * hw * Math.max(0.05, 1 - (y1 - H) / R);
          o.face(
            [
              [l - 0.6, y0, w0],
              [l + 0.6, y0, w0],
              [l + 0.6, y1, w0],
              [l - 0.6, y1, w0],
            ],
            [0, 0, s],
            0x2b2f31,
            TRIM,
            [
              [0, 0],
              [1, 0],
              [1, 1],
              [0, 1],
            ],
            1,
          );
          for (const e of [-1, 1]) {
            o.face(
              [
                [l + e * 0.72, y0, w0],
                [l + e * 0.72, y1, w0],
                [l + e * 0.72, y1, w1],
              ],
              [e, 0, 0],
              paint,
              BLANK,
              [
                [0, 0],
                [0, 1],
                [1, 1],
              ],
              1,
            );
            o.box(
              l + e * 0.66 - 0.07,
              y0 - 0.05,
              Math.min(w0, w0 + s * 0.03),
              l + e * 0.66 + 0.07,
              y1,
              Math.max(w0, w0 + s * 0.03),
              0xa09a8c,
            );
          }
          o.box(
            l - 0.03,
            y0,
            Math.min(w0, w0 + s * 0.03),
            l + 0.03,
            y1,
            Math.max(w0, w0 + s * 0.03),
            0xa09a8c,
          );
          const a = w0 + s * 0.2;
          o.face(
            [
              [l - 0.85, y1 + 0.02, a],
              [l + 0.85, y1 + 0.02, a],
              [l + 0.85, y1 + 0.42, w1 - s * 0.5],
              [l - 0.85, y1 + 0.42, w1 - s * 0.5],
            ],
            [0, 1, 0.2 * s],
            tile,
            TILES,
            [
              [0, 0],
              [1.7, 0],
              [1.7, 2],
              [0, 2],
            ],
            2,
          );
        }
    }
  }
  // Gables that stand up past the roof in steps, each under a capping of tiles.
  const pale = new THREE.Color(paint).lerp(new THREE.Color(0xc2bba9), 0.6).getHex();
  for (const s of [-1, 1]) {
    if (!steps(s)) continue;
    const n = R > 4 ? 4 : 3;
    for (let i = 0; i < n; i++) {
      const y0 = H + (R * i) / n - (i ? 0 : 0.3);
      const y1 = H + (R * (i + 1)) / n + 0.45;
      const w = hw * (1 - i / n) + 0.12;
      const l0 = s * (hl - 0.28);
      const l1 = s * (hl + 0.24);
      const a = Math.min(l0, l1);
      const b = Math.max(l0, l1);
      for (const e of [-1, 1])
        o.face(
          [
            [e < 0 ? a : b, y0, -w],
            [e < 0 ? a : b, y0, w],
            [e < 0 ? a : b, y1, w],
            [e < 0 ? a : b, y1, -w],
          ],
          [e, 0, 0],
          paint,
          BLANK,
          [
            [hw - w, y0],
            [hw + w, y0],
            [hw + w, y1],
            [hw - w, y1],
          ],
          1,
        );
      for (const e of [-1, 1])
        o.face(
          [
            [a, y0, e * w],
            [b, y0, e * w],
            [b, y1, e * w],
            [a, y1, e * w],
          ],
          [0, 0, e],
          paint,
          BLANK,
          [
            [0, y0],
            [0.5, y0],
            [0.5, y1],
            [0, y1],
          ],
          1,
        );
      const next = i < n - 1 ? hw * (1 - (i + 1) / n) + 0.12 : 0;
      if (next)
        for (const e of [-1, 1])
          o.box(
            a - 0.08,
            y1,
            Math.min(e * next, e * (w + 0.08)),
            b + 0.08,
            y1 + 0.13,
            Math.max(e * next, e * (w + 0.08)),
            0x7a5141,
          );
      else o.box(a - 0.08, y1, -w - 0.08, b + 0.08, y1 + 0.13, w + 0.08, 0x7a5141);
    }
    // the window in the top
    const y = H + 0.75;
    const l = s * (hl + 0.24);
    for (const [a, b, d, col] of [
      [0.62, 0.16, 0.03, pale],
      [0.45, 0, 0.05, 0x22282c],
    ])
      o.box(Math.min(l, l + s * d), y - b, -a, Math.max(l, l + s * d), y + 1.25 + b, a, col);
  }
  // The wall between two town houses comes up through the tiles.
  if (!flat && old && h.ends & 2 && hash(h.seed, 13) < 0.55)
    for (const s of [-1, 1]) {
      const at = (l: number, w: number, y: number) => [l, H + y, s * w];
      const up = 0.42;
      const a = hl - 0.2;
      const b = hl + 0.2;
      const q = [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ];
      o.face(
        [at(a, hw, up), at(b, hw, up), at(b, 0, R + up), at(a, 0, R + up)],
        [0, hw, s * R],
        0x7a5141,
        TRIM,
        q,
        1,
      );
      for (const e of [-1, 1]) {
        const l = e < 0 ? a : b;
        o.face(
          [at(l, hw, -0.1), at(l, hw, up), at(l, 0, R + up), at(l, 0, R - 0.1)],
          [e, 0, 0],
          paint,
          BLANK,
          q,
          1,
        );
      }
      o.face(
        [at(a, hw, -0.1), at(b, hw, -0.1), at(b, hw, up), at(a, hw, up)],
        [0, 0, s],
        paint,
        BLANK,
        q,
        1,
      );
    }
  // Mouldings along the walls: a cornice under the eaves, a course over the ground floor.
  const band = (y0: number, y1: number, out: number) => {
    const a = -hl - (h.ends & 1 ? 0 : out);
    const b = hl + (h.ends & 2 ? 0 : out);
    for (const s of [-1, 1]) {
      const w = s * (hw + out);
      const v = s * hw;
      const q = [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ];
      o.face(
        [
          [a, y0, w],
          [b, y0, w],
          [b, y1, w],
          [a, y1, w],
        ],
        [0, 0, s],
        pale,
        TRIM,
        q,
        1,
      );
      o.face(
        [
          [a, y1, w],
          [b, y1, w],
          [b, y1, v],
          [a, y1, v],
        ],
        [0, 1, 0],
        pale,
        TRIM,
        q,
        1,
      );
      o.face(
        [
          [a, y0, w],
          [b, y0, w],
          [b, y0, v],
          [a, y0, v],
        ],
        [0, -1, 0],
        pale,
        TRIM,
        q,
        1,
      );
    }
    for (const s of [-1, 1]) {
      if (h.ends & (s < 0 ? 1 : 2)) continue;
      const l = s < 0 ? a : b;
      const w = hw + out;
      const q = [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ];
      o.face(
        [
          [l, y0, -w],
          [l, y0, w],
          [l, y1, w],
          [l, y1, -w],
        ],
        [s, 0, 0],
        pale,
        TRIM,
        q,
        1,
      );
      o.face(
        [
          [l, y1, -w],
          [l, y1, w],
          [s * hl, y1, w],
          [s * hl, y1, -w],
        ],
        [0, 1, 0],
        pale,
        TRIM,
        q,
        1,
      );
    }
  };
  if (old || style === CHURCH) band(H - 0.42, H - 0.08, 0.2);
  if (old && h.floors > 1) band(h.floorH - 0.12, h.floorH + 0.1, 0.09);
  // Rain pipes, and the step and little roof at the front door.
  if (close && (old || style === HOUSE))
    for (const s of [-1, 1]) {
      const l = (hash(h.seed, 41 + s) < 0.5 ? -1 : 1) * (hl - 0.22);
      const w = s * (hw + 0.1);
      o.box(l - 0.055, 0, w - 0.055, l + 0.055, H - 0.1, w + 0.055, 0x5c5f5e);
    }
  if (close && (style === HOUSE || (old && hash(h.seed, 15) < 0.5))) {
    const cols = Math.max(1, Math.floor((2 * hl) / pitchOf(style)));
    const k = (coarse(h) * 53) % 1;
    const u = ((Math.floor(k * cols) + 0.5) * 2 * hl) / cols;
    const l = front > 0 ? u - hl : hl - u;
    const w = front * hw;
    const span = (a: number, b: number) => [
      Math.min(w + front * a, w + front * b),
      Math.max(w + front * a, w + front * b),
    ];
    const [s0, s1] = span(0, 0.9);
    o.box(l - 0.85, -0.6, s0, l + 0.85, 0.06, s1, 0x7d7a72);
    if (style === HOUSE && hash(h.seed, 17) < 0.6) {
      const y = 2.42;
      const q = [
        [0, 0],
        [1.9, 0],
        [1.9, 1.1],
        [0, 1.1],
      ];
      const o1 = w + front * 1.05;
      o.face(
        [
          [l - 0.95, y, o1],
          [l + 0.95, y, o1],
          [l + 0.95, y + 0.5, w],
          [l - 0.95, y + 0.5, w],
        ],
        [0, 1.05, 0.5 * front],
        tile,
        TILES,
        q,
        1.1,
      );
      o.face(
        [
          [l - 0.95, y, o1],
          [l + 0.95, y, o1],
          [l + 0.95, y - 0.12, o1],
          [l - 0.95, y - 0.12, o1],
        ],
        [0, 0, front],
        0x55504a,
        TRIM,
        q,
        1,
      );
      for (const e of [-1, 1]) {
        const x = l + e * 0.86;
        const [a, b] = span(0.85, 0.97);
        o.box(x - 0.06, 0, a, x + 0.06, y, b, 0x5a4636);
      }
    }
  }
  if (style === CHURCH && hl > 9) {
    // A square tower with a stepped cap, at the end away from the choir.
    const t = Math.min(hw * 0.62, 3.6);
    const l = -hl + t * 0.6;
    const top = H + R + 9;
    o.box(l - t, -1, -t, l + t, top, t, paint, BLANK);
    for (const y of [H + 1, top - 4.6, top])
      o.box(l - t - 0.25, y, -t - 0.25, l + t + 0.25, y + 0.35, t + 0.25, 0x9d9584);
    for (const s of [-1, 1]) {
      o.box(l - 0.75, top - 3.9, s * t - 0.05, l + 0.75, top - 1, s * t + 0.05, 0x2a2a28);
      o.box(l + s * t - 0.05, top - 3.9, -0.75, l + s * t + 0.05, top - 1, 0.75, 0x2a2a28);
    }
    const cap = (y0: number, r0: number, y1: number, r1: number) => {
      const m = new THREE.Vector2(y1 - y0, r0 - r1).normalize();
      for (const [a, b] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const P = (r: number, y: number, e: number) => [
          l + a * r - b * e * r,
          y,
          b * r + a * e * r,
        ];
        o.face(
          [P(r0, y0, -1), P(r0, y0, 1), P(r1, y1, 1), P(r1, y1, -1)],
          [a * m.x, m.y, b * m.x],
          0x4a5450,
          FLAT,
          [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
          ],
          1,
        );
      }
    };
    const y = top + 0.35;
    cap(y, t + 0.3, y + 1.6, t * 0.86);
    cap(y + 1.6, t * 0.86, y + 3.6, t * 0.4);
    cap(y + 3.6, t * 0.4, y + 5, t * 0.38);
    cap(y + 5, t * 0.5, y + 9, 0.05);
  }
  if (rooms) {
    const q = (y: number, up: number) =>
      o.face(
        [
          [-hl + 0.1, y, -hw + 0.1],
          [hl - 0.1, y, -hw + 0.1],
          [hl - 0.1, y, hw - 0.1],
          [-hl + 0.1, y, hw - 0.1],
        ],
        [0, up, 0],
        up > 0 ? 0x5a4a3a : 0x8b867c,
        ROOM,
        [
          [0, 0],
          [2 * hl, 0],
          [2 * hl, 2 * hw],
          [0, 2 * hw],
        ],
        1,
      );
    for (let f = 0; f <= h.floors; f++) {
      const y = f * h.floorH + (f ? 0 : 0.15);
      if (y > H) break;
      q(y, 1);
      if (f) q(y - 0.22, -1);
    }
    const n = Math.max(1, Math.round(hl / 3));
    for (let i = 1; i < n; i++) {
      const l = -hl + (2 * hl * i) / n;
      for (const s of [-1, 1])
        o.face(
          [
            [l + s * 0.07, 0, -hw + 0.1],
            [l + s * 0.07, 0, hw - 0.1],
            [l + s * 0.07, H, hw - 0.1],
            [l + s * 0.07, H, -hw + 0.1],
          ],
          [s, 0, 0],
          [0x9a9484, 0x8f9488, 0xa08f7e][i % 3],
          ROOM,
          [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
          ],
          1,
        );
    }
  }
}

function surface(m: THREE.MeshStandardNodeMaterial, holes: THREE.DataTexture | null) {
  const out = Fn(() => {
    const wall = varying(attribute<'vec4'>('wall', 'vec4'));
    const info = varying(attribute<'vec4'>('info', 'vec4'));
    const paint = varying(attribute<'vec3'>('color', 'vec3'));
    const kind = wall.w.add(0.5).floor().toVar();
    const style = info.x.add(0.5).floor().toVar();
    const seed = info.y.add(0.5).floor().div(512).toVar();
    const fh = info.z.mul(20).add(0.5).floor().div(20).toVar();
    const tag = info.w.add(0.5).floor().toVar();
    const floors = tag.mod(32);
    const p = positionWorld;
    const n = normalWorldGeometry;
    const c = vec3(0).toVar();
    const rough = float(0.9).toVar();
    const V = cameraPosition.sub(p).toVar();
    const dist = V.length().toVar();
    V.divAssign(dist);
    const hv = vec2(p.x.add(p.z), p.y);
    const near = smoothstep(170, 50, dist).toVar();
    const grime = fbm(vec2(hv.x.mul(0.35), hv.y.mul(0.35)).add(seed.mul(77))).toVar();
    const fine = fbm(hv.mul(2.1)).toVar();

    // ---- plaster, tiles, trim
    const windowed = kind.equal(WALL).or(kind.greaterThanEqual(FRONT));
    const bareWall = windowed.or(kind.equal(BLANK));
    // What sort of house: smart fronts have white mouldings, stone corners and a grooved base.
    const pick = (k: number) => seed.mul(k).fract();
    const smart = style.equal(TOWNHOUSE).or(style.equal(CIVIC));
    const groove = smart.and(pick(23).lessThan(0.4));
    const pale = mix(paint, vec3(0.53, 0.5, 0.43), 0.62).toVar();
    const brick = Fn(() => {
      const q = vec2(hv.x.div(0.3), hv.y.div(0.105));
      const r = q.y.floor();
      const x = q.x.add(r.mul(0.5));
      const fx = x.fract();
      const fy = q.y.fract();
      const joint = smoothstep(0.04, 0.09, fx)
        .mul(smoothstep(0.96, 0.92, fx))
        .mul(smoothstep(0.1, 0.22, fy));
      const tone = vec2(x.floor(), r).dot(vec2(12.989, 78.233)).sin().mul(43758.5).fract();
      const b = mix(color(0x74503f), color(0x8d6a52), tone);
      return mix(color(0x8a8275), mix(b, color(0x6b5648), 0.25), mix(float(0.75), joint, near));
    })();
    If(bareWall, () => {
      const aged = mix(vec3(paint.dot(vec3(0.3, 0.6, 0.1))), paint, 0.86).mul(0.92);
      c.assign(aged.mul(grime.mul(0.24).add(fine.mul(0.1)).add(1)));
      const foot = smart.select(0.85, 0.5);
      If(windowed, () => {
        // The ground floor in courses of mock stone, corner stones, and a hard plinth.
        const low = smoothstep(fh.add(0.02), fh.sub(0.02), wall.y).mul(groove.select(1, 0));
        const line = smoothstep(0.05, 0.02, wall.y.div(0.42).fract().sub(0.5).abs());
        c.assign(mix(c, mix(c, pale, 0.35).mul(line.mul(near).mul(0.35).oneMinus()), low));
        const edge = wall.x.min(wall.z.sub(wall.x));
        const stone = smoothstep(
          0.02,
          0.0,
          edge.sub(wall.y.div(0.84).fract().step(0.5).mul(0.22).add(0.38)),
        );
        c.assign(mix(c, pale, stone.mul(smart.and(pick(41).lessThan(0.45)).select(0.8, 0))));
        const base = smoothstep(foot.add(0.02), foot, wall.y);
        const tint = mix(vec3(0.2, 0.19, 0.17), paint.mul(0.5), pick(19).step(0.5));
        c.assign(
          mix(c, tint.mul(fine.mul(0.2).add(1)), base.mul(style.equal(HALL).select(0.3, 0.85))),
        );
        c.mulAssign(smoothstep(0.05, 0.0, wall.y.sub(foot).abs()).mul(near).mul(0.25).oneMinus());
      });
      // Rain runs down it, damp climbs up it, and plaster has let go low down.
      const run = fbm(vec2(hv.x.mul(1.9), hv.y.mul(0.16)).add(seed.mul(13)));
      c.mulAssign(smoothstep(0.1, 0.9, run).mul(0.24).oneMinus());
      const damp = smoothstep(1.7, 0.0, wall.y.add(grime.mul(1.4)).sub(0.4));
      c.assign(mix(c, c.mul(vec3(0.62, 0.62, 0.56)), damp.mul(0.8)));
      const gone = smoothstep(
        0.6,
        0.67,
        grime
          .add(smoothstep(2.6, 0.2, wall.y).mul(0.42))
          .add(fine.mul(0.14))
          .sub(seed.mul(0.35)),
      );
      c.assign(mix(c, brick, gone.mul(windowed.select(0.9, 0.7))));
      rough.assign(0.93);
    });
    If(kind.equal(BRICK), () => {
      c.assign(brick.mul(grime.mul(0.3).add(0.9)));
    });
    If(kind.equal(TILES), () => {
      // Courses of clay tiles, each a little different, moss where it stays wet.
      const q = vec2(wall.x.div(0.24), wall.y.div(0.3));
      const r = q.y.floor();
      const x = q.x.add(r.mod(2).mul(0.5));
      const tone = vec2(x.floor(), r).dot(vec2(12.9898, 78.233)).sin().mul(43758.5).fract();
      const shade = smoothstep(0.0, 0.22, q.y.fract()).mul(0.42).add(0.58);
      const side = smoothstep(0.0, 0.1, x.fract()).mul(0.2).add(0.8);
      c.assign(paint.mul(tone.mul(0.34).add(0.82).mul(shade).mul(side).sub(1).mul(near).add(1)));
      // Where the roof has been mended the tiles are newer, in straight-edged patches.
      const patch = vec2(wall.x.div(2.4).floor(), wall.y.div(1.5).floor()).add(seed.mul(61));
      const mended = patch.dot(vec2(41.3, 17.9)).sin().mul(43758.5).fract().step(0.95);
      c.assign(mix(c, mix(c, vec3(0.3, 0.13, 0.07), 0.55), mended.mul(0.3)));
      c.mulAssign(grime.mul(0.22).add(0.98));
      c.assign(
        mix(
          c,
          color(0x4e5139),
          smoothstep(0.25, 0.85, grime.add(fine.mul(0.4)).add(n.z.mul(-0.25))).mul(0.42),
        ),
      );
      rough.assign(mix(float(0.76), float(0.9), smoothstep(-0.3, 0.5, fine)));
    });
    If(kind.equal(TRIM), () => {
      c.assign(paint.mul(grime.mul(0.16).add(fine.mul(0.1)).add(1)));
      rough.assign(0.8);
    });
    If(kind.equal(FLAT), () => {
      c.assign(paint.mul(grime.mul(0.24).add(1)));
      rough.assign(mix(float(0.9), float(0.25), smoothstep(0.35, 0.6, grime)));
    });
    If(kind.equal(ROOM), () => {
      c.assign(paint.mul(grime.mul(0.22).add(0.75)));
    });

    // ---- windows and doors
    If(windowed, () => {
      const isTown = smart;
      const church = style.equal(CHURCH);
      const big = style.equal(HALL).or(style.equal(BARN));
      const pitch = isTown.select(
        pitchOf(TOWNHOUSE),
        style
          .equal(FLATS)
          .select(
            pitchOf(FLATS),
            big.select(
              pitchOf(HALL),
              style
                .equal(GARAGES)
                .select(pitchOf(GARAGES), church.select(pitchOf(CHURCH), pitchOf(HOUSE))),
            ),
          ),
      );
      const top = kind.equal(GABLE).and(wall.y.greaterThan(floors.mul(fh)));
      const cols = top.select(1, wall.z.div(pitch).floor().max(1)).toVar();
      const cw = wall.z.div(cols);
      const T = cross(vec3(0, 1, 0), n);
      const depth = float(0.17);
      const vn = V.dot(n).max(0.12);
      const du = V.dot(T).negate().div(vn).mul(depth);
      const dv = V.y.negate().div(vn).mul(depth);
      const ci = wall.x.div(cw).floor();
      const fi = wall.y.div(fh).floor();
      const x = wall.x.sub(ci.add(0.5).mul(cw)).toVar();
      const y = wall.y.sub(fi.mul(fh)).toVar();
      const id = vec2(ci.add(seed.mul(91)), fi.add(seed.mul(37)));
      const rnd = id.dot(vec2(12.9898, 78.233)).sin().mul(43758.5453).fract().toVar();
      const rnd2 = id.dot(vec2(39.346, 11.135)).sin().mul(43758.5453).fract().toVar();
      const ground = fi.equal(0);
      const face = kind.equal(FRONT);
      const door = ground
        .and(face)
        .and(ci.equal(seed.mul(53).fract().mul(cols).floor()))
        .or(style.equal(GARAGES).and(face));
      const shop = ground.and(isTown).and(face).and(pick(17).greaterThan(0.4)).and(door.not());
      const has = fi
        .greaterThanEqual(0)
        .and(fi.lessThan(floors).or(top))
        .and(style.notEqual(GARAGES).or(face))
        .and(
          rnd
            .greaterThan(big.select(0.45, church.select(-1, 0.07)))
            .or(door)
            .or(top),
        );
      const hw = door
        .select(
          style.equal(GARAGES).select(1.2, big.select(1.5, 0.56)),
          shop.select(
            cw.mul(0.38),
            big.select(
              1.1,
              style.equal(FLATS).select(0.8, church.select(0.75, top.select(0.45, 0.57))),
            ),
          ),
        )
        .toVar();
      const y0 = door
        .select(-0.05, shop.select(0.5, big.select(1.9, top.select(0.8, church.select(1.3, 0.9)))))
        .toVar();
      const y1 = door
        .select(
          big.select(3.0, 2.2),
          shop.select(
            2.55,
            big.select(3.1, top.select(1.95, church.select(4.3, isTown.select(2.6, 2.35)))),
          ),
        )
        .toVar();
      const e = fwidth(wall.x).add(fwidth(wall.y)).mul(0.5).add(0.004);
      // Church windows and some shops and doors in town are round at the top.
      const arch = church
        .or(ground.and(isTown).and(pick(31).lessThan(0.45)))
        .select(1, 0)
        .toVar();
      const inside = (a: F, b: F, m: number) => {
        const r = hw.add(m);
        const k = a.div(r).abs().min(1);
        const drop = k.mul(k).oneMinus().max(0).sqrt().oneMinus().mul(r).mul(arch);
        return smoothstep(r, r.sub(e), a.abs())
          .mul(smoothstep(y0.sub(m), y0.sub(m).add(e), b))
          .mul(smoothstep(y1.add(m), y1.add(m).sub(e), b.add(drop)));
      };
      const on = has.select(1, 0);
      const hole = inside(x, y, 0).mul(on).toVar();
      // the raised surround and the stone sill, and rain marks below its ends
      const frameAround = inside(x, y, 0.15)
        .mul(on)
        .mul(isTown.select(0.95, pick(11).greaterThan(0.45).select(0.85, 0.25)))
        .mul(door.select(0.7, 1));
      // Shutters folded back on cottages; a moulded hood over the windows of a smart front.
      const wing = style
        .equal(HOUSE)
        .and(pick(13).lessThan(0.36))
        .and(has)
        .and(door.not())
        .and(top.not())
        .select(1, 0);
      const across = x.abs().sub(hw).sub(0.3);
      const shutter = smoothstep(0.27, 0.27 - 0.02, across.abs())
        .mul(smoothstep(y0.sub(0.06), y0.sub(0.03), y))
        .mul(smoothstep(y1.add(0.06), y1.add(0.03), y))
        .mul(wing);
      const slat = smoothstep(0.1, 0.5, y.div(0.075).fract())
        .mul(0.45)
        .add(0.6)
        .mul(smoothstep(0.2, 0.22, across.abs()).mul(0.35).add(0.85));
      const hood = isTown
        .and(has)
        .and(door.not())
        .and(shop.not())
        .and(pick(47).lessThan(0.6))
        .select(1, 0);
      const over = y.sub(y1);
      const wide = smoothstep(hw.add(0.27), hw.add(0.25), x.abs()).mul(hood);
      const ledge = wide.mul(smoothstep(0.2, 0.21, over)).mul(smoothstep(0.34, 0.33, over));
      const under = wide.mul(smoothstep(0.02, 0.2, over)).mul(smoothstep(0.21, 0.2, over));
      const sill = smoothstep(hw.add(0.14), hw.add(0.1), x.abs())
        .mul(smoothstep(y0.sub(0.12), y0.sub(0.1), y))
        .mul(smoothstep(y0.add(0.01), y0, y))
        .mul(on)
        .mul(door.select(0, 1));
      const drip = smoothstep(0.16, 0.02, x.abs().sub(hw).abs())
        .mul(smoothstep(y0.sub(1.3), y0.sub(0.1), y))
        .mul(smoothstep(y0, y0.sub(0.05), y))
        .mul(on)
        .mul(door.select(0, 1));
      c.mulAssign(drip.mul(0.2).oneMinus());
      c.assign(
        mix(c, mix(paint, vec3(0.56, 0.535, 0.47), 0.75).mul(grime.mul(0.1).add(1)), frameAround),
      );
      c.mulAssign(under.mul(0.35).oneMinus());
      c.assign(mix(c, vec3(0.55, 0.525, 0.46), ledge));
      const green = mix(vec3(0.075, 0.12, 0.085), vec3(0.15, 0.085, 0.05), pick(43).step(0.5));
      c.assign(mix(c, green.mul(mix(float(1), slat, near)), shutter));
      c.assign(mix(c, vec3(0.42, 0.41, 0.38), sill));
      // what is in the opening
      const gx = x.add(du).toVar();
      const gy = y.add(dv).toVar();
      const glass = inside(gx, gy, 0).toVar();
      const wood = mix(
        mix(
          vec3(0.5, 0.49, 0.46),
          vec3(0.2, 0.13, 0.085),
          seed.mul(7).fract().greaterThan(0.6).select(1, 0),
        ),
        vec3(0.17, 0.2, 0.17),
        rnd2.greaterThan(0.93).select(1, 0),
      );
      const bar = float(1)
        .sub(
          smoothstep(0.075, 0.055, hw.sub(gx.abs()))
            .oneMinus()
            .mul(smoothstep(0.075, 0.055, gy.sub(y0)).oneMinus())
            .mul(smoothstep(0.075, 0.055, y1.sub(gy)).oneMinus()),
        )
        .max(smoothstep(0.04, 0.028, gx.abs()))
        .max(smoothstep(0.035, 0.024, gy.sub(y0.add(y1.sub(y0).mul(0.68))).abs()))
        .mul(near.mul(0.6).add(0.4));
      const curtain = smoothstep(0.35, 0.5, gx.abs().div(hw).add(rnd2.mul(0.5)).sub(0.25)).mul(
        rnd.greaterThan(0.45).select(0.55, 0),
      );
      const blind = rnd2
        .lessThan(0.2)
        .and(shop.not())
        .select(smoothstep(0.02, 0, y1.sub(gy).sub(rnd.mul(1.4))), 0);
      const pane = mix(vec3(0.028, 0.032, 0.035), vec3(0.3, 0.29, 0.26), curtain).toVar();
      pane.assign(
        mix(pane, vec3(0.33, 0.31, 0.27).mul(gy.mul(22).sin().mul(0.12).add(0.9)), blind),
      );
      const leaf = mix(
        vec3(0.19, 0.13, 0.09),
        vec3(0.16, 0.2, 0.19),
        seed.mul(29).fract().greaterThan(0.5).select(1, 0),
      )
        .mul(smoothstep(0.0, 0.03, gx.mul(3.4).fract().sub(0.5).abs()).mul(0.4).add(0.6))
        .mul(fine.mul(0.2).add(1));
      const open = mix(pane, wood, bar).toVar();
      const shine = float(0.1).toVar();
      If(door, () => {
        open.assign(leaf);
        shine.assign(0.7);
      });
      shine.assign(mix(shine, float(0.75), bar.max(curtain.mul(0.3))));
      // the pane's own shade from the wall it is set in
      const shade = smoothstep(0, 0.35, y1.sub(gy)).mul(0.5).add(0.5);
      const reveal = paint.mul(0.55);
      const seen = mix(reveal, open.mul(shade), glass);
      c.assign(mix(c, seen, hole));
      rough.assign(mix(rough, mix(float(0.9), shine, glass), hole));
    });

    if (holes) {
      const row = tag.div(32).floor();
      const h0 = textureLoad(holes, ivec2(int(0), int(row)));
      const inside = frontFacing.not();
      If(inside.and(kind.notEqual(ROOM)), () => {
        c.assign(
          kind
            .equal(TILES)
            .select(vec3(0.12, 0.085, 0.06), vec3(0.42, 0.4, 0.36))
            .mul(grime.mul(0.2).add(0.8)),
        );
        rough.assign(0.95);
      });
      If(h0.x.greaterThan(0.5), () => {
        const rag = fbm(p.xy.add(p.zx).mul(1.3))
          .mul(0.24)
          .add(noise(p.xy.mul(3.1).add(p.zz)).mul(0.1))
          .toVar();
        const near1 = float(9).toVar();
        Loop({ start: int(1), end: int(HOLES + 1), type: 'int' }, ({ i }) => {
          const q = textureLoad(holes, ivec2(i as unknown as THREE.Node<'int'>, int(row)));
          const k = p.sub(q.xyz).length().div(q.w.max(0.01));
          near1.assign(near1.min(q.w.greaterThan(0).select(k, 9)));
        });
        const d = near1.add(rag).toVar();
        // Inner walls and floors break back less than the outer skin.
        Discard(d.lessThan(kind.equal(ROOM).select(0.72, 1)));
        const lip = smoothstep(1.55, 1.25, d.add(fine.mul(0.2)));
        If(kind.equal(TILES).or(kind.equal(ROOM)), () => {
          c.assign(mix(c, vec3(0.1, 0.075, 0.055), smoothstep(1.35, 1.05, d)));
        }).Else(() => {
          c.assign(mix(c, brick, lip));
          c.assign(mix(c, brick.mul(1.12).add(0.04), smoothstep(1.12, 1.0, d)));
        });
        const soot = smoothstep(2.9, 1.0, d).mul(h0.y);
        c.mulAssign(soot.mul(0.68).oneMinus());
        rough.assign(mix(rough, float(0.96), smoothstep(2.2, 1.2, d)));
      });
    }
    // Contact shade under the eaves and at the foot.
    return vec4(c, rough);
  })().toVar();
  m.colorNode = out.rgb;
  m.roughnessNode = out.a;
}

export interface Houses {
  group: THREE.Group;
  /** Blows a hole at a point of a house. */
  hit(h: House, x: number, y: number, z: number, r: number, soot: number): void;
  breakable(h: House): boolean;
  /** How far a house has come down, 0 standing to 1 gone; only where houses can fall. */
  fall(h: House, k: number): void;
}

/** Which long side looks on the street: 1 or -1. */
function streetSide(town: Town, h: House): number {
  let best = 0;
  let side = h.seed < 0.5 ? -1 : 1;
  for (const e of [-1, 1]) {
    let score = 0;
    for (const a of [-0.6, 0, 0.6])
      for (let d = 2; d < 26; d += 3) {
        const l = a * h.hl;
        const w = e * (h.hw + d);
        if (town.kind(h.x + l * h.c - w * h.s, h.z + l * h.s + w * h.c) === LAND.street) {
          score += 30 - d;
          break;
        }
      }
    if (score > best) {
      best = score;
      side = e;
    }
  }
  return side;
}

/** Lets a house go down: it sinks and leans as its walls give, and is gone at the end. */
function falling(m: THREE.MeshStandardNodeMaterial, rows: THREE.DataTexture) {
  m.positionNode = Fn(() => {
    const row = attribute<'vec4'>('info', 'vec4').w.add(0.5).floor().div(32).floor();
    const k = textureLoad(rows, ivec2(int(0), int(row))).z;
    const at = textureLoad(rows, ivec2(int(HOLES + 1), int(row)));
    const p = positionLocal.toVar();
    const up = p.y.sub(at.x).max(0);
    const lean = up.mul(k.mul(k.oneMinus())).mul(0.5);
    const crumble = noise(p.xz.mul(0.31).add(p.yy.mul(0.17)))
      .mul(k)
      .mul(1.6);
    return vec3(
      p.x.add(lean.mul(at.z)).add(crumble),
      p.y.sub(k.mul(at.y)).add(crumble),
      p.z.add(lean.mul(at.w)).sub(crumble),
    );
  })();
}

/** `falls`: any house of the fine grids can come down, not only have holes shot in it. */
export function houses(town: Town, falls = false): Houses {
  const group = new THREE.Group();
  const whole = new THREE.MeshStandardNodeMaterial({ shadowSide: THREE.DoubleSide });
  surface(whole, null);
  const near = town.houses.filter(
    (h) => Math.hypot(h.x - BX, h.z - BZ) < BREAK && h.style !== SHED,
  );
  const holed = near.length;
  if (falls) {
    // The first row after those is for houses that never fall.
    const first = new Set(near);
    near.push(
      ...town.houses.filter(
        (h) => !first.has(h) && Math.abs(h.x) < NEAR - 5 && Math.abs(h.z) < NEAR - 5,
      ),
    );
  }
  const row = new Map(near.map((h, i) => [h.id, i]));
  const wide = HOLES + (falls ? 2 : 1);
  const rows = near.length + (falls ? 1 : 0);
  const data = new Float32Array(wide * rows * 4);
  if (falls)
    near.forEach((h, i) => {
      const a = h.seed * 40;
      data.set([h.base, h.h + h.roof + 4, Math.cos(a), Math.sin(a)], (i * wide + HOLES + 1) * 4);
    });
  const tex = new THREE.DataTexture(data, wide, rows, THREE.RGBAFormat, THREE.FloatType);
  tex.needsUpdate = true;
  const broken = new THREE.MeshStandardNodeMaterial({
    side: THREE.DoubleSide,
    shadowSide: THREE.DoubleSide,
  });
  surface(broken, tex);
  if (falls) for (const m of [whole, broken]) falling(m, tex);

  const tiles = new Map<string, { s: Shell; open: boolean; from: [number, number][] }>();
  for (const h of town.houses) {
    const r = row.get(h.id);
    const open = r !== undefined && r < holed;
    const size = open ? 130 : 512;
    const key = `${open ? 'b' : 'w'}${Math.floor(h.x / size)},${Math.floor(h.z / size)}`;
    let t = tiles.get(key);
    if (!t) tiles.set(key, (t = { s: new Shell(h), open, from: [] }));
    t.s.row = r ?? (falls ? near.length : 0);
    if (r !== undefined) t.from.push([r, t.s.idx.length]);
    build(t.s, h, open, streetSide(town, h));
  }
  /** By row: takes a house out of the mesh of the whole ones, and puts it into that of the broken
   * ones. */
  const parts: { whole(): void; broken(): void }[] = [];
  const state = new Uint8Array(near.length);
  for (const { s, open, from } of tiles.values()) {
    const g = s.geometry();
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(s.idx), 1));
    const mesh = new THREE.Mesh(g, whole);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    // Nobody sees the rooms of a house without holes, nor pays for them: they are drawn, and the
    // walls with the shader that cuts holes, from the first shell on.
    const all = s.idx;
    const index = g.index!;
    const inner = (i: number) => s.wall[all[i] * 4 + 3] === ROOM;
    if (open) for (let i = 0; i < all.length; i += 3) if (inner(i)) index.array.fill(0, i, i + 3);
    let rest: { mesh: THREE.Mesh; index: THREE.BufferAttribute; n: number } | null = null;
    if (open) {
      const b = new THREE.BufferGeometry();
      for (const [name, a] of Object.entries(g.attributes)) b.setAttribute(name, a);
      const index = new THREE.BufferAttribute(new Uint32Array(all.length), 1);
      b.setIndex(index);
      b.boundingSphere = g.boundingSphere;
      b.setDrawRange(0, 3);
      const m = new THREE.Mesh(b, broken);
      m.castShadow = m.receiveShadow = true;
      m.visible = false;
      group.add(m);
      rest = { mesh: m, index, n: 0 };
    }
    from.forEach(([r, i0], k) => {
      const i1 = from[k + 1]?.[1] ?? all.length;
      parts[r] = {
        whole() {
          index.array.fill(0, i0, i1);
          index.addUpdateRange(i0, i1 - i0);
          index.needsUpdate = true;
        },
        broken() {
          if (!rest) return;
          rest.index.array.set(all.slice(i0, i1), rest.n);
          rest.index.addUpdateRange(rest.n, i1 - i0);
          rest.index.needsUpdate = true;
          rest.n += i1 - i0;
          rest.mesh.geometry.setDrawRange(0, rest.n);
          rest.mesh.visible = true;
        },
      };
    });
  }
  const next = new Uint8Array(near.length);
  return {
    group,
    breakable: (h) => (row.get(h.id) ?? holed) < holed,
    hit(h, x, y, z, r, soot) {
      const k = row.get(h.id);
      if (k === undefined || k >= holed) return;
      if (!state[k]) {
        // From now on with its rooms, and with holes.
        state[k] = 1;
        parts[k].whole();
        parts[k].broken();
      }
      const at = k * wide * 4;
      data[at] = 1;
      data[at + 1] = Math.max(data[at + 1], soot);
      const slot = at + (1 + (next[k]++ % HOLES)) * 4;
      data[slot] = x;
      data[slot + 1] = y;
      data[slot + 2] = z;
      data[slot + 3] = r;
      tex.needsUpdate = true;
    },
    fall(h, k) {
      const at = row.get(h.id);
      if (at === undefined || !falls) return;
      data[at * wide * 4 + 2] = k;
      if (k >= 1 && !state[at]) {
        // Under the ground now, whatever is left of it.
        state[at] = 1;
        parts[at].whole();
      }
      tex.needsUpdate = true;
    },
  };
}
