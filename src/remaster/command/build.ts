// Puts a house together from its look (looks.ts): walls, roof, and the things on and round it that
// tell one sort of house from another. The wall next to a street gets the door and the shops.
import { bayOf } from './fronts';
import type { Look } from './looks';
import {
  blend,
  BLANK,
  BOARDS,
  BRICK,
  coarse,
  FLAT,
  FRONT,
  GABLE,
  hash,
  type P,
  PLASTER,
  ROOM,
  shade,
  type Shell,
  TILES,
  TRIM,
  WALL,
} from './shell';
import { FLATS, HOUSE, SHED, type House } from './town';

/** The wall runs into the ground, so a slope never shows a gap. */
const DOWN = -1.6;
/** tiles sit on the rafters */
const T = 0.1;
/** how far up the slope a clipped gable begins */
const CUT = 0.62;
const GLASS = 0x22292d;
const STONE = 0x7d7b75;
const DARK = 0x55504a;

/** One of the four walls: `box` puts something on it, u along it from its left end, out from it. */
interface Wall {
  len: number;
  box(
    u0: number,
    y0: number,
    a: number,
    u1: number,
    y1: number,
    b: number,
    col: number,
    kind?: number,
    under?: boolean,
  ): void;
  /** a point of it in the house's frame */
  at(u: number, y: number, out: number): P;
  /** the way it faces */
  n: P;
  joined: boolean;
}

/** What a house is drawn as: one building, or two where it has a wing, each on its part of the ground. */
function pieces(h: House, k: Look): [House, Look][] {
  if (!k.wing) return [[h, k]];
  const { end, share, look } = k.wing;
  const main = { ...k, wing: undefined };
  const long = k.turned ? h.hw : h.hl;
  const [ax, az] = k.turned ? [-h.s, h.c] : [h.c, h.s];
  const piece = (part: number, side: number): House => {
    const at = side * long * (1 - part);
    const to = { ...h, x: h.x + ax * at, z: h.z + az * at };
    return k.turned ? { ...to, hw: long * part } : { ...to, hl: long * part };
  };
  return [
    [piece(1 - share, -end), main],
    [piece(share, end), look],
  ];
}

/** Where the front door is, and the way it opens, on the ground. */
export function doorOf(h0: House, k0: Look): [at: [number, number], out: [number, number]] {
  const [p, k] = pieces(h0, k0)[0];
  const h = k.turned ? { ...p, hl: p.hw, hw: p.hl, c: -p.s, s: p.c } : p;
  const { w, l } = k.front;
  const long = w ? h.hl : h.hw;
  const cols = Math.max(1, Math.floor((2 * long) / bayOf(k.face)));
  const u = ((Math.floor(((coarse(h) * 53) % 1) * cols) + 0.5) * 2 * long) / cols;
  const [x, z] = w
    ? [w > 0 ? u - long : long - u, w * h.hw]
    : [l * h.hl, l > 0 ? long - u : u - long];
  const n = w ? [-h.s * w, h.c * w] : [h.c * l, h.s * l];
  return [
    [h.x + x * h.c - z * h.s, h.z + x * h.s + z * h.c],
    [n[0], n[1]],
  ];
}

/** `rooms`: with floors and inner walls, for a house that can be shot open. */
export function build(o: Shell, h0: House, k: Look, rooms: boolean) {
  if (k.wing) {
    for (const [h, look] of pieces(h0, k)) build(o, h, look, rooms);
    return;
  }
  const own = { ...h0, floors: k.floors, floorH: k.floorH };
  const h: House = k.turned ? { ...own, hl: h0.hw, hw: h0.hl, c: -h0.s, s: h0.c } : own;
  o.at(h);
  o.skin = k.skin;
  o.cover = k.cover;
  o.front = k.face;
  const bay = bayOf(k.face);
  const { hl, hw, style } = h;
  const H = k.h;
  const R = k.roof;
  const { paint, tile, accent, make } = k;
  const r = (i: number) => hash(h.seed, i);
  const pale = blend(paint, 0xc2bba9, 0.6);
  // Small things nobody can see from the battle are left off the far houses.
  const close = Math.hypot(h.x, h.z) < 750;
  const [jl0, jl1, jw0, jw1] = k.joined;
  const ends = [-1, 1] as const;
  const joinedEnd = (s: number) => (s < 0 ? jl0 : jl1);
  const joinedSide = (s: number) => (s < 0 ? jw0 : jw1);
  const old =
    make === 'row' ||
    make === 'gabled' ||
    make === 'mansard' ||
    make === 'tenement' ||
    make === 'turret' ||
    make === 'palace' ||
    make === 'townhall';

  const long = (s: number): Wall => ({
    len: 2 * hl,
    n: [0, 0, s],
    joined: joinedSide(s),
    at: (u, y, out) => [s > 0 ? u - hl : hl - u, y, s * (hw + out)],
    box: (u0, y0, a, u1, y1, b, col, kind, under) =>
      o.box(
        s > 0 ? u0 - hl : hl - u0,
        y0,
        s * (hw + a),
        s > 0 ? u1 - hl : hl - u1,
        y1,
        s * (hw + b),
        col,
        kind,
        under,
      ),
  });
  const short = (s: number): Wall => ({
    len: 2 * hw,
    n: [s, 0, 0],
    joined: joinedEnd(s),
    at: (u, y, out) => [s * (hl + out), y, s > 0 ? hw - u : u - hw],
    box: (u0, y0, a, u1, y1, b, col, kind, under) =>
      o.box(
        s * (hl + a),
        y0,
        s > 0 ? hw - u0 : u0 - hw,
        s * (hl + b),
        y1,
        s > 0 ? hw - u1 : u1 - hw,
        col,
        kind,
        under,
      ),
  });
  const front = k.front.w ? long(k.front.w) : short(k.front.l);
  const back = k.front.w ? long(-k.front.w) : short(-k.front.l);
  const others = k.front.w ? [short(-1), short(1)] : [long(-1), long(1)];
  const cols = (w: Wall) => Math.max(1, Math.floor(w.len / bay));
  /** the window piece with the front door in it */
  const doorCol = Math.floor(((coarse(h) * 53) % 1) * cols(front));

  // ------------------------------------------------------------------ the shape of the roof
  // From the eaves up: how far in from the wall, and how far up.
  const slope: P[] =
    k.form === 'mansard'
      ? [
          [0, 0],
          [hw * 0.24, R * 0.66],
          [hw, R],
        ]
      : k.form === 'barrel'
        ? [0, 1, 2, 3, 4, 5, 6].map((i) => {
            const a = (i / 6) * (Math.PI / 2);
            return [hw * (1 - Math.cos(a)), R * Math.sin(a)];
          })
        : [
            [0, 0],
            [hw, R],
          ];
  const pitched = k.form === 'gable' || k.form === 'hip' || k.form === 'mansard';
  const roofed = pitched || k.form === 'barrel';
  const hip = (s: number) =>
    !joinedEnd(s) && (k.form === 'hip' || (k.form === 'mansard' && make !== 'barn'));
  const clip = (s: number) =>
    k.gable === 'clip' && k.form === 'gable' && !joinedEnd(s) && (!old || k.front.l !== -s);
  const screen = (s: number) =>
    (k.gable === 'steps' || k.gable === 'curve') &&
    k.form === 'gable' &&
    !joinedEnd(s) &&
    (k.front.l ? k.front.l === s : true);
  // Hips on a house wider than long are drawn in less, so that they meet.
  const draw = Math.min(1, (hl * 0.96) / hw);

  // ------------------------------------------------------------------ walls
  const bare = make === 'hut' || make === 'silo';
  if (k.form !== 'none') {
    const lip = k.form === 'flat' ? 0 : 0;
    const wallKind = (w: Wall, i: number) =>
      w.joined || bare ? BLANK : w.n[0] === front.n[0] && w.n[2] === front.n[2] ? FRONT : i;
    for (const s of ends) {
      const w = long(s);
      const y = k.form === 'mono' && s < 0 ? H + R : k.form === 'saw' ? H : H + lip;
      o.face(
        [w.at(0, DOWN, 0), w.at(w.len, DOWN, 0), w.at(w.len, y, 0), w.at(0, y, 0)],
        w.n,
        paint,
        wallKind(w, WALL),
        [
          [0, DOWN],
          [w.len, DOWN],
          [w.len, y],
          [0, y],
        ],
        w.len,
      );
    }
    for (const s of ends) {
      const w = short(s);
      const up: P[] = []; // of the gable, from its right foot over the top to its left
      if (k.form === 'mono') up.push(s > 0 ? [w.len, H + R] : [0, H + R]);
      else if (k.form === 'saw') {
        /* the teeth have ends of their own */
      } else if (roofed && !hip(s)) {
        if (clip(s))
          up.push([hw + hw * (1 - CUT), H + R * CUT], [hw - hw * (1 - CUT), H + R * CUT]);
        else {
          for (const [d, y] of slope.slice(1)) up.push([w.len - d, H + y]);
          for (const [d, y] of slope.slice(1, -1).reverse()) up.push([d, H + y]);
        }
      }
      const flush = (p: P[], kind: number) =>
        o.face(
          p.map((q) => w.at(q[0], q[1], 0)),
          w.n,
          paint,
          kind,
          p,
          w.len,
        );
      const blind = !old && r(s) < 0.12 && !(k.front.l === s);
      const kind = blind ? BLANK : wallKind(w, WALL);
      const top = !w.joined && !bare && R > 2.6 && (old || style === HOUSE) && k.form === 'gable';
      const foot = [
        [0, DOWN],
        [w.len, DOWN],
      ];
      if (k.form === 'mono')
        flush(s > 0 ? [...foot, [w.len, H + R], [0, H]] : [...foot, [w.len, H], [0, H + R]], kind);
      else if (top && kind === FRONT) {
        flush([...foot, [w.len, H], [0, H]], kind);
        flush([[0, H], [w.len, H], ...up], GABLE);
      } else flush([...foot, [w.len, H], ...up, [0, H]], top && !blind ? GABLE : kind);
    }
  }

  // ------------------------------------------------------------------ roofs
  const dk = shade(tile, 0.85);
  const long0 = Math.hypot(slope[1][0], slope[1][1]) || 1;
  if (roofed) {
    const over =
      make === 'chalet'
        ? 0.95
        : make === 'hut'
          ? 0.2
          : make === 'mansard' || make === 'palace'
            ? 0.3
            : 0.42;
    const verge = make === 'chalet' ? 0.8 : 0.22;
    const sideOver = (s: number) => (joinedSide(s) ? 0.03 : over);
    // How far each end of the roof reaches at a given inset from the long wall.
    const reach = (s: number, d: number) =>
      s * (hl + (joinedEnd(s) ? 0 : hip(s) ? (d < 0 ? -d : -d * draw) : screen(s) ? -0.1 : verge));
    const back_ = hw * (1 - CUT) * 0.9;
    for (const s of ends) {
      const ov = sideOver(s);
      const p0 = [-ov, (-ov * slope[1][1]) / slope[1][0]];
      if (k.form === 'barrel') p0[1] = -0.05;
      const line = [p0, ...slope.slice(1)];
      let v = 0;
      for (let i = 0; i + 1 < line.length; i++) {
        const [d0, y0] = line[i];
        const [d1, y1] = line[i + 1];
        const len = Math.hypot(d1 - d0, y1 - y0);
        const at = (e: number, d: number, y: number) => [
          e < 0 ? reach(-1, d) : reach(1, d),
          H + y + T,
          s * (hw - d),
        ];
        const p = [at(-1, d0, y0), at(1, d0, y0)];
        const last = i + 2 === line.length;
        const c0 = last && clip(-1);
        const c1 = last && clip(1);
        const [a, b] = [at(1, d1, y1), at(-1, d1, y1)];
        if (c1) {
          p.push([a[0], H + R * CUT + T, s * hw * (1 - CUT)]);
          a[0] -= back_;
        }
        p.push(a);
        if (Math.abs(a[0] - b[0]) > 0.02) p.push(b);
        if (c0) {
          b[0] += back_;
          p.push([b[0] - back_, H + R * CUT + T, s * hw * (1 - CUT)]);
        }
        const n = [0, d1 - d0, s * (y1 - y0)];
        o.face(
          p,
          [0, n[1] / len, n[2] / len],
          tile,
          TILES,
          p.map((q) => [q[0], v + ((q[1] - H - T - y0) / (y1 - y0 || 1)) * len]),
          long0,
        );
        v += len;
      }
      // the edge of the roof seen from below and from the end, and its underside
      const [x0, x1] = [reach(-1, p0[0]), reach(1, p0[0])];
      const [y, w] = [H + p0[1] + T, s * (hw + ov)];
      if (!joinedSide(s)) {
        o.quad(
          [
            [x0, y, w],
            [x1, y, w],
            [x1, y - 0.2, w],
            [x0, y - 0.2, w],
          ],
          [0, 0, s],
          DARK,
        );
        o.quad(
          [
            [x0, y - 0.2, w],
            [x1, y - 0.2, w],
            [x1, H - 0.1, s * hw],
            [x0, H - 0.1, s * hw],
          ],
          [0, -1, 0],
          make === 'chalet' ? accent : 0x6e685e,
        );
      }
      for (const e of ends) {
        if (hip(e) || joinedEnd(e) || screen(e)) continue;
        const l = reach(e, 0);
        const cut = clip(e);
        for (let i = 0; i + 1 < line.length; i++) {
          let [d1, y1] = line[i + 1];
          if (cut) [d1, y1] = [hw * CUT, R * CUT];
          const [d0, y0] = line[i];
          o.quad(
            [
              [l, H + y0 + T, s * (hw - d0)],
              [l, H + y1 + T, s * (hw - d1)],
              [l, H + y1 - 0.14, s * (hw - d1)],
              [l, H + y0 - 0.14, s * (hw - d0)],
            ],
            [e, 0, 0],
            make === 'chalet' ? accent : 0x5d564d,
          );
        }
      }
    }
    for (const s of ends) {
      if (hip(s)) {
        const p0 = [-over, (-over * slope[1][1]) / slope[1][0]];
        const line = [p0, ...slope.slice(1)];
        let v = 0;
        for (let i = 0; i + 1 < line.length; i++) {
          const [d0, y0] = line[i];
          const [d1, y1] = line[i + 1];
          const [l0, l1] = [reach(s, d0), reach(s, d1)];
          const len = Math.hypot(l1 - l0, y1 - y0);
          const p = [
            [l0, H + y0 + T, -hw + d0],
            [l0, H + y0 + T, hw - d0],
            [l1, H + y1 + T, hw - d1],
          ];
          if (hw - d1 > 0.02) p.push([l1, H + y1 + T, -hw + d1]);
          o.quad(
            p,
            [s, 0.5, 0],
            tile,
            TILES,
            p.map((q) => [q[2], v + ((q[1] - H - T - y0) / (y1 - y0)) * len]),
            long0,
          );
          v += len;
        }
        const l = reach(s, -over);
        const y = H + p0[1] + T;
        o.quad(
          [
            [l, y, -hw - over],
            [l, y, hw + over],
            [l, y - 0.2, hw + over],
            [l, y - 0.2, -hw - over],
          ],
          [s, 0, 0],
          DARK,
        );
        o.quad(
          [
            [l, y - 0.2, -hw - over],
            [l, y - 0.2, hw + over],
            [s * hl, H - 0.1, hw],
            [s * hl, H - 0.1, -hw],
          ],
          [0, -1, 0],
          0x6e685e,
        );
      }
      if (clip(s)) {
        // The end of the roof drawn in: a small slope over the gable.
        const l = reach(s, 0);
        const y = H + R * CUT + T;
        const w = hw * (1 - CUT);
        const rise = R * (1 - CUT);
        const f = 1 + 0.18 / Math.hypot(rise, back_);
        const foot = [l + s * back_ * (f - 1), y - rise * (f - 1)];
        o.quad(
          [
            [foot[0], foot[1], -w * f],
            [foot[0], foot[1], w * f],
            [l - s * back_, H + R + T, 0],
          ],
          [s, 0.5, 0],
          tile,
          TILES,
          [
            [-w, 0],
            [w, 0],
            [0, Math.hypot(rise, back_)],
          ],
          1,
        );
        o.quad(
          [
            [foot[0], foot[1], -w * f],
            [foot[0], foot[1], w * f],
            [foot[0], foot[1] - 0.16, w * f],
            [foot[0], foot[1] - 0.16, -w * f],
          ],
          [s, 0, 0],
          DARK,
        );
      }
    }
    if (k.form !== 'barrel') {
      const a = reach(-1, hw) + (clip(-1) ? back_ : 0);
      const b = reach(1, hw) - (clip(1) ? back_ : 0);
      if (b - a > 0.3) o.box(a, H + R + T - 0.03, -0.13, b, H + R + T + 0.09, 0.13, dk);
    }
  }
  if (k.form === 'mono') {
    const v = make === 'hut' ? 0.15 : 0.3;
    const d = (v * R) / (2 * hw);
    const [a, b] = [-hl - (jl0 ? 0 : v), hl + (jl1 ? 0 : v)];
    const [y0, y1] = [H - d + T, H + R + d + T];
    const [w0, w1] = [hw + v, -hw - v];
    const len = Math.hypot(w0 - w1, y1 - y0);
    o.quad(
      [
        [a, y0, w0],
        [b, y0, w0],
        [b, y1, w1],
        [a, y1, w1],
      ],
      [0, 1, 0],
      tile,
      TILES,
      [
        [a, 0],
        [b, 0],
        [b, len],
        [a, len],
      ],
      len,
    );
    for (const [y, w, n] of [
      [y0, w0, 1],
      [y1, w1, -1],
    ])
      o.quad(
        [
          [a, y, w],
          [b, y, w],
          [b, y - 0.22, w],
          [a, y - 0.22, w],
        ],
        [0, 0, n],
        DARK,
      );
    for (const [l, n] of [
      [a, -1],
      [b, 1],
    ])
      o.quad(
        [
          [l, y0, w0],
          [l, y1, w1],
          [l, y1 - 0.22, w1],
          [l, y0 - 0.22, w0],
        ],
        [n, 0, 0],
        DARK,
      );
  }
  const lip = make === 'tenement' ? 0.9 : make === 'market' || make === 'infill' ? 0.75 : 0.35;
  if (k.form === 'flat') {
    o.face(
      [
        [-hl, H, -hw],
        [hl, H, -hw],
        [hl, H, hw],
        [-hl, H, hw],
      ],
      [0, 1, 0],
      tile,
      FLAT,
      [
        [0, 0],
        [2 * hl, 0],
        [2 * hl, 2 * hw],
        [0, 2 * hw],
      ],
      2 * hl,
    );
    const wide = make === 'modern' || make === 'cube' || make === 'pavilion' ? 0.4 : 0.05;
    const col =
      make === 'market' || make === 'office'
        ? accent
        : make === 'panel' || make === 'garages' || make === 'annex'
          ? STONE
          : make === 'tenement'
            ? paint
            : pale;
    for (const s of ends) {
      const w = joinedSide(s) ? 0 : wide;
      const [a, b] = [jl0 ? 0 : wide, jl1 ? 0 : wide];
      if (!joinedSide(s))
        o.box(
          -hl - a,
          H - 0.1,
          s * (hw - 0.22),
          hl + b,
          H + lip,
          s * (hw + w),
          col,
          TRIM,
          wide > 0.1,
        );
      if (!joinedEnd(s))
        o.box(s * (hl - 0.22), H - 0.1, -hw, s * (hl + wide), H + lip, hw, col, TRIM, wide > 0.1);
    }
  }
  if (k.form === 'saw') {
    // Teeth along the hall, each with a steep side of glass to the light and a long back of tiles.
    const n = Math.max(1, Math.round((2 * hl) / 5.5));
    const step = (2 * hl) / n;
    const s = r(50) < 2 ? 1 : -1;
    for (let i = 0; i < n; i++) {
      const a = -hl + i * step;
      const b = a + step;
      const g = a + step * 0.16;
      const len = Math.hypot(b - g, R);
      o.quad(
        [
          [g, H + R, -hw],
          [g, H + R, hw],
          [b, H, hw],
          [b, H, -hw],
        ],
        [0, s, 0],
        tile,
        TILES,
        [
          [-hw, len],
          [hw, len],
          [hw, 0],
          [-hw, 0],
        ],
        len,
      );
      o.quad(
        [
          [a, H, -hw],
          [a, H, hw],
          [g, H + R, hw],
          [g, H + R, -hw],
        ],
        [-1, 0.2, 0],
        GLASS,
      );
      if (close)
        for (let j = 0; j <= Math.ceil(hw / 1.6); j++) {
          const w = -hw + (2 * hw * j) / Math.ceil(hw / 1.6);
          o.quad(
            [
              [a - 0.04, H, w - 0.07],
              [a - 0.04, H, w + 0.07],
              [g - 0.04, H + R, w + 0.07],
              [g - 0.04, H + R, w - 0.07],
            ],
            [-1, 0.2, 0],
            0x8b8d88,
          );
        }
      for (const e of ends)
        o.quad(
          [
            [a, H, e * hw],
            [b, H, e * hw],
            [g, H + R, e * hw],
          ],
          [0, 0, e],
          paint,
          BLANK,
          [
            [a + hl, H],
            [b + hl, H],
            [g + hl, H + R],
          ],
          1,
        );
      o.box(g - 0.12, H + R - 0.05, -hw - 0.05, g + 0.16, H + R + 0.12, hw + 0.05, dk);
    }
  }

  // ------------------------------------------------------------------ gables above the roof
  for (const s of ends) {
    if (!screen(s)) continue;
    // From the right foot to the top, half of it: how far out and how high, as shares.
    const line: P[] = [];
    if (k.gable === 'steps') {
      const n = R > 4 ? 5 : 4;
      for (let i = 0; i < n; i++) {
        const w = 1 - i / n + 0.03;
        line.push([w, i / n - (i ? 0 : 0.08) + (i ? 0.1 : 0)], [w, (i + 1) / n + 0.1]);
      }
    } else
      for (const q of [
        [1.03, -0.08],
        [1.03, 0.14],
        [0.93, 0.17],
        [0.86, 0.24],
        [0.82, 0.36],
        [0.74, 0.42],
        [0.74, 0.5],
        [0.64, 0.54],
        [0.55, 0.62],
        [0.5, 0.74],
        [0.4, 0.8],
        [0.4, 0.88],
        [0.3, 0.98],
        [0.15, 1.05],
        [0, 1.08],
      ])
        line.push(q);
    const half = line.map(([w, y]) => [w * hw, H + y * R]);
    const all = [...half, ...half.map(([w, y]) => [-w, y]).reverse()].filter(
      (q, i, l) => !i || Math.hypot(q[0] - l[i - 1][0], q[1] - l[i - 1][1]) > 0.01,
    );
    const [l0, l1] = [s * (hl - 0.28), s * (hl + 0.24)];
    for (const [l, n] of [
      [l0, -s],
      [l1, s],
    ]) {
      const p = [[0, H - 0.08 * R], ...all];
      o.face(
        p.map(([w, y]) => [l, y, w]),
        [n, 0, 0],
        paint,
        BLANK,
        p.map(([w, y]) => [w + hw, y]),
        1,
      );
    }
    for (let i = 0; i + 1 < all.length; i++) {
      const [w0, y0] = all[i];
      const [w1, y1] = all[i + 1];
      const flat = Math.abs(w1 - w0) > Math.abs(y1 - y0) * 0.6;
      const up = flat ? 0.1 : 0;
      const e = flat ? 0.08 * s : 0;
      const out = [0, Math.abs(w1 - w0) + 0.01, Math.sign(w0 + w1) * Math.abs(y1 - y0)];
      o.quad(
        [
          [l0 - e, y0 + up, w0],
          [l1 + e, y0 + up, w0],
          [l1 + e, y1 + up, w1],
          [l0 - e, y1 + up, w1],
        ],
        out,
        flat ? 0x7a5141 : paint,
        flat ? TRIM : BLANK,
      );
      if (flat)
        o.quad(
          [
            [l1 + e, y0 + up, w0],
            [l1 + e, y1 + up, w1],
            [l1 + e, y1 - 0.06, w1],
            [l1 + e, y0 - 0.06, w0],
          ],
          [s, 0, 0],
          0x7a5141,
        );
    }
    // Windows in it, one above two.
    const pane = (w: number, y: number, a: number, t: number) => {
      o.box(l1, y - 0.14, w - a - 0.16, l1 + s * 0.03, y + t + 0.16, w + a + 0.16, pale);
      o.box(l1, y, w - a, l1 + s * 0.05, y + t, w + a, GLASS);
    };
    if (R > 3.4 && hw > 3.2) {
      for (const e of ends) pane(e * hw * 0.3, H + 0.5, 0.42, 1.25);
      pane(0, H + R * 0.56, 0.36, Math.min(1.1, R * 0.2));
    } else pane(0, H + 0.6, 0.45, Math.min(1.25, R * 0.4));
  }

  // A gable of its own over the middle of the front, or to one side, that breaks the eaves.
  if (k.breaks && k.front.w && !front.joined && pitched && k.form !== 'mansard') {
    const wide = Math.min(2.6, hl * 0.42);
    const u = r(140) < 0.55 ? hl : hl * (r(141) < 0.5 ? 0.62 : 1.38);
    const out = 0.22;
    const lift = Math.min(1.1, R * 0.3);
    const peak = Math.min(R * 0.94, lift + wide * 1.05);
    /** a point over the front, its height above the eaves, and how far in from the wall */
    const at = (v: number, y: number, back: number) => front.at(v, H + y, -back);
    const inTo = (y: number) => (y / R) * hw;
    const face = [
      [u - wide, k.floors > 1 ? k.floorH : DOWN],
      [u + wide, k.floors > 1 ? k.floorH : DOWN],
      [u + wide, H + lift],
      [u, H + peak],
      [u - wide, H + lift],
    ];
    o.face(
      face.map(([v, y]) => front.at(v, y, out)),
      front.n,
      paint,
      BLANK,
      face,
      front.len,
    );
    for (const e of ends) {
      // its sides, and its half of the roof
      const side = [front.n[2] * e, 0, -front.n[0] * e];
      const v = u + e * wide;
      o.quad(
        [
          front.at(v, face[0][1], out),
          front.at(v, face[0][1], 0),
          front.at(v, H, 0),
          front.at(v, H + lift, out),
        ],
        side,
        paint,
        BLANK,
      );
      o.quad(
        [front.at(v, H, 0), at(v, lift, inTo(lift)), front.at(v, H + lift, out)],
        side,
        paint,
        BLANK,
      );
      const w = u + e * (wide + 0.25);
      const y = lift - (0.25 * (peak - lift)) / wide;
      const run = Math.hypot(wide, peak - lift);
      o.quad(
        [
          at(w, y + 0.12, -out - 0.3),
          at(u, peak + 0.12, -out - 0.3),
          at(u, peak + 0.12, inTo(peak) + 0.15),
          at(w, y + 0.12, inTo(Math.max(0, y)) + 0.1),
        ],
        [side[0], 1, side[2]],
        tile,
        TILES,
        [
          [0, 0],
          [0, run],
          [inTo(peak), run],
          [inTo(peak), 0],
        ],
        run,
      );
    }
    // Its windows: one above, and one or two on the floor below.
    const pane = (v: number, y: number, a: number, t: number) => {
      front.box(v - a - 0.14, y - 0.14, out, v + a + 0.14, y + t + 0.14, out + 0.03, pale);
      front.box(v - a, y, out, v + a, y + t, out + 0.05, GLASS);
      if (close) front.box(v - 0.03, y, out + 0.04, v + 0.03, y + t, out + 0.07, pale);
    };
    pane(u, H + lift - 0.5, 0.45, Math.min(1.3, (peak - lift) * 0.6 + 0.4));
    for (let f = k.floors > 1 ? 1 : 0; f < k.floors; f++)
      for (const e of wide > 1.7 ? ends : [0])
        pane(u + e * wide * 0.48, f * k.floorH + 0.9, 0.48, Math.min(1.45, k.floorH - 1.2));
  }

  // The wall between two town houses comes up through the tiles.
  if (k.form === 'gable' && old && jl1 && r(13) < 0.55)
    for (const s of ends) {
      const at = (l: number, w: number, y: number) => [l, H + y, s * w];
      const up = 0.42;
      const [a, b] = [hl - 0.2, hl + 0.2];
      o.quad(
        [at(a, hw, up), at(b, hw, up), at(b, 0, R + up), at(a, 0, R + up)],
        [0, hw, s * R],
        0x7a5141,
      );
      for (const [l, e] of [
        [a, -1],
        [b, 1],
      ])
        o.quad(
          [at(l, hw, -0.1), at(l, hw, up), at(l, 0, R + up), at(l, 0, R - 0.1)],
          [e, 0, 0],
          paint,
          BLANK,
        );
      o.quad(
        [at(a, hw, -0.1), at(b, hw, -0.1), at(b, hw, up), at(a, hw, up)],
        [0, 0, s],
        paint,
        BLANK,
      );
    }

  // ------------------------------------------------------------------ on the roof
  const chimney = (l: number, w: number, y: number, top: number) => {
    o.skin = PLASTER;
    o.box(
      l - 0.42,
      y - 0.5,
      w - 0.3,
      l + 0.42,
      top,
      w + 0.3,
      paint,
      r(27 + l) < 0.7 ? BRICK : BLANK,
    );
    o.skin = k.skin;
    o.box(l - 0.5, top, w - 0.38, l + 0.5, top + 0.12, w + 0.38, 0x77736b);
    for (const e of close ? [-0.2, 0.2] : [])
      o.box(l + e - 0.11, top + 0.12, w - 0.11, l + e + 0.11, top + 0.42, w + 0.11, 0x7a4a35);
  };
  /** A window that stands up from a roof: its foot, its back and its size. */
  const dormer = (
    l: number,
    s: number,
    y0: number,
    w0: number,
    w1: number,
    a: number,
    t: number,
  ) => {
    o.quad(
      [
        [l - a, y0, w0],
        [l + a, y0, w0],
        [l + a, y0 + t, w0],
        [l - a, y0 + t, w0],
      ],
      [0, 0, s],
      0x2b2f31,
    );
    for (const e of ends) {
      o.quad(
        [
          [l + e * (a + 0.12), y0, w0],
          [l + e * (a + 0.12), y0 + t, w0],
          [l + e * (a + 0.12), y0 + t, w1],
        ],
        [e, 0, 0],
        paint,
        BLANK,
      );
      o.box(
        l + e * (a + 0.06) - 0.07,
        y0 - 0.05,
        w0,
        l + e * (a + 0.06) + 0.07,
        y0 + t,
        w0 + s * 0.03,
        pale,
      );
    }
    o.box(l - 0.03, y0, w0, l + 0.03, y0 + t, w0 + s * 0.03, pale);
    const f = w0 + s * 0.2;
    const b = w1 - s * 0.5;
    o.quad(
      [
        [l - a - 0.25, y0 + t + 0.02, f],
        [l + a + 0.25, y0 + t + 0.02, f],
        [l + a + 0.25, y0 + t + 0.42, b],
        [l - a - 0.25, y0 + t + 0.42, b],
      ],
      [0, 1, 0],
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
  };
  /** Something flat on a slope of the roof, from share t0 to t1 of the way up. */
  const onRoof = (
    l: number,
    s: number,
    a: number,
    t0: number,
    t1: number,
    up: number,
    col: number,
  ) => {
    const n = Math.hypot(hw, R);
    const q = (x: number, t: number) => [
      x,
      H + R * t + T + (up * hw) / n,
      s * (hw * (1 - t) + (up * R) / n),
    ];
    o.quad([q(l - a, t0), q(l + a, t0), q(l + a, t1), q(l - a, t1)], [0, hw, s * R], col);
  };
  const shut = (l: number) =>
    ends.some((s) => (hip(s) || clip(s)) && s * l > hl - hw * draw * (hip(s) ? 1 : 0.6) - 0.6);
  const homely =
    old ||
    make === 'cottage' ||
    make === 'villa' ||
    make === 'chalet' ||
    make === 'walkup' ||
    make === 'station';
  const steep = Math.hypot(hw, R);
  if (pitched && k.form !== 'mansard' && homely) {
    const n = Math.min(4, hl > 7 ? Math.round(hl / 6) + 1 : 1);
    for (let i = 0; i < n; i++) {
      const l = (((i + 0.5 + (r(11 + i) - 0.5) * 0.7) / n) * 2 - 1) * (hl - 0.8);
      const w = (r(21 + i) - 0.5) * hw * 0.5;
      if (shut(l) || (n > 1 && r(35 + i) < 0.2)) continue;
      chimney(l, w, H + R * (1 - Math.abs(w) / hw), H + R + 0.8 + r(25 + i) * 0.7);
    }
    const lit = R > 2.6 && make !== 'walkup';
    const dormers = lit && r(5) < (old ? 0.5 : 0.28);
    if (dormers) {
      const m = Math.max(1, Math.floor(hl / (old ? 1.9 : 3)));
      const wide = make === 'cottage' && r(6) < 0.5 ? 1.5 : 0.6;
      for (let i = 0; i < m; i++)
        for (const s of ends) {
          if (joinedSide(s) || r(31 + s) < 0.3) continue;
          const l = -hl + ((i + 0.5) * 2 * hl) / m;
          if (shut(l)) continue;
          const y0 = H + R * 0.2;
          const w1 = s * hw * Math.max(0.05, 1 - (y0 + 1.35 - H) / R);
          dormer(l, s, y0, s * hw * 0.8, w1, Math.min(wide, hl / m - 0.4), 1.35);
        }
    } else if (close && lit) {
      const m = Math.max(1, Math.floor(hl / 2.6));
      for (let i = 0; i < m; i++)
        for (const s of ends) {
          const l = -hl + ((i + 0.5) * 2 * hl) / m;
          if (joinedSide(s) || r(61 + i * 2 + s) < 0.6 || shut(l)) continue;
          onRoof(l, s, 0.48, 0.3, 0.3 + 1.3 / steep, 0.06, DARK);
          onRoof(l, s, 0.38, 0.3 + 0.1 / steep, 0.3 + 1.2 / steep, 0.075, 0x1f262b);
        }
    }
  }
  if (k.form === 'mansard' && make !== 'barn') {
    // A row of windows in the steep part, over those of the wall.
    const y0 = H + 0.35;
    const t = Math.min(1.6, R * 0.66 - 0.6);
    const inset = (hw * 0.24 * (0.35 + t)) / (R * 0.66);
    for (const s of ends) {
      if (joinedSide(s)) continue;
      const m = Math.max(1, Math.floor(hl / bay));
      for (let i = 0; i < m; i++) {
        const l = -hl + ((i + 0.5) * 2 * hl) / m;
        if (Math.abs(l) > hl - 1.5) continue;
        dormer(l, s, y0, s * (hw - 0.12), s * (hw - inset), 0.5, t);
      }
    }
    for (let i = 0; i < 2; i++) {
      const l = (i ? 1 : -1) * hl * (0.25 + r(11 + i) * 0.25);
      chimney(l, 0, H + R, H + R + 1.1);
    }
  }
  if (make === 'modern' && k.form === 'gable' && !k.front.l) {
    // Sun panels on the slope that gets the sun.
    const s = h.c >= 0 ? 1 : -1;
    const n = Math.floor((2 * hl - 1.6) / 1.05);
    if (r(7) < 0.65 && close)
      for (let i = 0; i < n; i++)
        for (const j of [0, 1])
          onRoof(
            (i - (n - 1) / 2) * 1.05,
            s,
            0.5,
            0.2 + (j * 1.72) / steep,
            0.2 + (j * 1.72 + 1.66) / steep,
            0.09,
            0x1a2230,
          );
    chimney(hl * 0.4, 0.3, H + R * 0.9, H + R + 0.7);
  }
  if (k.form === 'flat' && close) {
    const boxes = (n: number, a: number, t: number, col: number) => {
      for (let i = 0; i < n; i++) {
        const l = (r(70 + i) * 2 - 1) * (hl - a - 0.8);
        const w = (r(76 + i) * 2 - 1) * (hw - a - 0.8);
        if (hw < a + 1 || hl < a + 1) continue;
        o.box(l - a, H, w - a * 0.7, l + a, H + t, w + a * 0.7, i & 1 ? shade(col, 0.82) : col);
      }
    };
    const lights = () => {
      // Rows of roof lights.
      const n = Math.floor(hl / 3.4);
      for (let i = 0; i < n; i++)
        for (const w of hw > 9 ? [-0.5, 0, 0.5] : [0]) {
          const l = -hl + ((i + 0.5) * 2 * hl) / n;
          o.box(l - 0.9, H, w * hw - 1.4, l + 0.9, H + 0.35, w * hw + 1.4, 0x8f918c);
          o.box(l - 0.75, H + 0.35, w * hw - 1.25, l + 0.75, H + 0.45, w * hw + 1.25, 0x39444a);
        }
    };
    if (make === 'market') {
      lights();
      boxes(3, 1.1, 1.1, 0x7f807c);
    } else if (make === 'school' || make === 'office') {
      if (hw > 6) lights();
      boxes(2, 0.75, 0.9, 0x7a7b77);
      if (hw > 4 && r(8) < 0.3) o.box(-hl * 0.3 - 2, H, -1.6, -hl * 0.3 + 2, H + 2.6, 1.6, paint);
    } else if (make === 'infill') boxes(2, 0.7, 0.9, 0x7a7b77);
    else if (make === 'tenement') {
      boxes(1, 1.4, 2.3, 0x7d6e60);
      for (const e of ends) chimney(e * hl * 0.45, e * hw * 0.2, H, H + 1.9);
    }
  }
  if (make === 'works' || make === 'monitor' || make === 'vault' || make === 'sports') {
    const y = H + R;
    if (make === 'monitor') {
      const w = Math.min(hw * 0.3, 2.4);
      const [a, b] = [-hl + (jl0 ? 0 : 1.6), hl - (jl1 ? 0 : 1.6)];
      const y0 = H + R * 0.6;
      o.box(a, y0, -w, b, y + 1.3, w, 0x39444a);
      o.box(a - 0.1, y + 1.3, -w - 0.35, b + 0.1, y + 1.5, w + 0.35, tile);
      for (let l = a; l <= b + 0.01; l += (b - a) / Math.max(1, Math.round((b - a) / 2.4)))
        o.box(l - 0.09, y0, -w - 0.05, l + 0.09, y + 1.3, w + 0.05, 0x7f827e);
    } else if (close && !old)
      for (let i = 0, n = Math.floor(hl / 3); i < n; i++) {
        const l = -hl + ((i + 0.5) * 2 * hl) / n;
        o.drum(
          l,
          0,
          [
            [0.38, y - 0.3],
            [0.38, y + 0.6],
            [0.6, y + 0.65],
            [0.1, y + 1],
          ],
          7,
          0x8a8d89,
        );
      }
  }

  // ------------------------------------------------------------------ on the walls
  // Mouldings: a cornice under the eaves, a course over the ground floor.
  const band = (y0: number, y1: number, out: number, col = pale) => {
    const [a, b] = [-hl - (jl0 ? 0 : out), hl + (jl1 ? 0 : out)];
    for (const s of ends)
      if (!joinedSide(s)) o.box(a, y0, s * (hw - 0.02), b, y1, s * (hw + out), col, TRIM, true);
    for (const s of ends)
      if (!joinedEnd(s))
        o.box(s * (hl - 0.02), y0, -hw - out, s * (hl + out), y1, hw + out, col, TRIM, true);
  };
  if (old || make === 'church' || make === 'spire') band(H - 0.42, H - 0.08, 0.2);
  if (old && k.floors > 1) band(k.floorH - 0.12, k.floorH + 0.1, 0.09);
  if (make === 'tenement') band(H - 0.75, H - 0.42, 0.34);
  if (make === 'mill')
    for (let f = 1; f < 4; f++) band(f * k.floorH - 0.1, f * k.floorH + 0.12, 0.08);
  if (make === 'school' || make === 'office')
    // Strips of glass and strips of wall, floor by floor.
    for (let f = 0; f < k.floors; f++)
      band(f * k.floorH - 0.2, f * k.floorH + 0.62, 0.1, f ? accent : pale);
  if (make === 'market') band(H - 0.9, H + lip, 0.16, accent);
  if (make === 'infill')
    for (let f = 1; f <= k.floors; f++)
      band(f * k.floorH - 0.45, f * k.floorH + 0.3, 0.12, blend(paint, accent, 0.4));
  if (make === 'cube') band(k.floorH - 0.12, k.floorH + 0.06, 0.06, r(9) < 0.5 ? accent : pale);
  if (make === 'chalet') {
    // The upper floor and the gables in dark boards.
    const y = k.floors > 1 ? k.floorH : H - 0.2;
    o.skin = BOARDS;
    if (k.floors > 1) {
      const e = 0.07;
      for (const s of ends) {
        o.box(-hl - e, y, s * hw, hl + e, y + 0.95, s * (hw + e), accent, BLANK);
        o.box(-hl - e, H - 0.5, s * hw, hl + e, H, s * (hw + e), accent, BLANK);
        o.box(s * hl, y, -hw - e, s * (hl + e), y + 0.95, hw + e, accent, BLANK);
      }
    }
    for (const s of ends)
      if (!joinedEnd(s))
        o.quad(
          [
            [s * (hl + 0.06), H, -hw],
            [s * (hl + 0.06), H, hw],
            [s * (hl + 0.06), H + R, 0],
          ],
          [s, 0, 0],
          accent,
          BLANK,
          [
            [0, H],
            [2 * hw, H],
            [hw, H + R],
          ],
        );
    o.skin = k.skin;
    // A balcony under the gable.
    const w = short(k.front.l || 1);
    if (!w.joined && k.floors > 1) {
      w.box(0.4, y - 0.1, 0, w.len - 0.4, y + 0.06, 1.15, accent, TRIM, true);
      w.box(0.4, y + 0.06, 1.05, w.len - 0.4, y + 0.95, 1.13, accent);
    }
  }

  // Rain pipes.
  if (close && pitched && (old || homely))
    for (const s of ends) {
      if (joinedSide(s)) continue;
      const l = (r(41 + s) < 0.5 ? -1 : 1) * (hl - 0.22);
      const w = s * (hw + 0.1);
      o.box(l - 0.055, 0, w - 0.055, l + 0.055, H - 0.1, w + 0.055, 0x5c5f5e);
    }

  const cw = front.len / cols(front);
  const du = (doorCol + 0.5) * cw;
  // The step, and a little roof on posts at the front door.
  if (close && !front.joined && (style === HOUSE || (old && r(15) < 0.5))) {
    front.box(du - 0.85, -0.6, 0, du + 0.85, 0.06, 0.9, 0x7d7a72);
    if (style === HOUSE && make !== 'annex' && r(17) < 0.6) {
      const y = 2.42;
      if (make === 'modern' || make === 'cube') {
        front.box(du - 1.1, y, 0, du + 1.1, y + 0.16, 1.3, 0x6c6e6d, TRIM, true);
      } else {
        const p = [
          front.at(du - 0.95, y, 1.05),
          front.at(du + 0.95, y, 1.05),
          front.at(du + 0.95, y + 0.5, 0),
          front.at(du - 0.95, y + 0.5, 0),
        ];
        o.quad(p, [front.n[0], 2, front.n[2]], tile, TILES, [
          [0, 0],
          [1.9, 0],
          [1.9, 1.1],
          [0, 1.1],
        ]);
        front.box(du - 0.95, y - 0.12, 0.98, du + 0.95, y, 1.05, DARK);
      }
      for (const e of ends)
        front.box(du + e * 0.86 - 0.06, 0, 0.85, du + e * 0.86 + 0.06, y, 0.97, 0x5a4636);
    }
  }
  // Shops: the surface puts large panes in the ground floor of some fronts. They get a board for
  // the name, and some an awning.
  const shops =
    old &&
    (coarse(h) * 17) % 1 > 0.4 &&
    style !== HOUSE &&
    make !== 'palace' &&
    make !== 'townhall';
  if (close && shops && !front.joined) {
    const y = Math.min(2.75, k.floorH - 0.3);
    const n = cols(front);
    for (let i = 0; i < n; i++) {
      if (i === doorCol) continue;
      const [a, b] = [i * cw + cw * 0.1, (i + 1) * cw - cw * 0.1];
      const col = shade(
        [accent, 0x77736a, 0x3f4a46, 0x6d4038][Math.floor(r(100 + (i >> 1)) * 4)],
        1,
      );
      if (r(104 + (i >> 1)) < 0.45) {
        const p = [
          front.at(a, y, 0.03),
          front.at(b, y, 0.03),
          front.at(b, y - 0.62, 1.25),
          front.at(a, y - 0.62, 1.25),
        ];
        o.quad(p, [front.n[0], 1, front.n[2]], blend(col, 0xa09a8a, 0.15));
        front.box(a, y - 0.82, 1.2, b, y - 0.6, 1.25, shade(col, 0.8));
      } else front.box(a, y - 0.12, 0, b, y + 0.3, 0.09, col);
    }
  }
  // Balconies, one above the other.
  const balcony = (w: Wall, u: number, half: number, y: number, col: number) => {
    w.box(u - half, y - 0.14, 0, u + half, y, 1.15, 0x86847d, TRIM, true);
    w.box(u - half, y, 1.08, u + half, y + 1, 1.15, col);
    for (const e of ends) w.box(u + e * half - 0.03, y, 0, u + e * half + 0.03, y + 1, 1.08, col);
  };
  if (style === FLATS && make === 'panel') {
    for (const w of [long(-1), long(1)]) {
      const n = cols(w);
      const c = w.len / n;
      const first = hash(k.kin, 110) < 0.5 ? 1 : 0;
      for (let i = first; i < n; i += 2)
        for (let f = 1; f < k.floors; f++)
          balcony(
            w,
            (i + 0.5) * c,
            c * 0.42,
            f * k.floorH + 0.02,
            r(111 + i) < 0.8 ? accent : pale,
          );
      // The stairs run up between them behind a strip of glass.
      const stair = 1 - first;
      if (stair < n && w.n[2] === (k.front.w || 1)) {
        const u = (stair + 0.5) * c;
        w.box(u - 0.95, 2.6, 0, u + 0.95, H - 0.5, 0.06, pale);
        w.box(u - 0.7, 2.8, 0, u + 0.7, H - 0.8, 0.1, 0x3b454a);
        w.box(u - 1.4, 2.35, 0, u + 1.4, 2.55, 1.5, 0x7b7a75, TRIM, true);
      }
    }
    o.box(-1.5, H, -1.2, 1.5, H + 2.1, 1.2, 0x827f78);
    if (close) {
      o.box(2.6, H, -0.05, 2.7, H + 3.6, 0.05, 0x6a6c6b);
      for (const y of [2.6, 3, 3.4]) o.box(2.2, H + y, -0.03, 3.1, H + y + 0.05, 0.03, 0x6a6c6b);
      for (const e of ends)
        o.box(e * hl * 0.6 - 0.5, H, 1, e * hl * 0.6 + 0.5, H + 1.1, 1.8, 0x827f78);
    }
  }
  if (
    make === 'tenement' ||
    (make === 'mansard' && r(112) < 0.5) ||
    (make === 'cube' && r(112) < 0.7)
  ) {
    const n = cols(front);
    if (!front.joined && close)
      for (let i = 0; i < n; i++)
        if (n < 3 ? i === 0 : i % 3 === 1)
          for (let f = 1; f < k.floors; f++)
            balcony(
              front,
              (i + 0.5) * cw,
              make === 'cube' ? cw * 0.48 : Math.min(0.95, cw * 0.46),
              f * k.floorH + 0.05,
              make === 'cube' ? accent : 0x35383a,
            );
  }
  // A bay that stands out over the street.
  if (
    (make === 'gabled' || make === 'palace') &&
    k.floors > 1 &&
    r(113) < 0.3 &&
    !front.joined &&
    close
  ) {
    const u = front.len / 2;
    const y1 = Math.min(H - 0.5, k.floorH * k.floors - 0.1);
    front.box(u - 1.1, k.floorH + 0.3, 0, u + 1.1, y1, 0.85, pale, TRIM, true);
    front.box(u - 0.8, k.floorH + 1.1, 0.84, u + 0.8, k.floorH + 2.5, 0.88, GLASS);
    o.quad(
      [
        front.at(u - 1.25, y1, 1),
        front.at(u + 1.25, y1, 1),
        front.at(u + 1.25, y1 + 0.7, 0),
        front.at(u - 1.25, y1 + 0.7, 0),
      ],
      [front.n[0], 1, front.n[2]],
      tile,
      TILES,
    );
  }
  // Large doors, with a roof over the ramp.
  if (
    make === 'works' ||
    make === 'monitor' ||
    make === 'vault' ||
    make === 'saw' ||
    make === 'barn' ||
    make === 'mill' ||
    make === 'market'
  ) {
    const wood = make === 'barn';
    const tall = Math.min(H - 0.7, wood ? 3 : make === 'market' ? 2.7 : 4);
    for (const w of [front, others[0], back]) {
      if (w.joined || (w !== front && r(114 + w.len) < 0.55)) continue;
      const n = Math.max(1, Math.floor(w.len / (wood ? 14 : 9)));
      for (let i = 0; i < n; i++) {
        const u = ((i + 0.5) * w.len) / n;
        const a = Math.min(wood ? 1.7 : 2, w.len / n / 2 - 0.3);
        if (a < 0.8) continue;
        const col = wood ? 0x4a3b2d : blend(accent, 0x7a7c78, r(116 + i) < 0.6 ? 0.7 : 0.25);
        w.box(u - a - 0.15, 0, 0, u + a + 0.15, tall + 0.15, 0.06, 0x5b5a55);
        w.box(u - a, 0, 0.05, u + a, tall, 0.1, col);
        if (close)
          for (let y = 0.5; y < tall - 0.1; y += wood ? 9 : 0.62)
            w.box(u - a, y, 0.1, u + a, y + 0.05, 0.12, shade(col, 0.7));
      }
      if (make !== 'market' && !wood && r(118) < 0.6)
        w.box(0.6, tall + 0.35, 0, w.len - 0.6, tall + 0.55, 1.9, 0x6c706e, TRIM, true);
    }
  }
  if (make === 'garages' && close && !front.joined)
    for (let i = 0, n = cols(front); i < n; i++)
      front.box(
        (i + 0.5) * cw - 1.2,
        0.02,
        0,
        (i + 0.5) * cw + 1.2,
        2.15,
        0.05,
        shade(
          [accent, 0x6f6f6a, 0x7a5a42, accent][Math.floor(r(120 + i) * 4)],
          0.8 + r(130 + i) * 0.35,
        ),
      );

  // ------------------------------------------------------------------ towers and the like
  const clock = (l: number, w: number, t: number, y: number) => {
    for (const [a, b] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const c = [l + a * (t + 0.06), y, w + b * (t + 0.06)];
      const ring = (q: number, out: number, col: number) => {
        const p = Array.from({ length: 12 }, (_, i) => {
          const g = (i / 12) * Math.PI * 2;
          return [
            c[0] + a * out + b * Math.cos(g) * q,
            y + Math.sin(g) * q,
            c[2] + b * out + a * Math.cos(g) * q,
          ];
        });
        o.face(
          p,
          [a, 0, b],
          col,
          TRIM,
          p.map(() => [0, 0]),
          1,
        );
      };
      ring(t * 0.62, 0, 0x4c4a45);
      ring(t * 0.54, 0.03, 0xb9b5a8);
      const hand = (g: number, q: number) => {
        const [x, z] = [Math.sin(g), Math.cos(g)];
        const at = (u: number, v: number) => [
          c[0] + a * 0.07 + b * (x * u - z * v),
          y + z * u + x * v,
          c[2] + b * 0.07 + a * (x * u - z * v),
        ];
        o.quad([at(0, -0.05), at(q, -0.05), at(q, 0.05), at(0, 0.05)], [a, 0, b], 0x24231f);
      };
      hand(1.1, t * 0.34);
      hand(-0.6, t * 0.48);
    }
  };
  /** Openings on all four sides of a tower, for its bells. */
  const louvres = (l: number, w: number, t: number, a: number, y0: number, y1: number) => {
    o.box(l - t - 0.05, y0, w - a, l + t + 0.05, y1, w + a, 0x2a2a28);
    o.box(l - a, y0, w - t - 0.05, l + a, y1, w + t + 0.05, 0x2a2a28);
  };
  const onion = (l: number, w: number, t: number, y: number, col: number) => {
    const p = [
      [1.32, 0],
      [1.2, 0.5],
      [0.8, 1],
      [0.62, 1.5],
      [0.95, 2.1],
      [1.06, 2.7],
      [0.9, 3.5],
      [0.5, 4.2],
      [0.2, 4.8],
      [0.12, 6.2],
      [0.0, 7.4],
    ];
    const f = t / 2.4;
    o.drum(
      l,
      w,
      p.map(([q, v]) => [q * t, y + v * f]),
      10,
      col,
      FLAT,
    );
    const top = y + 7.2 * f;
    o.box(l - 0.05, top, w - 0.05, l + 0.05, top + 1.7, w + 0.05, 0x3a3936);
    o.box(l - 0.45, top + 1, w - 0.05, l + 0.45, top + 1.1, w + 0.05, 0x3a3936);
  };
  if (make === 'church' || make === 'spire') {
    // The tower at one end, the choir at the other.
    const t = Math.min(hw * 0.6, 3.4);
    const e = k.front.l || (r(3) < 0.5 ? -1 : 1);
    const l = e * (hl - t * 0.7);
    const top = H + R + (make === 'spire' ? 7 : 6);
    o.box(l - t, -1, -t, l + t, top, t, paint, BLANK);
    for (const y of [H + 1, top - 5, top - 0.1])
      o.box(
        l - t - 0.25,
        y,
        -t - 0.25,
        l + t + 0.25,
        y + 0.4,
        t + 0.25,
        blend(paint, 0xc2bba9, 0.5),
      );
    louvres(l, 0, t, t * 0.28, top - 3.9, top - 1);
    if (make === 'church') {
      clock(l, 0, t, top - 6.6);
      onion(l, 0, t, top + 0.3, accent);
    } else {
      o.drum(
        l,
        0,
        [
          [t * 1.2, top + 0.3],
          [t * 0.86, top + 2.2],
          [0, top + 15],
        ],
        8,
        tile,
        TILES,
      );
      for (const a of ends)
        for (const b of ends)
          o.drum(
            l + a * t * 0.86,
            b * t * 0.86,
            [
              [0.5, top + 0.3],
              [0.5, top + 1.6],
              [0, top + 4],
            ],
            6,
            paint,
          );
    }
    o.drum(
      -e * hl,
      0,
      [
        [hw * 0.72, DOWN],
        [hw * 0.72, H * 0.86],
      ],
      12,
      paint,
      BLANK,
    );
    o.drum(
      -e * hl,
      0,
      [
        [hw * 0.8, H * 0.86],
        [0, H * 0.86 + hw * 0.6],
      ],
      12,
      tile,
      TILES,
    );
    // Buttresses between the windows.
    const n = Math.max(2, Math.floor((2 * hl) / 4.2) + 1);
    for (let i = 0; i < n; i++)
      for (const s of ends) {
        const x = -hl + 0.4 + ((2 * hl - 0.8) * i) / (n - 1);
        o.box(
          x - 0.35,
          -1,
          s * hw,
          x + 0.35,
          H * 0.72,
          s * (hw + 0.75),
          blend(paint, 0x9d9584, 0.3),
          BLANK,
        );
      }
  }
  if (make === 'townhall') {
    // The tower stands in the middle of the front.
    const t = 2.3;
    const u = front.len / 2;
    const [l, , w] = front.at(u, 0, -t + 0.5);
    const top = H + R + 5.5;
    o.box(l - t, -1, w - t, l + t, top, w + t, blend(paint, 0xc2bba9, 0.25), BLANK);
    for (const y of [H, H + R + 0.6, top - 0.1])
      o.box(l - t - 0.2, y, w - t - 0.2, l + t + 0.2, y + 0.35, w + t + 0.2, pale);
    clock(l, w, t, top - 2.4);
    onion(l, w, t, top + 0.25, accent);
    // An arcade: a balcony on columns over the door.
    const a = Math.min(4.6, front.len / 2 - 0.4);
    front.box(u - a, k.floorH, 0, u + a, k.floorH + 0.25, 2.2, pale, TRIM, true);
    front.box(u - a, k.floorH + 0.25, 2.1, u + a, k.floorH + 1.15, 2.2, pale);
    for (let i = 0; i < 5; i++) {
      const v = u - a + 0.25 + ((2 * a - 0.5) * i) / 4;
      front.box(v - 0.22, -0.8, 1.75, v + 0.22, k.floorH, 2.15, pale);
    }
  }
  if (make === 'station') {
    const t = 1.7;
    const top = H + R + 3.4;
    o.box(-t, H, -t, t, top, t, paint, BLANK);
    o.box(-t - 0.2, top - 0.05, -t - 0.2, t + 0.2, top + 0.25, t + 0.2, pale);
    clock(0, 0, t, top - 1.6);
    o.drum(
      0,
      0,
      [
        [t * 1.55, top + 0.25],
        [0, top + 3.2],
      ],
      4,
      tile,
      TILES,
      0,
    );
    // A roof on posts over the platform.
    for (const w of [front, back]) {
      w.box(0.5, 3.5, 0, w.len - 0.5, 3.7, 3.4, accent, TRIM, true);
      for (let u = 1; u < w.len; u += 5) w.box(u - 0.09, -0.8, 3, u + 0.09, 3.5, 3.18, 0x4a5250);
    }
  }
  if (make === 'turret') {
    // Round, at the corner next to the street.
    const t = Math.min(1.9, hw * 0.42);
    const a = r(3) < 0.5 ? 0.35 : front.len - 0.35;
    const [l, , w] = front.at(a, 0, -0.35);
    const foot = k.floors > 2 ? k.floorH : 0;
    o.drum(
      l,
      w,
      [
        [foot ? 0.2 : t, foot ? foot - 0.9 : DOWN],
        [t, foot + 0.1],
        [t, H + 1.6],
        [t + 0.2, H + 1.7],
        [t + 0.2, H + 1.9],
      ],
      12,
      blend(paint, 0xc2bba9, 0.2),
      BLANK,
    );
    for (let f = foot ? 1 : 0; f <= k.floors; f++)
      for (let i = 0; i < 12; i += 2) {
        const g = (i / 12) * Math.PI * 2;
        const y = f < k.floors ? f * k.floorH + 0.95 : H + 0.4;
        const c = [l + Math.cos(g) * t * 0.985, w + Math.sin(g) * t * 0.985];
        const [p, q] = [-Math.sin(g) * 0.34, Math.cos(g) * 0.34];
        const top = y + (f < k.floors ? 1.5 : 0.9);
        o.quad(
          [
            [c[0] - p, y, c[1] - q],
            [c[0] + p, y, c[1] + q],
            [c[0] + p, top, c[1] + q],
            [c[0] - p, top, c[1] - q],
          ],
          [Math.cos(g), 0, Math.sin(g)],
          GLASS,
        );
      }
    o.drum(
      l,
      w,
      [
        [t + 0.35, H + 1.85],
        [t * 0.75, H + 3],
        [t * 0.3, H + 4.4],
        [0, H + 6.6],
      ],
      12,
      accent,
      FLAT,
    );
  }
  if (make === 'silo') {
    const t = Math.min(hl, hw, 3.4);
    const [n, m] = [Math.max(1, Math.round(hl / t)), Math.max(1, Math.round(hw / t))];
    for (let i = 0; i < n; i++)
      for (let j = 0; j < m; j++)
        o.drum(
          -hl + ((i + 0.5) * 2 * hl) / n,
          -hw + ((j + 0.5) * 2 * hw) / m,
          [
            [t * 0.99, DOWN],
            [t * 0.99, H],
          ],
          14,
          (i + j) & 1 ? shade(paint, 0.95) : paint,
          BLANK,
        );
    o.box(
      -hl * 0.95,
      H,
      -Math.min(2.2, hw * 0.6),
      hl * 0.95,
      H + 3,
      Math.min(2.2, hw * 0.6),
      0x858b8b,
    );
    o.box(-hl * 0.95, H, -1.4, -hl * 0.95 + 3, H + 5.6, 1.4, 0x767d7e);
    o.box(hl - 0.2, 0, -0.4, hl + 0.35, H + 3, 0.4, 0x6a6f6e);
  }
  if (make === 'watertower') {
    const t = Math.min(hl, hw);
    o.drum(
      0,
      0,
      [
        [t * 0.86, DOWN],
        [t * 0.7, 13],
        [t * 1.12, 15],
      ],
      12,
      paint,
      BRICK,
    );
    o.drum(
      0,
      0,
      [
        [t * 1.16, 15],
        [t * 1.16, H],
      ],
      12,
      0x9a978d,
      BLANK,
    );
    o.drum(
      0,
      0,
      [
        [t * 1.28, H],
        [t * 0.3, H + R],
        [t * 0.3, H + R + 0.8],
        [0, H + R + 2],
      ],
      12,
      tile,
      TILES,
    );
    for (const y of [4, 8, 12]) louvres(0, 0, t * 0.78 - 0.05, 0.4, y, y + 1.4);
  }
  if (make === 'keep' || make === 'round') {
    const t = Math.min(hl, hw);
    const slits = (at: number, q: number) => {
      for (let y = 3.5; y < H - 2; y += 4)
        for (let i = 0; i < 4; i++) {
          const g = (i / 4) * Math.PI * 2 + (y % 3) * 0.2 * q;
          const [c, s] = [Math.cos(g), Math.sin(g)];
          o.box(c * at - 0.2, y, s * at - 0.2, c * at + 0.2, y + 1.3, s * at + 0.2, 0x26241f);
        }
    };
    if (make === 'round') {
      o.drum(
        0,
        0,
        [
          [t * 1.06, DOWN],
          [t, 2],
          [t, H - 1.4],
          [t * 1.12, H - 0.7],
          [t * 1.12, H],
        ],
        14,
        paint,
        BLANK,
      );
      slits(t * 0.93, 1);
      o.drum(
        0,
        0,
        [
          [t * 1.22, H - 0.1],
          [0, H + R],
        ],
        14,
        tile,
        TILES,
      );
    } else {
      o.box(-hl, DOWN, -hw, hl, H - 1.4, hw, paint, BLANK);
      o.box(-hl - 0.4, H - 1.4, -hw - 0.4, hl + 0.4, H, hw + 0.4, paint, BLANK, true);
      slits(Math.max(hl, hw) - 0.12, 0);
      // Battlements, and a roof set back behind them.
      for (const w of [long(-1), long(1), short(-1), short(1)])
        for (let u = 0; u < w.len; u += 1.9)
          w.box(u, H, -0.1, u + 1.05, H + 0.95, 0.4, paint, BLANK);
      const f = [
        [-hl + 0.8, -hw + 0.8],
        [hl - 0.8, -hw + 0.8],
        [hl - 0.8, hw - 0.8],
        [-hl + 0.8, hw - 0.8],
      ];
      for (let i = 0; i < 4; i++) {
        const [a, b] = [f[i], f[(i + 1) % 4]];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        o.quad(
          [
            [a[0], H, a[1]],
            [b[0], H, b[1]],
            [0, H + R, 0],
          ],
          [a[0] + b[0], hw, a[1] + b[1]],
          tile,
          TILES,
          [
            [0, 0],
            [len, 0],
            [len / 2, 5],
          ],
          5,
        );
      }
    }
  }
  if (k.stack) {
    // The works chimney, inside the walls at the back.
    const [l, , w] = back.at(back.len * 0.2, 0, -1.8);
    o.drum(
      l,
      w,
      [
        [1.35, 0],
        [0.85, H + 17],
        [1.05, H + 17.2],
        [1.05, H + 18],
      ],
      10,
      paint,
      BRICK,
    );
    for (const y of [6, 11])
      o.drum(
        l,
        w,
        [
          [1.32 - y * 0.02, H + y],
          [1.32 - y * 0.02, H + y + 0.2],
        ],
        10,
        0x4c4a46,
      );
  }

  // ------------------------------------------------------------------ inside
  if (rooms && k.form !== 'none' && style !== SHED) {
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
    for (let f = 0; f <= k.floors; f++) {
      const y = f * k.floorH + (f ? 0 : 0.15);
      if (y > H - 0.05) break;
      q(y, 1);
      if (f) q(y - 0.22, -1);
    }
    const n = Math.max(1, Math.round(hl / 3));
    for (let i = 1; i < n; i++) {
      const l = -hl + (2 * hl * i) / n;
      for (const s of ends)
        o.quad(
          [
            [l + s * 0.07, 0, -hw + 0.1],
            [l + s * 0.07, 0, hw - 0.1],
            [l + s * 0.07, H - 0.05, hw - 0.1],
            [l + s * 0.07, H - 0.05, -hw + 0.1],
          ],
          [s, 0, 0],
          [0x9a9484, 0x8f9488, 0xa08f7e][i % 3],
          ROOM,
        );
    }
  }
}
