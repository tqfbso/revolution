// The simulation world. Spike 1 holds only a handful of walkers so the whole pipeline
// (worker, hash, cross-engine check, deploy) is proven before the real game lands on it.
import { FNV_OFFSET, hashArray, hashInt } from './hash';
import { isin, icos, mm, TURN } from './fixed';
import { nextInt, seedRng } from './rng';

export const TICK_HZ = 20;
export const TICK_MS = 1000 / TICK_HZ;

export interface World {
  tick: number;
  rng: Uint32Array;
  count: number;
  x: Int32Array; // mm
  y: Int32Array; // mm, up
  z: Int32Array; // mm
  heading: Int32Array; // 1/65536 turn
}

export function createWorld(seed: number, count = 20): World {
  const w: World = {
    tick: 0,
    rng: new Uint32Array(1),
    count,
    x: new Int32Array(count),
    y: new Int32Array(count),
    z: new Int32Array(count),
    heading: new Int32Array(count),
  };
  seedRng(w.rng, seed);
  for (let i = 0; i < count; i++) {
    w.x[i] = nextInt(w.rng, mm(40)) - mm(20);
    w.z[i] = nextInt(w.rng, mm(40)) - mm(20);
    w.heading[i] = nextInt(w.rng, TURN);
  }
  return w;
}

const SPEED = mm(1.4) / TICK_HZ; // walking pace per tick

export function step(w: World): void {
  for (let i = 0; i < w.count; i++) {
    if (nextInt(w.rng, 40) === 0)
      w.heading[i] = (w.heading[i] + nextInt(w.rng, 16384) - 8192 + TURN) % TURN;
    w.x[i] += Math.trunc((icos(w.heading[i]) * SPEED) / 16384);
    w.z[i] += Math.trunc((isin(w.heading[i]) * SPEED) / 16384);
    // keep inside a 40 m square by turning back
    if (w.x[i] > mm(20) || w.x[i] < -mm(20) || w.z[i] > mm(20) || w.z[i] < -mm(20))
      w.heading[i] = (w.heading[i] + TURN / 2) % TURN;
  }
  w.tick++;
}

export function hashWorld(w: World): number {
  let h = hashInt(FNV_OFFSET, w.tick);
  h = hashInt(h, w.rng[0]);
  h = hashArray(h, w.x, w.count);
  h = hashArray(h, w.y, w.count);
  h = hashArray(h, w.z, w.count);
  return hashArray(h, w.heading, w.count);
}
