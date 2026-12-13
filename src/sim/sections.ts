// A building comes down part by part (Revolution II, V2-2).
//
// Until now the record of where a building was hit (scars.ts) only shaped the picture: the
// client handed the lost storeys out to the sections by its own rule. Here the hand-out is
// the simulation's. Each of the up to SCAR_SIDE by SCAR_SIDE sections of a footprint has
// lost so many storeys (`w.sLoss`), every machine agrees on it, and when a section has lost
// them all it has fallen: into the street on its side, on whoever stood there, and with the
// share of the garrison that was in it (see `sectionFell` in the sim).
//
// How tough a building is does not change. Its one health decides, exactly as before, when
// it is damaged, gutted and a ruin; this only says which part has gone at each point between
// damaged and gutted, where the old rule took storeys off the top.
import { DAMAGED_PCT, GUTTED_PCT, S_BUILDING, groundMax } from './map';
import { SCAR_CELLS, SCAR_SIDE, scarGrid } from './scars';
import type { World } from './world';

/** A building is settled again in at most this many steps from damaged to gutted. */
export const SECTION_STEPS = 32;

const weight = new Int32Array(SCAR_CELLS);
const hit = new Int32Array(SCAR_CELLS);

/** A number 0..63 that belongs to section `c` of building `s` and to nothing else. */
function own(s: number, c: number): number {
  let h = Math.imul(s * 16 + c + 1, 0x9e3779b1);
  h ^= h >>> 15;
  h = Math.imul(h, 0x85ebca6b);
  return (h >>> 13) & 63;
}

/** The section on side `d` (west, east, north, south) of section (ix, iy), or -1. */
function beside(ix: number, iy: number, gx: number, gy: number, d: number): number {
  const x = ix + (d === 0 ? -1 : d === 1 ? 1 : 0);
  const y = iy + (d === 2 ? -1 : d === 3 ? 1 : 0);
  return x < 0 || y < 0 || x >= gx || y >= gy ? -1 : y * SCAR_SIDE + x;
}

/** Storeys the sections of building `s` have lost between them when its health says so. */
function owed(w: World, s: number, most: number): number {
  const map = w.map;
  const max = map.sMaxHp[s];
  // What went in at the ground floor has not come off the top (I5).
  const top = Math.min(max, w.sHp[s] + (groundMax(map, s) - Math.max(0, w.sGround[s])));
  const num = DAMAGED_PCT * max - 100 * top;
  if (num <= 0) return 0;
  const den = (DAMAGED_PCT - GUTTED_PCT) * max;
  if (num >= den) return most;
  const steps = Math.min(SECTION_STEPS, most);
  const q = Math.trunc((num * steps) / den);
  return Math.trunc((q * most) / steps);
}

/**
 * Bring the sections of building `s` up to date with its health and with where it has been
 * hit. Returns the sections that have just fallen, a bit each (bit `iy * SCAR_SIDE + ix`).
 * `mended`: its health has gone up, so parts may stand again; under fire what is down
 * stays down (a part that followed its neighbours is down beyond what the health owes).
 */
export function settleSections(w: World, s: number, mended = false): number {
  const map = w.map;
  if (map.sKind[s] !== S_BUILDING) return 0;
  const at = s * SCAR_CELLS;
  const floors = map.sFloors[s];
  const [gx, gy] = scarGrid(map, s);
  const n = gx * gy;
  const total = w.sHp[s] <= 0 ? 0 : owed(w, s, n * floors);
  let given = 0;
  for (let c = 0; c < SCAR_CELLS; c++) given += w.sLoss[at + c];
  if (given === total) return 0;
  if (given > total) {
    if (!mended && total > 0) return 0;
    // Mended (or down altogether, when the ruin is its own state): the parts stand again
    // and are handed out afresh.
    w.sLoss.fill(0, at, at + SCAR_CELLS);
    given = 0;
    if (total === 0) return 0;
  }
  let most = 0;
  for (let c = 0; c < SCAR_CELLS; c++) if (w.sScar[at + c] > most) most = w.sScar[at + c];
  for (let iy = 0; iy < gy; iy++) {
    for (let ix = 0; ix < gx; ix++) {
      const c = iy * SCAR_SIDE + ix;
      hit[c] = most > 0 ? Math.trunc((w.sScar[at + c] * 255) / most) : 0;
    }
  }
  for (let iy = 0; iy < gy; iy++) {
    for (let ix = 0; ix < gx; ix++) {
      const c = iy * SCAR_SIDE + ix;
      // A section goes with its neighbours: nearly half of what they took counts for it.
      let near = 0;
      let k = 0;
      for (let d = 0; d < 4; d++) {
        const o = beside(ix, iy, gx, gy, d);
        if (o < 0) continue;
        near += hit[o];
        k++;
      }
      const base = hit[c] + (k > 0 ? Math.trunc((45 * near) / (100 * k)) : 0) + 26 + own(s, c);
      weight[c] = base * base;
    }
  }
  let fell = 0;
  // Each storey to the section that has least for its weight (the D'Hondt rule).
  for (; given < total; given++) {
    let best = -1;
    for (let iy = 0; iy < gy; iy++) {
      for (let ix = 0; ix < gx; ix++) {
        const c = iy * SCAR_SIDE + ix;
        if (w.sLoss[at + c] >= floors) continue;
        if (best < 0 || weight[c] * (w.sLoss[at + best] + 1) > weight[best] * (w.sLoss[at + c] + 1))
          best = c;
      }
    }
    if (best < 0) break;
    if (++w.sLoss[at + best] === floors) fell |= 1 << best;
  }
  // Support: a part already broken, left with nothing standing beside it on any side, has
  // nothing to lean on and follows. (A lone house of one section has no sides to lose.)
  for (let again = true; again;) {
    again = false;
    for (let iy = 0; iy < gy; iy++) {
      for (let ix = 0; ix < gx; ix++) {
        const c = iy * SCAR_SIDE + ix;
        const lost = w.sLoss[at + c];
        if (lost === 0 || lost >= floors) continue;
        let sides = 0;
        let standing = 0;
        for (let d = 0; d < 4; d++) {
          const o = beside(ix, iy, gx, gy, d);
          if (o < 0) continue;
          sides++;
          if (w.sLoss[at + o] < floors) standing++;
        }
        if (sides < 2 || standing > 0) continue;
        w.sLoss[at + c] = floors;
        fell |= 1 << c;
        again = true;
      }
    }
  }
  return fell;
}

/** Sections of building `s` still standing (not yet down to the ground). */
export function sectionsStanding(w: World, s: number): number {
  const map = w.map;
  const [gx, gy] = scarGrid(map, s);
  const floors = map.sFloors[s];
  let n = 0;
  for (let iy = 0; iy < gy; iy++) {
    for (let ix = 0; ix < gx; ix++) {
      if (w.sLoss[s * SCAR_CELLS + iy * SCAR_SIDE + ix] < floors) n++;
    }
  }
  return n;
}
