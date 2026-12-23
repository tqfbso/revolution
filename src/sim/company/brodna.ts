// The battle for Brodna: who stands where when it starts, and the ground both sides want. Lengths
// in mm, x east, z south, from the north end of the river under the main bridge.
import { battle, type Battle, type Kind, type Side, type Start } from './battle';
import type { Field } from './field';
import type { Plan } from './plans';

const M = 1000;
const DEG = 182;

export interface Place {
  key: string;
  x: number;
  z: number;
  /** how far from the middle still counts, in mm */
  r: number;
}
/** What the fight is about. Whoever has men there, and the other has not, holds it. */
export const PLACES: Place[] = [
  { key: 'south', x: -62 * M, z: 150 * M, r: 60 * M },
  { key: 'west', x: -320 * M, z: -20 * M, r: 60 * M },
  { key: 'old', x: -268 * M, z: -246 * M, r: 55 * M },
  { key: 'square', x: 20 * M, z: -215 * M, r: 60 * M },
  { key: 'cross', x: 96 * M, z: -92 * M, r: 50 * M },
  { key: 'junction', x: 165 * M, z: -222 * M, r: 50 * M },
  { key: 'station', x: -28 * M, z: -500 * M, r: 65 * M },
];

/** Six companies as they come up from the south. */
const ours: [number, Kind, number, number, number][] = [
  [0, 'mech', -128, 380, 170],
  [1, 'mech', -178, 305, 165],
  [2, 'tank', -140, 440, 175],
  [3, 'mech', -480, 150, 140],
  [4, 'foot', -170, 560, 175],
  [5, 'scout', 120, 300, 190],
];
/** The player's six when he holds the town: the same companies, the other way round. */
const holding: typeof ours = [
  [0, 'mech', 90, -100, 0],
  [1, 'mech', 20, -205, 0],
  [2, 'tank', 60, -420, 0],
  [3, 'mech', -255, -245, 10],
  [4, 'foot', -62, 135, 0],
  [5, 'scout', -320, -20, 0],
];
/** Where each end's road leaves the map, in mm. */
const REAR: [number, number][] = [
  [-172 * M, 640 * M],
  [233 * M, -690 * M],
];

/** `south` is the side that attacks; `plan` places the companies that hold the town, if they are
 * not the player's to place. */
export function brodna(f: Field, seed: number, south: Side, plan: Plan | null): Battle {
  const start = (side: Side, l: typeof ours): Start[] =>
    l.map(([slot, kind, x, z, yaw]) => ({
      side,
      slot,
      kind,
      x: x * M,
      z: z * M,
      yaw: (yaw * DEG) & 65535,
    }));
  const north = plan?.set?.map((o, i): (typeof ours)[number] => [i, ...o]) ?? holding;
  const b = battle(
    f,
    south ? [...start(0, north), ...start(1, ours)] : [...start(0, ours), ...start(1, north)],
    seed,
  );
  for (const side of [0, 1]) b.base(...REAR[side === south ? 0 : 1]);
  // Dug in and in the houses before it starts.
  for (const c of b.companies) b.order(c.id, { task: 'hold', x: 0, z: 0 });
  b.ready();
  return b;
}
