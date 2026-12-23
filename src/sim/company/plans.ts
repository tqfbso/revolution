// What the enemy commander means to do. One plan is drawn from the seed before the battle and
// decides where his companies stand, what they set out to do and when, and which places he cares
// for. When it has run its course he may take up another. Places in metres, times in seconds.
import type { Kind, Task } from './battle';

export interface Move {
  /** seconds after the plan is taken up */
  at: number;
  slots: number[];
  task: Task;
  x: number;
  z: number;
}
export interface Plan {
  key: string;
  /** what each place is worth: south, west, old bridge, square, bridgehead, junction, station */
  worth: number[];
  /** how good the odds have to be before he strikes back, in hundredths of the usual */
  odds: number;
  /** where the six stand at the start: kind, x, z, and the way they look in degrees */
  set?: [Kind, number, number, number][];
  moves: Move[];
}

/** Those who hold the town. */
export const NORTH: Plan[] = [
  {
    // A company forward in each place, and help sent to where the weight falls.
    key: 'guard',
    worth: [3, 2, 5, 6, 6, 3, 2],
    odds: 100,
    set: [
      ['foot', 20, -165, 0],
      ['mech', -255, -245, 10],
      ['tank', 60, -520, 0],
      ['mech', 175, -215, -30],
      ['mech', -45, -560, 0],
      ['scout', -62, 135, 0],
    ],
    moves: [],
  },
  {
    // Everything on the river line, tanks and all: hard to cross, thin behind.
    key: 'river',
    worth: [5, 3, 6, 5, 8, 2, 1],
    odds: 100,
    set: [
      ['foot', 96, -92, 0],
      ['mech', -262, -240, 10],
      ['tank', 110, -165, 0],
      ['mech', 20, -200, 0],
      ['mech', -62, 140, 0],
      ['scout', -320, -20, 0],
    ],
    moves: [],
  },
  {
    // Lets them over the bridge and into the streets, then hits them from both sides.
    key: 'depth',
    worth: [1, 1, 2, 8, 5, 6, 3],
    odds: 75,
    set: [
      ['foot', 20, -215, 0],
      ['mech', -100, -300, 0],
      ['tank', 60, -430, 0],
      ['mech', 170, -225, -30],
      ['mech', -28, -480, 0],
      ['scout', 96, -92, 0],
    ],
    moves: [{ at: 420, slots: [2, 4], task: 'attack', x: 96, z: -92 }],
  },
  {
    // Over the old bridge and round behind, onto the road the lorries use.
    key: 'west',
    worth: [4, 6, 7, 5, 5, 2, 1],
    odds: 85,
    set: [
      ['foot', 60, -150, 0],
      ['mech', -262, -240, 10],
      ['tank', -190, -360, 0],
      ['mech', 20, -215, 0],
      ['mech', -230, -320, 0],
      ['scout', -300, -120, 0],
    ],
    moves: [
      { at: 60, slots: [1, 4], task: 'attack', x: -320, z: -20 },
      { at: 90, slots: [2], task: 'support', x: -290, z: -60 },
      { at: 330, slots: [1, 2, 4], task: 'attack', x: -62, z: 150 },
    ],
  },
  {
    // Holds the town with little and sends the rest to hunt lorries.
    key: 'raid',
    worth: [4, 3, 4, 6, 5, 2, 1],
    odds: 100,
    set: [
      ['foot', 20, -205, 0],
      ['mech', -255, -245, 10],
      ['tank', 60, -400, 0],
      ['mech', 96, -100, 0],
      ['mech', -62, 130, 0],
      ['scout', -330, -30, 0],
    ],
    moves: [
      { at: 100, slots: [5], task: 'attack', x: -240, z: 200 },
      { at: 240, slots: [5, 1], task: 'attack', x: -128, z: 330 },
    ],
  },
];

/** Those who come from the south to take it. */
export const SOUTH: Plan[] = [
  {
    // Everything over the main bridge.
    key: 'bridge',
    worth: [3, 1, 3, 6, 8, 3, 1],
    odds: 80,
    moves: [
      { at: 0, slots: [0, 1, 4], task: 'attack', x: -62, z: 150 },
      { at: 20, slots: [2], task: 'support', x: -48, z: 112 },
      { at: 0, slots: [5], task: 'support', x: 70, z: 190 },
      { at: 150, slots: [0, 1, 4], task: 'attack', x: 96, z: -92 },
      { at: 190, slots: [2], task: 'attack', x: 70, z: -60 },
    ],
  },
  {
    // The weight goes by the old bridge, and comes at the square from the west.
    key: 'old',
    worth: [2, 3, 8, 7, 4, 2, 1],
    odds: 80,
    moves: [
      { at: 0, slots: [4], task: 'attack', x: -62, z: 150 },
      { at: 0, slots: [5], task: 'support', x: 70, z: 190 },
      { at: 0, slots: [3, 1], task: 'attack', x: -268, z: -246 },
      { at: 30, slots: [0, 2], task: 'attack', x: -300, z: -70 },
      { at: 260, slots: [0, 1, 2], task: 'attack', x: 20, z: -215 },
    ],
  },
  {
    // Both bridges at once.
    key: 'both',
    worth: [3, 2, 6, 6, 6, 3, 1],
    odds: 90,
    moves: [
      { at: 0, slots: [0, 4], task: 'attack', x: -62, z: 150 },
      { at: 0, slots: [3, 5], task: 'attack', x: -268, z: -246 },
      { at: 0, slots: [1], task: 'attack', x: -320, z: -20 },
      { at: 30, slots: [2], task: 'support', x: -48, z: 112 },
      { at: 170, slots: [0, 4, 2], task: 'attack', x: 96, z: -92 },
      { at: 200, slots: [1], task: 'attack', x: -268, z: -246 },
    ],
  },
  {
    // Makes a noise at the main bridge, and once the reserve has gone there comes by the other.
    key: 'feint',
    worth: [2, 3, 7, 7, 4, 2, 1],
    odds: 80,
    moves: [
      { at: 0, slots: [4, 1], task: 'attack', x: -62, z: 150 },
      { at: 0, slots: [5], task: 'support', x: 70, z: 190 },
      { at: 150, slots: [4], task: 'attack', x: 60, z: -50 },
      { at: 210, slots: [0, 2, 3], task: 'attack', x: -268, z: -246 },
      { at: 420, slots: [0, 2, 3], task: 'attack', x: 20, z: -215 },
    ],
  },
];
