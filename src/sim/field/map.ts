// The battle-feel prototype's ground: a 1.2 km square of fields, hedges, a wood, a rise, a
// farm and three houses (docs/ROADMAP.md, "B1 The battle, reinvented").
//
// Everything is integer millimetres with the origin at the centre, x east and y north. The
// ground is a height per 10 m post; what stands on it is a type per 5 m cell. Sight, cover and
// routes are all read from these two grids, by the simulation and by the client (which draws
// the exposure of a planned route with the same sight lines the fight uses).
import { isqrt } from '../fixed';

export const HALF = 600_000; // half the map's side
export const CELL = 5_000; // a terrain cell
export const N = (2 * HALF) / CELL; // 240 cells a side
export const POST = 10_000; // height posts
export const NP = (2 * HALF) / POST + 1; // 121 posts a side

export const T_GRASS = 0;
export const T_CROP = 1;
export const T_ROAD = 2;
export const T_HEDGE = 3;
export const T_WOOD = 4;
export const T_BUILDING = 5;
export const T_WALL = 6;
export const T_ORCHARD = 7;

/** what a type stands above the ground, mm (wood and orchard thin a sight line instead) */
const STANDS = [0, 0, 0, 2_600, 16_000, 7_000, 1_900, 5_000];
/** cost of crossing a cell, per metre, relative to 10 for open grass */
export const MOVE_COST = [10, 12, 8, 45, 17, 26, 70, 12];
/** cover a man in or right behind the type has from a round, per mille */
export const COVER = [0, 60, 0, 450, 450, 800, 650, 250];

export interface Building {
  id: number;
  name: string;
  /** centre and half extents, mm; rotation is always axis aligned */
  x: number;
  y: number;
  hx: number;
  hy: number;
  /** wall height (eaves), mm */
  h: number;
  /** part of the farm, the objective */
  farm: boolean;
}

export interface Hedge {
  pts: number[]; // x, y pairs, mm
}

export interface FieldMap {
  height: Int32Array; // NP * NP posts, mm
  type: Uint8Array; // N * N cells
  /** building index per cell, -1 none */
  bld: Int8Array;
  buildings: Building[];
  hedges: Hedge[];
  /** polygon outlines (x, y pairs) of the woods and the orchard, for drawing */
  woods: number[][];
  orchards: number[][];
  /** fields of crops, as rectangles x0 y0 x1 y1 */
  crops: number[][];
  roads: number[][];
  walls: number[][];
  /** the objective, a rectangle around the farm */
  objective: { x0: number; y0: number; x1: number; y1: number };
  /** where the attacker may deploy before Go */
  deploy: { x0: number; y0: number; x1: number; y1: number };
}

// ---- building the map ---------------------------------------------------------------------

/** A smooth integer bump: h at the centre, 0 from r outward. */
function bump(dx: number, dy: number, r: number, h: number): number {
  const d2 = dx * dx + dy * dy;
  const r2 = r * r;
  if (d2 >= r2) return 0;
  const t = Math.floor(((r2 - d2) * 1024) / r2); // 0..1024
  return Math.floor((h * t * t) / (1024 * 1024));
}

/** Distance from p to segment a-b (mm, integer). */
export function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  let t = l2 === 0 ? 0 : Math.floor((((px - ax) * dx + (py - ay) * dy) * 1024) / l2);
  t = t < 0 ? 0 : t > 1024 ? 1024 : t;
  const qx = ax + Math.floor((dx * t) / 1024);
  const qy = ay + Math.floor((dy * t) / 1024);
  return isqrt((px - qx) * (px - qx) + (py - qy) * (py - qy));
}

function inPoly(x: number, y: number, p: number[]): boolean {
  let inside = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const xi = p[i];
    const yi = p[i + 1];
    const xj = p[j];
    const yj = p[j + 1];
    if (yi > y !== yj > y) {
      // x < xi + (y - yi) * (xj - xi) / (yj - yi), in integers
      const num = (y - yi) * (xj - xi);
      const den = yj - yi;
      const cross = den > 0 ? (x - xi) * den < num : (x - xi) * den > num;
      if (cross) inside = !inside;
    }
  }
  return inside;
}

const m = (v: number) => v * 1000;

export function createFieldMap(): FieldMap {
  const height = new Int32Array(NP * NP);
  for (let j = 0; j < NP; j++)
    for (let i = 0; i < NP; i++) {
      const x = i * POST - HALF;
      const y = j * POST - HALF;
      let h = 0;
      // a gentle fall from north to south, so the farm looks down the fields
      h += Math.floor(((y + HALF) * 6) / 1200);
      // the rise south-west of centre: the fire base, looking at the farm from 450 m
      h += bump(x - m(-210), y - m(-170), m(190), m(13));
      // the ridge behind the farm
      h += bump(x - m(60), y - m(520), m(330), m(9));
      // a low knoll in the west, by the hamlet
      h += bump(x - m(-420), y - m(220), m(160), m(6));
      // the brook's hollow east of centre: dead ground from the start line to the wood
      const d = Math.min(
        segDist(x, y, m(200), m(-600), m(240), m(-250)),
        segDist(x, y, m(240), m(-250), m(300), m(40)),
      );
      if (d < m(70)) h -= Math.floor((m(6) * (m(70) - d)) / m(70));
      height[j * NP + i] = h;
    }

  const type = new Uint8Array(N * N);
  const bld = new Int8Array(N * N).fill(-1);
  const map: FieldMap = {
    height,
    type,
    bld,
    buildings: [],
    hedges: [],
    woods: [],
    orchards: [],
    crops: [],
    roads: [],
    walls: [],
    objective: { x0: m(10), y0: m(190), x1: m(190), y1: m(320) },
    deploy: { x0: m(-560), y0: m(-590), x1: m(420), y1: m(-430) },
  };

  // Fields of crops (concealment for a man lying in them).
  map.crops.push(
    [m(-560), m(-420), m(-260), m(-90)],
    [m(-40), m(-60), m(170), m(150)],
    [m(-560), m(300), m(-280), m(560)],
    [m(220), m(330), m(560), m(560)],
  );
  for (const [x0, y0, x1, y1] of map.crops) fillRect(map, x0, y0, x1, y1, T_CROP);

  // The road: from the south edge to the hamlet, then east to the farm and on north.
  map.roads.push(
    [m(-330), m(-600), m(-310), m(-200), m(-280), m(120), m(-260), m(180)],
    [m(-260), m(180), m(-60), m(230), m(30), m(250), m(100), m(255)],
    [m(100), m(255), m(120), m(380), m(130), m(600)],
  );
  for (const r of map.roads) strokeLine(map, r, m(4), T_ROAD);

  // Woods. The big one in the east hides a covered approach to the farm's flank; a strip
  // along the south edge hides the start; a copse north-west.
  map.woods.push(
    [
      m(230),
      m(-330),
      m(420),
      m(-360),
      m(560),
      m(-250),
      m(570),
      m(120),
      m(470),
      m(200),
      m(330),
      m(170),
      m(290),
      m(60),
      m(260),
      m(-120),
    ],
    [m(-600), m(-600), m(600), m(-600), m(600), m(-548), m(-600), m(-540)],
    [m(-140), m(420), m(-40), m(400), m(-10), m(480), m(-120), m(520)],
  );
  for (const p of map.woods) fillPoly(map, p, T_WOOD);
  // The farm's orchard, west of the yard.
  map.orchards.push([m(-60), m(200), m(10), m(200), m(10), m(300), m(-60), m(300)]);
  for (const p of map.orchards) fillPoly(map, p, T_ORCHARD);

  // Hedges: field boundaries. The long east-west one 300 m short of the farm is the natural
  // start line; the north-south one by the road screens a move toward the hamlet.
  map.hedges.push(
    { pts: [m(-560), m(-80), m(-260), m(-90), m(-40), m(-70), m(170), m(-60)] },
    { pts: [m(-260), m(-420), m(-260), m(-90)] },
    { pts: [m(-40), m(-70), m(-40), m(150)] },
    { pts: [m(-40), m(150), m(170), m(150)] },
    { pts: [m(-230), m(-80), m(-220), m(120)] },
    { pts: [m(-560), m(300), m(-280), m(300), m(-200), m(310)] },
    { pts: [m(170), m(-60), m(170), m(150), m(200), m(330), m(560), m(330)] },
    { pts: [m(-560), m(-420), m(-260), m(-420)] },
    { pts: [m(-60), m(330), m(200), m(340)] },
  );
  for (const h of map.hedges) strokeLine(map, h.pts, m(1), T_HEDGE);

  // The farm (the objective): farmhouse, barn and a shed around a walled yard.
  addBuilding(map, 'farmhouse', m(60), m(270), m(9), m(6), m(6), true);
  addBuilding(map, 'barn', m(130), m(285), m(14), m(8), m(8), true);
  addBuilding(map, 'shed', m(140), m(225), m(7), m(4), m(4), true);
  // The yard wall, open toward the road.
  map.walls.push(
    [m(40), m(215), m(120), m(215)],
    [m(160), m(215), m(170), m(215), m(170), m(305)],
    [m(40), m(215), m(40), m(250)],
  );
  for (const w of map.walls) strokeLine(map, w, m(1), T_WALL);

  // The hamlet: three houses along the road west of the farm.
  addBuilding(map, 'house 1', m(-270), m(150), m(6), m(5), m(6), false);
  addBuilding(map, 'house 2', m(-235), m(205), m(7), m(5), m(6), false);
  addBuilding(map, 'house 3', m(-190), m(195), m(5), m(6), m(5), false);
  return map;
}

function cellOf(v: number): number {
  return Math.floor((v + HALF) / CELL);
}

function fillRect(map: FieldMap, x0: number, y0: number, x1: number, y1: number, t: number) {
  for (let j = Math.max(0, cellOf(y0)); j < Math.min(N, cellOf(y1)); j++)
    for (let i = Math.max(0, cellOf(x0)); i < Math.min(N, cellOf(x1)); i++) map.type[j * N + i] = t;
}

function fillPoly(map: FieldMap, p: number[], t: number) {
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const x = i * CELL - HALF + CELL / 2;
      const y = j * CELL - HALF + CELL / 2;
      if (inPoly(x, y, p)) map.type[j * N + i] = t;
    }
}

/** Mark every cell whose centre is within half a cell plus w of the polyline. */
function strokeLine(map: FieldMap, pts: number[], w: number, t: number) {
  for (let k = 0; k + 3 < pts.length; k += 2) {
    const [ax, ay, bx, by] = [pts[k], pts[k + 1], pts[k + 2], pts[k + 3]];
    const i0 = Math.max(0, cellOf(Math.min(ax, bx)) - 1);
    const i1 = Math.min(N - 1, cellOf(Math.max(ax, bx)) + 1);
    const j0 = Math.max(0, cellOf(Math.min(ay, by)) - 1);
    const j1 = Math.min(N - 1, cellOf(Math.max(ay, by)) + 1);
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const x = i * CELL - HALF + CELL / 2;
        const y = j * CELL - HALF + CELL / 2;
        if (segDist(x, y, ax, ay, bx, by) <= CELL / 2 + w - 1_000) map.type[j * N + i] = t;
      }
  }
}

function addBuilding(
  map: FieldMap,
  name: string,
  x: number,
  y: number,
  hx: number,
  hy: number,
  h: number,
  farm: boolean,
) {
  const id = map.buildings.length;
  map.buildings.push({ id, name, x, y, hx, hy, h, farm });
  for (let j = cellOf(y - hy); j <= cellOf(y + hy - 1); j++)
    for (let i = cellOf(x - hx); i <= cellOf(x + hx - 1); i++) {
      map.type[j * N + i] = T_BUILDING;
      map.bld[j * N + i] = id;
    }
}

// ---- reading the map ----------------------------------------------------------------------

export function cellAt(x: number, y: number): number {
  let i = cellOf(x);
  let j = cellOf(y);
  i = i < 0 ? 0 : i >= N ? N - 1 : i;
  j = j < 0 ? 0 : j >= N ? N - 1 : j;
  return j * N + i;
}

export function typeAt(map: FieldMap, x: number, y: number): number {
  return map.type[cellAt(x, y)];
}

/** Ground height, mm, by bilinear interpolation between the posts. */
export function groundAt(map: FieldMap, x: number, y: number): number {
  let fx = x + HALF;
  let fy = y + HALF;
  fx = fx < 0 ? 0 : fx > 2 * HALF - 1 ? 2 * HALF - 1 : fx;
  fy = fy < 0 ? 0 : fy > 2 * HALF - 1 ? 2 * HALF - 1 : fy;
  const i = Math.floor(fx / POST);
  const j = Math.floor(fy / POST);
  const tx = fx - i * POST; // 0..POST
  const ty = fy - j * POST;
  const h00 = map.height[j * NP + i];
  const h10 = map.height[j * NP + i + 1];
  const h01 = map.height[(j + 1) * NP + i];
  const h11 = map.height[(j + 1) * NP + i + 1];
  const a = h00 * (POST - tx) + h10 * tx;
  const b = h01 * (POST - tx) + h11 * tx;
  return Math.floor((a * (POST - ty) + b * ty) / (POST * POST));
}

export interface Cloud {
  x: number;
  y: number;
  r: number;
}

/** Sample step along a sight line. */
const STEP = 2_500;
/** a hedge or wall this close to either end of a line is the one the man looks over or
 * through (he lines it, or the target does) */
const NEAR_END = 8_000;

/**
 * How well a sight line gets through from an eye at (ax, ay, height above ground ah) to a
 * point (bx, by, bh above ground), per mille: 1000 clear, 0 blocked. Ground, hedges, walls
 * and buildings block; woods, orchards and smoke thin the line until it is gone. A man in a
 * building sees out of it and is seen in it; a man lining a hedge sees over it.
 */
export function sight(
  map: FieldMap,
  ax: number,
  ay: number,
  ah: number,
  bx: number,
  by: number,
  bh: number,
  clouds: readonly Cloud[] = [],
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len = isqrt(dx * dx + dy * dy);
  const za = groundAt(map, ax, ay) + ah;
  const zb = groundAt(map, bx, by) + bh;
  const ba = map.bld[cellAt(ax, ay)];
  const bb = map.bld[cellAt(bx, by)];
  const ta = map.type[cellAt(ax, ay)];
  const tb = map.type[cellAt(bx, by)];
  let vis = 1000;
  const n = Math.floor(len / STEP);
  for (let s = 1; s < n; s++) {
    const t = s * STEP;
    const x = ax + Math.floor((dx * t) / len);
    const y = ay + Math.floor((dy * t) / len);
    const z = za + Math.floor(((zb - za) * t) / len);
    const g = groundAt(map, x, y);
    if (z < g + 200) return 0;
    const c = cellAt(x, y);
    const ty = map.type[c];
    if (ty === T_GRASS || ty === T_ROAD || ty === T_CROP) continue;
    if (z >= g + STANDS[ty]) continue;
    const fromA = t;
    const fromB = len - t;
    if (ty === T_HEDGE || ty === T_WALL) {
      if (fromA > NEAR_END && fromB > NEAR_END) return 0;
    } else if (ty === T_BUILDING) {
      const b = map.bld[c];
      if (b !== ba && b !== bb) return 0;
    } else if (ty === T_WOOD) {
      // a man at the wood's edge sees out of it: the first 10 m of his own wood count less
      const own = (ta === T_WOOD && fromA < 10_000) || (tb === T_WOOD && fromB < 10_000);
      vis -= own ? 20 : 95;
    } else if (ty === T_ORCHARD) {
      vis -= 30;
    }
    if (vis <= 0) return 0;
  }
  for (const cl of clouds) {
    const chord = chordLength(ax, ay, bx, by, cl);
    if (chord > 0) vis -= Math.floor((chord * 45) / 1000);
    if (vis <= 0) return 0;
  }
  return vis;
}

/** Length (mm) of the part of segment a-b inside a cloud. */
function chordLength(ax: number, ay: number, bx: number, by: number, cl: Cloud): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len = isqrt(dx * dx + dy * dy);
  if (len === 0) return 0;
  // closest point parameter along the segment, mm from a
  const along = Math.floor(((cl.x - ax) * dx + (cl.y - ay) * dy) / len);
  const px = ax + Math.floor((dx * along) / len);
  const py = ay + Math.floor((dy * along) / len);
  const d2 = (cl.x - px) * (cl.x - px) + (cl.y - py) * (cl.y - py);
  const r2 = cl.r * cl.r;
  if (d2 >= r2) return 0;
  const half = isqrt(r2 - d2);
  const lo = Math.max(0, along - half);
  const hi = Math.min(len, along + half);
  return hi > lo ? hi - lo : 0;
}

/**
 * Cover a man at (x, y) has against a round from (sx, sy), per mille. What lies within 10 m
 * of him on the shooter's side counts, and so does the cell he is in: a hedge in front covers
 * him, the same hedge seen from his flank does not.
 */
export function coverFrom(map: FieldMap, x: number, y: number, sx: number, sy: number): number {
  const own = map.type[cellAt(x, y)];
  let best = COVER[own] === COVER[T_HEDGE] && own === T_HEDGE ? 350 : COVER[own];
  const dx = sx - x;
  const dy = sy - y;
  const len = isqrt(dx * dx + dy * dy);
  if (len === 0) return best;
  const myBld = map.bld[cellAt(x, y)];
  for (let t = 2_500; t <= 10_000 && t < len; t += 2_500) {
    const px = x + Math.floor((dx * t) / len);
    const py = y + Math.floor((dy * t) / len);
    const c = cellAt(px, py);
    const ty = map.type[c];
    if (ty === T_BUILDING && map.bld[c] === myBld) continue;
    const v = ty === T_WOOD || ty === T_ORCHARD ? COVER[ty] - 100 : COVER[ty];
    if (v > best) best = v;
  }
  return best;
}

// ---- routes -------------------------------------------------------------------------------

/**
 * A* over the cells from a to b, then pulled straight. Returns x, y pairs (mm), ending at b.
 * Vehicles keep out of woods and buildings. Deterministic: ties break on the cell index.
 */
export function findPath(
  map: FieldMap,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  vehicle = false,
): number[] {
  const start = cellAt(ax, ay);
  const goal = cellAt(bx, by);
  if (start === goal) return [bx, by];
  const cost = (c: number) => {
    const t = map.type[c];
    if (vehicle && (t === T_WOOD || t === T_BUILDING || t === T_WALL)) return 0;
    return vehicle && t === T_HEDGE ? 30 : MOVE_COST[t];
  };
  const g = new Int32Array(N * N).fill(0x3fffffff);
  const from = new Int32Array(N * N).fill(-1);
  const closed = new Uint8Array(N * N);
  // binary heap of (f, cell)
  const hf: number[] = [];
  const hc: number[] = [];
  const push = (f: number, c: number) => {
    hf.push(f);
    hc.push(c);
    let i = hf.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (hf[p] < hf[i] || (hf[p] === hf[i] && hc[p] <= hc[i])) break;
      [hf[p], hf[i]] = [hf[i], hf[p]];
      [hc[p], hc[i]] = [hc[i], hc[p]];
      i = p;
    }
  };
  const pop = (): number => {
    const top = hc[0];
    const lf = hf.pop()!;
    const lc = hc.pop()!;
    if (hf.length > 0) {
      hf[0] = lf;
      hc[0] = lc;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let s = i;
        if (l < hf.length && (hf[l] < hf[s] || (hf[l] === hf[s] && hc[l] < hc[s]))) s = l;
        if (r < hf.length && (hf[r] < hf[s] || (hf[r] === hf[s] && hc[r] < hc[s]))) s = r;
        if (s === i) break;
        [hf[s], hf[i]] = [hf[i], hf[s]];
        [hc[s], hc[i]] = [hc[i], hc[s]];
        i = s;
      }
    }
    return top;
  };
  const gi = goal % N;
  const gj = Math.floor(goal / N);
  const h = (c: number) => {
    const di = Math.abs((c % N) - gi);
    const dj = Math.abs(Math.floor(c / N) - gj);
    // octile distance at the cheapest cost (road, 8 per metre, 5 m cells)
    return (Math.max(di, dj) * 10 + Math.min(di, dj) * 4) * 4;
  };
  g[start] = 0;
  push(h(start), start);
  let reached = -1;
  let best = start;
  let bestH = h(start);
  let budget = 40_000;
  while (hf.length > 0 && budget-- > 0) {
    const c = pop();
    if (closed[c]) continue;
    closed[c] = 1;
    if (c === goal) {
      reached = c;
      break;
    }
    const hc0 = h(c);
    if (hc0 < bestH) {
      bestH = hc0;
      best = c;
    }
    const ci = c % N;
    const cj = Math.floor(c / N);
    for (let dj = -1; dj <= 1; dj++)
      for (let di = -1; di <= 1; di++) {
        if (di === 0 && dj === 0) continue;
        const ni = ci + di;
        const nj = cj + dj;
        if (ni < 0 || nj < 0 || ni >= N || nj >= N) continue;
        const nc = nj * N + ni;
        if (closed[nc]) continue;
        const k = cost(nc);
        if (k === 0) continue;
        const step = di !== 0 && dj !== 0 ? Math.floor((k * 5 * 14) / 10) : k * 5;
        const ng = g[c] + step;
        if (ng < g[nc]) {
          g[nc] = ng;
          from[nc] = c;
          push(ng + h(nc), nc);
        }
      }
  }
  const end = reached >= 0 ? reached : best;
  const cells: number[] = [];
  for (let c = end; c !== -1; c = from[c]) cells.push(c);
  cells.reverse();
  // pull straight: from each kept point, go as far along the path as a straight line can
  // while it crosses nothing dearer than the path itself does
  const pts: number[] = [];
  const centre = (c: number): [number, number] => [
    (c % N) * CELL - HALF + CELL / 2,
    Math.floor(c / N) * CELL - HALF + CELL / 2,
  ];
  let i = 0;
  let cx = ax;
  let cy = ay;
  while (i < cells.length - 1) {
    let j = i + 1;
    let worst = cost(cells[i]);
    for (let k = i + 1; k < cells.length; k++) {
      worst = Math.max(worst, cost(cells[k]));
      const [tx, ty] = centre(cells[k]);
      if (k - i > 40 || !straight(cx, cy, tx, ty, worst, cost)) break;
      j = k;
    }
    const [nx, ny] = centre(cells[j]);
    pts.push(nx, ny);
    cx = nx;
    cy = ny;
    i = j;
  }
  if (reached >= 0) {
    if (pts.length >= 2) pts.splice(pts.length - 2, 2);
    pts.push(bx, by);
  }
  return pts.length ? pts : [bx, by];
}

function straight(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  worst: number,
  cost: (c: number) => number,
): boolean {
  const dx = bx - ax;
  const dy = by - ay;
  const len = isqrt(dx * dx + dy * dy);
  for (let t = 0; t < len; t += 2_000) {
    const c = cellAt(ax + Math.floor((dx * t) / len), ay + Math.floor((dy * t) / len));
    const k = cost(c);
    if (k === 0 || k > worst) return false;
  }
  return true;
}

export function dist(ax: number, ay: number, bx: number, by: number): number {
  return isqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay));
}
