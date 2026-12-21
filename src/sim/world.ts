import {
  MAP_CELLS,
  CELL_COUNT,
  CLASS_COUNT,
  S_BUILDING,
  groundMax,
  wallMax,
  MAX_STRUCTS,
  MAX_TEAMS,
  MAX_TOWNS,
  generateMap,
  type GameMap,
} from './map';
import { FP_SHIFT } from './fixed';
import { seedRng } from './rng';
import { LARGE, ROW_SHIFT } from './size';
import { SCAR_CELLS } from './scars';
import { CIV_FLEEING, DANGER_DIM, MAX_CIVILIANS, placeCivilians } from './civilians';

/** Room per team in the per-kind tables of the world (at least KIND_COUNT of the unit table). */
export const KIND_SLOTS = 32;
/** Kinds there were when the per-kind tables had 16 slots (see the hash). */
const OLD_KINDS = 16;

/** Surveillance cameras on the map at once, all armies together (see the unit rules). */
export const MAX_CAMERAS = 64;

export { MAP_SIZE, MAP_SIZE_FX } from './map';
export const MAX_UNITS = 16384;
export { MAX_TEAMS } from './map';
export const TICK_RATE = 20;
export const TICK_MS = 1000 / TICK_RATE;

export const FLAG_MOVING = 1;
export const FLAG_WANDER = 2;
/** Attack-move: advance on the move target but stop to fight anything met on the way. */
export const FLAG_AMOVE = 4;
/** The straight line to the move target is walkable: no need to consult the flowfield. */
export const FLAG_DIRECT = 8;

/** Ordered to occupy the building `orderStruct`. */
export const FLAG_GARRISON = 16;
/** Ordered to shell the structure `orderStruct`. */
export const FLAG_SIEGE = 32;
/** Ordered to climb aboard the carrier `orderUnit`. */
export const FLAG_BOARD = 64;
/** Ordered to shell the point (`aimX`, `aimY`) until told otherwise. */
export const FLAG_BOMBARD = 128;
/** With FLAG_BOMBARD: fire one smoke shell at the point, and the order is done. */
export const FLAG_SMOKE = 256;
/** Hold position: shoot what comes into range, never leave the spot to chase. */
export const FLAG_HOLD = 512;
/** Ordered to attack the unit `orderUnit`: chase it and shoot it until it is gone. */
export const FLAG_FOCUS = 1024;
/**
 * Breaching the field work on the cell under (`aimX`, `aimY`): by order, or because it
 * stands in the way of a move order (which then goes on once it is down).
 */
export const FLAG_BREACH = 2048;
/**
 * At the wall of the enemy-held building `orderStruct`, fighting its garrison room by room
 * (set on top of FLAG_GARRISON by the sim when a squad sent into a house finds it held).
 */
export const FLAG_STORM = 4096;
/** With FLAG_BOMBARD: one illuminating shell per gun (decision 113). */
export const FLAG_FLARE = 8192;
/**
 * A helicopter out hunting by itself (decision 116): (`aimX`, `aimY`) is where it was left
 * and goes back to. Any order ends it.
 */
export const FLAG_HUNT = 16384;
/** Cells that can hold smoke at once. */
export const MAX_SMOKE = 4096;

/** Shells in the air at once. A gun whose shell finds no room simply misfires. */
export const MAX_SHELLS = 2048;

/** Where a kind's new units go (see CMD_DEST): the factory's rally point, a town, a commander. */
export const DEST_RALLY = 0;
export const DEST_TOWN = 1;
export const DEST_COMMANDER = 64;
/** Sub-commanders an army can have. */
export const MAX_COMMANDERS = 8;
/** A commander's mission (see src/sim/commanders.ts and, for how it is carried out, staff.ts). */
export const M_NONE = 0;
export const M_ATTACK = 1;
export const M_HOLD = 2;
export const M_DEFEND = 3;
export const M_PATROL = 4;
export const M_SCREEN = 5;
/** Go to a place and stand there: no fighting on the way, no houses, no falling back. */
export const M_MOVE = 6;
/**
 * Concentrate (decision 117): every unit makes for one exact spot at its own best speed,
 * fights its way over the last stretch, and the body stays massed there. No forming up, no
 * waiting short of the place, no houses, no falling back.
 */
export const M_FOCUS = 7;
export const MISSION_COUNT = 8;
/** Commander flag: losses are ordered again and sent to it by themselves. */
export const CF_AUTO = 1;
/** Bits 1 and 2 of a commander's flags: its attack style (STYLE_*). */
export const CF_STYLE_SHIFT = 1;
export const CF_STYLE_MASK = 3;
/** Bits 3 to 5: how its troops move (SHAPE_* in formations.ts). 0 is Auto. */
export const CF_SHAPE_SHIFT = 3;
export const CF_SHAPE_MASK = 7;
export const STYLE_TOGETHER = 0;
export const STYLE_INFANTRY = 1;
export const STYLE_ARMOUR = 2;
/** The most of one kind that can be on bulk order, or kept in the field, at once. */
export const ORDER_MAX = 999;

/** Units a base building can have on order at once. */
export const QUEUE_MAX = 8;
/** What a truck is doing (see src/sim/economy.ts). */
export const JOB_NONE = 0;
export const JOB_GATHER = 1;
export const JOB_LOAD = 2;
export const JOB_RETURN = 3;
export const JOB_BUILD = 4;
/** Putting up the field work on cell `jobCell`, then the next one near it. */
export const JOB_WORK = 5;
/** Mending or fortifying the building `jobStruct`. */
export const JOB_ENTRENCH = 6;
/** Engineers felling the trees round the cell `jobCell` (see src/sim/demolish.ts). */
export const JOB_FELL = 7;
/** Field works (planned and standing) on the map at once. */
export const MAX_WORKS = 4096;
/** Stances: fire at will (the default), or hold fire until told otherwise. */
export const STANCE_FREE = 0;
export const STANCE_HOLD_FIRE = 1;
/**
 * Lying in wait (I6, the Ambush order): fire held, and men on foot as hard to see as in
 * forest, until an enemy vehicle enters the circle (`ambX`, `ambY`, `ambR`) or the enemy
 * spots one of them. Then everyone waiting on the same circle opens fire at once.
 */
export const STANCE_AMBUSH = 2;

/** Owner of a town nobody holds. */
export const NO_TEAM = 255;

/** Flowfields kept for move orders in progress. */
export const MAX_FIELDS = 96;
/** One "way to the nearest enemy" field per team and movement class. */
export const CHASE_FIELDS = MAX_TEAMS * CLASS_COUNT;

/** Life cycle of an entity slot. Free slots are reused by later spawns. */
export const STATE_FREE = 0;
export const STATE_ALIVE = 1;
export const STATE_WRECK = 2;

export const NO_TARGET = -1;

/** Presentation events produced by a tick: three integers each (type, a, b). Not state. */
export const EV_SHOT = 1; // a = shooter, b = target
export const EV_DEATH = 2; // a = unit, b = killer
export const EV_SIEGE = 3; // a = shooter, b = structure
export const EV_COLLAPSE = 4; // a = structure, b = 1 when its ground floor gave way (a pancake)
export const EV_CAPTURE = 5; // a = town, b = team
export const EV_REPAIR = 6; // a = structure
export const EV_UNLOAD = 7; // a = carrier
export const EV_LAUNCH = 8; // a = gun, b = where the shell will land (see packPoint)
export const EV_IMPACT = 9; // a = where (see packPoint), b = 0
export const EV_SMOKE = 10; // a = where (see packPoint), b = how many ticks it will stand
export const EV_BUILT = 11; // a = structure, b = team
export const EV_TRAINED = 12; // a = unit, b = structure
export const EV_TIER = 13; // a = team, b = the tier reached
export const EV_WORK = 14; // a = cell, b = kind of field work | team << 8: finished
export const EV_WORK_LOST = 15; // a = cell, b = kind of field work: destroyed
export const EV_BREACH = 16; // a = unit, b = cell of the field work it hit
export const EV_GUTTED = 17; // a = structure: its roof and floors have come down
export const EV_WALL = 18; // a = structure, b = the face whose wall was breached
export const EV_CAMERA = 19; // a = camera slot, b = team: a surveillance camera was placed
export const EV_STORM = 21; // a = structure, b = the army storming it: a second of the fight inside
export const EV_STORMED = 22; // a = structure, b = the army that took it from its garrison
export const EV_STRIKE = 23; // a = target, b = drone: strike drones are lining up on it
export const EV_FORTIFIED = 24; // a = structure, b = 1 fortified, 0 mended back to whole
export const EV_STRAY = 25; // a = structure, b = shooter: a round meant for someone else hit it
/** a = where (see packPoint), b = the army whose fire killed a civilian there. */
/**
 * The score (decision 103), kept by the sim so that every machine of a shared game shows
 * the same one: four numbers for each army, then four for each player of a shared army
 * (units destroyed, units lost, and the army points of each), then city buildings brought
 * down. It decides nothing in the game and is not part of the hash.
 */
export const STAT_STRIDE = 4;
export const STAT_KILLS = 0;
export const STAT_LOST = 1;
export const STAT_KILL_POINTS = 2;
export const STAT_LOST_POINTS = 3;
export const STAT_TEAMS = 4;
export const STAT_SEATS = 4;
export const STAT_SEAT0 = STAT_STRIDE * STAT_TEAMS;
export const STAT_RAZED = STAT_SEAT0 + STAT_STRIDE * STAT_SEATS;
export const STATS = STAT_RAZED + 1;
/** A unit no player has given an order to himself. */
export const NO_SEAT = 255;
/**
 * Who spent what (see src/sim/spend.ts): one row per player of a shared army, then one per
 * army for what nobody in particular paid for (the computer, commanders' reinforcements).
 * A row: supplies, fuel and credits paid out, then units bought, buildings put up, and how
 * much of the three went on units, on buildings and on everything else (research, strikes,
 * field works, cameras). Refunds come off the row that paid. Not part of the hash.
 */
export const SPENT_SUPPLIES = 0;
export const SPENT_FUEL = 1;
export const SPENT_CREDITS = 2;
export const SPENT_UNITS = 3;
export const SPENT_BUILDINGS = 4;
export const SPENT_ON_UNITS = 5;
export const SPENT_ON_BUILDINGS = 6;
export const SPENT_ON_OTHER = 7;
export const SPENT_STRIDE = 8;
/** The row of what nobody in particular in army `t` paid for. */
export const SPENT_NOBODY = (t: number): number => STAT_SEATS + t;

export const EV_CIVILIAN = 26;
/** a = team, b = paratroop squads now waiting in reserve. */
export const EV_RESERVE = 27;
/** a = the plane, b = squads aboard: it has come over the edge of the map. */
export const EV_PLANE = 28;
/** a = where (see packPoint), b = team | squads << 8: the paratroops are out. */
export const EV_PARADROP = 29;
/** A flare has burst over a point: (packed point, ticks it burns). */
export const EV_FLARE = 30;
/**
 * a = the jet, b = strike | team << 4: an air strike (I7, see src/sim/air.ts) has come over
 * the edge of the map. Strike is one of AIR_GUIDED, AIR_STICK, AIR_SWARM.
 */
export const EV_AIRSTRIKE = 36;
/**
 * A bomb or a diving munition is on its way down: a = where it lands (see packPoint),
 * b = strike | ticks until it lands << 4 | the jet that let it go << 12.
 */
export const EV_BOMB = 37;
/** a = cell, b = team: engineers felled the trees on a cell (decision 118). */
export const EV_FELL = 31;
/** a = building, b = 0 its ground floor has caught fire, 1 the fire has burnt out. */
export const EV_FIRE = 32;
/** a = the unit that sprang it, b = the enemy vehicle in the circle (or -1): an ambush opens fire (I6). */
export const EV_AMBUSH = 38;
/** A band of volunteers has joined the rebels (I8): a = town, b = team. */
export const EV_VOLUNTEERS = 39;
/** a = building, b = section (see sections.ts): that part of it has come down to its ground floor. */
export const EV_SECTION = 40;
/** Flares burning at once. */
export const MAX_FLARES = 16;
export const EV_CAMERA_LOST = 20; // a = camera slot, b = team: pulled down by the enemy

/** A map position squeezed into one event integer: to 1/64 of a unit (1/32 on large ground). */
const POINT_SHIFT = ROW_SHIFT - 4;
const POINT_UNIT = 1 << (FP_SHIFT - POINT_SHIFT);
export function packPoint(x: number, y: number): number {
  return (x >> POINT_SHIFT) | ((y >> POINT_SHIFT) << 16) | 0;
}
export function unpackX(p: number): number {
  return (p & 0xffff) / POINT_UNIT;
}
export function unpackY(p: number): number {
  return (p >>> 16) / POINT_UNIT;
}

/**
 * Structure-of-arrays world state. An entity is an index in [0, count).
 * Everything that affects the simulation lives here and is covered by hashWorld().
 */
export interface World {
  /** The battlefield. Owned by this world: structures on it are destroyed and repaired. */
  map: GameMap;
  tick: number;
  /** High-water mark: every slot in [0, count) is free, alive or a wreck. */
  count: number;
  groupCount: number;
  rng: Uint32Array;
  posX: Int32Array;
  posY: Int32Array;
  velX: Int32Array;
  velY: Int32Array;
  targetX: Int32Array;
  targetY: Int32Array;
  speed: Int32Array;
  group: Uint16Array;
  team: Uint8Array;
  flags: Uint16Array;
  state: Uint8Array;
  kind: Uint8Array;
  hp: Int16Array;
  /** Alive: ticks until the weapon is ready. Wreck: ticks until the wreck is cleared. */
  cooldown: Int16Array;
  /** Entity being attacked, or NO_TARGET. */
  attack: Int32Array;
  /** Speed while following a move order: the slowest of the group, so it stays together. */
  orderSpeed: Int32Array;
  /** Flowfield (index into the field arrays) the unit follows for its move order, or -1. */
  path: Int16Array;
  /** Goal cell of the unit's move order: where its flowfield leads. */
  goal: Int32Array;
  /** Building the unit is inside, or -1. */
  inside: Int16Array;
  /** Structure a garrison or siege order refers to (see FLAG_GARRISON, FLAG_SIEGE). */
  orderStruct: Int16Array;
  /** Tick until which a garrisoned unit that fired can be seen from afar. */
  reveal: Int32Array;
  /** 1 while the unit has a line of sight to its target. */
  los: Uint8Array;
  /** Which way the hull points: a unit vector in Q10. Decides which armour a hit meets. */
  faceX: Int16Array;
  faceY: Int16Array;
  /** Vehicle this squad rides in, or -1. A carried unit is out of play until it dismounts. */
  carrier: Int32Array;
  /** Squads aboard this vehicle. */
  load: Uint8Array;
  /** Carrier a boarding order refers to (see FLAG_BOARD). */
  orderUnit: Int32Array;
  /** Point a bombardment order is aimed at (see FLAG_BOMBARD). */
  aimX: Int32Array;
  aimY: Int32Array;
  /**
   * Tick until which the enemy knows where this unit is: someone has it in sight, or it is
   * a gun that fired. Indirect fire needs this. One value per unit, so with three armies
   * what one enemy spots the other knows too.
   */
  spotted: Int32Array;
  /** Shells in flight: where and when each lands, who fired it (unit, type, army). */
  shellCount: number;
  shX: Int32Array;
  shY: Int32Array;
  shTick: Int32Array;
  shOwner: Int32Array;
  shKind: Uint8Array;
  shSmoke: Uint8Array;
  /** Cells with smoke in them (the times are in the map, see GameMap.smoke). */
  smokeCount: number;
  smokeCells: Int32Array;
  /**
   * 1 for a drone inside an enemy jammer's bubble. Recomputed from positions at the start
   * of every tick before anything reads it, so it is not part of the hash.
   */
  jammed: Uint8Array;
  /**
   * Per unit: the tick from which a strike drone may next hit it (see STRIKE_RING). Open
   * for STRIKE_WINDOW_TICKS from then; before and after, nothing dives on it.
   */
  strikeAt: Int32Array;
  /**
   * Surveillance cameras, one per slot: owner (-1 = free slot), position, and the tick
   * until which the enemy knows where it is. `camBlind` is recomputed every tick.
   */
  camTeam: Int8Array;
  camX: Int32Array;
  camY: Int32Array;
  camSeen: Int32Array;
  camBlind: Uint8Array;
  /** Structures: health (0 or less = destroyed), repair work done, occupants and their team. */
  sHp: Int32Array;
  /**
   * Buildings: what is left of the wall on each of the four faces (see FACE_* in the map).
   * Direct fire breaks the face it hits; a breached face protects nobody behind it.
   */
  sWall: Int32Array;
  /**
   * Buildings (see collapse.ts): what is left of the ground floor, a share of the same
   * health; the fire (0 none, the tick it caught plus one, FIRE_OUT burnt out); and how a
   * building that is down came down (FELL_*).
   */
  sGround: Int32Array;
  sFire: Int32Array;
  sFell: Uint8Array;
  /**
   * Buildings: where the damage landed, SCAR_CELLS sections each (see scars.ts). Since
   * Revolution II it decides which part of the building comes down, and is in the hash.
   */
  sScar: Uint16Array;
  /** Buildings: storeys each of those sections has lost (see sections.ts). */
  sLoss: Uint8Array;
  sRepair: Int32Array;
  /** Per building: work-ticks of fortification done (FORT_TICKS in urban.ts = fortified). */
  sFort: Uint16Array;
  sOcc: Uint8Array;
  sOccTeam: Uint8Array;
  /** Towns: owner (or NO_TEAM), the team capturing it and how far it has got. */
  townOwner: Uint8Array;
  /** Civilians at home in each town; kept only in a game with rebels in it (rebels.ts). */
  townFolk: Uint16Array;
  townCapturer: Uint8Array;
  townProgress: Int16Array;
  /** Credits per team: paid by held towns, spent on technology and the advanced units. */
  credits: Int32Array;
  /** Supplies and fuel per team: hauled in by trucks, spent on everything. */
  supplies: Int32Array;
  fuel: Int32Array;
  /** Technology tier per team, 1 to 3. */
  tier: Uint8Array;
  /** Units a team has and may have (recounted once a second, raised by each new unit). */
  pop: Int32Array;
  popCap: Int32Array;
  /** Slots for the additional columns in solo campaign battles. */
  campaignCapacity?: number;
  /**
   * Air (see src/sim/air.ts). Per team: paratroop squads waiting off the map, helicopters
   * flying and what its helipads hold (both counted once a second, like `pop`).
   */
  paraReserve: Int32Array;
  /** Per team: the tick its next air strike can be called (I7). */
  airStrikeAt: Int32Array;
  helis: Int32Array;
  heliCap: Int32Array;
  /** What is left at each resource site. */
  siteStock: Int32Array;
  /**
   * Base buildings (structures of kind S_BASE): owner, type, construction work done, the
   * production queue (unit types, or TIER_ITEM), work done on its first entry, rally point.
   */
  sTeam: Uint8Array;
  sType: Uint8Array;
  sBuild: Int32Array;
  sQueue: Uint8Array;
  sQueueLen: Uint8Array;
  /** 1 while the building re-queues `sLast` whenever its queue is empty. */
  sRepeat: Uint8Array;
  /** Unit type last queued here (255 = none), for repeat. */
  sLast: Uint8Array;
  sProgress: Int32Array;
  sRallyX: Int32Array;
  sRallyY: Int32Array;
  /**
   * The war production centre, per team and unit kind (index team * KIND_SLOTS + kind):
   * units on bulk order and not yet on a factory's queue, the number to keep in the field
   * (0 = no standing order), and where new ones go (DEST_*).
   */
  orders: Int16Array;
  keep: Int16Array;
  dest: Uint8Array;
  /** Per team: whose turn it is among the kinds on order, and how long it has waited for money. */
  orderTurn: Uint8Array;
  orderWait: Uint8Array;
  /**
   * Sub-commanders. Per unit: the commander it answers to (-1 = the player). Per team and
   * commander (index team * MAX_COMMANDERS + slot): the mission, where it is to be carried
   * out, where the troops stood when it was given (the other end of a patrol), CF_* flags
   * and a counter that goes up with every new mission. `cEst` is its establishment per
   * kind (that index * KIND_SLOTS + kind): what it is to be kept at.
   */
  cmdr: Int8Array;
  cMission: Uint8Array;
  cX: Int32Array;
  cY: Int32Array;
  cAX: Int32Array;
  cAY: Int32Array;
  cFlags: Uint8Array;
  /**
   * Night (decision 113): 1 when the battle is fought in the dark. Ground troops then see
   * 60% as far, except what is lit: who has just fired, who stands under a flare or beside
   * a burning wreck. `lit` is per unit, refreshed a few times a second.
   */
  night: number;
  /** The weather (units.ts WEATHER_*): 0, clear, unless the game set another. */
  weather: number;
  /** Faction of each army (factions.ts). 0, the plain table, unless the game set one. */
  faction: Uint8Array;
  lit: Uint8Array;
  flareCount: number;
  flareX: Int32Array;
  flareY: Int32Array;
  flareUntil: Int32Array;
  cSeq: Uint16Array;
  cEst: Int16Array;
  /**
   * Logistics (see src/sim/logistics.ts). Per unit: seconds of rations left. Per team and
   * 16-unit square: 1 where the army is in supply; worked out from the rest of the world
   * once a second (`supplyTick` is when, -1 = never), so not part of the hash.
   */
  ration: Uint8Array;
  /** Until which tick the unit is pinned by machine-gun fire (see PIN_TICKS); 0 = never was. */
  pinned: Int32Array;
  /**
   * Nerve (src/sim/nerve.ts, the large ground only): how rattled each squad is, until which
   * tick it is broken and running, and where the last fire at it came from.
   */
  stress: Int16Array;
  broken: Int32Array;
  threatX: Int32Array;
  threatY: Int32Array;
  /**
   * 1: up on the roof of the building it is in, or going up when it gets in (I6, the Roof
   * order). Counts only while the building still has a roof (see onRoof in the sim).
   */
  roof: Uint8Array;
  /** The circle an ambush waits on (STANCE_AMBUSH): centre and radius. */
  ambX: Int32Array;
  ambY: Int32Array;
  ambR: Int32Array;
  supplyMap: Uint8Array;
  supplyTick: number;
  /**
   * Routes: way points queued behind a move (Shift + right click). Per unit the route it
   * is on (0 = none); the routes themselves in the order they were made.
   */
  routeOf: Int32Array;
  routes: Route[];
  routeSeq: number;
  /** Trucks: the job, the site and the building it refers to, the load and a timer. */
  job: Uint8Array;
  jobSite: Int16Array;
  jobStruct: Int16Array;
  cargo: Int16Array;
  cargoKind: Uint8Array;
  jobTimer: Int16Array;
  /**
   * Trucks: the buildings to work on after the one in hand, BUILD_QUEUE slots a truck,
   * and how many of them are filled.
   */
  buildNext: Int16Array;
  buildLen: Uint8Array;
  /** STANCE_*. Unlike an order, a stance stays until it is changed. */
  stance: Uint8Array;
  /** How the unit is told to move (SHAPE_* in formations.ts). 0, Auto, until it is changed. */
  shape: Uint8Array;
  /**
   * Keeping station on a march (formations.ts). `march` is the number of the move order the
   * unit is on (0: none, or one that keeps no shape); `lead` the unit it keeps station on,
   * or -1 for the guide and for anyone on its own; `berth` how (BERTH_*), with `offA` and
   * `offB` the place relative to the lead. Only units of the same march follow each other.
   */
  march: Int32Array;
  lead: Int32Array;
  berth: Uint8Array;
  offA: Int32Array;
  offB: Int32Array;
  /** The number the last shaped move order was given. */
  marchSeq: number;
  /** Builders: the cell of the field work a JOB_WORK refers to. */
  jobCell: Int32Array;
  /**
   * Field works (see src/sim/works.ts), one per cell: the cells in the order they were
   * planned, and per cell the kind (0 = none), the owner, the health and the work done.
   * A work is planned (paid for, without effect) until its work is done; then it is
   * stamped into the terrain of the map.
   */
  workCount: number;
  workCells: Int32Array;
  wKind: Uint8Array;
  wTeam: Uint8Array;
  wHp: Int16Array;
  wBuild: Int16Array;
  /** Where each cell is in `workCells`. */
  wIndex: Int32Array;
  /** Counts changes to the field works, for whoever draws them. Not part of the state. */
  worksRev: number;
  /** Cells whose trees engineers have felled, in the order they came down. */
  felled: Int32Array;
  felledCount: number;
  /**
   * Civilians (see src/sim/civilians.ts): where each is, what it is doing, the house it
   * lives in; how many each army has killed and how many got away; per square of the map
   * the tick until which there is shooting there. `civField` is the way to the edge of
   * the map, worked out from the map every so often (`civFieldAt`); it is not hashed.
   */
  civCount: number;
  civX: Int32Array;
  civY: Int32Array;
  civState: Uint8Array;
  civHome: Int16Array;
  civKilled: Int32Array;
  civEscaped: number;
  /** The score: see STAT_*. */
  stats: Int32Array;
  /** Per unit: the player of a shared army who last gave it an order himself, or NO_SEAT. */
  seat: Uint8Array;
  /**
   * Per unit: the player of a shared army whose it is, or NO_SEAT while it is nobody's in
   * particular (decision 146). A unit is born to the player whose role covers its kind;
   * one that is nobody's becomes his who first orders it himself; after that only a
   * hand-over (CMD_GIVE) moves it. It decides nothing in the rules: any player of the army
   * may order any of its units. It follows from the orders, so it is not in the hash.
   */
  owner: Uint8Array;
  /** Who spent what: rows of SPENT_STRIDE, see SPENT_*. Not in the hash. */
  spent: Int32Array;
  /** The seat whose command is being carried out now, NO_SEAT between commands. */
  payer: number;
  /** Per place on a factory queue: the seat that paid for it, so a refund goes back to him. */
  sQueueBy: Uint8Array;
  /** Per building: the seat who put it on repeat; he pays for what it builds again. */
  sRepeatBy: Uint8Array;
  /** Per seat and kind: units he put on bulk order that no factory has taken yet. */
  orderBy: Int16Array;
  /** Per army and kind: the seat who set the standing order ("keep N"). */
  keepBy: Uint8Array;
  /** By seat: the army the player commands (-1: nobody sits there), and his role now. */
  seatArmy: Int8Array;
  duty: Uint8Array;
  /** Counts the units shared out between players with the same role, to take turns. */
  dutyTurn: number;
  /**
   * Per unit: the tick it came into the world on. Ids are used again after a death; this is
   * how an order tells the unit a player meant from one that has taken its number since
   * (`admit` in guard.ts). Follows from the rest of the world, so it is not in the hash.
   */
  born: Int32Array;
  /** Orders refused or cut down by the ownership check so far (not in the hash). */
  refused: number;
  danger: Int32Array;
  civField: Uint16Array | null;
  civFieldAt: number;
  /** Flowfields for move orders: goal cell (-1 = unused), movement class, cost-to-goal. */
  fieldGoal: Int32Array;
  fieldClass: Uint8Array;
  /**
   * Set on every field when the ground changed after it was built. A stale field is still
   * followed (a route seldom changes much when one house falls) and rebuilt only when a unit
   * on it finds its next step blocked or reaches its end (see steer).
   */
  fieldStale: Uint8Array;
  /** How far each field's search has gone: costs up to this are final (see growField). */
  fieldSettled: Int32Array;
  /** The ground changed this tick (a structure fell or was rebuilt, trees were felled). */
  groundChanged: boolean;
  /** Only field works changed this tick: the cheaper update of passability will do. */
  worksChanged: boolean;
  /** A base building or blocking work went up this tick: whoever stands on it steps off. */
  plotTaken: boolean;
  fieldDist: (Uint16Array | null)[];
  /** Tick on which every field slot was found in use (no more are tried that tick). */
  fieldsFullTick: number;
  /** Flowfields built this tick, and which tick that is: a few a tick at most (see acquireField). */
  fieldsBuilt: number;
  fieldsBuiltTick: number;
  /** Per team and class: cost to the nearest enemy, the tick it was built and last needed. */
  chaseDist: (Uint16Array | null)[];
  chaseBuilt: Int32Array;
  chaseWanted: Int32Array;
  /**
   * Events of the ticks since the consumer last emptied this (see EV_*). Output only:
   * never read by the sim and not part of the hashed state.
   */
  events: number[];
}

export function createWorld(seed: number, map: GameMap = generateMap(seed)): World {
  const world: World = {
    map,
    tick: 0,
    count: 0,
    groupCount: 0,
    rng: new Uint32Array(1),
    posX: new Int32Array(MAX_UNITS),
    posY: new Int32Array(MAX_UNITS),
    velX: new Int32Array(MAX_UNITS),
    velY: new Int32Array(MAX_UNITS),
    targetX: new Int32Array(MAX_UNITS),
    targetY: new Int32Array(MAX_UNITS),
    speed: new Int32Array(MAX_UNITS),
    group: new Uint16Array(MAX_UNITS),
    team: new Uint8Array(MAX_UNITS),
    flags: new Uint16Array(MAX_UNITS),
    state: new Uint8Array(MAX_UNITS),
    kind: new Uint8Array(MAX_UNITS),
    hp: new Int16Array(MAX_UNITS),
    cooldown: new Int16Array(MAX_UNITS),
    attack: new Int32Array(MAX_UNITS),
    orderSpeed: new Int32Array(MAX_UNITS),
    path: new Int16Array(MAX_UNITS).fill(-1),
    goal: new Int32Array(MAX_UNITS),
    inside: new Int16Array(MAX_UNITS).fill(-1),
    orderStruct: new Int16Array(MAX_UNITS).fill(-1),
    reveal: new Int32Array(MAX_UNITS),
    los: new Uint8Array(MAX_UNITS),
    faceX: new Int16Array(MAX_UNITS),
    faceY: new Int16Array(MAX_UNITS),
    carrier: new Int32Array(MAX_UNITS).fill(-1),
    load: new Uint8Array(MAX_UNITS),
    orderUnit: new Int32Array(MAX_UNITS).fill(-1),
    aimX: new Int32Array(MAX_UNITS),
    aimY: new Int32Array(MAX_UNITS),
    spotted: new Int32Array(MAX_UNITS),
    shellCount: 0,
    shX: new Int32Array(MAX_SHELLS),
    shY: new Int32Array(MAX_SHELLS),
    shTick: new Int32Array(MAX_SHELLS),
    shOwner: new Int32Array(MAX_SHELLS),
    shKind: new Uint8Array(MAX_SHELLS),
    shSmoke: new Uint8Array(MAX_SHELLS),
    smokeCount: 0,
    smokeCells: new Int32Array(MAX_SMOKE),
    jammed: new Uint8Array(MAX_UNITS),
    strikeAt: new Int32Array(MAX_UNITS),
    camTeam: new Int8Array(MAX_CAMERAS).fill(-1),
    camX: new Int32Array(MAX_CAMERAS),
    camY: new Int32Array(MAX_CAMERAS),
    camSeen: new Int32Array(MAX_CAMERAS),
    camBlind: new Uint8Array(MAX_CAMERAS),
    sHp: map.sMaxHp.slice(),
    sWall: new Int32Array(MAX_STRUCTS * 4),
    sGround: new Int32Array(MAX_STRUCTS),
    sFire: new Int32Array(MAX_STRUCTS),
    sFell: new Uint8Array(MAX_STRUCTS),
    sScar: new Uint16Array(MAX_STRUCTS * SCAR_CELLS),
    sLoss: new Uint8Array(MAX_STRUCTS * SCAR_CELLS),
    sRepair: new Int32Array(MAX_STRUCTS),
    sFort: new Uint16Array(MAX_STRUCTS),
    sOcc: new Uint8Array(MAX_STRUCTS),
    sOccTeam: new Uint8Array(MAX_STRUCTS),
    townOwner: new Uint8Array(MAX_TOWNS).fill(NO_TEAM),
    townFolk: new Uint16Array(MAX_TOWNS),
    townCapturer: new Uint8Array(MAX_TOWNS).fill(NO_TEAM),
    townProgress: new Int16Array(MAX_TOWNS),
    credits: new Int32Array(MAX_TEAMS),
    supplies: new Int32Array(MAX_TEAMS).fill(LARGE ? 1200 : 400),
    fuel: new Int32Array(MAX_TEAMS).fill(LARGE ? 400 : 150),
    tier: new Uint8Array(MAX_TEAMS).fill(1),
    pop: new Int32Array(MAX_TEAMS),
    popCap: new Int32Array(MAX_TEAMS),
    paraReserve: new Int32Array(MAX_TEAMS),
    airStrikeAt: new Int32Array(MAX_TEAMS),
    helis: new Int32Array(MAX_TEAMS),
    heliCap: new Int32Array(MAX_TEAMS),
    siteStock: map.siteStock.slice(),
    sTeam: new Uint8Array(MAX_STRUCTS).fill(NO_TEAM),
    sType: new Uint8Array(MAX_STRUCTS),
    sBuild: new Int32Array(MAX_STRUCTS),
    sQueue: new Uint8Array(MAX_STRUCTS * QUEUE_MAX),
    sQueueLen: new Uint8Array(MAX_STRUCTS),
    sRepeat: new Uint8Array(MAX_STRUCTS),
    sLast: new Uint8Array(MAX_STRUCTS).fill(255),
    sProgress: new Int32Array(MAX_STRUCTS),
    sRallyX: new Int32Array(MAX_STRUCTS),
    sRallyY: new Int32Array(MAX_STRUCTS),
    orders: new Int16Array(MAX_TEAMS * KIND_SLOTS),
    keep: new Int16Array(MAX_TEAMS * KIND_SLOTS),
    dest: new Uint8Array(MAX_TEAMS * KIND_SLOTS),
    orderTurn: new Uint8Array(MAX_TEAMS),
    orderWait: new Uint8Array(MAX_TEAMS),
    cmdr: new Int8Array(MAX_UNITS).fill(-1),
    cMission: new Uint8Array(MAX_TEAMS * MAX_COMMANDERS),
    cX: new Int32Array(MAX_TEAMS * MAX_COMMANDERS),
    cY: new Int32Array(MAX_TEAMS * MAX_COMMANDERS),
    cAX: new Int32Array(MAX_TEAMS * MAX_COMMANDERS),
    cAY: new Int32Array(MAX_TEAMS * MAX_COMMANDERS),
    cFlags: new Uint8Array(MAX_TEAMS * MAX_COMMANDERS),
    night: 0,
    weather: 0,
    faction: new Uint8Array(MAX_TEAMS),
    lit: new Uint8Array(MAX_UNITS),
    flareCount: 0,
    flareX: new Int32Array(MAX_FLARES),
    flareY: new Int32Array(MAX_FLARES),
    flareUntil: new Int32Array(MAX_FLARES),
    cSeq: new Uint16Array(MAX_TEAMS * MAX_COMMANDERS),
    cEst: new Int16Array(MAX_TEAMS * MAX_COMMANDERS * KIND_SLOTS),
    ration: new Uint8Array(MAX_UNITS),
    pinned: new Int32Array(MAX_UNITS),
    stress: new Int16Array(MAX_UNITS),
    broken: new Int32Array(MAX_UNITS),
    threatX: new Int32Array(MAX_UNITS),
    threatY: new Int32Array(MAX_UNITS),
    roof: new Uint8Array(MAX_UNITS),
    ambX: new Int32Array(MAX_UNITS),
    ambY: new Int32Array(MAX_UNITS),
    ambR: new Int32Array(MAX_UNITS),
    supplyMap: new Uint8Array(MAX_TEAMS * (MAP_CELLS >> 2) * (MAP_CELLS >> 2)),
    supplyTick: -1,
    routeOf: new Int32Array(MAX_UNITS),
    routes: [],
    routeSeq: 0,
    job: new Uint8Array(MAX_UNITS),
    jobSite: new Int16Array(MAX_UNITS),
    jobStruct: new Int16Array(MAX_UNITS),
    cargo: new Int16Array(MAX_UNITS),
    cargoKind: new Uint8Array(MAX_UNITS),
    jobTimer: new Int16Array(MAX_UNITS),
    buildNext: new Int16Array(MAX_UNITS * BUILD_QUEUE),
    buildLen: new Uint8Array(MAX_UNITS),
    stance: new Uint8Array(MAX_UNITS),
    shape: new Uint8Array(MAX_UNITS),
    march: new Int32Array(MAX_UNITS),
    lead: new Int32Array(MAX_UNITS).fill(-1),
    berth: new Uint8Array(MAX_UNITS),
    offA: new Int32Array(MAX_UNITS),
    offB: new Int32Array(MAX_UNITS),
    marchSeq: 0,
    jobCell: new Int32Array(MAX_UNITS),
    workCount: 0,
    workCells: new Int32Array(MAX_WORKS),
    wKind: new Uint8Array(CELL_COUNT),
    wTeam: new Uint8Array(CELL_COUNT),
    wHp: new Int16Array(CELL_COUNT),
    wBuild: new Int16Array(CELL_COUNT),
    wIndex: new Int32Array(CELL_COUNT),
    worksRev: 0,
    felled: new Int32Array(CELL_COUNT),
    felledCount: 0,
    civCount: 0,
    civX: new Int32Array(MAX_CIVILIANS),
    civY: new Int32Array(MAX_CIVILIANS),
    civState: new Uint8Array(MAX_CIVILIANS),
    civHome: new Int16Array(MAX_CIVILIANS),
    civKilled: new Int32Array(MAX_TEAMS),
    civEscaped: 0,
    stats: new Int32Array(STATS),
    seat: new Uint8Array(MAX_UNITS).fill(NO_SEAT),
    owner: new Uint8Array(MAX_UNITS).fill(NO_SEAT),
    spent: new Int32Array((STAT_SEATS + MAX_TEAMS) * SPENT_STRIDE),
    payer: NO_SEAT,
    sQueueBy: new Uint8Array(MAX_STRUCTS * QUEUE_MAX).fill(NO_SEAT),
    sRepeatBy: new Uint8Array(MAX_STRUCTS).fill(NO_SEAT),
    orderBy: new Int16Array(STAT_SEATS * KIND_SLOTS),
    keepBy: new Uint8Array(MAX_TEAMS * KIND_SLOTS).fill(NO_SEAT),
    seatArmy: new Int8Array(STAT_SEATS).fill(-1),
    duty: new Uint8Array(STAT_SEATS),
    dutyTurn: 0,
    born: new Int32Array(MAX_UNITS),
    refused: 0,
    danger: new Int32Array(DANGER_DIM * DANGER_DIM),
    civField: null,
    civFieldAt: 0,
    fieldGoal: new Int32Array(MAX_FIELDS).fill(-1),
    fieldClass: new Uint8Array(MAX_FIELDS),
    fieldStale: new Uint8Array(MAX_FIELDS),
    fieldSettled: new Int32Array(MAX_FIELDS),
    groundChanged: false,
    worksChanged: false,
    plotTaken: false,
    fieldDist: new Array<Uint16Array | null>(MAX_FIELDS).fill(null),
    fieldsFullTick: -1,
    fieldsBuilt: 0,
    fieldsBuiltTick: -1,
    chaseDist: new Array<Uint16Array | null>(CHASE_FIELDS).fill(null),
    chaseBuilt: new Int32Array(CHASE_FIELDS).fill(-1),
    chaseWanted: new Int32Array(CHASE_FIELDS).fill(-1000),
    events: [],
  };
  for (let s = 0; s < map.structCount; s++) {
    if (map.sKind[s] !== S_BUILDING) continue;
    for (let f = 0; f < 4; f++) world.sWall[4 * s + f] = wallMax(map, s, f);
    world.sGround[s] = groundMax(map, s);
  }
  seedRng(world.rng, seed);
  placeCivilians(world, seed);
  return world;
}

/** Buildings a truck can have waiting behind the one it is at work on. */
export const BUILD_QUEUE = 8;

/** The most way points one route holds; more are refused. */
export const ROUTE_MAX = 16;

/** Way points queued behind the move a body of units is making. */
export interface Route {
  id: number;
  /** Who is on it. A unit given any other order has left it (see World.routeOf). */
  units: number[];
  /** The way points still to come: attack-move (1) or move (0), x, y, for each. */
  pts: number[];
  /** Where the leg it is on ends. */
  curX: number;
  curY: number;
  /** The tick at which half of it had finished the leg, or -1. */
  half: number;
}

/** How many armies the hash always covered (see hashWorld). */
const OLD_TEAMS = 3;

/** FNV-1a over the full live state. Equal hashes on two machines means they are in sync. */
export function hashWorld(w: World): number {
  let h = 0x811c9dc5;
  const mix = (v: number) => {
    h = Math.imul(h ^ (v & 0xff), 0x01000193);
    h = Math.imul(h ^ ((v >>> 8) & 0xff), 0x01000193);
    h = Math.imul(h ^ ((v >>> 16) & 0xff), 0x01000193);
    h = Math.imul(h ^ (v >>> 24), 0x01000193);
  };
  mix(w.tick);
  mix(w.count);
  mix(w.groupCount);
  mix(w.rng[0]);
  mix(w.map.hash);
  mix(w.fieldsFullTick);
  for (let f = 0; f < MAX_FIELDS; f++)
    mix(w.fieldGoal[f] ^ (w.fieldClass[f] << 24) ^ (w.fieldStale[f] << 30));
  for (let f = 0; f < OLD_TEAMS * CLASS_COUNT; f++)
    mix(w.chaseBuilt[f] ^ Math.imul(w.chaseWanted[f], 31));
  for (let c = 0; c < MAX_CAMERAS; c++) {
    if (w.camTeam[c] < 0) continue;
    mix(c ^ (w.camTeam[c] << 8));
    mix(w.camX[c]);
    mix(w.camY[c]);
    mix(w.camSeen[c]);
  }
  mix(w.map.structCount);
  for (let s = 0; s < w.map.structCount; s++) {
    mix(w.sHp[s]);
    mix(w.sRepair[s] ^ (w.sOcc[s] << 20) ^ (w.sOccTeam[s] << 28));
    mix(w.sFort[s]);
    if (w.map.sKind[s] === S_BUILDING) {
      for (let f = 0; f < 4; f++) mix(w.sWall[4 * s + f]);
      mix(w.sGround[s]);
      mix(w.sFire[s] ^ (w.sFell[s] << 30));
      // Whole buildings have neither scars nor lost storeys: nothing to mix for most.
      if (w.sHp[s] > 0 && w.sHp[s] < w.map.sMaxHp[s]) {
        const at = s * SCAR_CELLS;
        for (let c = 0; c < SCAR_CELLS; c += 2) mix(w.sScar[at + c] | (w.sScar[at + c + 1] << 16));
        for (let c = 0; c < SCAR_CELLS; c += 4) {
          mix(
            w.sLoss[at + c] |
              (w.sLoss[at + c + 1] << 8) |
              (w.sLoss[at + c + 2] << 16) |
              (w.sLoss[at + c + 3] << 24),
          );
        }
      }
    }
    if (w.sTeam[s] === NO_TEAM) continue;
    mix(w.map.sX[s] | (w.map.sY[s] << 8) | (w.sType[s] << 16) | (w.sTeam[s] << 24));
    mix(w.sBuild[s]);
    mix(w.sProgress[s] ^ (w.sQueueLen[s] << 24));
    mix(w.sRepeat[s] | (w.sLast[s] << 8));
    mix(w.sRallyX[s]);
    mix(w.sRallyY[s]);
    for (let q = 0; q < w.sQueueLen[s]; q++) mix(w.sQueue[s * QUEUE_MAX + q]);
  }
  for (let k = 0; k < w.map.siteCount; k++) mix(w.siteStock[k]);
  for (let t = 0; t < OLD_TEAMS; t++) {
    mix(w.supplies[t]);
    mix(w.fuel[t]);
    mix(w.tier[t] | (w.pop[t] << 8));
    mix(w.popCap[t]);
    mix(w.paraReserve[t] | (w.helis[t] << 8) | (w.heliCap[t] << 16));
  }
  for (let t = 0; t < w.map.townCount; t++) {
    mix(w.townOwner[t] | (w.townCapturer[t] << 8) | (w.townProgress[t] << 16));
  }
  for (let t = 0; t < OLD_TEAMS; t++) mix(w.credits[t]);
  for (let t = 0; t < OLD_TEAMS; t++) mix(w.orderTurn[t] | (w.orderWait[t] << 8));
  // Per-kind tables: the first OLD_KINDS of each row always, the rest only when they hold
  // something (the mortar, I6, came later), so that older hashes hold.
  const kindRow = (row: number): void => {
    for (let k = row * KIND_SLOTS; k < row * KIND_SLOTS + KIND_SLOTS; k++) {
      const v = (w.orders[k] & 0xffff) | (w.keep[k] << 16);
      if (k - row * KIND_SLOTS >= OLD_KINDS && v === 0 && w.dest[k] === 0) continue;
      mix(v);
      mix(w.dest[k]);
    }
  };
  const estRow = (row: number): void => {
    for (let k = row * KIND_SLOTS; k < row * KIND_SLOTS + KIND_SLOTS; k++) {
      if (k - row * KIND_SLOTS >= OLD_KINDS && w.cEst[k] === 0) continue;
      mix(w.cEst[k]);
    }
  };
  for (let t = 0; t < OLD_TEAMS; t++) kindRow(t);
  for (let c = 0; c < OLD_TEAMS * MAX_COMMANDERS; c++) {
    mix(w.cMission[c] | (w.cFlags[c] << 8) | (w.cSeq[c] << 16));
    mix(w.cX[c]);
    mix(w.cY[c]);
    mix(w.cAX[c]);
    mix(w.cAY[c]);
  }
  for (let c = 0; c < OLD_TEAMS * MAX_COMMANDERS; c++) estRow(c);
  mix(w.shellCount);
  for (let k = 0; k < w.shellCount; k++) {
    mix(w.shX[k]);
    mix(w.shY[k]);
    mix(w.shTick[k]);
    mix(w.shOwner[k] ^ (w.shKind[k] << 24) ^ (w.shSmoke[k] << 30));
  }
  // Only a game with factions has this, so the hash of one without is what it always was.
  for (let t = 0; t < MAX_TEAMS; t++) if (w.faction[t] !== 0) mix(0xfac0 ^ (t << 8) ^ w.faction[t]);
  // Only once an army has called an air strike (I7), so a game without one hashes as before.
  for (let t = 0; t < MAX_TEAMS; t++)
    if (w.airStrikeAt[t] !== 0) mix(0xa1f0 ^ (t << 8) ^ w.airStrikeAt[t]);
  // Only a battle in weather has this.
  if (w.weather !== 0) mix(0x3ea7 ^ (w.weather << 16));
  // Only a night battle has any of this, so a day's hash is what it always was.
  if (w.night !== 0) {
    mix(w.flareCount + 1);
    for (let k = 0; k < w.flareCount; k++) {
      mix(w.flareX[k]);
      mix(w.flareY[k]);
      mix(w.flareUntil[k]);
    }
  }
  mix(w.smokeCount);
  for (let k = 0; k < w.smokeCount; k++) {
    mix(w.smokeCells[k]);
    mix(w.map.smoke[w.smokeCells[k]]);
  }
  mix(w.workCount);
  for (let k = 0; k < w.workCount; k++) {
    const c = w.workCells[k];
    mix(c | (w.wKind[c] << 16) | (w.wTeam[c] << 24));
    mix((w.wHp[c] & 0xffff) | (w.wBuild[c] << 16));
  }
  // Only once something was felled, so that worlds without it hash as they always did.
  if (w.felledCount > 0) mix(w.felledCount ^ (w.felled[w.felledCount - 1] << 12));
  // Only in a game with rebels in it, so that the others hash as they always did.
  for (let t = 0; t < MAX_TOWNS; t++)
    if (w.townFolk[t] !== 0) mix(0xf01c ^ (t << 16) ^ w.townFolk[t]);
  mix(w.civCount ^ (w.civEscaped << 12));
  mix(w.civFieldAt);
  for (let t = 0; t < OLD_TEAMS; t++) mix(w.civKilled[t]);
  for (let k = 0; k < w.civCount; k++) {
    mix(w.civState[k] | (w.civHome[k] << 8));
    if (w.civState[k] !== CIV_FLEEING) continue;
    mix(w.civX[k]);
    mix(w.civY[k]);
  }
  for (let c = 0; c < DANGER_DIM * DANGER_DIM; c++)
    if (w.danger[c] > w.tick) mix(c ^ (w.danger[c] << 12));
  // The armies after the third (decision 124) are hashed only once they are in the game,
  // so that a game of two or three hashes as it always did.
  for (let t = OLD_TEAMS; t < MAX_TEAMS; t++) {
    if (w.pop[t] === 0 && w.popCap[t] === 0) continue;
    mix(0xa4000 ^ t);
    mix(w.supplies[t]);
    mix(w.fuel[t]);
    mix(w.tier[t] | (w.pop[t] << 8));
    mix(w.popCap[t]);
    mix(w.paraReserve[t] | (w.helis[t] << 8) | (w.heliCap[t] << 16));
    mix(w.credits[t]);
    mix(w.orderTurn[t] | (w.orderWait[t] << 8));
    mix(w.civKilled[t]);
    kindRow(t);
    for (let c = t * MAX_COMMANDERS; c < (t + 1) * MAX_COMMANDERS; c++) {
      mix(w.cMission[c] | (w.cFlags[c] << 8) | (w.cSeq[c] << 16));
      mix(w.cX[c]);
      mix(w.cY[c]);
      mix(w.cAX[c]);
      mix(w.cAY[c]);
      estRow(c);
    }
    for (let f = t * CLASS_COUNT; f < (t + 1) * CLASS_COUNT; f++) {
      mix(w.chaseBuilt[f] ^ Math.imul(w.chaseWanted[f], 31));
    }
  }
  const n = w.count;
  for (let i = 0; i < n; i++) {
    mix(w.jobCell[i] ^ (w.ration[i] << 24));
    mix(w.inside[i] ^ (w.orderStruct[i] << 12) ^ (w.los[i] << 28));
    mix(w.reveal[i] ^ (w.cmdr[i] << 24));
    mix(w.posX[i]);
    mix(w.posY[i]);
    mix(w.velX[i]);
    mix(w.velY[i]);
    mix(w.targetX[i]);
    mix(w.targetY[i]);
    mix(w.speed[i]);
    mix(w.group[i] | (w.team[i] << 16) | (w.load[i] << 24));
    mix(w.flags[i] ^ (w.carrier[i] << 16));
    mix((w.faceX[i] & 0xffff) | (w.faceY[i] << 16));
    mix(w.orderUnit[i]);
    mix(w.aimX[i]);
    mix(w.aimY[i]);
    mix(w.spotted[i]);
    mix(w.state[i] | (w.kind[i] << 8) | ((w.hp[i] & 0xffff) << 16));
    // (Pinned time left rides along, nothing when there is none: older hashes hold.)
    mix(w.cooldown[i] ^ (w.pinned[i] > w.tick ? (w.pinned[i] - w.tick) << 16 : 0));
    // (Nerve: always 0 on the small ground.)
    if (w.stress[i] !== 0) {
      mix(w.stress[i] ^ (w.broken[i] << 8));
      mix(w.threatX[i] ^ Math.imul(w.threatY[i], 31));
    }
    mix(w.attack[i]);
    mix(w.strikeAt[i]);
    mix(w.orderSpeed[i] ^ (w.path[i] << 20));
    mix(w.goal[i]);
    mix(w.job[i] | (w.stance[i] << 4) | (w.cargoKind[i] << 8) | (w.cargo[i] << 16));
    mix((w.jobSite[i] & 0xff) | ((w.jobStruct[i] & 0xfff) << 8) | (w.jobTimer[i] << 20));
    // (Only while a truck has a list, so that hashes taken before there were lists hold.)
    for (let q = 0; q < w.buildLen[i]; q++) mix(w.buildNext[i * BUILD_QUEUE + q] ^ (q << 16));
    // (Only a unit told how to move, or on a march that keeps a shape: older hashes hold.)
    if (w.shape[i] !== 0) mix(0x5a9e00 ^ w.shape[i]);
    // (Only on a roof or in an ambush (I6): older hashes hold.)
    if (w.roof[i] !== 0) mix(0x7e0f00 ^ w.roof[i]);
    if (w.stance[i] === STANCE_AMBUSH) {
      mix(w.ambX[i]);
      mix(w.ambY[i] ^ (w.ambR[i] << 16));
    }
    if (w.march[i] !== 0) {
      mix(w.march[i]);
      mix(w.lead[i] ^ (w.berth[i] << 28));
      mix(w.offA[i]);
      mix(w.offB[i]);
    }
  }
  // Routes are part of the hash only while there are any, so that every hash taken before
  // they existed still holds.
  for (const r of w.routes) {
    mix(r.id);
    mix(r.half);
    for (const u of r.units) mix(u ^ (w.routeOf[u] << 16));
    for (const v of r.pts) mix(v);
  }
  return h >>> 0;
}
