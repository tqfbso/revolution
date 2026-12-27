// The battlefield as The Velna's drawing code wants a place: hills, land, roads and houses in
// metres. Nothing here is known to the rules. A building of the rules is a rectangle of cells a
// good twenty metres wide or more, so each is drawn as what would fill such a plot: a row of
// townhouses with a wing behind, a house in its garden, blocks of flats round a court.
import { MAP_CELLS } from '../sim/map';
import {
  BUILD_BLOCK,
  BUILD_HALL,
  type GameMap,
  ROAD_STREET,
  S_BUILDING,
  START_PLOT,
  T_BUILDING,
  T_FOREST,
  T_WATER,
} from '../sim/map';
import {
  CHURCH,
  CIVIC,
  FLATS,
  GN,
  GRID,
  HALL,
  HOUSE,
  LAND,
  NEAR,
  SHED,
  STEP,
  TOWNHOUSE,
  VERTS,
  type Bridge,
  type House,
  type Town,
  type TownFile,
} from './command/town';

/** world units of the rules in a metre, and back */
export const UNIT = 0.36;
/** the map's half side, metres */
export const HALF = (MAP_CELLS * STEP) / 2;
export const toX = (u: number) => u / UNIT - HALF;
export const toUnit = (m: number) => (m + HALF) * UNIT;

const N = MAP_CELLS;
/** cells of country drawn beyond each edge of the map */
const RIM = (VERTS - 1 - N) / 2;
const FAR = 91;

const hash = (a: number, b: number, c = 0): number => {
  const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
  return s - Math.floor(s);
};
/** smooth noise, 0 to 1 */
const hills = (x: number, z: number, k: number): number => {
  const i = Math.floor(x);
  const j = Math.floor(z);
  const a = (x - i) ** 2 * (3 - 2 * (x - i));
  const b = (z - j) ** 2 * (3 - 2 * (z - j));
  return (
    (hash(i, j, k) * (1 - a) + hash(i + 1, j, k) * a) * (1 - b) +
    (hash(i, j + 1, k) * (1 - a) + hash(i + 1, j + 1, k) * a) * b
  );
};
const ease = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export interface World extends Town {
  /** the houses each building of the rules is drawn as, by its number there */
  of: House[][];
  /** the height the land mostly lies at */
  level: number;
}

export function openWorld(map: GameMap): World {
  const { type, road } = map;
  // ---- the hills: the rules' own corners, and country made up beyond them
  let level = 0;
  for (const h of map.heights) level += h / 1024 / UNIT;
  level /= map.heights.length;
  const M = N + 1;
  const edge = (i: number, j: number) =>
    map.heights[Math.min(N, Math.max(0, j)) * M + Math.min(N, Math.max(0, i))] / 1024 / UNIT;
  const outside = (x: number, z: number): number => {
    const d = Math.max(Math.abs(x), Math.abs(z)) - HALF;
    const near = edge(Math.round((x + HALF) / STEP), Math.round((z + HALF) / STEP));
    const k = ease(0, 320, d);
    return (
      near * (1 - k) +
      level * k +
      ease(60, 900, d) * 26 * (hills(x / 420, z / 420, 1) - 0.35) +
      ease(700, 6500, d) * 170 * hills(x / 1900, z / 1900, 2)
    );
  };
  const heights = new Float32Array(VERTS * VERTS);
  for (let j = 0; j < VERTS; j++)
    for (let i = 0; i < VERTS; i++) {
      const [a, b] = [i - RIM, j - RIM];
      heights[j * VERTS + i] =
        a >= 0 && b >= 0 && a <= N && b <= N
          ? edge(a, b)
          : outside(a * STEP - HALF, b * STEP - HALF);
    }
  const far = new Float32Array(FAR * FAR);
  for (let j = 0; j < FAR; j++)
    for (let i = 0; i < FAR; i++) far[j * FAR + i] = outside(i * 200 - 9000, j * 200 - 9000);

  const ground = (x: number, z: number): number => {
    const u = Math.min(Math.max((x + HALF) / STEP + RIM, 0), VERTS - 1.001);
    const v = Math.min(Math.max((z + HALF) / STEP + RIM, 0), VERTS - 1.001);
    const i = Math.floor(u);
    const j = Math.floor(v);
    const [a, b] = [u - i, v - j];
    const k = j * VERTS + i;
    return (
      (heights[k] * (1 - a) + heights[k + 1] * a) * (1 - b) +
      (heights[k + VERTS] * (1 - a) + heights[k + VERTS + 1] * a) * b
    );
  };

  // ---- what each cell is
  const all = N + 2 * RIM;
  const cells = new Uint8Array(all * all).fill(LAND.meadow);
  const at = (i: number, j: number) => (j + RIM) * all + i + RIM;
  const kind = (x: number, z: number): number => {
    const i = Math.floor((x + HALF) / STEP) + RIM;
    const j = Math.floor((z + HALF) / STEP) + RIM;
    return i < 0 || j < 0 || i >= all || j >= all ? -1 : cells[j * all + i];
  };
  const file: TownFile = {
    land: [],
    roads: [],
    rails: [],
    river: [],
    ponds: [],
    pitches: [],
    squares: [],
    trees: [],
    paved: [],
    heart: [0, 0, 2100],
  };
  const m = (c: number) => c * STEP - HALF;
  const box = (x0: number, y0: number, x1: number, y1: number) => [
    m(x0),
    m(y0),
    m(x1),
    m(y0),
    m(x1),
    m(y1),
    m(x0),
    m(y1),
  ];

  const inTown = new Uint8Array(N * N);
  for (let s = 0; s < map.structCount; s++) {
    if (map.sKind[s] !== S_BUILDING) continue;
    const reach = map.sTown[s] >= 0 ? 5 : 1;
    for (let j = map.sY[s] - reach; j < map.sY[s] + map.sH[s] + reach; j++)
      for (let i = map.sX[s] - reach; i < map.sX[s] + map.sW[s] + reach; i++)
        if (i >= 0 && j >= 0 && i < N && j < N)
          inTown[j * N + i] = Math.max(inTown[j * N + i], reach);
  }
  /** Nobody ploughs between houses: is there more than a farm or two on this ground? */
  const lived = (x0: number, y0: number, x1: number, y1: number) => {
    let n = 0;
    for (let j = Math.max(0, Math.floor(y0)); j < Math.min(N, y1); j++)
      for (let i = Math.max(0, Math.floor(x0)); i < Math.min(N, x1); i++)
        if (inTown[j * N + i] > 1 || map.type[j * N + i] === T_BUILDING) n++;
    return n > (x1 - x0) * (y1 - y0) * 0.3;
  };

  // Fields first: whatever stands or runs across them is painted over them. They lie between the
  // hedges, which the map sets sixteen cells apart one way and twelve the other.
  for (let q = -6; q < N / 12 + 6; q++)
    for (let p = -5; p < N / 16 + 5; p++)
      for (const turned of [false, true]) {
        const [x0, y0] = [p * 16 + 3.5, q * 12 + 7.5];
        // The one half of the map mirrors the other across the diagonal.
        if (x0 + 8 > y0 + 6) continue;
        const k = hash(p + 40, q + 40, turned ? 6 : 5);
        const c = turned ? [y0, x0, y0 + 12, x0 + 16] : [x0, y0, x0 + 16, y0 + 12];
        if (k > 0.66 || lived(c[0], c[1], c[2], c[3])) continue;
        const out = c[0] < -4 || c[1] < -4 || c[2] > N + 4 || c[3] > N + 4;
        if (out && k > 0.52) {
          file.land.push([LAND.wood, 0, 0, ...box(c[0], c[1], c[2], c[3])]);
          for (let j = Math.ceil(c[1]); j < c[3]; j++)
            for (let i = Math.ceil(c[0]); i < c[2]; i++)
              if (i >= -RIM && j >= -RIM && i < N + RIM && j < N + RIM)
                if (hash(i, j, 3) < 0.9) cells[at(i, j)] = LAND.wood;
          continue;
        }
        const way = (turned ? 32 : 0) + Math.floor(hash(p, q, 8) * 5) - 2 + (k > 0.4 ? 32 : 0);
        file.land.push([
          LAND.field,
          Math.floor(k * 97) % 4,
          (way + 64) % 64,
          ...box(c[0] + 0.35, c[1] + 0.35, c[2] - 0.35, c[3] - 0.35),
        ]);
        for (let j = Math.ceil(c[1]); j < c[3] - 0.6; j++)
          for (let i = Math.ceil(c[0]); i < c[2] - 0.6; i++)
            if (i >= -RIM && j >= -RIM && i < N + RIM && j < N + RIM) cells[at(i, j)] = LAND.field;
      }
  /** Lays a kind of land over the cells that `is` says, a run of cells at a time. */
  const lay = (what: number, is: (i: number, j: number) => boolean) => {
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        if (!is(i, j)) continue;
        const from = i;
        for (; i < N && is(i, j); i++) cells[at(i, j)] = what;
        file.land.push([what, 0, 0, ...box(from - 0.05, j - 0.05, i + 0.05, j + 1.05)]);
      }
  };
  const bases: [number, number][] = [];
  for (let k = 0; k < map.startX.length; k++)
    if (map.startX[k] >= 0)
      bases.push([map.startX[k] + START_PLOT / 2, map.startY[k] + START_PLOT / 2]);
  lay(LAND.yard, (i, j) => inTown[j * N + i] > 0 && road[j * N + i] === 0);
  // Round a base no field is ploughed: open grass out to a ragged edge.
  for (const [q, [x, y]] of bases.entries()) {
    const ring: number[] = [];
    const out = (a: number) => 15 + Math.sin(a * 3 + q) * 1.1 + Math.sin(a * 7 + q * 2) * 0.6;
    for (let a = 0; a < 6.28; a += 0.13)
      ring.push(m(x + Math.cos(a) * out(a)), m(y + Math.sin(a) * out(a)));
    file.land.push([LAND.meadow, 0, 0, ...ring]);
    for (let j = Math.floor(y - 17); j < y + 17; j++)
      for (let i = Math.floor(x - 17); i < x + 17; i++) {
        const [dx, dy] = [i + 0.5 - x, j + 0.5 - y];
        if (Math.hypot(dx, dy) < out(Math.atan2(dy, dx))) cells[at(i, j)] = LAND.meadow;
      }
  }
  const bushy = (i: number, j: number) => type[j * N + i] === T_FOREST;
  const thick = (i: number, j: number) => {
    let n = 0;
    for (let b = -1; b <= 1; b++)
      for (let a = -1; a <= 1; a++)
        if (i + a < 0 || j + b < 0 || i + a >= N || j + b >= N || bushy(i + a, j + b)) n++;
    return n > 5;
  };
  lay(LAND.wood, (i, j) => bushy(i, j) && thick(i, j));
  lay(LAND.grove, (i, j) => bushy(i, j) && !thick(i, j));
  lay(LAND.river, (i, j) => type[j * N + i] === T_WATER);
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) if (road[j * N + i]) cells[at(i, j)] = LAND.street;

  // ---- streets, and the pavement on both sides of them where there are houses
  const town = (i: number, j: number) => inTown[Math.min(N - 1, j) * N + Math.min(N - 1, i)] === 5;
  for (let k = 0; k + 4 < map.streets.length; k += 5) {
    const st = map.streets;
    const [x0, x1] = [Math.min(st[k], st[k + 2]), Math.max(st[k], st[k + 2])];
    const [y0, y1] = [Math.min(st[k + 1], st[k + 3]), Math.max(st[k + 1], st[k + 3])];
    if (x0 === x1 && y0 === y1) continue;
    const main = st[k + 4] !== 0;
    const flat = x1 > x0;
    const [a, b] = flat ? [x0, x1] : [y0, y1];
    for (let i = a; i < b;) {
      const here = flat ? town(i, y0) : town(x0, i);
      const from = i;
      for (; i < b && (flat ? town(i, y0) : town(x0, i)) === here; i++);
      const [p, q] = flat
        ? [
            [from, y0],
            [i, y0],
          ]
        : [
            [x0, from],
            [x0, i],
          ];
      const ends = [m(p[0] + 0.5), m(p[1] + 0.5), m(q[0] + 0.5), m(q[1] + 0.5)];
      file.roads.push([here ? (main ? 1 : 2) : 3, (here ? (main ? 9 : 7) : 5.5) * 10, ...ends]);
      if (here)
        file.paved.push(box(p[0] - 1 + 0.05, p[1] - 1 + 0.05, q[0] + 2 - 0.05, q[1] + 2 - 0.05));
    }
  }
  // ---- squares: whole patches of paving
  const seen = new Uint8Array(N * N);
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const c = j * N + i;
      if (road[c] !== 2 || seen[c]) continue;
      let w = 1;
      while (i + w < N && road[c + w] === 2 && !seen[c + w]) w++;
      let h = 1;
      const full = (y: number) => {
        for (let x = i; x < i + w; x++) if (road[y * N + x] !== 2 || seen[y * N + x]) return false;
        return true;
      };
      while (j + h < N && full(j + h)) h++;
      for (let y = j; y < j + h; y++) for (let x = i; x < i + w; x++) seen[y * N + x] = 1;
      (Math.min(w, h) > 3 ? file.squares : file.paved).push(box(i, j, i + w, j + h));
    }

  // ---- houses
  const houses: House[] = [];
  const add = (
    x: number,
    z: number,
    l: number,
    w: number,
    c: number,
    s: number,
    floors: number,
    style: number,
    ends: number,
  ): House => {
    let lo = 1e9;
    let hi = -1e9;
    for (const a of [-0.5, 0.5])
      for (const b of [-0.5, 0.5]) {
        const y = ground(x + a * l * c - b * w * s, z + a * l * s + b * w * c);
        lo = Math.min(lo, y);
        hi = Math.max(hi, y);
      }
    const id = houses.length;
    const seed = hash(id, 0, 1);
    const floorH = [3, 2.9, 3.1, 2.8, 4, 3.4, 5, 3.5, 2.6, 2.2][style];
    const pitch = [0, 0.82, 0.86, 0, 0.16, 0.7, 1.1, 0.5, 0, 0.35][style];
    const h: House = {
      id,
      x,
      z,
      hl: l / 2,
      hw: w / 2,
      c,
      s,
      floors,
      floorH,
      style,
      ends,
      base: lo + (hi - lo) * 0.45,
      h: floors * floorH + (style === TOWNHOUSE ? 0.6 : style === HALL ? 1 : 0.35),
      roof: Math.min((w / 2) * pitch, 6.5),
      seed,
    };
    houses.push(h);
    return h;
  };
  const of: House[][] = [];
  for (let s = 0; s < map.structCount; s++)
    of.push(map.sKind[s] === S_BUILDING ? plan(map, s, add) : []);

  const house = new Int16Array(GN * GN).fill(-1);
  for (const h of houses) {
    // All of them stand square to the map.
    const [rx, rz] = h.c ? [h.hl, h.hw] : [h.hw, h.hl];
    const i0 = Math.max(0, Math.round((h.x - rx - 0.3 + NEAR) / GRID));
    const i1 = Math.min(GN, Math.round((h.x + rx + 0.3 + NEAR) / GRID));
    const j0 = Math.max(0, Math.round((h.z - rz - 0.3 + NEAR) / GRID));
    const j1 = Math.min(GN, Math.round((h.z + rz + 0.3 + NEAR) / GRID));
    for (let j = j0; j < j1; j++) house.fill(h.id, j * GN + i0, j * GN + i1);
  }
  const bridges: Bridge[] = [];
  return {
    file,
    mid: { x: 0, z: 0 },
    heights,
    far,
    farSide: FAR,
    ground,
    height: ground,
    kind,
    line: (r, from = 0) => r.slice(from),
    houses,
    bridges,
    onBridge: () => null,
    house,
    houseAt(x, z) {
      const i = Math.floor((x + NEAR) / GRID);
      const j = Math.floor((z + NEAR) / GRID);
      return i < 0 || j < 0 || i >= GN || j >= GN ? -1 : house[j * GN + i];
    },
    of,
    level,
  };
}

/** The houses on the plot of building `s`. */
function plan(
  map: GameMap,
  s: number,
  add: (
    x: number,
    z: number,
    l: number,
    w: number,
    c: number,
    s: number,
    floors: number,
    style: number,
    ends: number,
  ) => House,
): House[] {
  const out: House[] = [];
  const [cx, cy, cw, ch] = [map.sX[s], map.sY[s], map.sW[s], map.sH[s]];
  const r = (k: number) => hash(cx + 3, cy + 7, 20 + k);
  // The front: the side with the most street before it, or most open ground.
  const open = [0, 0, 0, 0];
  for (let e = 0; e < 4; e++)
    for (let d = 1; d <= 3; d++)
      for (let a = 0; a < (e < 2 ? cw : ch); a++) {
        const i = e < 2 ? cx + a : e === 2 ? cx - d : cx + cw - 1 + d;
        const j = e < 2 ? (e === 0 ? cy - d : cy + ch - 1 + d) : cy + a;
        if (i < 0 || j < 0 || i >= N || j >= N) continue;
        const k = j * N + i;
        const what = map.road[k] === ROAD_STREET ? 3 : map.road[k] ? 1.2 : 0;
        open[e] += (map.type[k] === T_BUILDING ? -1 : what) / (e < 2 ? cw : ch) / d;
      }
  const long = (e: number) => (e < 2 ? cw >= ch : ch >= cw);
  let front = 0;
  for (let e = 1; e < 4; e++)
    if (open[e] + (long(e) ? 0.3 : 0) > open[front] + (long(front) ? 0.3 : 0)) front = e;
  const flat = front < 2;
  const W = (flat ? cw : ch) * STEP;
  const D = (flat ? ch : cw) * STEP;
  /** which end of the front the other street is at: 1 the far one, -1 the near one */
  const [near, away] = flat ? [open[2], open[3]] : [open[0], open[1]];
  const corner = Math.abs(near - away) < 0.3 ? (r(1) < 0.5 ? 1 : -1) : away > near ? 1 : -1;
  const [ox, oz] = [cx * STEP - HALF, cy * STEP - HALF];
  /** A house over u0..u1 along the front and v0..v1 back from it; `deep`: its ridge runs back. */
  const put = (
    u0: number,
    u1: number,
    v0: number,
    v1: number,
    deep: boolean,
    floors: number,
    style: number,
    ends = 0,
  ) => {
    const u = (u0 + u1) / 2;
    const v = (v0 + v1) / 2;
    const [x, z] =
      front === 0 ? [u, v] : front === 1 ? [u, D - v] : front === 2 ? [v, u] : [D - v, u];
    const alongX = flat !== deep;
    // Its ends are told by the way its long side runs, which may be against v.
    const swap = deep && (front === 1 || front === 3);
    out.push(
      add(
        ox + x,
        oz + z,
        deep ? v1 - v0 : u1 - u0,
        deep ? u1 - u0 : v1 - v0,
        alongX ? 1 : 0,
        alongX ? 0 : 1,
        Math.max(1, floors),
        style,
        swap ? ((ends & 1) << 1) | (ends >> 1) : ends,
      ),
    );
  };
  /** A row wall to wall, each about `size` long and some a floor lower or higher. */
  const row = (
    u0: number,
    u1: number,
    v0: number,
    v1: number,
    deep: boolean,
    floors: number,
    style: number,
    size: number,
    k: number,
    vary = 1,
  ) => {
    const [a, b] = deep ? [v0, v1] : [u0, u1];
    const n = Math.max(1, Math.round((b - a) / size));
    const cuts = [a];
    for (let i = 1; i < n; i++) cuts.push(a + ((b - a) * (i + (r(k + i) - 0.5) * 0.42)) / n);
    cuts.push(b);
    for (let i = 0; i < n; i++) {
      const f = floors + (vary && r(k + 20 + i) < 0.26 ? (r(k + 40 + i) < 0.7 ? -1 : 1) : 0);
      // Not all of them stand as deep as the next.
      const back = vary ? r(k + 60 + i) * 1.6 : 0;
      const ends = (i ? 1 : 0) | (i < n - 1 ? 2 : 0);
      if (deep) put(u0, u1, cuts[i], cuts[i + 1], true, Math.max(1, f), style, ends);
      else put(cuts[i], cuts[i + 1], v0, v1 - back, false, Math.max(1, f), style, ends);
    }
  };
  const e = 0.7;
  const f = map.sFloors[s];
  const what = map.sClass[s];
  const inTown = map.sTown[s] >= 0;
  /** the strip of the plot beside the row in front, at the corner or away from it */
  const side = (wide: number, at: number): [number, number] =>
    at > 0 ? [W - e - wide, W - e] : [e, e + wide];

  if (what === BUILD_HALL) {
    if (inTown && f >= 2 && W > 40 && D > 40 && r(2) < 0.5) {
      // A church in its own yard.
      put(W / 2 - 9, W / 2 + 9, 6, D - 6, true, 2, CHURCH);
      put(...side(9, -corner), D - 14, D - 4, false, 2, HOUSE);
    } else if (inTown && r(3) < 0.55) {
      row(e, W - e, e, Math.min(D - e, 17), false, Math.max(2, f), CIVIC, 60, 100, 0);
      if (D > 30) put(...side(15, corner), 17, D - e, true, Math.max(2, f), CIVIC, 1);
      if (D > 42) put(...side(15, -corner), 17, D - e, true, Math.max(2, f), CIVIC, 1);
    } else {
      const bays = Math.max(1, Math.round(D / 24));
      for (let i = 0; i < bays; i++)
        put(
          e + (i ? r(4) * 4 : 0),
          W - e - (i ? r(5) * 6 : 0),
          e + (i * (D - 2 * e)) / bays,
          e + ((i + 1) * (D - 2 * e)) / bays - (i < bays - 1 ? 0.4 : 0),
          false,
          1 + (f > 2 ? 1 : 0),
          HALL,
        );
    }
    return out;
  }
  if (what === BUILD_BLOCK) {
    if (f <= 5 && inTown && r(6) < 0.5) {
      // A block of the old town, a court in the middle of it.
      const d = 12.5;
      row(e, W - e, e, e + d, false, f, TOWNHOUSE, 13, 200);
      if (D > 26) {
        row(...side(d - 1, corner), e + d, D - e, true, f, TOWNHOUSE, 12, 300);
        if (W > 40) row(...side(d - 2, -corner), e + d, D - e, true, f - 1, TOWNHOUSE, 11, 400);
      }
      return out;
    }
    const d = 13;
    put(e, W - e, e, e + d, false, f, FLATS);
    if (D > 40) {
      put(...side(d, corner), e + d + 5, D - e, true, f, FLATS);
      if (W > 40) put(e + 1, W - d - 7, D - e - d, D - e, false, Math.max(2, f - 1), FLATS);
    } else if (D > 30) put(...side(d, corner), e + d, D - e, true, f, FLATS, 1);
    return out;
  }
  if (f <= 2 || !inTown) {
    // Houses that stand in gardens of their own.
    const n = Math.max(1, Math.round(W / 17));
    const each = W / n;
    if (n > 1 && r(7) < 0.35) {
      row(2, W - 2, 3, 13.5, false, f, inTown ? TOWNHOUSE : HOUSE, 10, 500);
    } else
      for (let i = 0; i < n; i++) {
        const w = Math.min(each - 3, 12 + r(8 + i) * 3.4);
        const u = i * each + (each - w) / 2 + (r(12 + i) - 0.5) * 2;
        const v = 3 + r(16 + i) * 2.5;
        put(u, u + w, v, v + 9.4 + r(24 + i) * 2, false, f, HOUSE);
      }
    if (D > 20) {
      const [a, b] = side(4 + r(30) * 3, r(31) < 0.5 ? 1 : -1);
      put(a, b, D - 6.5 - r(32), D - 1.5, false, 1, SHED);
    }
    if (D > 30) row(3, W - 3, D - 11, D - 1, false, Math.max(1, f - 1), HOUSE, 13, 600);
    return out;
  }
  // The town: a row on the street, wings round a court behind it.
  const d = 11 + r(9) * 2;
  row(e, W - e, e, e + d, false, f, TOWNHOUSE, 9.6, 700);
  if (D > 26) {
    row(...side(10.5, corner), e + d, D - e, true, f, TOWNHOUSE, 9.4, 800);
    if (W > 40) {
      const back = D - e - 9;
      row(...side(9, -corner), e + d, back, true, Math.max(1, f - 1), TOWNHOUSE, 9, 900);
      const [a, b] = corner > 0 ? [e, W - e - 10.5] : [e + 10.5, W - e];
      row(a, b, back, D - e, false, Math.max(1, f - 1), TOWNHOUSE, 10, 1000);
    }
  } else put(...side(8, -corner), e + d, D - 1.5, true, Math.max(1, f - 1), TOWNHOUSE, 1);
  return out;
}
