// Messages between the main thread and the simulation worker.

export type ToWorker = { type: 'start'; seed: number } | { type: 'pause'; paused: boolean };

export interface Snapshot {
  type: 'snapshot';
  tick: number;
  hash: number;
  count: number;
  /** x, y, z per unit in metres, as floats for the renderer only */
  pos: Float32Array;
  heading: Float32Array; // radians
  stepMs: number; // last tick's simulation time
}

export type FromWorker = Snapshot;
