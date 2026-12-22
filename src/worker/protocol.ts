import type { Command } from '../sim/commands';
import type { Match } from '../sim/match';

/** Integers per base building in Snapshot.bases. */
export const BASE_STRIDE = 19;
/** Bits of Snapshot.task: the truck's job (JOB_*), then the stance. */
export const TASK_JOB_MASK = 7;
export const TASK_HOLD_FIRE = 8;
/** Under way on a move order. */
export const TASK_MOVING = 16;
/** Out of rations: beyond supply for too long (see the logistics). */
export const TASK_HUNGRY = 32;
/** Lying in wait (I6, STANCE_AMBUSH): fire held until a vehicle enters its circle. */
export const TASK_AMBUSH = 64;
/** Up on the roof of the building it is in (I6). */
export const TASK_ROOF = 128;
/** Under fire and gone to ground: it neither moves nor shoots (nerve.ts, pinned). */
export const TASK_PINNED = 256;
/** Its nerve has gone: it runs from the fire and takes no orders until it rallies. */
export const TASK_BROKEN = 512;
export const COMMANDER_STRIDE = 10;
/** Its losses are replaced by themselves; it is asking for reinforcements; it is in a fight. */
export const COMMANDER_AUTO = 1;
export const COMMANDER_NEED = 2;
export const COMMANDER_FIGHTING = 4;
/** Bits 3 and 4: the commander's attack style (STYLE_* in the sim). */
export const COMMANDER_STYLE_SHIFT = 3;
/** Bits 5 to 7: how the commander's troops move (SHAPE_* in the sim). */
export const COMMANDER_SHAPE_SHIFT = 5;

/**
 * Bits of Snapshot.info: life state (2 bits), team (2 bits), inside a building, (for a
 * garrison) given away by its own fire, and riding in a carrier.
 */
export const INFO_STATE_MASK = 3;
export const INFO_TEAM_SHIFT = 2;
export const INFO_TEAM_MASK = 3;
export const INFO_INSIDE = 16;
export const INFO_REVEALED = 32;
export const INFO_CARRIED = 64;
/** The enemy knows where it is: in someone's sight, or a gun located by its own fire. */
export const INFO_SPOTTED = 128;
/** Camera flags: the enemy knows where it is; an enemy jammer has blinded it. */
export const CAMERA_KNOWN = 16;
export const CAMERA_BLIND = 32;
export const NO_AIM = 0xffff;

export type NetMode = 'solo' | 'host' | 'guest';
/** One tick of a shared game: its number and the players' orders that went in on it. */
export type Frame = [tick: number, commands: Command[]];
/** What a sim in a shared game reports along with its picture of the world. */
export interface NetReport {
  /** Host: the ticks just run, for the guest. */
  frames?: Frame[];
  /** Pairs of tick and state hash, for the two sides to compare. */
  hashes?: number[];
  /** Guest: ticks received and not yet run. */
  behind?: number;
}

/** Main thread -> simulation worker. */
export type ToWorker =
  | {
      type: 'init';
      chapter?: number;
      /** The whole game: map, seed, setting, armies and players (src/sim/match.ts). */
      match: Match;
      /** This player's place among `match.players`. */
      seat: number;
      /** Game speed, 1 = real time. */
      speed: number;
      /** Co-op (client/net.ts): alone, the clock of a shared game, or following one. */
      net?: NetMode;
      /** `?control=all`, alone only: this player's orders are not checked against his army. */
      free?: boolean;
    }
  | {
      type: 'command';
      command: Command;
      /**
       * Host: the order came from another player's browser, in this seat. Absent for this
       * player's own. Either way the sim signs it with the seat and that seat's army and
       * checks it against that army before it goes in (src/sim/guard.ts).
       */
      from?: number;
      /**
       * An order of the game's own (the stress-test button's troops), not a player's: it
       * goes in unsigned. Taken only in a game alone.
       */
      setup?: boolean;
    }
  /** Guest: ticks the host has run, in order. The sim runs these and no others. */
  | { type: 'frames'; frames: Frame[] }
  /** Guest: the host is gone. Run what was received, then go on alone on your own clock. */
  | { type: 'alone' }
  /** Game speed (0.5 to 16) and pause: both only change when ticks run, never what a tick does. */
  | { type: 'speed'; speed: number }
  | { type: 'reinforce'; group: number }
  | { type: 'pause'; paused: boolean };

/** In `structStage`: the building is fortified (sandbagged and loopholed). */
export const STRUCT_FORTIFIED = 64;
/**
 * In `structFire` (I5): the floors alight in the low four bits, then the fire has burnt
 * out, then the building came down as a pancake (its ground floor gave way).
 */
export const STRUCT_ALIGHT = 15;
export const STRUCT_BURNT = 16;
export const STRUCT_PANCAKE = 32;

/** Simulation worker -> main thread, once per simulated tick batch. */
export interface Snapshot {
  race?: import('../sim/campaign').FrontState;
  /** Large ground: whose hold on the country is being timed, how long, and who won by it. */
  hold?: { team: number; seconds: number; winner: number };
  type: 'snapshot';
  tick: number;
  count: number;
  /** Interleaved x, y in world units (floats, presentation only). */
  positions: Float32Array;
  /** Per unit: state | team << 2 | flags (see INFO_*). */
  info: Uint8Array;
  /** Per unit: its type (see KIND_* in the sim). */
  kind: Uint8Array;
  /** Per unit: where the hull points, 0..255 for a full turn, 0 = +z, 64 = +x. */
  heading: Uint8Array;
  /** Per unit: squads aboard a carrier. For a drone: 1 while it is being jammed. */
  load: Uint8Array;
  /** Per unit: health as 0..255 of its maximum. */
  hp: Uint8Array;
  /** Per unit: id of the unit it is attacking, or NO_AIM. */
  aim: Uint16Array;
  /** Combat events since the previous snapshot: (type, a, b) triples, see EV_* in the sim. */
  events: Int32Array;
  /** Living units per team. */
  alive: number[];
  /** Per structure: health as 0..255 of its maximum; 0 = destroyed. */
  structHp: Uint8Array;
  /**
   * Per structure: its state (STAGE_* in the map) in the low two bits, then one bit per
   * face (FACE_*) whose wall has been breached, then STRUCT_FORTIFIED.
   */
  structStage: Uint8Array;
  /** Per structure: fire and how it fell, see STRUCT_ALIGHT. */
  structFire: Uint8Array;
  /** Per building: what is left of its ground floor as 0..255 of that floor's own health. */
  structGround: Uint8Array;
  /**
   * Per building, SCAR_CELLS sections each (see src/sim/scars.ts): where the damage landed,
   * 0..255 of its most-hit section, so the client can bring it down where it was hit.
   */
  structScar: Uint8Array;
  /**
   * Per building, SCAR_CELLS sections each (see src/sim/sections.ts): storeys that section
   * has lost. The simulation decides which part comes down; the client only draws it.
   */
  structLoss?: Uint8Array;
  /**
   * Surveillance cameras standing: four numbers each. Slot, x and z in world units, then
   * the owner's team in the low four bits with CAMERA_KNOWN and CAMERA_BLIND above.
   */
  cameras: Float32Array;
  /** Per town: owner and capturing team (255 = none), capture progress 0..100. */
  townOwner: Uint8Array;
  townCapturer: Uint8Array;
  townProgress: Uint8Array;
  /** Per town: civilians at home, in a game with rebels in it (sim/rebels.ts); else zeros. */
  townFolk: Uint16Array;
  /** Per team: credits, supplies, fuel, technology tier, units and the limit on them. */
  credits: number[];
  supplies: number[];
  fuel: number[];
  tier: number[];
  pop: number[];
  popCap: number[];
  /** Per team: paratroop squads in reserve, helicopters flying and what the helipads hold. */
  reserve: number[];
  /**
   * Per team, the air strike (I7): which it has (AIR_*), whether it can be called now or why
   * not (STRIKE_*), and seconds until it comes round again.
   */
  strikeType: number[];
  strikeStatus: number[];
  strikeIn: number[];
  helis: number[];
  heliCap: number[];
  /** Per team: supplies a minute the army costs to keep. */
  upkeep: number[];
  /**
   * The war production centre, per team and kind (index team * KIND_SLOTS + kind): units
   * on bulk order, the number to keep in the field, where new ones go (DEST_*).
   */
  orders: Int16Array;
  keep: Int16Array;
  dest: Uint8Array;
  /** Per unit: the sub-commander it answers to, or -1. */
  cmdr: Int8Array;
  /** Per unit: how it is told to move (SHAPE_* in the sim; 0 is Auto). */
  shape: Uint8Array;
  /** Per unit: the player of a shared army whose it is, or NO_SEAT (sim/world.ts). */
  owner: Uint8Array;
  /** By seat: the role each player has now. */
  duties: number[];
  /**
   * The player's sub-commanders, COMMANDER_STRIDE numbers each: mission (M_*), where
   * (x, z), status (ST_*), strength now and at its best, units, where its body is (x, z),
   * and COMMANDER_* flags.
   */
  commanders: Int32Array;
  /** Per unit: job | stance | moving (see TASK_*). */
  task: Uint16Array;
  /**
   * Routes (way points queued behind a move), one after the other: how many units, how
   * many places, the units' ids, then x and z of each place in world units. The first
   * place is where the leg under way ends.
   */
  routes: Float32Array;
  /** Ambush circles being waited on, four numbers each: team, x, z and radius in world units. */
  ambushes: Float32Array;
  /** The score so far (STAT_* in sim/world.ts). */
  stats: Int32Array;
  /** Who spent what: rows of SPENT_STRIDE by seat, then one per army for nobody's. */
  spent: Int32Array;
  /** Civilians in the open: three numbers each, its number and where it is (x, z). */
  civilians: Float32Array;
  /** Civilians: how many the map began with, still at home, got away, then killed by each army. */
  civStats: Int32Array;
  /** Per resource site: what is left. */
  siteStock: Int32Array;
  /**
   * Base buildings, BASE_STRIDE integers each: structure id, type, team, cell x, cell y,
   * construction 0..100, entries queued, progress of the first 0..100, the eight queue
   * entries, rally x and y in world units, repeat on (0 or 1).
   */
  bases: Int32Array;
  /**
   * Field works, sent whenever one changed: two integers each, the cell and
   * kind | team << 4 | finished << 7 | value << 8, where value is the health as 0..255 of
   * the maximum for a finished one and the work done as 0..100 for a planned one.
   */
  works?: Int32Array;
  /** Every cell whose trees engineers have felled so far, sent whenever one more came down. */
  felled?: Int32Array;
  /** Wall-clock cost of the last sim tick, in milliseconds. */
  simMs: number;
  /** Only in a shared game. */
  net?: NetReport;
  /** State hash, sent once per second. Two clients in sync show the same value. */
  hash?: number;
}
