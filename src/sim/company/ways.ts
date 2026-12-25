// The way to a place, for everyone bound for it: the cost of getting there from each cell, worked
// out a little every tick, so an order never holds up the battle. How much is done in a tick is
// counted in cells, never in time, so every machine has the same way at the same moment.
import { idiv, isqrt } from '../fixed';
import { cellOf, cellX, cellZ, N } from './field';

const D8 = [1, -1, N, -N, N + 1, -N + 1, N - 1, -N - 1];
const DX = [1, -1, 0, 0, 1, 1, -1, -1];
const DZ = [0, 0, 1, -1, 1, -1, 1, -1];
const FAR = 0x3fffffff;
/** more than any one step can cost */
const RING = 256;
/** the cost of a step across a corner; of one that cannot be gone, FAR */
const ASLANT = Int32Array.from({ length: 256 }, (_, s) => (s ? idiv(s * 7 + 2, 5) : FAR));

export interface Way {
  cost: Uint8Array;
  /** cost from each cell; FAR where not reached */
  d: Int32Array;
  goal: number;
  /** cost reached so far; everything below it is final */
  c: number;
  left: number;
  ring: number[][];
  /** the last cell that has to be reached, and how much further to look once it is */
  need: number[];
  done: boolean;
}

/** The nearest cell to a point that can be crossed. */
export function nearest(cost: Uint8Array, x: number, z: number, reach = 30): number {
  const k = cellOf(x, z);
  if (cost[k]) return k;
  const i0 = k % N;
  const j0 = idiv(k, N);
  let best = -1;
  let bd = FAR;
  for (let r = 1; r <= reach; r++) {
    if (best >= 0 && r * r > bd) break;
    for (let j = -r; j <= r; j++)
      for (let i = -r; i <= r; i += j === -r || j === r ? 1 : 2 * r) {
        const a = i0 + i;
        const b = j0 + j;
        if (a < 0 || b < 0 || a >= N || b >= N) continue;
        const m = b * N + a;
        const e = i * i + j * j;
        if (cost[m] && e < bd) {
          bd = e;
          best = m;
        }
      }
  }
  return best < 0 ? k : best;
}

export function startWay(cost: Uint8Array, x: number, z: number, need: number[], into?: Way): Way {
  const goal = nearest(cost, x, z);
  const w: Way = into ?? {
    cost,
    d: new Int32Array(N * N),
    goal,
    c: 0,
    left: 0,
    ring: Array.from({ length: RING }, () => []),
    need,
    done: false,
  };
  w.cost = cost;
  w.d.fill(FAR);
  w.goal = goal;
  w.c = 0;
  w.left = 1;
  for (const b of w.ring) b.length = 0;
  w.ring[0].push(goal);
  w.d[goal] = 0;
  w.need = need.filter((k) => cost[k] > 0);
  w.done = false;
  return w;
}

/** Goes on working a way out for about so many cells; gives how many it used. */
export function workOn(w: Way, cells: number): number {
  const { cost, d, ring } = w;
  let used = 0;
  let left = w.left;
  while (!w.done && used < cells) {
    const c = w.c;
    const b = ring[c & (RING - 1)];
    for (let q = 0; q < b.length; q++) {
      const k = b[q];
      left--;
      if (d[k] !== c) continue;
      used++;
      const i = k % N;
      const j = (k - i) / N;
      if (i > 0 && j > 0 && i < N - 1 && j < N - 1) {
        // Half the time the rules take goes by here: the same as below, but written out.
        const r = cost[k + 1];
        const l = cost[k - 1];
        const u = cost[k + N];
        const v = cost[k - N];
        if (r) {
          const m = k + 1;
          const t = c + r;
          if (t < d[m]) {
            d[m] = t;
            ring[t & (RING - 1)].push(m);
            left++;
          }
        }
        if (l) {
          const m = k - 1;
          const t = c + l;
          if (t < d[m]) {
            d[m] = t;
            ring[t & (RING - 1)].push(m);
            left++;
          }
        }
        if (u) {
          const m = k + N;
          const t = c + u;
          if (t < d[m]) {
            d[m] = t;
            ring[t & (RING - 1)].push(m);
            left++;
          }
        }
        if (v) {
          const m = k - N;
          const t = c + v;
          if (t < d[m]) {
            d[m] = t;
            ring[t & (RING - 1)].push(m);
            left++;
          }
        }
        if (r && u) {
          const m = k + N + 1;
          const t = c + ASLANT[cost[m]];
          if (t < d[m]) {
            d[m] = t;
            ring[t & (RING - 1)].push(m);
            left++;
          }
        }
        if (r && v) {
          const m = k - N + 1;
          const t = c + ASLANT[cost[m]];
          if (t < d[m]) {
            d[m] = t;
            ring[t & (RING - 1)].push(m);
            left++;
          }
        }
        if (l && u) {
          const m = k + N - 1;
          const t = c + ASLANT[cost[m]];
          if (t < d[m]) {
            d[m] = t;
            ring[t & (RING - 1)].push(m);
            left++;
          }
        }
        if (l && v) {
          const m = k - N - 1;
          const t = c + ASLANT[cost[m]];
          if (t < d[m]) {
            d[m] = t;
            ring[t & (RING - 1)].push(m);
            left++;
          }
        }
        continue;
      }
      for (let o = 0; o < 8; o++) {
        const ni = i + DX[o];
        const nj = j + DZ[o];
        if (ni < 0 || nj < 0 || ni >= N || nj >= N) continue;
        const m = k + D8[o];
        const s = cost[m];
        if (!s) continue;
        if (o > 3 && (!cost[k + DX[o]] || !cost[k + DZ[o] * N])) continue;
        const e = c + (o > 3 ? ASLANT[s] : s);
        if (e < d[m]) {
          d[m] = e;
          ring[e & (RING - 1)].push(m);
          left++;
        }
      }
    }
    b.length = 0;
    w.c++;
    if (!left) w.done = true;
    else if ((w.c & 63) === 0) {
      // Far enough once all who asked are reached, with some room to walk round things.
      let all = true;
      for (const k of w.need) if (d[k] > w.c - 160) all = false;
      if (all) w.done = true;
    }
  }
  w.left = left;
  return used;
}

/** a direction, in units of 1/1024 */
export const dir = { x: 0, z: 0 };

/** Sets `dir` downhill along a way from a point; false when there or cut off. */
export function downhill(w: Way, x: number, z: number): boolean {
  const { d } = w;
  const k = cellOf(x, z);
  const i = k % N;
  const j = (k - i) / N;
  let best = d[k];
  let bk = -1;
  // Look three cells ahead for a straighter line, then one.
  for (let r = 3; r > 0; r -= 2) {
    for (let o = 0; o < 8; o++) {
      const ni = i + DX[o] * r;
      const nj = j + DZ[o] * r;
      if (ni < 0 || nj < 0 || ni >= N || nj >= N) continue;
      const m = k + D8[o] * r;
      if (!(d[m] < best)) continue;
      let clear = true;
      for (let s = 1; s < r && clear; s++) clear = d[k + D8[o] * s] < FAR;
      if (!clear) continue;
      best = d[m];
      bk = m;
    }
    if (bk >= 0) break;
  }
  if (bk < 0) return false;
  const dx = cellX(bk) - x;
  const dz = cellZ(bk) - z;
  const l = isqrt(dx * dx + dz * dz) || 1;
  dir.x = idiv(dx * 1024, l);
  dir.z = idiv(dz * 1024, l);
  return true;
}
