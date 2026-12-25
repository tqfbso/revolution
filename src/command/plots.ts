// The ground that belongs to each house: how far its yard goes, what fence is round it, where the
// path runs from the door to the gate, and what stands and grows in it. Only the picture asks for
// this: soldiers walk through a gap in a hedge that is not drawn, and tanks flatten what they cross.
import { doorOf } from './build';
import { type Look, looks } from './looks';
import { hash } from './shell';
import { CIVIC, FLATS, HOUSE, LAND, NEAR, TOWNHOUSE, WATER, type House, type Town } from './town';
import { cell, type Ways } from './ways';

/** One thing that stands somewhere; `long` stretches it along the way it runs. */
export interface Thing {
  kind: string;
  x: number;
  z: number;
  /** its z axis in the world, as an angle about y */
  a: number;
  long: number;
  tint: number;
}
export interface Plots {
  things: Thing[];
  /** x, z, half width, half length, angle, and what the ground there is */
  beds: [number, number, number, number, number][];
  paths: { p: number[]; wide: number; paved: boolean }[];
  /** x, z of fruit trees and the like: kind, x, z, size */
  trees: [string, number, number, number][];
}

const WOODS = [0x6b5c49, 0x8a8278, 0x5b4632, 0x4d5a4a, 0x9a9386, 0x6c3f31, 0x43525c];
const WALLS = [0x9a9384, 0xb0a993, 0x8c7a63, 0x86837c, 0xa88f6a];
const STALLS = [0x7b4a40, 0x8d8468, 0x4f6270, 0x9a968a, 0x5d6b52];
const HEDGES = [0x39402a, 0x4a4630, 0x2f3a2a, 0x564a35];
const METAL = [0x59645e, 0x6a4a3c, 0x74787a, 0x43525c, 0x7f8480];
const CLOTHS = [0xb9b6ac, 0x6f8294, 0x8f5a4c, 0xa9a083];

/** each fence, its colours, and how often HOUSE and TOWNHOUSE have it */
const FENCES: [string, readonly number[], number, number][] = [
  ['picket', WOODS, 1.3, 0.2],
  ['boards', WOODS, 0.9, 0.5],
  ['wall', WALLS, 0.6, 1.4],
  ['hedge', HEDGES, 1.2, 0.5],
  ['mesh', METAL, 0.9, 0.3],
  ['panels', [0x9b9992, 0x8a8882, 0xa8a294], 0.7, 0.3],
  ['sheets', METAL, 0.5, 0.4],
];
const N = 2 * NEAR;

export function plots(town: Town, w: Ways, walls: readonly { x: number; z: number }[]): Plots {
  const look = looks(town);
  const out: Plots = { things: [], beds: [], paths: [], trees: [] };
  // Whose each square metre is: the house's number + 1.
  const own = new Uint16Array(N * N);
  const at = (x: number, z: number) => {
    const [i, j] = [Math.floor(x + NEAR), Math.floor(z + NEAR)];
    return i < 0 || j < 0 || i >= N || j >= N ? -1 : j * N + i;
  };
  const TAKEN = 65535;
  for (const p of walls)
    for (let i = -2; i <= 2; i++)
      for (let j = -2; j <= 2; j++) {
        const k = at(p.x + i * 0.8, p.z + j * 0.8);
        if (k >= 0) own[k] = TAKEN;
      }
  for (const q of town.file.squares) {
    const p = town.line(q);
    const xs = p.filter((_, i) => !(i & 1));
    const zs = p.filter((_, i) => i & 1);
    for (let x = Math.min(...xs); x < Math.max(...xs); x++)
      for (let z = Math.min(...zs); z < Math.max(...zs); z++) {
        let on = false;
        for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2)
          if (
            p[i + 1] > z !== p[j + 1] > z &&
            x < ((p[j] - p[i]) * (z - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]
          )
            on = !on;
        const k = on ? at(x, z) : -1;
        if (k >= 0) own[k] = TAKEN;
      }
  }
  const open = (x: number, z: number, of = -1): boolean => {
    const k = at(x, z);
    if (k < 0 || w.road[cell(x, z)]) return false;
    const there = town.house[cell(x, z)];
    if (there >= 0 && there !== of) return false;
    const land = town.kind(x, z);
    if (land !== LAND.yard && land !== LAND.meadow && land !== LAND.park) return false;
    if (town.ground(x, z) < WATER + 2.2 || town.onBridge(x, z, 6)) return false;
    return own[k] !== TAKEN;
  };

  // ---- how far each yard goes: all of them grow by a metre at a time until they meet
  interface Yard {
    h: House;
    k: Look;
    /** the front: 0 -l, 1 +l, 2 -w, 3 +w */
    front: number;
    /** how far each side is from the middle, and how far it may go */
    to: number[];
    most: number[];
    r(n: number): number;
  }
  const yards: Yard[] = [];
  for (const h of town.houses) {
    if (h.style !== HOUSE && h.style !== TOWNHOUSE) continue;
    if (Math.abs(h.x) > NEAR - 40 || Math.abs(h.z) > NEAR - 40) continue;
    const k = look[h.id];
    const r = (n: number) => hash(h.seed, 400 + n);
    const f = k.front;
    const front = k.turned
      ? f.l
        ? f.l > 0
          ? 3
          : 2
        : f.w > 0
          ? 0
          : 1
      : f.l
        ? f.l > 0
          ? 1
          : 0
        : f.w > 0
          ? 3
          : 2;
    const home = h.style === HOUSE;
    const most = [0, 1, 2, 3].map((e) => {
      const base = e < 2 ? h.hl : h.hw;
      if (e === front) return base + (home ? 4 + r(1) * 4 : 0);
      if (e === (front ^ 1)) return base + (home ? 11 + r(2) * 13 : 8 + r(2) * 12);
      if (e < 2 && h.ends & (e + 1)) return base;
      return base + (home ? 3 + r(3 + e) * 8 : 2 + r(3 + e) * 7);
    });
    yards.push({ h, k, front, to: [h.hl, h.hl, h.hw, h.hw], most, r });
  }
  const put = (y: Yard, l: number, v: number): [number, number] => [
    y.h.x + l * y.h.c - v * y.h.s,
    y.h.z + l * y.h.s + v * y.h.c,
  ];
  for (let step = 0; step < 26; step++)
    for (const y of yards)
      for (let e = 0; e < 4; e++) {
        if (y.to[e] + 1 > y.most[e]) continue;
        const s = e & 1 ? 1 : -1;
        const [a, b] = e < 2 ? [-y.to[2], y.to[3]] : [-y.to[0], y.to[1]];
        const strip: number[] = [];
        // It stops at a street. A shed or a corner of the neighbour's in its way does not stop it.
        let hard = false;
        let [good, all] = [0, 0];
        // Half a metre further than it takes, so that a fence never stands in the street.
        for (const d of [0.5, 1, 1.7])
          for (let u = a; u <= b + 0.01 && !hard; u += 0.8) {
            const v = s * (y.to[e] + d);
            const [x, z] = e < 2 ? put(y, v, u) : put(y, u, v);
            const k = at(x, z);
            const free = open(x, z, y.h.id) && (own[k] === 0 || own[k] === y.h.id + 1);
            hard = k < 0 || own[k] === TAKEN || !!w.road[cell(x, z)];
            all++;
            if (free) good++;
            if (free && d <= 1) strip.push(k);
          }
        const free = !hard && good > all * 0.62;
        if (!free) {
          y.most[e] = 0;
          continue;
        }
        y.to[e]++;
        for (const k of strip) own[k] = y.h.id + 1;
      }

  // ---- what is in them
  for (const y of yards) {
    const { h, k, front, to, r } = y;
    const add = (kind: string, l: number, v: number, turn: number, long = 1, tint = 0xffffff) => {
      const [x, z] = put(y, l, v);
      if (!open(x, z)) return;
      out.things.push({ kind, x, z, a: Math.atan2(h.c, h.s) + turn, long, tint });
    };
    const home = h.style === HOUSE;
    const gone = [h.hl, h.hl, h.hw, h.hw].map((b, e) => to[e] - b);
    const back = front ^ 1;
    const [door, n] = doorOf(h, k);
    // Down the path to the gate, or to the pavement.
    const depth = gone[front];
    const reach = depth + 2.5;
    if (home || depth > 0.5)
      out.paths.push({
        p: [door[0], door[1], door[0] + n[0] * reach, door[1] + n[1] * reach],
        wide: 1 + r(10) * 0.5,
        paved: r(11) < 0.6,
      });
    /** the same door in the yard's own numbers: along the front */
    const dl = (door[0] - h.x) * h.c + (door[1] - h.z) * h.s;
    const dv = -(door[0] - h.x) * h.s + (door[1] - h.z) * h.c;
    const gate = front < 2 ? dv : dl;

    const area = (to[0] + to[1]) * (to[2] + to[3]) - 4 * h.hl * h.hw;
    if (area > 60 && r(12) < (home ? 0.84 : 0.62)) {
      let all = 0;
      for (const f of FENCES) all += home ? f[2] : f[3];
      let left = r(13) * all;
      const [kind, tints] = FENCES.find((f) => (left -= home ? f[2] : f[3]) < 0) ?? FENCES[0];
      const tint = tints[Math.floor(r(14) * tints.length)];
      // Many have something better to the street than at the back.
      const plain = r(15) < 0.4 ? (['mesh', 0x59645e] as const) : ([kind, tint] as const);
      for (let e = 0; e < 4; e++) {
        if (gone[e] < 1.5) continue;
        const s = e & 1 ? 1 : -1;
        const [a, b] = e < 2 ? [-to[2], to[3]] : [-to[0], to[1]];
        const m = Math.max(1, Math.round((b - a) / 2));
        const long = (b - a) / m;
        const [what, col] = e === front ? [kind, tint] : plain;
        for (let i = 0; i < m; i++) {
          const u = a + (i + 0.5) * long;
          if (e === front && Math.abs(u - gate) < 1.2) continue;
          // Here and there a piece has gone for firewood.
          if (hash(h.seed, 500 + i * 4 + e) < 0.05) continue;
          const v = s * to[e];
          // The neighbour has put one up already.
          const [ox, oz] = e < 2 ? put(y, v + s * 1.3, u) : put(y, u, v + s * 1.3);
          const o = own[at(ox, oz)] - 1;
          if (o >= 0 && o < h.id && o + 1 !== TAKEN) continue;
          if (e < 2) add(what, v, u, Math.PI / 2, long / 2, col);
          else add(what, u, v, 0, long / 2, col);
        }
      }
    }
    // The yard behind: from the wall of the house to the far fence.
    const deep = gone[back];
    if (deep < 4) continue;
    const sb = back & 1 ? 1 : -1;
    const side = back < 2 ? [-to[2], to[3]] : [-to[0], to[1]];
    /** `u` 0 to 1 across, `d` metres from the house */
    const behind = (kind: string, u: number, d: number, turn: number, tint?: number) => {
      const across = side[0] + 1.4 + u * (side[1] - side[0] - 2.8);
      const v = sb * (to[back] - deep + d);
      if (back < 2) add(kind, v, across, turn + Math.PI / 2, 1, tint);
      else add(kind, across, v, turn, 1, tint);
    };
    const one = <T>(l: readonly T[], q: number) => l[Math.floor(q * l.length)];
    if (home && deep > 6 && r(20) < 0.6) {
      // A kitchen garden, dug over for the winter.
      const u = 0.18 + r(21) * 0.6;
      const across = side[0] + 1.4 + u * (side[1] - side[0] - 2.8);
      const d = sb * (to[back] - 1.2 - Math.min(2.6, deep * 0.25));
      const [x, z] = back < 2 ? put(y, d, across) : put(y, across, d);
      out.beds.push([
        x,
        z,
        Math.min(2.6, deep * 0.25),
        2 + r(22) * 2.5,
        Math.atan2(h.s, h.c) + (back < 2 ? 0 : Math.PI / 2),
      ]);
    }
    if (home && deep > 7 && r(23) < 0.26)
      behind('greenhouse', r(24), deep - 2.6, r(25) < 0.5 ? 0 : Math.PI / 2);
    if (r(26) < 0.42) behind('woodpile', r(27), 0.7, 0);
    if (r(28) < 0.4) behind('laundry', r(29), 3 + r(30) * 2, r(31) * 0.6, one(CLOTHS, r(32)));
    if (home && r(33) < 0.24) behind('doghouse', r(34), 2.2, r(35) * 6, one(WOODS, r(36)));
    if (r(37) < 0.5) behind('barrel', r(38), 0.6, 0, one([0x3e5468, 0x5c4a38, 0x55595a], r(39)));
    if (home && r(40) < 0.16) behind('well', r(41), deep * 0.55, 0);
    if (home && r(42) < 0.2) behind('swing', r(43), deep * 0.5, r(44) * 3, one(METAL, r(45)));
    if (r(46) < 0.3) behind('table', r(47), 2.4 + r(48) * 2, r(48) * 3);
    if (home && r(49) < 0.2) behind('trailer', r(50), deep * 0.6, r(51) * 6, one(METAL, r(52)));
    if (home && r(53) < 0.18)
      for (let i = 0; i < 4; i++)
        behind('hive', 0.1 + i * 0.09, deep - 1.6, 0, one(CLOTHS, r(54 + i)));
    if (r(60) < 0.6) {
      // Bins by the gate.
      const s = front & 1 ? 1 : -1;
      const v = s * ((front < 2 ? h.hl : h.hw) + Math.max(0.6, depth - 0.7));
      for (const i of [0, 0.8]) {
        const tint = i ? 0x5a4a38 : 0x3c4540;
        if (front < 2) add('bin', v, gate + 1.7 + i, 0, 1, tint);
        else add('bin', gate + 1.7 + i, v, 0, 1, tint);
      }
    }
    // Trees in rows, where there is room for an orchard, and one by the house.
    const rows = home && deep > 9 && r(61) < 0.5 ? 2 : 1;
    for (let i = 0; i < rows; i++)
      for (let j = 0; j < (rows > 1 ? 3 : 1); j++) {
        const u = rows > 1 ? 0.15 + j * 0.35 : r(62);
        const across = side[0] + 1.4 + u * (side[1] - side[0] - 2.8);
        const d = sb * (to[back] - 2 - i * 4.2);
        const [x, z] = back < 2 ? put(y, d, across) : put(y, across, d);
        if (hash(h.seed, 470 + i * 3 + j) < 0.8 && open(x, z))
          out.trees.push([home ? 'fruit' : r(63) < 0.5 ? 'lime' : 'birch', x, z, home ? 0.9 : 0.6]);
      }
  }

  // Round blocks of flats and public buildings: hedges along the wall, benches, bins, washing lines.
  for (const h of town.houses) {
    if (h.style !== FLATS && h.style !== CIVIC) continue;
    if (Math.abs(h.x) > NEAR - 40 || Math.abs(h.z) > NEAR - 40) continue;
    const r = (n: number) => hash(h.seed, 600 + n);
    const add = (kind: string, l: number, v: number, turn: number, long = 1, tint = 0xffffff) => {
      const x = h.x + l * h.c - v * h.s;
      const z = h.z + l * h.s + v * h.c;
      if (!open(x, z) || own[at(x, z)]) return;
      out.things.push({ kind, x, z, a: Math.atan2(h.c, h.s) + turn, long, tint });
    };
    for (const s of [-1, 1]) {
      if (r(s) < 0.55)
        for (let l = -h.hl + 1.4; l < h.hl - 1; l += 2)
          if (hash(h.seed, 640 + l) < 0.8)
            add('hedge', l, s * (h.hw + 2.1), 0, 1, HEDGES[Math.floor(r(5) * 4)]);
      if (r(3 + s) < 0.5) add('bench', (r(7 + s) - 0.5) * h.hl, s * (h.hw + 3.4), 0);
      if (h.style === FLATS) {
        if (r(9 + s) < 0.5)
          add(
            'laundry',
            (r(12 + s) - 0.5) * h.hl,
            s * (h.hw + 8),
            Math.PI / 2,
            1,
            CLOTHS[Math.floor(r(15) * 4)],
          );
        for (let i = 0; i < 2 + r(18) * 2; i++)
          add(
            'bin',
            -h.hl + 2 + r(20 + s) * h.hl + i * 0.9,
            s * (h.hw + 5.5),
            0,
            1,
            i & 1 ? 0x3c4540 : 0x4a5d42,
          );
      }
    }
  }
  fill(town, w, out, own, at, open);
  return out;
}

/** What makes the ground between the yards look used: trees along the streets, allotments, orchards,
 * small greens, a timber yard, stalls and benches on the squares. */
function fill(
  town: Town,
  w: Ways,
  out: Plots,
  own: Uint16Array,
  at: (x: number, z: number) => number,
  open: (x: number, z: number) => boolean,
): void {
  const thing = (kind: string, x: number, z: number, a: number, long = 1, tint = 0xffffff) => {
    if (!open(x, z) || own[at(x, z)]) return;
    out.things.push({ kind, x, z, a, long, tint });
  };
  // ---- the squares
  town.file.squares.forEach((q, n) => {
    const p = town.line(q);
    const m = p.length / 2;
    let [cx, cz] = [0, 0];
    for (let i = 0; i < p.length; i += 2) {
      cx += p[i] / m;
      cz += p[i + 1] / m;
    }
    const free = (x: number, z: number) => {
      for (const [dx, dz] of [
        [0, 0],
        [2.4, 0],
        [-2.4, 0],
        [0, 2.4],
        [0, -2.4],
      ])
        if (w.road[cell(x + dx, z + dz)] || town.house[cell(x + dx, z + dz)] >= 0) return false;
      return true;
    };
    // Two that touch share the one monument.
    const alone = out.things.every(
      (t) => t.kind !== 'column' || Math.hypot(t.x - cx, t.z - cz) > 60,
    );
    if (alone && free(cx, cz))
      out.things.push({ kind: 'column', x: cx, z: cz, a: 0, long: 1, tint: 0xffffff });
    // Round it, in from the edge: a tree, a bench, a stall by turns.
    let left = 4;
    let turn = n;
    for (let i = 0; i < p.length; i += 2) {
      const [ax, az] = [p[i], p[i + 1]];
      const [bx, bz] = [p[(i + 2) % p.length], p[(i + 3) % p.length]];
      const len = Math.hypot(bx - ax, bz - az);
      for (; left < len; left += 5) {
        const [ex, ez] = [ax + ((bx - ax) * left) / len, az + ((bz - az) * left) / len];
        const d = Math.hypot(cx - ex, cz - ez);
        if (d < 14) continue;
        const [ix, iz] = [(cx - ex) / d, (cz - ez) / d];
        turn++;
        const deep = turn % 3 ? 5.5 : 9;
        const [x, z] = [ex + ix * deep, ez + iz * deep];
        if (!free(x, z)) continue;
        const a = Math.atan2(bx - ax, bz - az);
        const k = hash(turn, 700 + n);
        if (turn % 3 === 0) {
          if (k < 0.7)
            out.things.push({
              kind: 'stall',
              x,
              z,
              a,
              long: 1,
              tint: STALLS[Math.floor(hash(turn, 701) * 5)],
            });
        } else if (turn % 3 === 1) {
          if (k < 0.6) out.trees.push(['lime', x, z, 0.55]);
        } else if (k < 0.5) out.things.push({ kind: 'bench', x, z, a, long: 1, tint: 0xffffff });
      }
      left -= len;
    }
  });
  // ---- trees along some of the streets
  const by = new Map<number, House[]>();
  const box = (x: number, z: number) =>
    Math.floor(x / 40) + 512 + (Math.floor(z / 40) + 512) * 1024;
  for (const h of town.houses) {
    const k = box(h.x, h.z);
    const l = by.get(k);
    if (l) l.push(h);
    else by.set(k, [h]);
  }
  const near = (x: number, z: number, r: number): House[] => {
    const l: House[] = [];
    for (let i = -Math.ceil(r / 40); i <= Math.ceil(r / 40); i++)
      for (let j = -Math.ceil(r / 40); j <= Math.ceil(r / 40); j++)
        for (const h of by.get(box(x + i * 40, z + j * 40)) ?? [])
          if ((h.x - x) ** 2 + (h.z - z) ** 2 < r * r) l.push(h);
    return l;
  };
  town.file.roads.forEach((r, n) => {
    if (r[0] > 3 || hash(n, 710) > 0.5) return;
    const p = town.line(r, 2);
    const o = r[1] / 10 + 3.1;
    const kind = hash(n, 711) < 0.6 ? 'lime' : 'birch';
    let left = 5;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const len = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]);
      const [dx, dz] = [(p[i + 2] - p[i]) / len, (p[i + 3] - p[i + 1]) / len];
      for (; left < len; left += 9)
        for (const s of [-1, 1]) {
          const x = p[i] + dx * left - dz * s * o;
          const z = p[i + 1] + dz * left + dx * s * o;
          const k = at(x, z);
          if (k < 0 || own[k] || !open(x, z) || !near(x, z, 45).length) continue;
          if (hash(k, 712) < 0.75) out.trees.push([kind, x, z, 0.5 + hash(k, 713) * 0.15]);
        }
      left -= len;
    }
  });
  // ---- what the town does with the ground between
  const STEP = 13;
  for (let gz = -NEAR + 60; gz < NEAR - 60; gz += STEP)
    for (let gx = -NEAR + 60; gx < NEAR - 60; gx += STEP) {
      if (!open(gx, gz)) continue;
      const r = (n: number) => hash(Math.floor(gx * 7 + gz * 1013), 720 + n);
      const round = near(gx, gz, 62);
      if (round.length < 3) continue;
      // It lies the way the nearest house does.
      let h = round[0];
      for (const o of round)
        if ((o.x - gx) ** 2 + (o.z - gz) ** 2 < (h.x - gx) ** 2 + (h.z - gz) ** 2) h = o;
      const put = (l: number, v: number): [number, number] => [
        gx + l * h.c - v * h.s,
        gz + l * h.s + v * h.c,
      ];
      const what = r(0);
      const [hl, hw] = what < 0.42 ? [13, 9] : what < 0.7 ? [11, 9] : [8, 7];
      let ok = true;
      for (let l = -hl - 1; l <= hl + 1 && ok; l += 2)
        for (let v = -hw - 1; v <= hw + 1 && ok; v += 2) {
          const [x, z] = put(l, v);
          ok = open(x, z) && !own[at(x, z)];
        }
      if (!ok) continue;
      const along = Math.atan2(h.c, h.s);
      const across = along + Math.PI / 2;
      const set = (kind: string, l: number, v: number, a: number, long = 1, tint = 0xffffff) => {
        const [x, z] = put(l, v);
        thing(kind, x, z, a, long, tint);
      };
      const round2 = (kind: string, tint: number, miss: number) => {
        for (const s of [-1, 1]) {
          for (let l = -hl + 1; l < hl; l += 2)
            if (hash(at(gx, gz), 740 + l * 3 + s) > miss && !(s > 0 && Math.abs(l) < 1.5))
              set(kind, l, s * hw, along, 1, tint);
          for (let v = -hw + 1; v < hw; v += 2)
            if (hash(at(gx, gz), 780 + v * 3 + s) > miss) set(kind, s * hl, v, across, 1, tint);
        }
      };
      if (what < 0.42) {
        // Allotments: strips of dug earth, a hut on each, one fence round them all.
        round2(r(1) < 0.6 ? 'mesh' : 'picket', METAL[Math.floor(r(2) * 5)], 0.08);
        for (let i = 0; i < 4; i++) {
          const l = -hl + 3.6 + i * 6.2;
          for (const s of [-1, 1]) {
            const k = r(5 + i * 2 + s);
            if (k < 0.16) continue;
            const [x, z] = put(l, s * 3.6);
            out.beds.push([x, z, 2, 2.6, Math.atan2(h.s, h.c) + Math.PI / 2]);
            if (k < 0.62) set('hut', l + 0.6, s * (hw - 1.7), across, 1, WOODS[Math.floor(k * 11)]);
            else if (k < 0.75) set('greenhouse', l, s * (hw - 1.8), along);
            else if (k < 0.9) set('barrel', l + 1, s * (hw - 1), 0, 1, 0x3e5468);
          }
        }
      } else if (what < 0.7) {
        if (r(1) < 0.5) round2('hedge', HEDGES[Math.floor(r(2) * 4)], 0.25);
        for (let l = -hl + 2.5; l < hl; l += 5)
          for (let v = -hw + 2.5; v < hw; v += 4.6)
            if (hash(at(gx, gz), 830 + l * 5 + v) < 0.85)
              out.trees.push(['fruit', ...put(l, v), 0.95]);
      } else if (what < 0.86) {
        // A green with seats under the trees.
        for (const s of [-1, 1]) {
          set('bench', s * 3, 1.6, along);
          for (const l of [-6, 0, 6])
            out.trees.push([r(1) < 0.5 ? 'lime' : 'birch', ...put(l + s, s * 5), 0.7]);
        }
        set(r(2) < 0.5 ? 'swing' : 'table', 0, -2, along, 1, METAL[1]);
      } else {
        round2('panels', 0x9b9992, 0.15);
        for (let i = 0; i < 3; i++) set('woodpile', -5 + i * 3.4, -4, across);
        set('trailer', 3, 2.5, along + r(3), 1, METAL[Math.floor(r(4) * 5)]);
        set('hut', -5, 4, along, 1, WOODS[Math.floor(r(5) * 7)]);
        for (let i = 0; i < 3; i++)
          set('barrel', 5.5 + (i % 2) * 0.7, -3 + i * 0.6, 0, 1, METAL[i]);
      }
      for (let l = -hl; l <= hl; l++)
        for (let v = -hw; v <= hw; v++) {
          const k = at(...put(l, v));
          if (k >= 0) own[k] = 65534;
        }
      // A trodden way to the nearest door.
      out.paths.push({ p: [...put(0, hw), h.x, h.z], wide: 0.9, paved: false });
    }
}
