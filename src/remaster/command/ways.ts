// What a man or a vehicle can cross, on the 2 m grid round the fight, and the way there: one
// field of steps for each destination, shared by everyone bound for it.
import { GN, GRID, NEAR, WATER, type Town } from './town';

export const cell = (x: number, z: number): number => {
  const i = Math.min(GN - 1, Math.max(0, Math.floor((x + NEAR) / GRID)));
  const j = Math.min(GN - 1, Math.max(0, Math.floor((z + NEAR) / GRID)));
  return j * GN + i;
};
export const cellX = (k: number) => ((k % GN) + 0.5) * GRID - NEAR;
export const cellZ = (k: number) => (Math.floor(k / GN) + 0.5) * GRID - NEAR;

export interface Ways {
  /** 0 none, 1 a street, 2 a track or lane */
  road: Uint8Array;
  /** seconds-ish to cross a cell on foot and on tracks; 0 = cannot */
  foot: Uint8Array;
  tracks: Uint8Array;
}

export function ways(town: Town): Ways {
  const n = GN * GN;
  const road = new Uint8Array(n);
  const near = (p: number[], w: number, v: number) => {
    for (let i = 0; i + 3 < p.length; i += 2) {
      const [ax, az, bx, bz] = [p[i], p[i + 1], p[i + 2], p[i + 3]];
      const len = Math.hypot(bx - ax, bz - az);
      for (let d = 0; d <= len; d += 1) {
        const x = ax + ((bx - ax) * d) / (len || 1);
        const z = az + ((bz - az) * d) / (len || 1);
        if (Math.abs(x) > NEAR || Math.abs(z) > NEAR) continue;
        const r = Math.ceil(w / GRID);
        const i0 = Math.floor((x + NEAR) / GRID);
        const j0 = Math.floor((z + NEAR) / GRID);
        for (let j = j0 - r; j <= j0 + r; j++)
          for (let q = i0 - r; q <= i0 + r; q++) {
            if (q < 0 || j < 0 || q >= GN || j >= GN) continue;
            const dx = (q + 0.5) * GRID - NEAR - x;
            const dz = (j + 0.5) * GRID - NEAR - z;
            if (dx * dx + dz * dz < w * w) road[j * GN + q] = v;
          }
      }
    }
  };
  const roads = [...town.file.roads].sort((a, b) => b[0] - a[0]);
  for (const r of roads) near(town.line(r, 2), r[1] / 10 + 0.4, r[0] < 4 ? 1 : 2);
  for (const b of town.bridges)
    near([b.x - b.c * b.hl, b.z - b.s * b.hl, b.x + b.c * b.hl, b.z + b.s * b.hl], b.hw - 1.6, 1);

  const foot = new Uint8Array(n);
  const tracks = new Uint8Array(n);
  for (let k = 0; k < n; k++) {
    const x = cellX(k);
    const z = cellZ(k);
    const deck = town.onBridge(x, z, -0.6);
    const wet = !deck && town.ground(x, z) < WATER + 0.5;
    if (wet || town.house[k] >= 0) continue;
    foot[k] = road[k] === 1 ? 10 : road[k] ? 10 : 12;
    // Between the parapets, but free at the ends.
    const side = deck ? Math.abs(-(x - deck.x) * deck.s + (z - deck.z) * deck.c) : 0;
    if (!deck || side < deck.hw - 2.4) tracks[k] = road[k] === 1 ? 6 : road[k] ? 9 : 22;
  }
  // Tracks keep a little off the walls.
  const wide = tracks.slice();
  for (let j = 1; j < GN - 1; j++)
    for (let i = 1; i < GN - 1; i++) {
      const k = j * GN + i;
      if (!tracks[k]) continue;
      const shut = !tracks[k - 1] || !tracks[k + 1] || !tracks[k - GN] || !tracks[k + GN];
      if (shut) wide[k] = road[k] === 1 ? 40 : 90;
    }
  return { road, foot, tracks: wide };
}

const D8 = [
  [1, 0, 10],
  [-1, 0, 10],
  [0, 1, 10],
  [0, -1, 10],
  [1, 1, 14],
  [1, -1, 14],
  [-1, 1, 14],
  [-1, -1, 14],
];

/** The cost of getting to (x, z) from every cell that can reach it. */
export function field(cost: Uint8Array, x: number, z: number, blocked?: Set<number>): Float32Array {
  const d = new Float32Array(GN * GN).fill(Infinity);
  // Costs are small whole numbers, so a ring of buckets sorts them.
  const RING = 4096;
  const ring: number[][] = Array.from({ length: RING }, () => []);
  let start = cell(x, z);
  if (!cost[start]) {
    let best = 1e9;
    for (let j = -12; j <= 12; j++)
      for (let i = -12; i <= 12; i++) {
        const k = cell(x + i * GRID, z + j * GRID);
        if (cost[k] && i * i + j * j < best) {
          best = i * i + j * j;
          start = k;
        }
      }
  }
  d[start] = 0;
  ring[0].push(start);
  let left = 1;
  for (let c = 0; left > 0; c++) {
    const b = ring[c % RING];
    for (let q = 0; q < b.length; q++) {
      const k = b[q];
      left--;
      if (d[k] !== c) continue;
      const i = k % GN;
      const j = (k / GN) | 0;
      for (const [di, dj, w] of D8) {
        const ni = i + di;
        const nj = j + dj;
        if (ni < 0 || nj < 0 || ni >= GN || nj >= GN) continue;
        const m = nj * GN + ni;
        if (!cost[m] || blocked?.has(m)) continue;
        if (di && dj && (!cost[k + di] || !cost[k + dj * GN])) continue;
        const e = (c + ((cost[m] * w) / 10 + 0.5)) | 0;
        if (e < d[m]) {
          d[m] = e;
          ring[e % RING].push(m);
          left++;
        }
      }
    }
    b.length = 0;
  }
  return d;
}

/** The way downhill in a field from a point; false when there or cut off. */
export function step(
  d: Float32Array,
  x: number,
  z: number,
  out: { x: number; z: number },
): boolean {
  const k = cell(x, z);
  const i = k % GN;
  const j = (k / GN) | 0;
  let best = d[k];
  let bk = -1;
  // Look three cells ahead for a straighter line, then one.
  for (const r of [3, 1]) {
    for (const [di, dj] of D8) {
      const ni = i + di * r;
      const nj = j + dj * r;
      if (ni < 0 || nj < 0 || ni >= GN || nj >= GN) continue;
      const m = nj * GN + ni;
      if (!(d[m] < best)) continue;
      let clear = true;
      for (let s = 1; s < r && clear; s++) clear = d[(j + dj * s) * GN + i + di * s] < Infinity;
      if (!clear) continue;
      best = d[m];
      bk = m;
    }
    if (bk >= 0) break;
  }
  if (bk < 0) return false;
  const dx = cellX(bk) - x;
  const dz = cellZ(bk) - z;
  const l = Math.hypot(dx, dz) || 1;
  out.x = dx / l;
  out.z = dz / l;
  return true;
}
