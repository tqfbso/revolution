// Messages between the main thread and the simulation worker.
import type { Command } from '../sim/world';

export type Mode = 'solo' | 'host' | 'guest' | 'watch';

export type ToWorker =
  | {
      type: 'start';
      seed: number;
      squads: number;
      skipTicks: number;
      mode: Mode;
      /** play the three demonstration charges */
      demo?: boolean;
      /** the full mission (sim/mission.ts) rather than the scripted squad battle */
      mission?: boolean;
      /** hold at the first tick (behind the start screen) until a pause message lets go */
      paused?: boolean;
    }
  | { type: 'pause'; paused: boolean }
  /** solo and host: orders for the next tick */
  | { type: 'commands'; commands: Command[] }
  /** guest: the host's frames, to run in order */
  | { type: 'frames'; frames: { tick: number; cmds: Command[] }[] };

export interface Snapshot {
  type: 'snapshot';
  tick: number;
  hash: number;
  count: number;
  /** x, y, z per man in metres, as floats for the renderer only */
  pos: Float32Array;
  heading: Float32Array; // radians
  /** INFO bytes per man: team, state, posture, role, motion (0 still, 1 + pace), flags,
   * morale state (steady, shaken, pinned, broken), health, order (ORDER_*) */
  info: Uint8Array;
  suppress: Uint16Array;
  /** rounds each man carries */
  ammo: Uint16Array;
  /** the enemy each man has in his sights, -1 none */
  target: Int16Array;
  /** where each man is going (x, y, z in m; NaN when he is not moving), and the point he is
   * ordered to fire at (NaN when none) */
  dest: Float32Array;
  aim: Float32Array;
  /** shots this tick, SHOT_STRIDE each: sx, sy, sz, ex, ey, ez in metres, hit (1/0), shooter */
  shots: Float32Array;
  stepMs: number;
  /** host: the player orders that went into this tick, for the guests */
  cmds: Command[];
  /** guest: frames received but not yet run */
  behind: number;
  /** charges that went off this tick: x, y, z, radius in metres */
  blasts: Float32Array;
  /** grenades in flight and planted charges: kind, x, y, z (m), seconds left */
  things: Float32Array;
  /** smoke clouds: x, y, z, radius (m) */
  smoke: Float32Array;
  /** structural parts that changed this tick: kind (0 panel, 1 slab), part, new state */
  debris: Int32Array;
  /** the whole damage state, whenever it changed since the last snapshot */
  structure?: StructureState;
  /** the mission, when one is played: sim/mission.ts missionInfo() */
  mission?: Int16Array;
}

export interface StructureState {
  version: number;
  panel: Uint8Array;
  slab: Uint8Array;
  rubble: Int16Array;
}

export type FromWorker = Snapshot;

/** Floats per shot in Snapshot.shots. */
export const SHOT_STRIDE = 8;

/** Bytes per man in Snapshot.info. */
export const INFO = 9;
/** Snapshot.info flags: fired this tick, was hit this tick, changing magazines, giving first
 * aid, (down men) bleeding stopped, out of ammunition. */
export const FLAG_FIRED = 1;
export const FLAG_HIT = 2;
export const FLAG_RELOAD = 4;
export const FLAG_AID = 8;
export const FLAG_TREATED = 16;
export const FLAG_DRY = 32;
