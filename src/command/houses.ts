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
  [HOUSE]: [0xb3aa98, 0xa59a80, 0x9d9a93, 0xb0a07c, 0x99907f, 0xaaa49c, 0x8f8a80, 0xa38d78],
  [TOWNHOUSE]: [0xb5a582, 0xa8a294, 0xa8937f, 0x9aa090, 0xb6ae9c, 0xa99a72, 0x9c9691, 0xa78f86],
  [FLATS]: [0xa3a19b, 0x9f9a8d, 0xaaa79f],
  [HALL]: [0x8f9190, 0x868a87, 0x99958a],
  [BARN]: [0x8d8271, 0x7d7263, 0x938a7c],
  [CHURCH]: [0xb8b1a0],
  [CIVIC]: [0xaea58f, 0xa19c91],
  [GARAGES]: [0x908d86, 0x858078],
  [SHED]: [0x6f6558, 0x7b746a, 0x655c52],
};
const ROOF = [0x6d4a3b, 0x5f4338, 0x764f3c, 0x584943, 0x664a3f, 0x4d4a49];

/** kinds of surface */
const WALL = 0;
const TILES = 1;
const TRIM = 2;
const ROOM = 3;
const BLANK = 4;
const FLAT = 5;

const hash = (a: number, b: number) => {
  const r = Math.sin(a * 91.17 + b * 47.63) * 43758.5453;
  return r - Math.floor(r);
};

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

function build(o: Shell, h: House, rooms: boolean) {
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
      style === SHED ? BLANK : WALL,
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
    if (!flat && !hip) p.push([s * hl, H + R, 0]);
    p.push([s * hl, H, -hw]);
    o.face(
      p,
      n,
      paint,
      joined || style === SHED || hash(h.seed, s) < 0.25 ? BLANK : WALL,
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
    for (const s of [-1, 1]) {
      const p = [
        [-hl - e0, H - drop + T, s * (hw + over)],
        [hl + e1, H - drop + T, s * (hw + over)],
        [hl + e1 - in_, H + R + T, 0],
        [-hl - e0 + in_, H + R + T, 0],
      ];
      o.face(
        p,
        [0, nn.y, s * nn.z],
        tile,
        TILES,
        [
          [p[0][0], 0],
          [p[1][0], 0],
          [p[2][0], slope],
          [p[3][0], slope],
        ],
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
          o.face(
            [
              [l, p[0][1], p[0][2]],
              [l, H + R + T, 0],
              [l, H + R - 0.12, 0],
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
        -hl - e0,
        H + R + T - 0.03,
        -0.13,
        hl + e1,
        H + R + T + 0.09,
        0.13,
        new THREE.Color(tile).multiplyScalar(0.85).getHex(),
      );
    // Chimneys.
    if (style === HOUSE || style === TOWNHOUSE || style === CIVIC) {
      const n = hl > 7 ? 2 : 1;
      for (let i = 0; i < n; i++) {
        const l =
          (hash(h.seed, 11 + i) - 0.5) * hl * (n > 1 ? 0.7 : 1.1) + (n > 1 ? (i - 0.5) * hl : 0);
        const w = (hash(h.seed, 21 + i) - 0.5) * hw * 0.5;
        if (hip && Math.abs(l) > hl - hw) continue;
        const y = H + R * (1 - Math.abs(w) / hw);
        o.box(
          l - 0.42,
          y - 0.5,
          w - 0.3,
          l + 0.42,
          H + R + 1.0,
          w + 0.3,
          i ? 0x6f5a4c : 0x857a6c,
          BLANK,
        );
        o.box(l - 0.5, H + R + 1.0, w - 0.38, l + 0.5, H + R + 1.12, w + 0.38, 0x6d6a64);
      }
    }
    // Dormers.
    if ((style === HOUSE || style === TOWNHOUSE) && R > 2.6 && hash(h.seed, 5) < 0.45) {
      const n = Math.max(1, Math.floor(hl / 4));
      for (let i = 0; i < n; i++)
        for (const s of [-1, 1]) {
          if (hash(h.seed, 31 + s) < 0.3) continue;
          const l = -hl + ((i + 0.5) * 2 * hl) / n;
          if (hip && Math.abs(l) > hl - hw) continue;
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
    const bareWall = kind.equal(WALL).or(kind.equal(BLANK));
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
      const aged = mix(vec3(paint.dot(vec3(0.3, 0.6, 0.1))), paint, 0.62).mul(0.9);
      c.assign(aged.mul(grime.mul(0.24).add(fine.mul(0.1)).add(1)));
      // Rain runs down it, damp climbs up it, and plaster has let go low down.
      const run = fbm(vec2(hv.x.mul(1.9), hv.y.mul(0.16)).add(seed.mul(13)));
      c.mulAssign(smoothstep(0.1, 0.9, run).mul(0.34).oneMinus());
      const damp = smoothstep(1.7, 0.0, wall.y.add(grime.mul(1.4)).sub(0.4));
      c.assign(mix(c, c.mul(vec3(0.62, 0.62, 0.56)), damp.mul(0.8)));
      const gone = smoothstep(
        0.52,
        0.6,
        grime
          .add(smoothstep(2.6, 0.2, wall.y).mul(0.42))
          .add(fine.mul(0.14))
          .sub(seed.mul(0.35)),
      );
      c.assign(mix(c, brick, gone.mul(kind.equal(WALL).select(0.9, 0.7))));
      rough.assign(0.93);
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
      c.mulAssign(grime.mul(0.22).add(0.98));
      c.assign(
        mix(
          c,
          color(0x4e5139),
          smoothstep(0.25, 0.85, grime.add(fine.mul(0.4)).add(n.z.mul(-0.25))).mul(0.62),
        ),
      );
      rough.assign(mix(float(0.62), float(0.9), smoothstep(-0.3, 0.5, fine)));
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
    If(kind.equal(WALL), () => {
      const isTown = style.equal(TOWNHOUSE).or(style.equal(CIVIC));
      const big = style.equal(HALL).or(style.equal(BARN));
      const pitch = isTown.select(
        2.35,
        style.equal(FLATS).select(2.9, big.select(4.6, style.equal(GARAGES).select(3, 3.1))),
      );
      const cols = wall.z.div(pitch).floor().max(1);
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
      const door = ground
        .and(ci.equal(seed.mul(53).fract().mul(cols).floor()))
        .or(style.equal(GARAGES));
      const shop = ground.and(isTown).and(seed.mul(17).fract().greaterThan(0.45)).and(door.not());
      const has = fi
        .greaterThanEqual(0)
        .and(fi.lessThan(floors))
        .and(rnd.greaterThan(big.select(0.45, 0.07)).or(door));
      const hw = door
        .select(
          style.equal(GARAGES).select(1.2, big.select(1.5, 0.56)),
          shop.select(cw.mul(0.36), big.select(1.1, style.equal(FLATS).select(0.78, 0.53))),
        )
        .toVar();
      const y0 = door.select(-0.05, shop.select(0.45, big.select(1.9, 0.92))).toVar();
      const y1 = door
        .select(big.select(3.0, 2.2), shop.select(2.55, big.select(3.1, isTown.select(2.55, 2.3))))
        .toVar();
      const e = fwidth(wall.x).add(fwidth(wall.y)).mul(0.5).add(0.004);
      const inside = (a: F, b: F, m: number) =>
        smoothstep(hw.add(m), hw.add(m).sub(e), a.abs())
          .mul(smoothstep(y0.sub(m), y0.sub(m).add(e), b))
          .mul(smoothstep(y1.add(m), y1.add(m).sub(e), b));
      const on = has.select(1, 0);
      const hole = inside(x, y, 0).mul(on).toVar();
      // the raised surround and the stone sill, and rain marks below its ends
      const frameAround = inside(x, y, 0.15)
        .mul(on)
        .mul(isTown.select(0.8, 0.3))
        .mul(door.select(0.6, 1));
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
        mix(c, mix(paint, vec3(0.5, 0.485, 0.45), 0.5).mul(grime.mul(0.1).add(1)), frameAround),
      );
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
}

export function houses(town: Town): Houses {
  const group = new THREE.Group();
  const whole = new THREE.MeshStandardNodeMaterial();
  surface(whole, null);
  const near = town.houses.filter(
    (h) => Math.hypot(h.x - BX, h.z - BZ) < BREAK && h.style !== SHED,
  );
  const row = new Map(near.map((h, i) => [h.id, i]));
  const data = new Float32Array((HOLES + 1) * near.length * 4);
  const tex = new THREE.DataTexture(
    data,
    HOLES + 1,
    near.length,
    THREE.RGBAFormat,
    THREE.FloatType,
  );
  tex.needsUpdate = true;
  const broken = new THREE.MeshStandardNodeMaterial({
    side: THREE.DoubleSide,
    shadowSide: THREE.DoubleSide,
  });
  surface(broken, tex);

  const tiles = new Map<string, Shell>();
  for (const h of town.houses) {
    const r = row.get(h.id);
    const size = r === undefined ? 512 : 130;
    const key = `${r === undefined ? 'w' : 'b'}${Math.floor(h.x / size)},${Math.floor(h.z / size)}`;
    let s = tiles.get(key);
    if (!s) tiles.set(key, (s = new Shell(h)));
    s.row = r ?? 0;
    build(s, h, r !== undefined);
  }
  for (const [key, s] of tiles) {
    const mesh = new THREE.Mesh(s.geometry(), key[0] === 'w' ? whole : broken);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
  const next = new Uint8Array(near.length);
  return {
    group,
    breakable: (h) => row.has(h.id),
    hit(h, x, y, z, r, soot) {
      const k = row.get(h.id);
      if (k === undefined) return;
      const at = k * (HOLES + 1) * 4;
      data[at] = 1;
      data[at + 1] = Math.max(data[at + 1], soot);
      const slot = at + (1 + (next[k]++ % HOLES)) * 4;
      data[slot] = x;
      data[slot + 1] = y;
      data[slot + 2] = z;
      data[slot + 3] = r;
      tex.needsUpdate = true;
    },
  };
}
