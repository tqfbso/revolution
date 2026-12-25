// The place, at true scale from a survey: Brodna on the Velna, a real town (tools/command/town.ts),
// unless told otherwise. Everything here is in metres, x east, z south, y up. In Brodna the origin
// is the north end of the river under the main bridge.

export interface TownFile {
  heights: string;
  cells: string;
  buildings: number[];
  bridges: number[];
  land: number[][];
  roads: number[][];
  rails: number[][];
  river: number[][];
  ponds: number[][];
  pitches: number[][];
  squares: number[][];
  trees: number[];
  sheds: number[];
  farSide: number;
  farHeights: string;
  /** what certain buildings are, by their number in `buildings`, and how high in metres: see looks.ts */
  landmarks?: [building: number, make: string, height?: number][];
  /** the survey's point that is the origin here, in its units of 2 m */
  origin?: [number, number];
  /** which lengths of `bridges` make up each bridge: from, to */
  spans?: [number, number][];
  /** where the streets are furnished: a point in metres, and how far round it */
  heart?: [x: number, z: number, r: number];
}

export const HOUSE = 1;
export const TOWNHOUSE = 2;
export const FLATS = 3;
export const HALL = 4;
export const BARN = 5;
export const CHURCH = 6;
export const CIVIC = 7;
export const GARAGES = 8;
export const SHED = 9;

export interface House {
  id: number;
  x: number;
  z: number;
  /** half the length and half the width, and the way the long side runs */
  hl: number;
  hw: number;
  c: number;
  s: number;
  floors: number;
  floorH: number;
  style: number;
  /** bit 0, 1: the end at - and + is joined to the next piece */
  ends: number;
  base: number;
  /** eaves above the base */
  h: number;
  /** ridge above the eaves */
  roof: number;
  seed: number;
}

export interface Bridge {
  x: number;
  z: number;
  hl: number;
  hw: number;
  c: number;
  s: number;
  deck: number;
}

/** Brodna's */
const ORIGIN: [number, number] = [1062, 1112];
const SPANS: [number, number][] = [
  [0, 5],
  [6, 13],
  [14, 19],
  [20, 23],
];
export const WATER = -0.8;
/** the half side of the fine grids round the origin, and their cell */
export const NEAR = 720;
export const GRID = 2;
export const GN = (2 * NEAR) / GRID;

const VERTS = 513;
/** land kinds in the survey */
export const LAND = {
  river: 0,
  pond: 1,
  street: 2,
  track: 3,
  yard: 4,
  field: 5,
  meadow: 6,
  wood: 7,
  works: 8,
  park: 9,
  rail: 10,
  grove: 11,
} as const;

function unpackHeights(text: string, side: number): Float32Array {
  const raw = atob(text);
  const out = new Float32Array(side * side);
  const row = new Int32Array(side);
  let at = 0;
  for (let j = 0; j < side; j++) {
    let h = j > 0 ? row[0] : 0;
    for (let i = 0; i < side; i++) {
      let z = 0;
      let shift = 0;
      let b: number;
      do {
        b = raw.charCodeAt(at++);
        z |= (b & 127) << shift;
        shift += 7;
      } while (b > 127);
      h += (z & 1) === 0 ? z >> 1 : -((z + 1) >> 1);
      row[i] = h;
      out[j * side + i] = (h / 32) * 2;
    }
  }
  return out;
}

function unrle(text: string, n: number): Uint8Array {
  const out = new Uint8Array(n);
  const re = /([a-z])(\d*)/g;
  let k = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const run = m[2] ? Number(m[2]) : 1;
    out.fill(m[1].charCodeAt(0) - 97, k, k + run);
    k += run;
  }
  return out;
}

export type Town = ReturnType<typeof openTown>;

export function openTown(f: TownFile) {
  const [U0, V0] = f.origin ?? ORIGIN;
  const heights = unpackHeights(f.heights, VERTS);
  const far = unpackHeights(f.farHeights, f.farSide);
  const cells = unrle(f.cells, 512 * 512);

  /** the bare ground, bridges left out */
  const ground = (x: number, z: number): number => {
    const u = Math.min(Math.max((x / 2 + U0) / 4, 0), 511.999);
    const v = Math.min(Math.max((z / 2 + V0) / 4, 0), 511.999);
    const i = Math.floor(u);
    const j = Math.floor(v);
    const a = u - i;
    const b = v - j;
    const k = j * VERTS + i;
    return (
      (heights[k] * (1 - a) + heights[k + 1] * a) * (1 - b) +
      (heights[k + VERTS] * (1 - a) + heights[k + VERTS + 1] * a) * b
    );
  };
  const kind = (x: number, z: number): number => {
    const i = Math.floor((x / 2 + U0) / 4);
    const j = Math.floor((z / 2 + V0) / 4);
    return i < 0 || j < 0 || i > 511 || j > 511 ? -1 : cells[j * 512 + i];
  };

  /** a line of survey numbers (1/4 unit) from index `from` on, as x, z pairs */
  const line = (r: readonly number[], from = 0): number[] => {
    const out: number[] = [];
    for (let i = from; i < r.length; i += 2) out.push((r[i] / 4 - U0) * 2, (r[i + 1] / 4 - V0) * 2);
    return out;
  };

  const houses: House[] = [];
  const add = (
    x: number,
    z: number,
    l: number,
    w: number,
    t: number,
    floors: number,
    style: number,
    ends: number,
  ) => {
    const c = Math.cos(t);
    const s = Math.sin(t);
    let lo = 1e9;
    let hi = -1e9;
    for (const [a, b] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      const y = ground(
        x + ((a * l) / 2) * c - ((b * w) / 2) * s,
        z + ((a * l) / 2) * s + ((b * w) / 2) * c,
      );
      lo = Math.min(lo, y);
      hi = Math.max(hi, y);
    }
    const id = houses.length;
    const r = Math.sin(id * 127.1 + 311.7) * 43758.5453;
    const seed = r - Math.floor(r);
    const floorH = [3, 2.9, 3.2, 2.8, 4, 3.4, 5, 3.5, 2.6, 2.2][style];
    const h = floors * floorH + (style === TOWNHOUSE ? 0.6 : style === HALL ? 1 : 0.35);
    const pitch = [0, 0.82, 0.86, 0, 0.16, 0.7, 1.1, 0.5, 0, 0.35][style];
    houses.push({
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
      h,
      roof: Math.min((w / 2) * pitch, 6.5),
      seed,
    });
  };
  const B = f.buildings;
  for (let k = 0; k < B.length; k += 12)
    add(
      (B[k + 4] / 8 - U0) * 2,
      (B[k + 5] / 8 - V0) * 2,
      B[k + 6] / 4,
      B[k + 7] / 4,
      (B[k + 8] / 1024) * Math.PI,
      B[k + 9],
      B[k + 10],
      B[k + 11],
    );
  const S = f.sheds;
  for (let k = 0; k < S.length; k += 5)
    add(
      (S[k] / 4 - U0) * 2,
      (S[k + 1] / 4 - V0) * 2,
      S[k + 2] / 2,
      S[k + 3] / 2,
      (S[k + 4] / 1024) * Math.PI,
      1,
      SHED,
      0,
    );

  // The lengths of each bridge joined into one deck.
  const bridges: Bridge[] = [];
  const R = f.bridges;
  for (const [from, to] of f.spans ?? SPANS) {
    const at = (k: number) => [(R[k * 10 + 5] / 8 - U0) * 2, (R[k * 10 + 6] / 8 - V0) * 2];
    const [x0, z0] = at(from);
    const [x1, z1] = at(to);
    const len = Math.hypot(x1 - x0, z1 - z0);
    const c = (x1 - x0) / len;
    const s = (z1 - z0) / len;
    const h0 = R[from * 10 + 7] / 8;
    const h1 = R[to * 10 + 7] / 8;
    bridges.push({
      x: (x0 + x1) / 2 + ((h1 - h0) / 2) * c,
      z: (z0 + z1) / 2 + ((h1 - h0) / 2) * s,
      hl: len / 2 + (h0 + h1) / 2 + 1,
      hw: R[from * 10 + 8] / 8,
      c,
      s,
      deck: (R[from * 10 + 4] / 32) * 2,
    });
  }
  const onBridge = (x: number, z: number, more = 0): Bridge | null => {
    for (const b of bridges) {
      const dx = x - b.x;
      const dz = z - b.z;
      if (
        Math.abs(dx * b.c + dz * b.s) < b.hl + more &&
        Math.abs(-dx * b.s + dz * b.c) < b.hw + more
      )
        return b;
    }
    return null;
  };
  /** what a man or a vehicle stands on */
  const height = (x: number, z: number): number => {
    const b = onBridge(x, z);
    const g = ground(x, z);
    return b && b.deck > g ? b.deck : g;
  };

  // Which house stands on each 2 m cell round the battle (-1 none), for sight and routes.
  const house = new Int16Array(GN * GN).fill(-1);
  for (const h of houses) {
    const r = Math.hypot(h.hl, h.hw);
    if (Math.abs(h.x) > NEAR + r || Math.abs(h.z) > NEAR + r) continue;
    const i0 = Math.max(0, Math.floor((h.x - r + NEAR) / GRID));
    const i1 = Math.min(GN - 1, Math.ceil((h.x + r + NEAR) / GRID));
    const j0 = Math.max(0, Math.floor((h.z - r + NEAR) / GRID));
    const j1 = Math.min(GN - 1, Math.ceil((h.z + r + NEAR) / GRID));
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const dx = (i + 0.5) * GRID - NEAR - h.x;
        const dz = (j + 0.5) * GRID - NEAR - h.z;
        if (
          Math.abs(dx * h.c + dz * h.s) < h.hl + 0.3 &&
          Math.abs(-dx * h.s + dz * h.c) < h.hw + 0.3
        )
          house[j * GN + i] = h.id;
      }
  }
  const houseAt = (x: number, z: number): number => {
    const i = Math.floor((x + NEAR) / GRID);
    const j = Math.floor((z + NEAR) / GRID);
    return i < 0 || j < 0 || i >= GN || j >= GN ? -1 : house[j * GN + i];
  };

  return {
    file: f,
    /** the middle of the 4 km surveyed */
    mid: { x: (1024 - U0) * 2, z: (1024 - V0) * 2 },
    heights,
    far,
    farSide: f.farSide,
    cells,
    ground,
    height,
    kind,
    line,
    houses,
    bridges,
    onBridge,
    house,
    houseAt,
  };
}
