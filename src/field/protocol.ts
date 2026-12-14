// Messages between the field battle's page and its simulation worker.
import type { Command } from '../sim/field/battle';

export type ToFieldWorker =
  | {
      type: 'start';
      seed: number;
      plan?: string;
      /** developer: this many times real time */ fast?: number;
    }
  | { type: 'commands'; commands: Command[] };

export interface ElementInit {
  id: number;
  side: number;
  kind: number;
  name: string;
  men: number[];
}

export interface FieldInit {
  type: 'init';
  count: number;
  side: Uint8Array;
  el: Int16Array;
  role: Uint8Array;
  elements: ElementInit[];
}

export interface ElementView {
  state: number;
  cohesion: number;
  broken: boolean;
  shaken: boolean;
  ax: number;
  ay: number;
  facing: number; // radians, 0 north, clockwise
  /** steps from the current one: verb, x, y, code (metres) */
  steps: number[];
  started: boolean;
  /** the route left to walk, x y pairs in metres */
  path: number[];
  rules: number[];
  smoke: number;
  he: number;
  smokeMissions: number;
  dx: number;
  dy: number;
  hasFire: boolean;
  fireX: number;
  fireY: number;
  lost: number;
  pace: number;
}

export interface FieldSnapshot {
  type: 'snapshot';
  tick: number;
  phase: number;
  result: number;
  hash: number;
  stepMs: number;
  /** per man: x, y in metres */
  x: Float32Array;
  y: Float32Array;
  heading: Float32Array; // radians, 0 north, clockwise
  posture: Uint8Array;
  state: Uint8Array;
  supp: Int16Array;
  moving: Uint8Array;
  /** what the player's side knows of each man: 0 nothing, 1 heard, 2 seen; and where */
  know: Uint8Array;
  lastX: Float32Array;
  lastY: Float32Array;
  /** health of vehicles */
  health: Int16Array;
  elements: ElementView[];
  /** the player's fire missions on the way: x, y, seconds to land; and the enemy's landing */
  missions: number[];
  clouds: number[]; // x, y, r
  /** this tick: shots (sx, sy, ex, ey, weapon, rounds, hits, shooter), blasts (x, y, weapon),
   * events (type, side, element, x, y), positions in metres */
  shots: number[];
  blasts: number[];
  events: number[];
  codes: number[];
  moraleState: number[];
  objectiveTicks: number;
  stats: { down: number[]; killed: number[]; light: number[] };
}

export type FromFieldWorker = FieldInit | FieldSnapshot;
