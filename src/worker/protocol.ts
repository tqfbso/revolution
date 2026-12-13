// Messages between the main thread and the simulation worker.
import type { Command } from '../sim/world';

export type ToWorker =
  | { type: 'start'; seed: number; squads: number; skipTicks: number }
  | { type: 'pause'; paused: boolean }
  | { type: 'commands'; commands: Command[] };

export interface Snapshot {
  type: 'snapshot';
  tick: number;
  hash: number;
  count: number;
  /** x, y, z per man in metres, as floats for the renderer only */
  pos: Float32Array;
  heading: Float32Array; // radians
  /** team, state, posture, role per man */
  info: Uint8Array;
  suppress: Uint16Array;
  /** shots this tick: sx, sy, sz, ex, ey, ez in metres, then hit (1/0) */
  shots: Float32Array;
  stepMs: number;
}

export type FromWorker = Snapshot;
