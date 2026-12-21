// The skirmish opponent. It is a player, not a part of the simulation: it reads the world
// and answers with the same commands a human gives (see decision 044), so everything it
// does a human could do, and in multiplayer every client can run it and stay in step.
//
// It knows what a player knows: the map, its own army, and of the enemy only what its
// units have in sight (plus a fading memory of what they saw). Integers only, its own
// random numbers, no clock: the same world always gets the same answer.
//
// Three layers, each run about once a second:
//   economy    trucks on sites, depots at new sites, buildings, technology
//   production what to build next, from the army it wants and the enemy it has seen
//   military   town garrisons, scouts, a reserve that answers alarms, and a field army
//              that picks an objective, picks the crossing to reach it by, and assaults
import { LARGE, ROW_SHIFT } from './size';
import { holder } from './hold';
import { FACTIONS, FACTION_REBEL, kindOf, pointsOf } from './factions';
import { hungryPoints } from './logistics';
import { AIR_STICK, AIR_SWARM, STRIKE_READY, strikeOf, strikeStatus } from './air';
import {
  CMD_AIRSTRIKE,
  CMD_ASSIST,
  CMD_ATTACK_MOVE,
  CMD_ATTACK_STRUCTURE,
  CMD_BOMBARD,
  CMD_BREACH,
  CMD_BUILD,
  CMD_FORTIFY,
  CMD_GARRISON,
  CMD_GATHER,
  CMD_LOAD,
  CMD_MOVE,
  CMD_OCCUPY,
  CMD_PARADROP,
  CMD_RALLY,
  CMD_RESEARCH,
  CMD_TRAIN,
  CMD_ENTRENCH,
  CMD_STOP,
  CMD_UNLOAD,
  CMD_ROOF,
  CMD_AMBUSH,
  type Command,
} from './commands';
import {
  BUILDINGS,
  B_BARRACKS,
  B_DEPOT,
  B_DRONES,
  B_HELIPAD,
  B_HQ,
  B_WORKS,
  MAX_TIER,
  POP_MAX,
  TIER_ITEM,
  TIER_PRICE,
  unitPrice,
  type Price,
} from './economy';
import { FP_SHIFT, clampInt, fx, isqrt } from './fixed';
import {
  CELL_FX,
  CELL_SHIFT,
  CLASS_AIR,
  CLASS_FOOT,
  CLASS_VEHICLE,
  MAP_CELLS,
  MAX_SITES,
  MAX_STRUCTS,
  MAX_TOWNS,
  SITE_FUEL,
  S_BASE,
  STAGE_GUTTED,
  S_BUILDING,
  T_BRIDGE,
  T_FORD,
  T_FOREST,
  T_OPEN,
  T_RUBBLE,
  T_SANDBAG,
  T_WATER,
  canPlace,
  findCell,
  type GameMap,
} from './map';
import { seedRng, nextInt } from './rng';
import {
  WORKS,
  WORK_BOMB,
  WORK_SANDBAG,
  WORK_TRAP,
  WORK_TRENCH,
  bars,
  WORK_WIRE,
  canBreach,
  canFortify,
  workStands,
} from './works';
import { concealed, stageOf, structDist2 } from './sim';
import { fortified } from './urban';
import {
  FLARE_TICKS,
  GARRISON_MAX,
  KINDS,
  KIND_AD,
  AA_AVOID,
  wide,
  KIND_ARTILLERY,
  KIND_ATGM,
  KIND_MORTAR,
  KIND_COUNT,
  KIND_DRONE,
  KIND_ENGINEER,
  KIND_EW,
  KIND_IFV,
  KIND_HELI,
  KIND_INFANTRY,
  KIND_LIFT,
  KIND_PARA,
  KIND_PLANE,
  PARA_PLANE_LOAD,
  KIND_RECON,
  KIND_STRIKE,
  KIND_TANK,
  KIND_TRUCK,
} from './units';
import {
  FLAG_BOARD,
  FLAG_BOMBARD,
  FLAG_FLARE,
  FLAG_BREACH,
  FLAG_GARRISON,
  FLAG_AMOVE,
  FLAG_MOVING,
  FLAG_SIEGE,
  FLAG_STORM,
  JOB_BUILD,
  JOB_NONE,
  MAP_SIZE,
  MAP_SIZE_FX,
  MAX_UNITS,
  NO_TARGET,
  MAX_TEAMS,
  NO_TEAM,
  QUEUE_MAX,
  STATE_ALIVE,
  STANCE_FREE,
  TICK_RATE,
  type World,
} from './world';

export type AiLevel = 'recruit' | 'easy' | 'normal' | 'hard';

/** What separates the difficulty levels. No level gets free resources or sees through fog. */
interface Tuning {
  /** Ticks between two rounds of thinking. */
  period: number;
  /** Most trucks it runs, and most production buildings it puts up. */
  trucks: number;
  factories: number;
  /** The largest force it keeps, in units of the unit limit, however many depots it has. */
  size: number;
  /** Entries it keeps on a production queue. */
  queue: number;
  /** Trucks it puts on one building site. */
  builders: number;
  /** Squads it wants in each of its towns at the start (the central one gets half more). */
  garrison: number;
  /** It attacks when its strength is this many percent of what it expects to meet. */
  ratio: number;
  /** No attack across the river before this tick, and none with less strength than this. */
  firstAttack: number;
  minArmy: number;
  /**
   * It breaks off when this many percent of the strength it set out with is left, or when
   * it is losing against more than `odds` tenths of its own strength.
   */
  breakOff: number;
  odds: number;
  /** First tick of raids on trucks and outlying depots (0 = never), and IFVs in a raiding party. */
  raids: number;
  raidParty: number;
  /**
   * Skirmishing (decision 101): small parties that go out to the enemy's forward places,
   * pick a fight and come home when it turns against them. How many may be out at once
   * (0 = none), the first tick, ticks between two setting out, and squads in a party.
   */
  probes: number;
  probeFrom: number;
  probeEvery: number;
  probeSize: number;
  /** Builds against what it has seen of the enemy. */
  counter: boolean;
  /** Lays smoke in front of a town it storms. */
  smoke: boolean;
  /** Engineer squads it keeps to put up field works (0 = it builds none). */
  sappers: number;
  /** Its belts get tank obstacles behind the wire. */
  traps: boolean;
  /** Houses a town it holds gets sandbagged and loopholed by its sappers (0 = none). */
  forts: number;
  /** Ticks it lets pass after an attack has come home before it sets out again. */
  rest: number;
  /** Towns beyond the one at its gate it puts a garrison in before its first attack. */
  reach: number;
  /** Its infantry rides to the attack in the carriers it has. */
  carriers: boolean;
  /** It orders new units only on every so-many-th think: a slow hand on the production line. */
  slow: number;
  /**
   * Ticks an intrusion must have lasted before its reserve moves against it (half that
   * for its own base): a slow commander notices late.
   */
  react: number;
  /** Most recon teams and recon drones it keeps, and ticks a drone spends over one place. */
  eyes: number;
  drones: number;
  patrol: number;
  /**
   * Concentrates its fire: strike drones pick the most valuable vehicle in reach and tanks
   * join the guns against a strongpoint. Without it, drones fly at whatever is nearest
   * and only the guns shell buildings.
   */
  focus: boolean;
  /** Ticks it leaves an objective alone after being beaten there (0 = it comes back at once, stronger). */
  sulk: number;
  /** Trucks it sends along behind an attack, so the army is still in supply when it arrives. */
  wagons: number;
  /**
   * The air (decision 106): attack helicopters it keeps (it builds a helipad for them),
   * paratroop squads it trains for one drop (0 = none), the first tick it drops them and
   * the ticks between two drops.
   */
  helis: number;
  paras: number;
  dropFrom: number;
  dropEvery: number;
  /**
   * Its men keep out of the open under enemy armour and gunships (decision 147): into
   * houses and ruins, from house to house, spread out where there is neither.
   */
  cover: boolean;
  /**
   * Air strikes (I7): the first tick it calls one, and the least it must expect to hit
   * (in POWER, a tank is 30) before it spends one. 0 = never.
   */
  strikeFrom: number;
  strikeWorth: number;
}

export const MINUTE = 60 * TICK_RATE;

export const AI_TUNING: Readonly<Record<AiLevel, Tuning>> = {
  // A sparring partner for learning the game: a small economy, a long quiet opening,
  // and an attack only with overwhelming numbers.
  recruit: {
    period: 80,
    trucks: 6,
    factories: 2,
    size: 70,
    queue: 1,
    builders: 1,
    garrison: 2,
    ratio: 300,
    firstAttack: 22 * MINUTE,
    minArmy: 300,
    breakOff: 55,
    odds: 24,
    raids: 0,
    raidParty: 4,
    probes: 0,
    probeFrom: 0,
    probeEvery: 0,
    probeSize: 0,
    counter: false,
    smoke: false,
    sappers: 0,
    traps: false,
    forts: 0,
    rest: 8 * MINUTE,
    reach: 0,
    carriers: false,
    slow: 5,
    react: 40 * TICK_RATE,
    eyes: 1,
    drones: 0,
    patrol: 120 * TICK_RATE,
    focus: false,
    sulk: 60 * MINUTE,
    wagons: 0,
    helis: 0,
    paras: 0,
    dropFrom: 0,
    dropEvery: 0,
    cover: false,
    strikeFrom: 0,
    strikeWorth: 0,
  },
  // Decision 070: Fabio found this level too hard. It now keeps a small army, holds only
  // its gate town and one more until it has attacked once, attacks late with what its
  // carriers can lift, and waits five minutes between attacks.
  // Decision 073: still unbeaten, so it also plays worse, not just smaller: it notices an
  // intrusion late, keeps one recon team and one slow drone, does not concentrate its
  // fire, and leaves a place where it was beaten alone for twenty minutes.
  easy: {
    period: 60,
    trucks: 7,
    factories: 2,
    size: 110,
    queue: 1,
    builders: 1,
    garrison: 2,
    ratio: 260,
    firstAttack: 24 * MINUTE,
    minArmy: 260,
    breakOff: 55,
    odds: 22,
    raids: 0,
    raidParty: 4,
    probes: 1,
    probeFrom: 10 * MINUTE,
    probeEvery: 4 * MINUTE,
    probeSize: 3,
    counter: false,
    smoke: false,
    sappers: 1,
    traps: false,
    forts: 0,
    rest: 5 * MINUTE,
    reach: 1,
    carriers: true,
    slow: 3,
    react: 24 * TICK_RATE,
    eyes: 1,
    drones: 1,
    patrol: 90 * TICK_RATE,
    focus: false,
    sulk: 20 * MINUTE,
    wagons: 1,
    helis: 0,
    paras: 0,
    dropFrom: 0,
    dropEvery: 0,
    cover: false,
    strikeFrom: 0,
    strikeWorth: 0,
  },
  // Decision 096: Fabio's group found this level far too hard. It had been the computer at
  // full stretch (an army at the 800 point cap by minute 20, seven times easy's), which left
  // no step between easy and hard. It is now the middle: an army about three times easy's,
  // a first attack at minute 16, a pause between attacks, and a short delay before it
  // answers an intrusion. It still plays properly: counters, raids, focus fire, field works.
  normal: {
    period: 30,
    trucks: 14,
    factories: 5,
    size: 320,
    queue: 2,
    builders: 2,
    garrison: 3,
    ratio: 200,
    firstAttack: 16 * MINUTE,
    minArmy: 240,
    breakOff: 50,
    odds: 17,
    raids: 18 * MINUTE,
    raidParty: 4,
    probes: 3,
    probeFrom: 6 * MINUTE,
    probeEvery: 90 * TICK_RATE,
    probeSize: 5,
    counter: true,
    smoke: false,
    sappers: 2,
    traps: true,
    forts: 2,
    rest: 5 * MINUTE,
    reach: 3,
    carriers: true,
    slow: 2,
    react: 8 * TICK_RATE,
    eyes: 2,
    drones: 2,
    patrol: 45 * TICK_RATE,
    focus: true,
    sulk: 6 * MINUTE,
    wagons: 2,
    helis: 2,
    paras: 4,
    dropFrom: 15 * MINUTE,
    dropEvery: 6 * MINUTE,
    cover: true,
    strikeFrom: 12 * MINUTE,
    strikeWorth: 45,
  },
  hard: {
    period: 20,
    trucks: 36,
    factories: 14,
    size: 800,
    queue: 2,
    builders: 3,
    garrison: 5,
    ratio: 150,
    firstAttack: 6 * MINUTE,
    minArmy: 220,
    breakOff: 45,
    odds: 11,
    raids: 7 * MINUTE,
    raidParty: 6,
    probes: 4,
    probeFrom: 3 * MINUTE,
    probeEvery: 45 * TICK_RATE,
    probeSize: 7,
    counter: true,
    smoke: true,
    sappers: 3,
    traps: true,
    forts: 5,
    rest: 2 * MINUTE,
    reach: 99,
    carriers: true,
    slow: 1,
    react: 0,
    eyes: 4,
    drones: 3,
    patrol: 30 * TICK_RATE,
    focus: true,
    sulk: 0,
    wagons: 3,
    helis: 3,
    paras: 8,
    dropFrom: 9 * MINUTE,
    dropEvery: 4 * MINUTE,
    cover: true,
    strikeFrom: 9 * MINUTE,
    strikeWorth: 36,
  },
};

/** The AI's own map of the battlefield: squares of 16 units. */
const CS = FP_SHIFT + 4;
const CD = MAP_SIZE >> 4;
const CC = CD * CD;

/** What a unit of each type is worth in a fight, roughly. Strength is this times health. */
export const POWER = [30, 8, 12, 16, 20, 2, 1, 10, 4, 2, 0, 6, 24, 2, 11, 0, 8];
/** Units that form the line of an attack; the rest follow behind it. */
export const LINE = KINDS.map(
  (k, i) => k.cls !== CLASS_AIR && !k.indirect && k.damage.some((d) => d > 0) && i !== KIND_TRUCK,
);
export const FOOT = (k: number) => k === KIND_INFANTRY || k === KIND_ATGM || k === KIND_PARA;

const R_NONE = -1;
const R_RESERVE = 0;
const R_ARMY = 1;
const R_RAID = 2;
const R_SCOUT = 3;
/** On the way from the reserve to the field army. */
const R_JOIN = 4;
/** Engineers kept back to put up field works. */
const R_SAPPER = 5;
/** A truck that follows the army instead of hauling: its supply line. */
const R_SUPPLY = 6;
/** Paratroops: on the ground behind the enemy's lines, with an objective of their own. */
const R_AIRBORNE = 7;
/** Skirmishing party k: R_PROBE + k (see Tuning.probes). Above every town's garrison. */
const R_PROBE = 100;
/** The most skirmishing parties any level keeps. They are forces 2 and up. */
const MAX_PROBES = 4;
/** A force that goes out, stings and comes home: the raid on the trucks, or a skirmishing party. */
const raiding = (role: number) => role === R_RAID || role >= R_PROBE;
/** Garrison of town t: R_TOWN + t. */
const R_TOWN = 8;

export const F_IDLE = 0;
export const F_MARCH = 1;
export const F_ASSAULT = 2;
export const F_RETREAT = 3;

export const OBJ_TOWN = 0;
export const OBJ_BASE = 1;
export const OBJ_POINT = 2;

export interface Objective {
  kind: number;
  /** Town, for OBJ_TOWN. */
  id: number;
  x: number;
  y: number;
}

/** A body of troops with one job: the field army, or a raiding party. */
export interface Force {
  role: number;
  state: number;
  /** Way points (x, y pairs) and the one it is heading for. */
  wps: number[];
  wp: number;
  /** Tick it entered its state, strength it set out with. */
  since: number;
  launch: number;
  obj: Objective | null;
  /** Thinks in a row without an enemy in sight at the objective. */
  quiet: number;
  smoked: boolean;
  /** Night: the tick before which it does not call for another flare. */
  flareAt: number;
  /** It has already changed its route once on this march. */
  turned: boolean;
  /** Objectives taken on this outing. */
  done: number;
  /** Carriers wait for the squads that are to ride until this tick. */
  boardUntil: number;
  /** Tick it first stood at its objective on this outing (0 = not yet). */
  arrived: number;
}

/** A way over the river: a ford, with its bridge if it has one. */
export interface Crossing {
  x: number;
  y: number;
  /** Where to form up on the west and on the east bank. */
  bankX: [number, number];
  bankY: [number, number];
  /** The settlement on each bank, or -1 for a bare ford. */
  town: [number, number];
}

interface Alarm {
  x: number;
  y: number;
  threat: number;
  base: boolean;
  town: number;
}

export interface Ai {
  team: number;
  enemy: number;
  /** The enemy's headquarters: when it falls the next army is the enemy (see setUp). */
  foeHq: number;
  level: AiLevel;
  tune: Tuning;
  rng: Uint32Array;
  ready: boolean;
  /** 0 = it holds the west bank, 1 = the east. `fwd` is the x direction toward the enemy. */
  side: number;
  fwd: number;
  homeX: number;
  homeY: number;
  hq: number;
  /** Where it believes the enemy headquarters stands. */
  foeX: number;
  foeY: number;
  crossings: Crossing[];
  /** The crossings are the map's lanes (no river). */
  lanes: boolean;
  /** The crossing its army last marched by, or -1. */
  armyLane: number;
  /** Per cell row: the cell column of the river, or -1. */
  riverX: Int16Array;
  /** Per town: its houses, the ones facing the crossing first. */
  houses: number[][];
  role: Int8Array;
  roleKind: Uint8Array;
  /** Scouts: the post they watch, and how far along the way there they are. */
  post: Int8Array;
  leg: Uint8Array;
  /** Enemy strength per square as last seen, and when the square was last looked at. */
  threat: Int32Array;
  seenAt: Int32Array;
  /** Enemy base buildings it has found. */
  known: Uint8Array;
  /** Per structure: the tick until which it believes the enemy is inside. */
  occupied: Int32Array;
  /** Enemy units of each type it remembers seeing at once. */
  foeMix: Int32Array;
  /** Enemy units in sight right now. */
  seen: number[];
  have: Int32Array;
  trucks: number[];
  fresh: number[];
  reserve: number[];
  joining: number[];
  scouts: number[];
  sappers: number[];
  /** Trucks following the army (see Tuning.wagons). */
  wagons: number[];
  garr: number[][];
  /** The field army, the raid on the trucks, then the skirmishing parties. */
  forces: Force[];
  members: number[][];
  stageX: number;
  stageY: number;
  alarm: Alarm | null;
  /** Tick on which the standing alarm was first raised (see Tuning.react). */
  alarmSince: number;
  /** Per town (and, last, the enemy base): no attack on it before this tick (see Tuning.sulk). */
  shun: Int32Array;
  /** Towns it has held (so losing one calls for a counter-attack). */
  held: Uint8Array;
  /** Per site: the tick until which it keeps its trucks away. */
  siteBad: Int32Array;
  /** Per site: trucks it will put on it (0 = not workable now). */
  siteCap: Int32Array;
  /** What it is saving for. */
  resS: number;
  resF: number;
  resC: number;
  lastAttack: number;
  lastRaid: number;
  lastProbe: number;
  /** No new attack before this tick (set when one is broken off). */
  restUntil: number;
  /** Per town (and, last, the enemy base): the strength that was not enough last time. */
  grudge: Int32Array;
  /** Enemy air defence it has seen lately: x, y, tick of the sighting, three numbers each. */
  aaSeen: number[];
  /** Enemy field works it has seen that still stand. */
  foeWorks: number;
  /** Per town, then per crossing: no new look at its field works before this tick. */
  fortAt: Int32Array;
  /** The rebels (I8): when it next looks for roads to lay bombs on. */
  bombAt: number;
  /** Per town: a cell of the sandbags it put up there, or -1. */
  nest: Int32Array;
  /** Field works it has ordered so far. */
  laid: number;
  /** Its carriers with squads aboard, and the strength riding with the army and the raid. */
  loaded: number[];
  aboard: number[];
  /** Its paratroops on the ground, where they are to go, and the tick of its last drop. */
  airborne: number[];
  dropX: number;
  dropY: number;
  lastDrop: number;
  /** When it last looked for somewhere to call its air strike (I7). */
  strikeLook: number;
  /** Attacks it has launched over the middle of the map. */
  attacks: number;
  /** One line on what it is up to, for tests and the debug overlay. */
  plan: string;
  /** Per unit: the tick until which it keeps to the cover it took from armour or gunships. */
  hide: Int32Array;
  /** Per unit: the tick until which it goes on in the open, having found no cover ahead. */
  dash: Int32Array;
}

const scratch = new Int32Array(CC);
const eyes = new Uint8Array(CC);
const watched = new Uint8Array(CC);
const perSite = new Int32Array(MAX_SITES);
const pendingIn = new Uint8Array(MAX_STRUCTS);
const mixNow = new Int32Array(KIND_COUNT);
const want = new Int32Array(KIND_COUNT);

export function newForce(role: number): Force {
  return {
    role,
    state: F_IDLE,
    wps: [],
    wp: 0,
    since: 0,
    launch: 0,
    obj: null,
    quiet: 0,
    smoked: false,
    flareAt: 0,
    turned: false,
    done: 0,
    boardUntil: 0,
    arrived: 0,
  };
}

/**
 * Co-op with three or four players (decision 093, softened by 096): the players share one
 * army and one economy, so what they gain is attention, not material. The first amount
 * (35% per extra player on economy, army and tempo) turned normal into hard. Now the
 * computer gets 12% more trucks and army per extra player and nothing else: it attacks
 * no sooner and no more often. One or two players: the level as it stands.
 */
export function tuningFor(level: AiLevel, humans: number): Tuning {
  const base = LARGE ? forLargeGround(AI_TUNING[level]) : AI_TUNING[level];
  const extra = Math.min(Math.max(humans | 0, 2), 4) - 2;
  if (extra === 0) return base;
  const pct = 100 + 12 * extra;
  return {
    ...base,
    trucks: Math.trunc((base.trucks * pct) / 100),
    size: Math.trunc((base.size * pct) / 100),
  };
}

/**
 * The large ground has room for more of everything, and production to match (economy.ts): a
 * bigger army, more parties out, and a first attack before the player has forgotten that
 * there is an enemy.
 */
function forLargeGround(t: Tuning): Tuning {
  return {
    ...t,
    trucks: Math.trunc((t.trucks * 5) / 4),
    factories: t.factories + 1,
    size: Math.min(POP_MAX, Math.trunc((t.size * 3) / 2)),
    queue: t.queue,
    garrison: t.garrison + 1,
    firstAttack: Math.trunc((t.firstAttack * 3) / 10),
    minArmy: t.minArmy >> 1,
    ratio: Math.trunc((t.ratio * 8) / 10),
    reach: t.reach + 2,
    probes: t.probes === 0 ? 0 : t.probes + 2,
    probeFrom: Math.trunc(t.probeFrom / 3),
    probeEvery: Math.trunc((t.probeEvery * 6) / 10),
    probeSize: t.probeSize + 3,
    raidParty: t.raidParty + 2,
    eyes: t.eyes + 1,
    drones: t.drones === 0 ? 0 : t.drones + 1,
    rest: Math.trunc((t.rest * 35) / 100),
  };
}

export function createAi(team: number, level: AiLevel = 'normal', seed = 1, humans = 1): Ai {
  const force = newForce;
  const ai: Ai = {
    team,
    enemy: team === 0 ? 1 : 0,
    foeHq: -1,
    level,
    tune: tuningFor(level, humans),
    rng: new Uint32Array(1),
    ready: false,
    side: 0,
    fwd: 1,
    homeX: 0,
    homeY: 0,
    hq: -1,
    foeX: 0,
    foeY: 0,
    crossings: [],
    lanes: false,
    armyLane: -1,
    riverX: new Int16Array(MAP_CELLS).fill(-1),
    houses: [],
    role: new Int8Array(MAX_UNITS).fill(R_NONE),
    roleKind: new Uint8Array(MAX_UNITS),
    post: new Int8Array(MAX_UNITS).fill(-1),
    leg: new Uint8Array(MAX_UNITS),
    threat: new Int32Array(CC),
    seenAt: new Int32Array(CC).fill(-1000000),
    known: new Uint8Array(MAX_STRUCTS),
    occupied: new Int32Array(MAX_STRUCTS),
    foeMix: new Int32Array(KIND_COUNT),
    seen: [],
    aaSeen: [],
    have: new Int32Array(KIND_COUNT),
    trucks: [],
    fresh: [],
    reserve: [],
    joining: [],
    scouts: [],
    sappers: [],
    airborne: [],
    dropX: 0,
    dropY: 0,
    lastDrop: 0,
    strikeLook: 0,
    wagons: [],
    garr: [],
    forces: [
      force(R_ARMY),
      force(R_RAID),
      ...Array.from({ length: MAX_PROBES }, (_, k) => force(R_PROBE + k)),
    ],
    members: Array.from({ length: 2 + MAX_PROBES }, () => []),
    stageX: 0,
    stageY: 0,
    alarm: null,
    alarmSince: 0,
    shun: new Int32Array(MAX_TOWNS + 1),
    held: new Uint8Array(MAX_TOWNS),
    siteBad: new Int32Array(MAX_SITES),
    siteCap: new Int32Array(MAX_SITES),
    resS: 0,
    resF: 0,
    resC: 0,
    lastAttack: 0,
    lastRaid: 0,
    lastProbe: 0,
    restUntil: 0,
    grudge: new Int32Array(MAX_TOWNS + 1),
    foeWorks: 0,
    fortAt: new Int32Array(MAX_TOWNS + 16),
    bombAt: 0,
    nest: new Int32Array(MAX_TOWNS).fill(-1),
    laid: 0,
    loaded: [],
    aboard: new Array<number>(2 + MAX_PROBES).fill(0),
    attacks: 0,
    plan: '',
    hide: new Int32Array(MAX_UNITS),
    dash: new Int32Array(MAX_UNITS),
  };
  seedRng(ai.rng, (seed ^ Math.imul(team + 1, 0x51ed27)) | 0);
  return ai;
}

/** The AI's commands for this tick, appended to `out`. Call once per tick, before step(). */
export function aiThink(ai: Ai, w: World, out: Command[]): void {
  // Its enemy is beaten: on to the next, or carry on as it was when there is none left.
  if (ai.ready && fallen(ai, w) && !setUp(ai, w)) ai.foeHq = -1;
  if (!ai.ready && !setUp(ai, w)) return;
  // Without a headquarters the game is lost: nothing more to decide.
  if (w.sHp[ai.hq] <= 0 || w.sTeam[ai.hq] !== ai.team) return;
  const period = ai.tune.period;
  const phase = (w.tick + 3 * ai.team) % period;
  if (LARGE && w.tick % MINUTE === 0 && w.tick >= PRESS_FROM) pressOn(ai, w);
  if (phase === 0) {
    perceive(ai, w);
    economy(ai, w, out);
    production(ai, w, out);
    fortify(ai, w, out);
  } else if (phase === period >> 1) {
    perceive(ai, w);
    military(ai, w, out);
  }
}

/** Large ground: from here on a commander takes more and more of a chance each minute. */
const PRESS_FROM = 14 * MINUTE;

/**
 * Both armies are as big as they will get, and waiting makes nobody stronger: it attacks at
 * poorer odds, stays in the fight longer and rests less. With the enemy holding most of the
 * country (see hold.ts) it has no time left at all.
 */
function pressOn(ai: Ai, w: World): void {
  const t = ai.tune;
  const last = holder(w) === ai.enemy;
  ai.tune = {
    ...t,
    ratio: Math.max(110, t.ratio - (last ? 40 : 6)),
    breakOff: Math.max(30, t.breakOff - 1),
    odds: Math.min(26, t.odds + (w.tick % (3 * MINUTE) === 0 ? 1 : 0)),
    rest: Math.trunc((t.rest * (last ? 50 : 95)) / 100),
    sulk: Math.trunc((t.sulk * (last ? 50 : 95)) / 100),
  };
}

// ---------------------------------------------------------------- geography

const cellX = (c: number) => ((c % MAP_CELLS) << CELL_SHIFT) + (CELL_FX >> 1);
const cellY = (c: number) => (Math.trunc(c / MAP_CELLS) << CELL_SHIFT) + (CELL_FX >> 1);
const cellAt = (x: number, y: number) =>
  clampInt(y >> CELL_SHIFT, 0, MAP_CELLS - 1) * MAP_CELLS +
  clampInt(x >> CELL_SHIFT, 0, MAP_CELLS - 1);
const square = (x: number, y: number) =>
  clampInt(y >> CS, 0, CD - 1) * CD + clampInt(x >> CS, 0, CD - 1);
export const structX = (map: GameMap, s: number) =>
  ((2 * map.sX[s] + map.sW[s]) << CELL_SHIFT) >> 1;
export const structY = (map: GameMap, s: number) =>
  ((2 * map.sY[s] + map.sH[s]) << CELL_SHIFT) >> 1;

export function dist(ax: number, ay: number, bx: number, by: number): number {
  return isqrt((ax - bx) * (ax - bx) + (ay - by) * (ay - by));
}

/** The nearest point to (x, y) a vehicle can stand on. */
export function ground(map: GameMap, x: number, y: number): [number, number] {
  const c =
    map.snap[CLASS_VEHICLE][
      cellAt(clampInt(x, 0, MAP_SIZE_FX - 1), clampInt(y, 0, MAP_SIZE_FX - 1))
    ];
  return [cellX(c), cellY(c)];
}

/**
 * Find the river and the ways over it. The river is the water that runs from the north
 * edge of the map to the south edge; a row of it without deep water is a crossing, and
 * rows close together (a ford and the bridge next to it) are one crossing.
 */
export function findCrossings(map: GameMap, riverX: Int16Array): Crossing[] {
  const type = map.type;
  const wet = (c: number) => type[c] === T_WATER || type[c] === T_FORD || type[c] === T_BRIDGE;
  const river = new Uint8Array(MAP_CELLS * MAP_CELLS);
  const stack: number[] = [];
  for (let x = 0; x < MAP_CELLS; x++) {
    if (wet(x)) {
      river[x] = 1;
      stack.push(x);
    }
  }
  while (stack.length > 0) {
    const c = stack.pop()!;
    const x = c % MAP_CELLS;
    const y = Math.trunc(c / MAP_CELLS);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= MAP_CELLS || ny >= MAP_CELLS) continue;
        const n = ny * MAP_CELLS + nx;
        if (river[n] !== 0 || !wet(n)) continue;
        river[n] = 1;
        stack.push(n);
      }
    }
  }
  riverX.fill(-1);
  const open = new Uint8Array(MAP_CELLS);
  let rows = 0;
  for (let y = 0; y < MAP_CELLS; y++) {
    // The river proper is the widest run of wet cells in the row; a pond that touches it
    // is not part of it.
    let bestFrom = -1;
    let bestLen = 0;
    let from = -1;
    for (let x = 0; x <= MAP_CELLS; x++) {
      const in_ = x < MAP_CELLS && river[y * MAP_CELLS + x] !== 0;
      if (in_ && from < 0) from = x;
      if (!in_ && from >= 0) {
        if (x - from > bestLen) {
          bestLen = x - from;
          bestFrom = from;
        }
        from = -1;
      }
    }
    if (bestLen === 0) continue;
    rows++;
    riverX[y] = bestFrom + (bestLen >> 1);
    let deep = false;
    for (let x = bestFrom; x < bestFrom + bestLen; x++) {
      if (type[y * MAP_CELLS + x] === T_WATER) deep = true;
    }
    if (!deep && bestLen >= 3) open[y] = 1;
  }
  const crossings: Crossing[] = [];
  if (rows < MAP_CELLS - 8) {
    // No river from edge to edge: nothing to cross.
    riverX.fill(-1);
    return crossings;
  }
  for (let y = 0; y < MAP_CELLS; y++) if (riverX[y] < 0) riverX[y] = y > 0 ? riverX[y - 1] : 0;
  for (let y = MAP_CELLS - 2; y >= 0; y--) if (riverX[y] < 0) riverX[y] = riverX[y + 1];
  let y = 0;
  while (y < MAP_CELLS) {
    if (open[y] === 0) {
      y++;
      continue;
    }
    let last = y;
    for (let k = y + 1; k < MAP_CELLS && k - last <= 12; k++) if (open[k] !== 0) last = k;
    // The ford itself is the longest run of open rows in the group.
    let bestAt = y;
    let bestLen = 0;
    let run = 0;
    for (let k = y; k <= last; k++) {
      run = open[k] !== 0 ? run + 1 : 0;
      if (run > bestLen) {
        bestLen = run;
        bestAt = k - (run >> 1);
      }
    }
    const cx = cellX(riverX[bestAt]);
    const cy = cellY(bestAt * MAP_CELLS);
    const c: Crossing = { x: cx, y: cy, bankX: [0, 0], bankY: [0, 0], town: [-1, -1] };
    for (let side = 0; side < 2; side++) {
      const [bx, by] = ground(map, cx + (side === 0 ? -fx(44) : fx(44)), cy);
      c.bankX[side] = bx;
      c.bankY[side] = by;
    }
    crossings.push(c);
    y = last + 1;
  }
  // A settlement belongs to the crossing nearest to it along the river.
  for (let t = 0; t < map.townCount; t++) {
    let best: Crossing | null = null;
    for (const c of crossings) {
      const d = Math.abs(c.y - map.townY[t]);
      if (d < fx(110) && (best === null || d < Math.abs(best.y - map.townY[t]))) best = c;
    }
    if (best === null) continue;
    const side = map.townX[t] < best.x ? 0 : 1;
    if (best.town[side] >= 0) continue;
    best.town[side] = t;
    // Form up in the settlement, not in the water meadow in front of it.
    best.bankX[side] = map.townX[t];
    best.bankY[side] = map.townY[t];
  }
  return crossings;
}

/** Which bank a point is on: 0 west, 1 east. */
function bankOf(ai: Ai, x: number, y: number): number {
  const rx = ai.riverX[clampInt(y >> CELL_SHIFT, 0, MAP_CELLS - 1)];
  if (rx < 0) {
    // No river: the half of the map nearer its own headquarters is "its bank".
    const near = dist(x, y, ai.homeX, ai.homeY) <= dist(x, y, ai.foeX, ai.foeY);
    return near ? ai.side : 1 - ai.side;
  }
  return x >> CELL_SHIFT < rx ? 0 : 1;
}

/** Over the middle of the map: on the enemy's bank, or no nearer its own base than his. */
function across(ai: Ai, x: number, y: number): boolean {
  if (bankOf(ai, x, y) !== ai.side) return true;
  return dist(x, y, ai.homeX, ai.homeY) + wide(60) >= dist(x, y, ai.foeX, ai.foeY);
}

/** The enemy it was fighting has lost its headquarters: time to pick the next one. */
export function fallen(ai: Ai, w: World): boolean {
  return ai.foeHq >= 0 && (w.sHp[ai.foeHq] <= 0 || w.sTeam[ai.foeHq] !== ai.enemy);
}

/** First think: find the two headquarters and read the map. False if there is no base. */
export function setUp(ai: Ai, w: World): boolean {
  const map = w.map;
  let hq = -1;
  let foe = -1;
  // With more than two armies each goes for the one before it in the round (0 for 3, 3
  // for 2, 2 for 1, 1 for 0), and for the next one along when that one has fallen: so
  // everybody has one army coming at him, and nobody two while there are three others.
  let rank = MAX_TEAMS;
  for (let s = 0; s < map.structCount; s++) {
    if (map.sKind[s] !== S_BASE || w.sType[s] !== B_HQ || w.sHp[s] <= 0) continue;
    const team = w.sTeam[s];
    if (team === ai.team) {
      if (hq < 0) hq = s;
    } else if (team < MAX_TEAMS) {
      const r = (ai.team - team + MAX_TEAMS) % MAX_TEAMS;
      if (r < rank) {
        rank = r;
        foe = s;
      }
    }
  }
  if (hq < 0 || foe < 0) return false;
  ai.hq = hq;
  ai.foeHq = foe;
  ai.enemy = w.sTeam[foe];
  ai.homeX = structX(map, hq);
  ai.homeY = structY(map, hq);
  // Both sides know where the other sets up: the map is the same every game.
  ai.foeX = structX(map, foe);
  ai.foeY = structY(map, foe);
  ai.side = ai.homeX < ai.foeX ? 0 : 1;
  ai.fwd = ai.side === 0 ? 1 : -1;
  // A map without a river says itself which ways lead across; they are used like fords.
  ai.crossings = map.lanes.length > 0 ? map.lanes : findCrossings(map, ai.riverX);
  ai.lanes = map.lanes.length > 0;
  ai.houses = [];
  ai.garr = [];
  for (let t = 0; t < map.townCount; t++) {
    // The front of a settlement is the side its twin across the river is on.
    const twin = t ^ 1;
    const fxp = twin < map.townCount ? map.townX[twin] : ai.foeX;
    const fyp = twin < map.townCount ? map.townY[twin] : ai.foeY;
    const list: number[] = [];
    for (let s = 0; s < map.structCount; s++) {
      if (map.sKind[s] === S_BUILDING && map.sTown[s] === t) list.push(s);
    }
    list.sort(
      (a, b) =>
        dist(structX(map, a), structY(map, a), fxp, fyp) -
          dist(structX(map, b), structY(map, b), fxp, fyp) || a - b,
    );
    ai.houses.push(list);
    ai.garr.push([]);
  }
  ai.stageX = ai.homeX + ai.fwd * wide(40);
  ai.stageY = ai.homeY;
  ai.ready = true;
  return true;
}

// ---------------------------------------------------------------- perception

/**
 * Look at the world: sort its own units by job, and note which enemies are in sight. An
 * enemy is in sight if the sim says someone has it spotted, or if it stands in the open
 * right next to the AI's own troops.
 */
export function perceive(ai: Ai, w: World): void {
  const n = w.count;
  const tick = w.tick;
  const map = w.map;
  eyes.fill(0);
  ai.have.fill(0);
  ai.trucks.length = 0;
  ai.wagons.length = 0;
  ai.fresh.length = 0;
  ai.reserve.length = 0;
  ai.joining.length = 0;
  ai.scouts.length = 0;
  ai.sappers.length = 0;
  ai.airborne.length = 0;
  for (const m of ai.members) m.length = 0;
  ai.loaded.length = 0;
  ai.aboard.fill(0);
  for (const g of ai.garr) g.length = 0;
  for (let i = 0; i < n; i++) {
    if (w.state[i] !== STATE_ALIVE || w.team[i] !== ai.team) {
      ai.role[i] = R_NONE;
      ai.post[i] = -1;
      continue;
    }
    const kind = w.kind[i];
    ai.have[kind]++;
    // The transport plane flies itself.
    if (kind === KIND_PLANE) continue;
    eyes[square(w.posX[i], w.posY[i])] = 1;
    if (kind === KIND_TRUCK) {
      if (ai.role[i] === R_SUPPLY) ai.wagons.push(i);
      else ai.trucks.push(i);
      continue;
    }
    if (ai.roleKind[i] !== kind) {
      ai.role[i] = R_NONE;
      ai.post[i] = -1;
      ai.roleKind[i] = kind;
    }
    if (w.load[i] > 0) ai.loaded.push(i);
    if (w.carrier[i] >= 0) {
      // Riding: out of reach of orders, but still part of the body it set out with.
      const r = ai.role[i];
      if (r === R_ARMY || raiding(r)) {
        const which = r === R_ARMY ? 0 : r === R_RAID ? 1 : 2 + r - R_PROBE;
        ai.aboard[which] += Math.trunc((POWER[kind] * w.hp[i]) / kindOf(w, i).hp);
      }
      continue;
    }
    const role = ai.role[i];
    if (role === R_NONE) ai.fresh.push(i);
    else if (role === R_RESERVE) ai.reserve.push(i);
    else if (role === R_ARMY) ai.members[0].push(i);
    else if (role === R_RAID) ai.members[1].push(i);
    else if (role >= R_PROBE && role < R_PROBE + MAX_PROBES) ai.members[2 + role - R_PROBE].push(i);
    else if (role === R_SCOUT) ai.scouts.push(i);
    else if (role === R_JOIN) ai.joining.push(i);
    else if (role === R_SAPPER) ai.sappers.push(i);
    else if (role === R_AIRBORNE) ai.airborne.push(i);
    else if (role - R_TOWN < ai.garr.length) ai.garr[role - R_TOWN].push(i);
    else ai.role[i] = R_NONE;
  }
  for (let s = 0; s < map.structCount; s++) {
    if (w.sTeam[s] === ai.team && w.sHp[s] > 0) eyes[square(structX(map, s), structY(map, s))] = 1;
  }
  // A square is watched if the AI has someone in it or next to it.
  for (let y = 0; y < CD; y++) {
    for (let x = 0; x < CD; x++) {
      let on = 0;
      for (let dy = -1; dy <= 1 && on === 0; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= 0 && ny >= 0 && nx < CD && ny < CD && eyes[ny * CD + nx] !== 0) on = 1;
        }
      }
      watched[y * CD + x] = on;
    }
  }
  scratch.fill(0);
  mixNow.fill(0);
  ai.seen.length = 0;
  for (let i = 0; i < n; i++) {
    if (w.state[i] !== STATE_ALIVE || w.team[i] === ai.team || w.carrier[i] >= 0) continue;
    const c = square(w.posX[i], w.posY[i]);
    if (w.spotted[i] <= tick && (watched[c] === 0 || concealed(w, i))) continue;
    const kind = w.kind[i];
    ai.seen.push(i);
    mixNow[kind]++;
    let p = Math.trunc((POWER[kind] * w.hp[i]) / kindOf(w, i).hp) + 1;
    if (w.inside[i] >= 0) {
      // Troops in a house are worth twice their number to whoever has to get them out.
      p *= 2;
      ai.occupied[w.inside[i]] = tick + 3 * MINUTE;
    }
    scratch[c] += p;
    eyes[c] |= 2;
  }
  const fade = tick % (20 * TICK_RATE) < ai.tune.period >> 1;
  for (let c = 0; c < CC; c++) {
    if (watched[c] !== 0 || (eyes[c] & 2) !== 0) {
      ai.threat[c] = scratch[c];
      ai.seenAt[c] = tick;
    } else if (fade) {
      ai.threat[c] -= ai.threat[c] >> 3;
    }
  }
  const forget = tick % (10 * TICK_RATE) < ai.tune.period >> 1;
  for (let k = 0; k < KIND_COUNT; k++) {
    if (forget && ai.foeMix[k] > 0) ai.foeMix[k]--;
    if (mixNow[k] > ai.foeMix[k]) ai.foeMix[k] = mixNow[k];
  }
  for (let s = 0; s < map.structCount; s++) {
    if (w.sTeam[s] === NO_TEAM || w.sTeam[s] === ai.team || ai.known[s] !== 0) continue;
    if (watched[square(structX(map, s), structY(map, s))] !== 0) ai.known[s] = 1;
  }
  // A house it took to be held is remembered as held for three minutes. Once the last man
  // in it is dead or gone and it has eyes on the place, it knows better: it used to go on
  // shelling the empty house until it fell down or the three minutes were up.
  for (let s = 0; s < map.structCount; s++) {
    if (ai.occupied[s] <= tick || w.sOcc[s] !== 0) continue;
    if (watched[square(structX(map, s), structY(map, s))] !== 0) ai.occupied[s] = 0;
  }
  // Enemy field works: the ones standing where it has looked lately.
  let works = 0;
  for (let k = 0; k < w.workCount; k++) {
    const c = w.workCells[k];
    if (w.wTeam[c] === ai.team || !workStands(w, c) || w.wKind[c] >= WORK_TRENCH) continue;
    if (tick - ai.seenAt[square(cellX(c), cellY(c))] < 4 * MINUTE) works++;
  }
  ai.foeWorks = works;
  for (let t = 0; t < map.townCount; t++) if (w.townOwner[t] === ai.team) ai.held[t] = 1;
  // Old defeats fade: the enemy who stopped it then may be somewhere else by now.
  if (tick % MINUTE < ai.tune.period >> 1) {
    for (let k = 0; k <= MAX_TOWNS; k++) ai.grudge[k] -= ai.grudge[k] >> 3;
  }
}

/**
 * Enemy strength the AI expects within `r` squares of a point: what it last saw there, or,
 * for squares it has not looked at for three minutes, a share of `assumed`.
 */
export function expect(ai: Ai, w: World, x: number, y: number, r: number, assumed: number): number {
  const cx = clampInt(x >> CS, 0, CD - 1);
  const cy = clampInt(y >> CS, 0, CD - 1);
  let sum = 0;
  let blind = 0;
  let cells = 0;
  for (let j = cy - r; j <= cy + r; j++) {
    for (let i = cx - r; i <= cx + r; i++) {
      if (i < 0 || j < 0 || i >= CD || j >= CD) continue;
      cells++;
      const c = j * CD + i;
      if (w.tick - ai.seenAt[c] > 3 * MINUTE) blind++;
      else sum += ai.threat[c];
    }
  }
  return cells === 0 ? 0 : sum + Math.trunc((assumed * blind) / cells);
}

export function strength(w: World, units: readonly number[]): number {
  let sum = 0;
  for (let k = 0; k < units.length; k++) {
    const i = units[k];
    sum += Math.trunc((POWER[w.kind[i]] * w.hp[i]) / kindOf(w, i).hp);
  }
  return sum;
}

/** Where a body of troops is: the middle of its line units (of all of them, if it has none). */
export function centre(w: World, units: readonly number[]): [number, number] {
  let sx = 0;
  let sy = 0;
  let n = 0;
  for (let pass = 0; pass < 2 && n === 0; pass++) {
    for (let k = 0; k < units.length; k++) {
      const i = units[k];
      if (pass === 0 && !LINE[w.kind[i]]) continue;
      sx += w.posX[i];
      sy += w.posY[i];
      n++;
    }
  }
  return n === 0 ? [0, 0] : [Math.trunc(sx / n), Math.trunc(sy / n)];
}

// ---------------------------------------------------------------- economy

const DEPOT_REACH = LARGE ? fx(84) : fx(60);
/** A depot this near a stockpile makes the trucks' trips short. */
const DEPOT_CLOSE = fx(30);

function canPay(w: World, team: number, p: Price, s: number, f: number, c: number): boolean {
  return (
    w.supplies[team] - s >= p.supplies &&
    w.fuel[team] - f >= p.fuel &&
    w.credits[team] - c >= p.credits
  );
}

function finished(w: World, s: number): boolean {
  return w.sBuild[s] >= BUILDINGS[w.sType[s]].ticks;
}

/** A plot for a building near cell (cx, cy) that leaves a lane on every side, or -1. */
function findPlot(w: World, type: number, cx: number, cy: number, reach: number): number {
  const b = BUILDINGS[type];
  const map = w.map;
  return findCell(cx, cy, reach, (x, y) => {
    if (x < 5 || y < 5 || x + b.w > MAP_CELLS - 5 || y + b.h > MAP_CELLS - 5) return false;
    if (!canPlace(map, x, y, b.w, b.h)) return false;
    for (let j = y - 3; j <= y + b.h + 2; j++) {
      for (let i = x - 3; i <= x + b.w + 2; i++) {
        const t = map.type[j * MAP_CELLS + i];
        if (t !== T_OPEN && t !== T_FOREST) return false;
      }
    }
    return true;
  });
}

/** The `n` trucks nearest a point that are not already building something. */
function nearestTrucks(ai: Ai, w: World, x: number, y: number, n: number): number[] {
  const free = ai.trucks.filter((i) => w.job[i] !== JOB_BUILD);
  free.sort((a, b) => dist(w.posX[a], w.posY[a], x, y) - dist(w.posX[b], w.posY[b], x, y) || a - b);
  return free.slice(0, n);
}

function economy(ai: Ai, w: World, out: Command[]): void {
  const map = w.map;
  const team = ai.team;
  const tune = ai.tune;
  const tick = w.tick;
  const count = new Array<number>(BUILDINGS.length).fill(0);
  const drops: number[] = [];
  const rising: number[] = [];
  const hurt: number[] = [];
  let researching = false;
  let risingDepots = 0;
  let queuedTrucks = 0;
  let busy = true;
  for (let s = 0; s < map.structCount; s++) {
    if (w.sTeam[s] !== team || w.sHp[s] <= 0) continue;
    const type = w.sType[s];
    count[type]++;
    if (!finished(w, s)) {
      rising.push(s);
      if (type === B_DEPOT) risingDepots++;
      continue;
    }
    if (BUILDINGS[type].dropOff) drops.push(s);
    if (w.sHp[s] * 10 < map.sMaxHp[s] * 6) hurt.push(s);
    if (type !== B_HQ && type !== B_DEPOT && type !== B_HELIPAD && w.sQueueLen[s] === 0)
      busy = false;
    for (let q = 0; q < w.sQueueLen[s]; q++) {
      const item = w.sQueue[s * QUEUE_MAX + q];
      if (item === TIER_ITEM) researching = true;
      else if (item === KIND_TRUCK) queuedTrucks++;
    }
  }

  // Sites: which can be worked (a depot in reach, no enemy about) and by how many trucks.
  perSite.fill(0);
  let capTotal = 0;
  let expand = -1;
  let expandD = 0;
  let feeder = -1;
  let feederStock = 0;
  // The nearest well on its side that no depot reaches, and how many wells it does work.
  let well = -1;
  let wellD = 0;
  let wells = 0;
  for (let k = 0; k < map.siteCount; k++) {
    const fuel = map.siteKind[k] === SITE_FUEL;
    const sx = map.siteX[k];
    const sy = map.siteY[k];
    let served = false;
    let close = false;
    let coming = false;
    for (const d of drops) {
      const d2 = structDist2(w, d, sx, sy);
      if (d2 <= DEPOT_REACH * DEPOT_REACH) served = true;
      if (d2 <= DEPOT_CLOSE * DEPOT_CLOSE) close = true;
    }
    for (const d of rising) {
      if (w.sType[d] !== B_DEPOT) continue;
      const d2 = structDist2(w, d, sx, sy);
      if (d2 <= DEPOT_CLOSE * DEPOT_CLOSE) close = true;
      if (d2 <= DEPOT_REACH * DEPOT_REACH) coming = true;
    }
    const alive = fuel || w.siteStock[k] > 0;
    const safe = ai.siteBad[k] <= tick;
    ai.siteCap[k] = alive && served && safe ? (fuel ? (w.fuel[team] > 900 ? 1 : 3) : 8) : 0;
    capTotal += ai.siteCap[k];
    // A stockpile it works from far off: most of each trip is the drive. A depot beside
    // it pays for itself within a minute or two, so the richest such stockpile gets one.
    if (
      !fuel &&
      served &&
      safe &&
      !close &&
      w.siteStock[k] > 1500 &&
      w.siteStock[k] > feederStock
    ) {
      feeder = k;
      feederStock = w.siteStock[k];
    }
    if (fuel && (served || coming)) wells++;
    if (served || !alive || !safe || bankOf(ai, sx, sy) !== ai.side) continue;
    if (expect(ai, w, sx, sy, 2, 0) > 0) continue;
    const d = dist(sx, sy, ai.homeX, ai.homeY);
    if (fuel) {
      if (!coming && (well < 0 || d < wellD)) {
        well = k;
        wellD = d;
      }
    } else if (expand < 0 || d < expandD) {
      expand = k;
      expandD = d;
    }
  }
  const idle: number[] = [];
  for (const i of ai.trucks) {
    const job = w.job[i];
    if (job === JOB_BUILD) continue;
    // Idle, or one too many on its site (a site that has run dry or come under fire takes
    // none): to be placed again.
    if (job === JOB_NONE || perSite[w.jobSite[i]] >= ai.siteCap[w.jobSite[i]]) idle.push(i);
    else perSite[w.jobSite[i]]++;
  }
  const wantFuel = count[B_BARRACKS] + count[B_WORKS] > 0 && w.fuel[team] < 500;
  if (wantFuel && idle.length === 0) {
    // A well nobody empties is fuel thrown away: take a truck off the busiest stockpile.
    let well = -1;
    let from = -1;
    for (let k = 0; k < map.siteCount; k++) {
      if (map.siteKind[k] === SITE_FUEL) {
        if (perSite[k] < ai.siteCap[k] && well < 0) well = k;
      } else if (perSite[k] > 2 && (from < 0 || perSite[k] > perSite[from])) from = k;
    }
    if (well >= 0 && from >= 0) {
      for (const i of ai.trucks) {
        if (w.job[i] === JOB_BUILD || w.job[i] === JOB_NONE || w.jobSite[i] !== from) continue;
        if (w.cargo[i] > 0) continue;
        idle.push(i);
        perSite[from]--;
        break;
      }
    }
  }
  // Fuel first once there is something to spend it on, then the nearest stockpile.
  const batches = new Map<number, number[]>();
  let unplaced = 0;
  for (const i of idle) {
    let best = -1;
    let bestD = 0;
    for (let pass = wantFuel ? 0 : 1; pass < 3 && best < 0; pass++) {
      for (let k = 0; k < map.siteCount; k++) {
        if (perSite[k] >= ai.siteCap[k]) continue;
        if ((map.siteKind[k] === SITE_FUEL) !== (pass !== 1)) continue;
        const d = dist(w.posX[i], w.posY[i], map.siteX[k], map.siteY[k]);
        if (best < 0 || d < bestD) {
          best = k;
          bestD = d;
        }
      }
    }
    if (best < 0) {
      unplaced++;
      continue;
    }
    perSite[best]++;
    const list = batches.get(best);
    if (list) list.push(i);
    else batches.set(best, [i]);
  }
  for (const [site, units] of batches) out.push({ type: CMD_GATHER, units, site });

  let s0 = 0;
  let f0 = 0;
  let c0 = 0;
  const hqDone = finished(w, ai.hq);
  const trucksAll = ai.trucks.length + queuedTrucks;
  const truckTarget = clampInt(capTotal + 1, 6, tune.trucks);
  if (
    hqDone &&
    trucksAll < truckTarget &&
    w.sQueueLen[ai.hq] < 2 &&
    w.pop[team] + pointsOf(w, team, KIND_TRUCK) <= w.popCap[team] &&
    canPay(w, team, unitPrice(w, team, KIND_TRUCK), 0, 0, 0)
  ) {
    out.push({ type: CMD_TRAIN, structure: ai.hq, kind: KIND_TRUCK });
    s0 += unitPrice(w, team, KIND_TRUCK).supplies;
  }

  // Building sites and damaged buildings get trucks; nothing new goes up meanwhile.
  const crew = new Int32Array(map.structCount);
  for (const i of ai.trucks) if (w.job[i] === JOB_BUILD) crew[w.jobStruct[i]]++;
  for (const s of rising) {
    if (crew[s] >= tune.builders) continue;
    const units = nearestTrucks(ai, w, structX(map, s), structY(map, s), tune.builders - crew[s]);
    if (units.length > 0) out.push({ type: CMD_ASSIST, units, structure: s });
  }
  if (ai.alarm === null) {
    for (const s of hurt) {
      if (crew[s] > 0) continue;
      const units = nearestTrucks(ai, w, structX(map, s), structY(map, s), 1);
      if (units.length > 0) out.push({ type: CMD_ASSIST, units, structure: s });
    }
  }

  ai.resS = 0;
  ai.resF = 0;
  ai.resC = 0;
  const hx = map.sX[ai.hq];
  const hy = map.sY[ai.hq];
  const minute = Math.trunc(tick / MINUTE);
  const factories = count[B_BARRACKS] + count[B_WORKS] + count[B_DRONES];
  // What to put up next, and where: the first thing on this list that is missing.
  let type = -1;
  let px = hx + ai.fwd * 9;
  let py = hy;
  let reach = 30;
  const atSite = (k: number) => {
    // On the side of the stockpile that faces home (whichever way that lies: the same
    // from either corner of a mirrored map), or between the stockpile and the well that
    // goes with it, so one depot serves both.
    const home = dist(ai.homeX, ai.homeY, map.siteX[k], map.siteY[k]) || 1;
    let mx = map.siteX[k] + Math.trunc(((ai.homeX - map.siteX[k]) * 16) / (home >> FP_SHIFT || 1));
    let my = map.siteY[k] + Math.trunc(((ai.homeY - map.siteY[k]) * 16) / (home >> FP_SHIFT || 1));
    for (let o = 0; o < map.siteCount; o++) {
      if (map.siteKind[o] !== SITE_FUEL) continue;
      if (dist(map.siteX[o], map.siteY[o], map.siteX[k], map.siteY[k]) > fx(80)) continue;
      mx = (map.siteX[o] + map.siteX[k]) >> 1;
      my = (map.siteY[o] + map.siteY[k]) >> 1;
    }
    px = (mx >> CELL_SHIFT) - 1;
    py = (my >> CELL_SHIFT) - 1;
  };
  // Short of fuel with supplies to spare: the next well is worth a depot.
  const dry = count[B_WORKS] > 0 && w.fuel[team] < 150 && w.supplies[team] > 400;
  if (count[B_BARRACKS] === 0) type = B_BARRACKS;
  else if (well >= 0 && (wells === 0 || dry)) {
    // No fuel, or not enough: nothing with an engine gets built. Whether a depot put up
    // for a stockpile also reaches a well is luck (it favoured the south-west corner of the
    // city map four games in five), so the nearest well no depot reaches gets its own.
    type = B_DEPOT;
    px = (map.siteX[well] >> CELL_SHIFT) - 1;
    py = (map.siteY[well] >> CELL_SHIFT) - 1;
    reach = 6;
  } else if (feeder >= 0 && perSite[feeder] >= 2) {
    type = B_DEPOT;
    px = (map.siteX[feeder] >> CELL_SHIFT) - 1;
    py = (map.siteY[feeder] >> CELL_SHIFT) - 1;
    reach = 6;
  } else if (
    w.popCap[team] < Math.min(POP_MAX, ai.tune.size) &&
    w.pop[team] + 40 >= w.popCap[team] + 40 * risingDepots
  ) {
    type = B_DEPOT;
    if (expand >= 0) atSite(expand);
    else px = hx - ai.fwd * 8;
  } else if (
    expand >= 0 &&
    (unplaced > 0 || trucksAll >= capTotal || dry) &&
    ai.trucks.length >= 7
  ) {
    type = B_DEPOT;
    atSite(expand);
  } else if (count[B_WORKS] === 0 && ai.trucks.length >= 7) type = B_WORKS;
  else if (w.tier[team] >= 2 && count[B_DRONES] === 0) type = B_DRONES;
  else if (count[B_BARRACKS] < 2 && minute >= 4 && factories < tune.factories) type = B_BARRACKS;
  else if (
    tune.helis > 0 &&
    FACTIONS[w.faction[team]].roster[KIND_HELI] &&
    count[B_HELIPAD] === 0 &&
    count[B_DRONES] > 0 &&
    minute >= 10
  )
    type = B_HELIPAD;
  else if (factories < tune.factories && busy && w.supplies[team] >= 500) {
    // More of whatever it can keep fed: a motor pool only where there is fuel for it.
    type = count[B_WORKS] <= count[B_BARRACKS] && w.fuel[team] >= 250 ? B_WORKS : B_BARRACKS;
    if (w.tier[team] >= 2 && count[B_DRONES] < 2 && w.credits[team] > 400) type = B_DRONES;
  }
  // One building at a time, except that a depot never waits for another building.
  // A rich army held back only by its unit limit puts up two depots at a time.
  const depotsAtOnce = w.supplies[team] > 800 ? 2 : 1;
  const free = type === B_DEPOT ? risingDepots < depotsAtOnce : rising.length === risingDepots;
  if (type >= 0 && free && BUILDINGS[type].tier <= w.tier[team]) {
    const b = BUILDINGS[type];
    if (canPay(w, team, b, s0, 0, 0)) {
      const plot = findPlot(w, type, px, py, reach);
      if (plot >= 0) {
        const x = plot % MAP_CELLS;
        const y = Math.trunc(plot / MAP_CELLS);
        const units = nearestTrucks(ai, w, cellX(plot), cellY(plot), tune.builders);
        if (units.length > 0) {
          out.push({ type: CMD_BUILD, units, building: type, x, y });
          s0 += b.supplies;
          f0 += b.fuel;
          c0 += b.credits;
          ai.plan = `build ${b.name}`;
        }
      }
    } else {
      ai.resS = b.supplies;
      ai.resF = b.fuel;
      ai.resC = b.credits;
    }
  }

  // Technology: as soon as the towns have paid for it and there is an army to use it.
  if (w.tier[team] < MAX_TIER && hqDone && !researching) {
    const p = TIER_PRICE[w.tier[team]];
    const due = w.tier[team] === 1 ? count[B_BARRACKS] > 0 : count[B_WORKS] > 0 && minute >= 6;
    if (p && due) {
      if (canPay(w, team, p, s0, f0, c0) && w.sQueueLen[ai.hq] < QUEUE_MAX) {
        out.push({ type: CMD_RESEARCH, structure: ai.hq });
        ai.plan = `research tier ${w.tier[team] + 1}`;
      } else if (w.credits[team] >= p.credits) {
        if (p.supplies > ai.resS) ai.resS = p.supplies;
        if (p.fuel > ai.resF) ai.resF = p.fuel;
        ai.resC += p.credits;
      }
    }
  }
}

// ---------------------------------------------------------------- production

/** The army it wants, as weights per unit type, from its technology and the enemy seen. */
function wantedMix(ai: Ai, w: World): void {
  const tier = w.tier[ai.team];
  want.fill(0);
  // Roughly by head count: a mass of rifles and missile teams, a few carriers, and tanks
  // as the scarce asset (about one unit in ten) since they cost five army points each.
  // A few mortar teams (I6) from the start: they go where the infantry goes.
  if (tier === 1) {
    want[KIND_INFANTRY] = 62;
    want[KIND_ATGM] = 18;
    want[KIND_IFV] = 20;
    want[KIND_MORTAR] = 3;
  } else {
    want[KIND_INFANTRY] = 48;
    want[KIND_ATGM] = 18;
    want[KIND_MORTAR] = 3;
    want[KIND_IFV] = 12;
    want[KIND_TANK] = 10;
    want[KIND_AD] = 3;
    want[KIND_STRIKE] = 6;
    if (tier >= 3) {
      want[KIND_ARTILLERY] = 4;
      want[KIND_EW] = 1;
    }
  }
  if (!ai.tune.counter) return;
  const foe = ai.foeMix;
  const armour = 2 * foe[KIND_TANK] + foe[KIND_IFV] + foe[KIND_ARTILLERY] + foe[KIND_AD];
  const foot = foe[KIND_INFANTRY] + foe[KIND_ATGM];
  // A helicopter is worth several drones to whoever has to shoot it down, and a transport
  // plane seen once will come again.
  const air =
    foe[KIND_DRONE] +
    foe[KIND_STRIKE] +
    2 * (foe[KIND_HELI] + foe[KIND_LIFT]) +
    3 * foe[KIND_PLANE];
  let dug = 0;
  for (let s = 0; s < w.map.structCount; s++) if (ai.occupied[s] > w.tick && w.sHp[s] > 0) dug++;
  // Tanks kill men in the open (I3) and missile teams are what stops them: every tank it
  // has seen is answered, whatever else the enemy fields.
  want[KIND_ATGM] += Math.min(12, 3 * foe[KIND_TANK]);
  if (armour > foot && armour >= 4) {
    // Armour: missiles from cover, and drones on its roof.
    want[KIND_ATGM] += 10;
    want[KIND_TANK] += 2;
    want[KIND_STRIKE] += 4;
    want[KIND_INFANTRY] -= 8;
  } else if (foot > 2 * armour && foot >= 6) {
    // Infantry: autocannon and shells.
    want[KIND_IFV] += 8;
    want[KIND_ARTILLERY] += 3;
    want[KIND_MORTAR] += 2;
    want[KIND_TANK] -= 4;
  }
  if (air >= 2) {
    want[KIND_AD] += 5;
    want[KIND_EW] += 2;
  }
  if (dug >= 3) {
    // A dug-in enemy (houses today, field works later) is a job for guns.
    want[KIND_ARTILLERY] += 5;
    want[KIND_MORTAR] += 2;
    want[KIND_TANK] += 2;
  }
  if (ai.foeWorks >= 6) {
    // Wire and walls in the way: charges, and guns to shoot the gaps.
    want[KIND_ENGINEER] += 5;
    want[KIND_ARTILLERY] += 4;
    want[KIND_TANK] += 2;
  }
  // Armour does not go out alone (Normal and above; decision 092): for every four tanks it
  // means to field, one more air-defence vehicle, and from tier 3 one more jammer, so that
  // strike drones get no free run at the column.
  if (want[KIND_TANK] > 0) {
    want[KIND_AD] += Math.ceil(want[KIND_TANK] / 4);
    if (tier >= 3) want[KIND_EW] += 1;
  }
  // Each faction leans its own way, and wants nothing it cannot build.
  const share = FACTIONS[w.faction[ai.team]].share;
  for (let k = 0; k < KIND_COUNT; k++) {
    if (want[k] < 0 || unitPrice(w, ai.team, k).tier > tier) want[k] = 0;
    else if (share[k] !== 100) want[k] = Math.trunc((want[k] * share[k]) / 100);
  }
}

/** Mortar teams the computer keeps at tier 1; four more for each tier after it. */
const MORTARS = 6;

function production(ai: Ai, w: World, out: Command[]): void {
  const map = w.map;
  const team = ai.team;
  const have = ai.have.slice();
  const lines: number[] = [];
  let queued = 0;
  for (let s = 0; s < map.structCount; s++) {
    if (w.sTeam[s] !== team || w.sHp[s] <= 0 || !finished(w, s)) continue;
    for (let q = 0; q < w.sQueueLen[s]; q++) {
      const item = w.sQueue[s * QUEUE_MAX + q];
      if (item === TIER_ITEM) continue;
      have[item]++;
      queued += pointsOf(w, team, item);
    }
    if (w.sType[s] !== B_HQ && w.sType[s] !== B_DEPOT) lines.push(s);
  }
  // Paratroops count from the day they are trained to the day they are lost.
  have[KIND_PARA] += w.paraReserve[team];
  const paras = w.tick + 3 * MINUTE >= ai.tune.dropFrom ? ai.tune.paras : 0;
  wantedMix(ai, w);
  let sumWant = 0;
  let total = 0;
  for (let k = 0; k < KIND_COUNT; k++) {
    sumWant += want[k];
    if (want[k] > 0) total += have[k];
  }
  const tier = w.tier[team];
  const scouts = Math.min(ai.tune.eyes, 2 + (tier >= 2 ? 1 : 0) + (ai.level === 'hard' ? 1 : 0));
  const drones = ai.tune.drones;
  // Under attack, everything goes into units: the plans can wait.
  const calm = ai.alarm === null;
  const sappers = calm && w.tick > 3 * MINUTE ? ai.tune.sappers : 0;
  let s0 = calm ? ai.resS : 0;
  let f0 = calm ? ai.resF : 0;
  let c0 = calm ? ai.resC : 0;
  let room = Math.min(w.popCap[team], ai.tune.size) - w.pop[team] - queued;
  if (calm && Math.trunc(w.tick / ai.tune.period) % ai.tune.slow !== 0) room = 0;
  for (const s of lines) {
    if (room <= 0) break;
    if (w.sQueueLen[s] >= ai.tune.queue) continue;
    let best = -1;
    let bestScore = 0;
    for (let k = 0; k < KIND_COUNT; k++) {
      const p = unitPrice(w, team, k);
      if (p.from !== w.sType[s] || p.tier > tier || !canPay(w, team, p, s0, f0, c0)) continue;
      if (pointsOf(w, team, k) > room) continue;
      let score = want[k] * (total + 10) - have[k] * sumWant;
      if (k === KIND_RECON || k === KIND_DRONE) {
        // Eyes are bought by the head, not as a share of the army.
        if (have[k] >= (k === KIND_RECON ? scouts : drones)) continue;
        score = 1 << 20;
      } else if (k === KIND_ENGINEER && have[k] < sappers) {
        // So are the sappers, once there is a town to dig in at.
        score = 1 << 19;
      } else if (k === KIND_MORTAR && have[k] >= MORTARS + 4 * (tier - 1)) {
        // Mortars too are counted by the head (I6): a few per town is all they are for.
        continue;
      } else if (k === KIND_HELI || k === KIND_PARA) {
        // And what flies: as many helicopters as it keeps, one planeload of paratroops.
        if (!calm || have[k] >= (k === KIND_HELI ? ai.tune.helis : paras)) continue;
        score = 1 << 18;
      } else if (want[k] === 0) continue;
      if (best < 0 || score > bestScore) {
        best = k;
        bestScore = score;
      }
    }
    // Nothing it is short of: still spend a full purse rather than sit on it.
    if (best < 0 || (bestScore <= 0 && w.supplies[team] - s0 < 700)) continue;
    out.push({ type: CMD_TRAIN, structure: s, kind: best });
    const p = unitPrice(w, team, best);
    s0 += p.supplies;
    f0 += p.fuel;
    c0 += p.credits;
    have[best]++;
    total++;
    room -= pointsOf(w, team, best);
  }
  // New units report to the staging area.
  for (const s of lines) {
    if (dist(w.sRallyX[s], w.sRallyY[s], ai.stageX, ai.stageY) > fx(12)) {
      out.push({ type: CMD_RALLY, structure: s, x: ai.stageX, y: ai.stageY });
    }
  }
}

// ---------------------------------------------------------------- military

function military(ai: Ai, w: World, out: Command[]): void {
  const map = w.map;
  // The staging area: behind the central settlement while it is safe, else at the base.
  const tc = ai.side;
  ai.stageX = ai.homeX + ai.fwd * wide(40);
  ai.stageY = ai.homeY;
  if (tc < map.townCount && w.townOwner[tc] !== ai.enemy) {
    const [sx, sy] = ground(
      map,
      map.townX[tc] - ai.fwd * (map.townR[tc] + wide(22)),
      map.townY[tc],
    );
    if (expect(ai, w, sx, sy, 2, 0) < 30) {
      ai.stageX = sx;
      ai.stageY = sy;
    }
  }
  const was = ai.alarm;
  ai.alarm = findAlarm(ai, w);
  if (ai.alarm !== null && was === null) ai.alarmSince = w.tick;
  enlist(ai, w);
  garrisons(ai, w, out);
  scouting(ai, w, out);
  runReserve(ai, w, out);
  for (let which = 0; which < ai.forces.length; which++) runForce(ai, w, out, which);
  airborne(ai, w, out);
  airStrike(ai, w, out);
  supplyLine(ai, w, out);
  dismount(ai, w, out);
}

/**
 * The army's supply line. While it is out on an attack a few trucks leave their hauling
 * and keep a little behind it: a truck within reach of a depot or a held town feeds the
 * troops around it (see the logistics). When the army is home they go back to work.
 */
function supplyLine(ai: Ai, w: World, out: Command[]): void {
  const f = ai.forces[0];
  const units = ai.members[0];
  const outing = (f.state === F_MARCH || f.state === F_ASSAULT) && units.length > 0;
  if (!outing) {
    // Without a role and without a job, the economy puts them back on a site.
    for (const i of ai.wagons) ai.role[i] = R_NONE;
    if (ai.wagons.length > 0) out.push({ type: CMD_STOP, units: ai.wagons.slice() });
    ai.wagons.length = 0;
    return;
  }
  while (ai.wagons.length < ai.tune.wagons && ai.trucks.length > 8) {
    let pick = -1;
    for (let k = ai.trucks.length - 1; k >= 0 && pick < 0; k--) {
      if (w.job[ai.trucks[k]] !== JOB_BUILD) pick = k;
    }
    if (pick < 0) break;
    const i = ai.trucks[pick];
    ai.trucks.splice(pick, 1);
    ai.role[i] = R_SUPPLY;
    ai.wagons.push(i);
  }
  if (ai.wagons.length === 0) return;
  const [cx, cy] = centre(w, units);
  const d = dist(cx, cy, ai.stageX, ai.stageY);
  const bx = d < wide(40) ? cx : cx + Math.trunc(((ai.stageX - cx) * wide(30)) / d);
  const by = d < wide(40) ? cy : cy + Math.trunc(((ai.stageY - cy) * wide(30)) / d);
  const far = ai.wagons.filter((i) => dist(w.posX[i], w.posY[i], bx, by) > wide(20));
  order(out, CMD_MOVE, far, bx, by);
}

/**
 * Squads get down where the ride ends: at the objective once the assault is on (a carrier
 * that meets the enemy on the way puts them down by itself), and at home after a retreat.
 */
/** A loaded carrier puts its squads down when enemy ground troops are this near. */
export const DISMOUNT = wide(52);
function dismount(ai: Ai, w: World, out: Command[]): void {
  const f = ai.forces[0];
  const down: number[] = [];
  for (const i of ai.loaded) {
    const still = (w.flags[i] & FLAG_MOVING) === 0;
    // Enemy ground troops close by: out, before a missile finds the vehicle full.
    let danger = false;
    for (const e of ai.seen) {
      if (kindOf(w, e).cls === CLASS_AIR || POWER[w.kind[e]] <= 2) continue;
      if (dist(w.posX[e], w.posY[e], w.posX[i], w.posY[i]) < DISMOUNT) {
        danger = true;
        break;
      }
    }
    if (danger) {
      down.push(i);
      continue;
    }
    if (ai.role[i] === R_ARMY && f.state === F_MARCH) continue;
    if (ai.role[i] === R_ARMY && f.state === F_ASSAULT && f.obj !== null) {
      if (still || dist(w.posX[i], w.posY[i], f.obj.x, f.obj.y) < wide(70)) down.push(i);
    } else if (still) down.push(i);
  }
  if (down.length > 0) out.push({ type: CMD_UNLOAD, units: down });
}

export function order(out: Command[], type: number, units: number[], x: number, y: number): void {
  if (units.length === 0) return;
  if (type === CMD_MOVE) out.push({ type: CMD_MOVE, units, x, y });
  else out.push({ type: CMD_ATTACK_MOVE, units, x, y });
}

/** Squads it wants in a town. */
function wantedIn(ai: Ai, w: World, t: number): number {
  const map = w.map;
  const owner = w.townOwner[t];
  let g = ai.tune.garrison + Math.min(ai.tune.garrison, Math.trunc(w.tick / (4 * MINUTE)));
  if (t < 2) g += g >> 1;
  if (bankOf(ai, map.townX[t], map.townY[t]) !== ai.side) {
    return owner === ai.team ? Math.max(3, g >> 1) : 0;
  }
  // A cautious opponent holds the town at its gate and little else until it has attacked.
  if (ai.attacks === 0 && owner !== ai.team && ai.tune.reach < 9) {
    const d = dist(map.townX[t], map.townY[t], ai.homeX, ai.homeY);
    let nearer = 0;
    for (let o = 0; o < map.townCount; o++) {
      if (o === t || bankOf(ai, map.townX[o], map.townY[o]) !== ai.side) continue;
      const od = dist(map.townX[o], map.townY[o], ai.homeX, ai.homeY);
      if (od < d || (od === d && o < t)) nearer++;
    }
    if (nearer > ai.tune.reach) return 0;
  }
  // Its own bank. A town the enemy has taken is the army's business, not the garrison's.
  if (owner === ai.enemy && expect(ai, w, map.townX[t], map.townY[t], 2, 0) > 16) return 0;
  if (ai.alarm !== null && ai.alarm.town === t) g += g >> 1;
  return g;
}

// ---------------------------------------------------------------- field works

const isCoverCell = (map: GameMap, c: number) => map.type[c] >= T_SANDBAG - 1;

/**
 * A belt across the enemy's way to (x, y): wire, tank obstacles one cell behind it, gaps
 * two cells wide every seven so that nobody (the AI's own army least of all) is shut in or
 * out, and sandbags behind each gap. `half` is half its length in cells.
 */
function belt(
  ai: Ai,
  w: World,
  x: number,
  y: number,
  half: number,
  wire: number[],
  traps: number[],
  bags: number[],
): boolean {
  const map = w.map;
  const cx = clampInt(x >> CELL_SHIFT, 4, MAP_CELLS - 5);
  const cy = clampInt(y >> CELL_SHIFT, 4, MAP_CELLS - 5);
  const veh = map.natural[CLASS_VEHICLE];
  let gaps = 0;
  for (let k = -half; k <= half; k++) {
    const yy = cy + k;
    if (yy < 3 || yy >= MAP_CELLS - 3) continue;
    const c = yy * MAP_CELLS + cx;
    const phase = (((k + half) % 7) + 7) % 7;
    if (phase >= 5) {
      if (veh[c] !== 0 && w.wKind[c] === 0) gaps++;
      const b = c - 3 * ai.fwd;
      if (phase === 5 && w.wKind[b] === 0 && canFortify(map, WORK_SANDBAG, b)) bags.push(b);
      continue;
    }
    if (w.wKind[c] === 0 && canFortify(map, WORK_WIRE, c)) wire.push(c);
    const t = c - ai.fwd;
    if (w.wKind[t] === 0 && canFortify(map, WORK_TRAP, t)) traps.push(t);
  }
  return gaps >= 2;
}

/** Roadside bombs the rebels' computer keeps laid at once, and how many it lays at a time. */
const BOMBS_KEPT = 12;
const BOMBS_AT_ONCE = 3;

/**
 * The rebels (I8): a sapper squad lays a few bombs on the roads just outside a town its
 * army holds, a different town and different stretches of road each time. True if it
 * gave the order.
 */
function roadBombs(ai: Ai, w: World, out: Command[], free: number[], purse: number): boolean {
  const map = w.map;
  if (w.tick < ai.bombAt || ai.level === 'recruit') return false;
  ai.bombAt = w.tick + MINUTE;
  const price = WORKS[WORK_BOMB].supplies;
  let laid = 0;
  for (let k = 0; k < w.workCount; k++) {
    const c = w.workCells[k];
    if (w.wKind[c] === WORK_BOMB && w.wTeam[c] === ai.team) laid++;
  }
  const want = Math.min(BOMBS_AT_ONCE, BOMBS_KEPT - laid, Math.trunc(purse / price));
  if (want <= 0) return false;
  const held: number[] = [];
  for (let t = 0; t < map.townCount; t++) if (w.townOwner[t] === ai.team) held.push(t);
  if (held.length === 0) return false;
  const t = held[nextInt(ai.rng, held.length)];
  const cx = map.townX[t] >> CELL_SHIFT;
  const cy = map.townY[t] >> CELL_SHIFT;
  const inner = (map.townR[t] >> CELL_SHIFT) + 1;
  const outer = inner + 6;
  const roads: number[] = [];
  for (let y = cy - outer; y <= cy + outer; y++) {
    if (y < 3 || y >= MAP_CELLS - 3) continue;
    for (let x = cx - outer; x <= cx + outer; x++) {
      if (x < 3 || x >= MAP_CELLS - 3) continue;
      const d2 = (x - cx) * (x - cx) + (y - cy) * (y - cy);
      if (d2 < inner * inner || d2 > outer * outer) continue;
      const c = y * MAP_CELLS + x;
      if (map.road[c] !== 0 && w.wKind[c] === 0 && canFortify(map, WORK_BOMB, c)) roads.push(c);
    }
  }
  if (roads.length === 0) return false;
  const cells: number[] = [];
  for (let n = 0; n < want * 4 && cells.length < want; n++) {
    const c = roads[nextInt(ai.rng, roads.length)];
    // Not two side by side: one vehicle would set off both.
    if (
      cells.every(
        (o) =>
          Math.abs((o & (MAP_CELLS - 1)) - (c & (MAP_CELLS - 1))) +
            Math.abs((o >> ROW_SHIFT) - (c >> ROW_SHIFT)) >
          3,
      )
    )
      cells.push(c);
  }
  // Whichever idle squad is nearest the town.
  let who = free[0];
  let best = Infinity;
  for (const i of free) {
    const dx = (w.posX[i] - map.townX[t]) >> 4;
    const dy = (w.posY[i] - map.townY[t]) >> 4;
    const d = dx * dx + dy * dy;
    if (d < best) {
      best = d;
      who = i;
    }
  }
  out.push({ type: CMD_FORTIFY, units: [who], work: WORK_BOMB, cells });
  return true;
}

/**
 * Field works: the towns it holds get a belt of wire and obstacles on the side the enemy
 * comes from, and so does its bank of a bare ford. Its sappers put them up when nothing is
 * burning, with what money is left over, and mend them when they have been shot up.
 */
function fortify(ai: Ai, w: World, out: Command[]): void {
  const map = w.map;
  const tick = w.tick;
  if (ai.sappers.length === 0 || ai.alarm !== null) return;
  const free = ai.sappers.filter(
    (i) => w.job[i] === JOB_NONE && (w.flags[i] & FLAG_MOVING) === 0 && w.attack[i] === NO_TARGET,
  );
  if (free.length === 0) return;
  // The houses first: there are few of them, and sandbags cost nothing but time.
  if (strongHouses(ai, w, out, free)) return;
  let purse = w.supplies[ai.team] - ai.resS - 120;
  if (purse < 60) return;
  // The rebels mine the roads into their towns before they string any wire.
  if (w.faction[ai.team] === FACTION_REBEL && roadBombs(ai, w, out, free, purse)) return;
  const sites = map.townCount + ai.crossings.length;
  for (let k = 0; k < sites && k < ai.fortAt.length; k++) {
    if (ai.fortAt[k] > tick) continue;
    let x: number;
    let y: number;
    let half: number;
    if (k < map.townCount) {
      if (w.townOwner[k] !== ai.team || bankOf(ai, map.townX[k], map.townY[k]) !== ai.side) {
        continue;
      }
      x = map.townX[k] + ai.fwd * (map.townR[k] + fx(14));
      y = map.townY[k];
      half = clampInt((map.townR[k] >> CELL_SHIFT) + 2, 6, 16);
    } else {
      const c = ai.crossings[k - map.townCount];
      if (c.town[ai.side] >= 0 || !ai.tune.traps) continue;
      x = c.bankX[ai.side];
      y = c.bankY[ai.side];
      half = 6;
    }
    if (expect(ai, w, x, y, 1, 0) > 12) continue;
    const wire: number[] = [];
    const traps: number[] = [];
    const bags: number[] = [];
    const open = belt(ai, w, x, y, half, wire, traps, bags);
    ai.fortAt[k] = tick + 4 * MINUTE;
    if (!open) continue;
    if (!ai.tune.traps) traps.length = 0;
    // Sandbags first (the garrison's), then the wire, then the obstacles: as far as the
    // money goes.
    const jobs: [number, number[]][] = [
      [WORK_SANDBAG, bags],
      [WORK_WIRE, wire],
      [WORK_TRAP, traps],
    ];
    let ordered = 0;
    for (const [kind, cells] of jobs) {
      const n = Math.min(cells.length, Math.trunc(purse / WORKS[kind].supplies));
      if (n <= 0) continue;
      cells.length = n;
      purse -= n * WORKS[kind].supplies;
      ordered += n;
      out.push({ type: CMD_FORTIFY, units: free, work: kind, cells });
    }
    if (k < map.townCount && bags.length > 0 && ai.nest[k] < 0) ai.nest[k] = bags[0];
    if (ordered > 0) {
      ai.laid += ordered;
      // Not everything was affordable: look again sooner.
      if (purse < 60) ai.fortAt[k] = tick + MINUTE;
      return;
    }
  }
  // Nothing to do: wait at the staging area.
  const back = free.filter((i) => dist(w.posX[i], w.posY[i], ai.stageX, ai.stageY) > wide(34));
  order(out, CMD_MOVE, back, ai.stageX, ai.stageY);
}

/**
 * The houses its garrisons hold (U5, decision 110): sappers sandbag and loophole them, the
 * ones facing the enemy first, up to `forts` in a town; where the houses are gone, the ruin
 * its men are lying in. One house at a time, by all the sappers that are free. True if
 * there was one to do.
 */
function strongHouses(ai: Ai, w: World, out: Command[], free: number[]): boolean {
  const map = w.map;
  if (ai.tune.forts === 0) return false;
  for (let t = 0; t < map.townCount; t++) {
    if (w.townOwner[t] !== ai.team || ai.garr[t].length === 0) continue;
    if (expect(ai, w, map.townX[t], map.townY[t], 1, 0) > 12) continue;
    // Ruins with its men in them count as held.
    const lying = new Set<number>();
    for (const i of ai.garr[t]) {
      if (w.inside[i] >= 0) continue;
      const s = map.structAt[cellAt(w.posX[i], w.posY[i])];
      if (s >= 0 && map.sKind[s] === S_BUILDING && w.sHp[s] <= 0) lying.add(s);
    }
    let done = 0;
    for (const s of ai.houses[t]) {
      if (done >= ai.tune.forts) break;
      if (fortified(w, s)) {
        done++;
        continue;
      }
      const held = w.sHp[s] > 0 ? w.sOcc[s] > 0 && w.sOccTeam[s] === ai.team : lying.has(s);
      if (!held) continue;
      out.push({ type: CMD_ENTRENCH, units: free.slice(0, 3), structure: s });
      return true;
    }
  }
  return false;
}

/** Give every new unit a job. */
function enlist(ai: Ai, w: World): void {
  const map = w.map;
  let inTowns = 0;
  const wanted: number[] = [];
  for (let t = 0; t < map.townCount; t++) {
    wanted.push(wantedIn(ai, w, t));
    inTowns += ai.garr[t].length;
    // Too many in a town (it was lost, or the alarm is over): the surplus joins the reserve.
    while (ai.garr[t].length > wanted[t] + 2) {
      const i = ai.garr[t].pop()!;
      ai.role[i] = R_RESERVE;
      ai.reserve.push(i);
      inTowns--;
    }
  }
  const foot = ai.have[KIND_INFANTRY] + ai.have[KIND_ATGM];
  const cap = Math.max(12, Math.trunc((foot * 6) / 10));
  let recon = 0;
  let drones = 0;
  for (const i of ai.scouts) {
    if (w.kind[i] === KIND_RECON) recon++;
    else drones++;
  }
  const tier = w.tier[ai.team];
  const reconPosts = Math.min(2 + (tier >= 2 ? 1 : 0) + (ai.level === 'hard' ? 1 : 0), 4);
  for (const i of ai.fresh) {
    const kind = w.kind[i];
    let role = R_RESERVE;
    if (kind === KIND_PARA) {
      role = R_AIRBORNE;
      ai.airborne.push(i);
    } else if (kind === KIND_RECON && recon < reconPosts) {
      role = R_SCOUT;
      recon++;
    } else if (kind === KIND_DRONE && drones < 3) {
      role = R_SCOUT;
      drones++;
    } else if (kind === KIND_ENGINEER && ai.sappers.length < ai.tune.sappers) {
      role = R_SAPPER;
      ai.sappers.push(i);
    } else if (FOOT(kind) || kind === KIND_RECON || kind === KIND_MORTAR) {
      // (A mortar team holds a town from a roof, I6.)
      let best = -1;
      let need = 0;
      for (let t = 0; t < map.townCount && inTowns < cap; t++) {
        const d = wanted[t] - ai.garr[t].length;
        if (d > need) {
          need = d;
          best = t;
        }
      }
      if (best >= 0) {
        role = R_TOWN + best;
        ai.garr[best].push(i);
        inTowns++;
      }
    }
    ai.role[i] = role;
    ai.post[i] = -1;
    ai.leg[i] = 0;
    if (role === R_RESERVE) ai.reserve.push(i);
    else if (role === R_SCOUT) ai.scouts.push(i);
  }
  ai.fresh.length = 0;
}

/**
 * Town garrisons go into the houses: the ones facing the crossing first, a few squads to a
 * house so that one collapse does not take the whole garrison, and out of any house that
 * is about to come down.
 */
function garrisons(ai: Ai, w: World, out: Command[]): void {
  const map = w.map;
  billetStart(w, ai.garr);
  for (let t = 0; t < map.townCount; t++) {
    billet(
      ai,
      w,
      out,
      ai.garr[t],
      ai.houses[t],
      map.townX[t],
      map.townY[t],
      map.townR[t] >> 1,
      ai.nest[t],
    );
  }
}

/** Squads to a ruin: more than this and one shell finds them all. */
const RUIN_ROOM = 3;

/** Before a round of `billet`: count who, of the troops in `lists`, is on the way into which house. */
export function billetStart(w: World, lists: readonly number[][]): void {
  pendingIn.fill(0, 0, w.map.structCount);
  for (const list of lists) {
    for (const i of list) {
      if (w.inside[i] < 0 && (w.flags[i] & FLAG_GARRISON) !== 0) pendingIn[w.orderStruct[i]]++;
    }
  }
}

/**
 * Does unit `i` hold house `s` from its roof (I6)? A mortar always: it cannot fire from
 * inside. A missile team on Normal and Hard, on a house of two floors or more, where it
 * reaches over the street and hits a tank on its top.
 */
function roofer(ai: Ai, w: World, i: number, s: number): boolean {
  if (stageOf(w, s) >= STAGE_GUTTED) return false;
  const k = w.kind[i];
  if (k === KIND_MORTAR) return true;
  return k === KIND_ATGM && ai.tune.cover && w.map.sFloors[s] >= 2;
}

/** The circle a computer's missile team on a roof waits on: most of its reach from up there. */
const WAIT_R = wide(30);
/** It lies in wait only with no enemy vehicle it knows of nearer than this. */
const WAIT_CLEAR = wide(70);

/**
 * Should missile team `i` (on a roof) lie in wait (I6, Normal and Hard)? Only with nothing
 * to shoot at and no enemy vehicle known nearby: an ambush is laid before the fight, never
 * in the middle of one.
 */
function lieInWait(ai: Ai, w: World, i: number): boolean {
  if (w.kind[i] !== KIND_ATGM || !ai.tune.cover) return false;
  if (w.stance[i] !== STANCE_FREE || w.attack[i] !== NO_TARGET) return false;
  // Found out already: lying low now would only cost it its first shots.
  if (w.spotted[i] > w.tick) return false;
  for (const e of ai.seen) {
    if (w.state[e] !== STATE_ALIVE || kindOf(w, e).cls !== CLASS_VEHICLE) continue;
    if (dist(w.posX[e], w.posY[e], w.posX[i], w.posY[i]) < WAIT_CLEAR) return false;
  }
  return true;
}

/**
 * Put `units` into `houses`, the first in the list first and three to a house before any
 * house is filled. Who finds no house holds the sandbags at `nest` (a cell, or -1), or
 * stays within `r` of (x, y). Call `billetStart` first.
 */
export function billet(
  ai: Ai,
  w: World,
  out: Command[],
  units: readonly number[],
  houses: readonly number[],
  x: number,
  y: number,
  r: number,
  nest: number,
): void {
  const map = w.map;
  const batches = new Map<number, number[]>();
  const loose: number[] = [];
  for (const i of units) {
    const at = w.inside[i];
    if (at >= 0) {
      if (w.sHp[at] * 3 >= map.sMaxHp[at]) {
        // In a good house already: a mortar (always) or a missile team (Normal and Hard)
        // goes up on its roof (I6).
        if (w.roof[i] === 0 && roofer(ai, w, i, at)) {
          out.push({ type: CMD_ROOF, units: [i], structure: at });
        } else if (w.roof[i] !== 0 && lieInWait(ai, w, i)) {
          // A missile team on a roof with nothing about lies in wait for the armour.
          out.push({ type: CMD_AMBUSH, units: [i], x: w.posX[i], y: w.posY[i], radius: WAIT_R });
        }
        continue;
      }
    } else if ((w.flags[i] & FLAG_GARRISON) !== 0) continue;
    let best = -1;
    for (let pass = 0; pass < 2 && best < 0; pass++) {
      for (const s of houses) {
        if (s === at || w.sHp[s] <= 0 || w.sHp[s] * 3 < map.sMaxHp[s]) continue;
        if (w.sOcc[s] > 0 && w.sOccTeam[s] !== ai.team) continue;
        const room = Math.min(map.sW[s] * map.sH[s], GARRISON_MAX, pass === 0 ? 3 : GARRISON_MAX);
        if (w.sOcc[s] + pendingIn[s] >= room) continue;
        best = s;
        break;
      }
    }
    if (best < 0) {
      if (at < 0 && (w.flags[i] & FLAG_MOVING) === 0) loose.push(i);
      continue;
    }
    pendingIn[best]++;
    const list = batches.get(best);
    if (list) list.push(i);
    else batches.set(best, [i]);
  }
  for (const [structure, list] of batches) {
    const up = list.filter((i) => roofer(ai, w, i, structure));
    const down = up.length === 0 ? list : list.filter((i) => !up.includes(i));
    if (up.length > 0) out.push({ type: CMD_ROOF, units: up, structure });
    if (down.length > 0) out.push({ type: CMD_GARRISON, units: down, structure });
  }
  // No house left to hold: the rubble of the town is cover too. A ruin halves what reaches
  // the men lying in it, and a ruin that has been dug in does better than that.
  if (loose.length > 0) {
    const room = new Map<number, number>();
    for (const i of units) {
      const s = map.structAt[cellAt(w.posX[i], w.posY[i])];
      if (w.inside[i] < 0 && s >= 0 && w.sHp[s] <= 0) room.set(s, (room.get(s) ?? 0) + 1);
    }
    const ruins = houses.filter((s) => w.sHp[s] <= 0);
    ruins.sort((a, b) => Number(fortified(w, b)) - Number(fortified(w, a)));
    let k = 0;
    for (let n = loose.length - 1; n >= 0 && k < ruins.length; n--) {
      const i = loose[n];
      const at = map.structAt[cellAt(w.posX[i], w.posY[i])];
      if (at >= 0 && w.sHp[at] <= 0) {
        // In one already.
        loose.splice(n, 1);
        continue;
      }
      while (k < ruins.length && (room.get(ruins[k]) ?? 0) >= RUIN_ROOM) k++;
      if (k >= ruins.length) break;
      const s = ruins[k];
      room.set(s, (room.get(s) ?? 0) + 1);
      out.push({ type: CMD_MOVE, units: [i], x: structX(map, s), y: structY(map, s) });
      loose.splice(n, 1);
    }
  }
  if (nest >= 0 && map.type[nest] === T_SANDBAG && loose.length > 0) {
    // Unless it has dug positions at the edge: those face the enemy.
    const idle = loose.filter((i) => !isCoverCell(map, cellAt(w.posX[i], w.posY[i])));
    if (idle.length > 0) {
      out.push({ type: CMD_OCCUPY, units: idle, x: cellX(nest), y: cellY(nest) });
    }
    return;
  }
  const far = loose.filter((i) => dist(w.posX[i], w.posY[i], x, y) > r);
  order(out, CMD_ATTACK_MOVE, far, x, y);
}

/** The outer crossing (a bare ford) with the least enemy on its far bank, or -1. */
function quietFord(ai: Ai, w: World, x: number, y: number): number {
  let best = -1;
  let bestCost = 0;
  for (let k = 0; k < ai.crossings.length; k++) {
    const c = ai.crossings[k];
    if (c.town[0] >= 0 || c.town[1] >= 0) continue;
    const far = 1 - ai.side;
    const cost =
      (dist(x, y, c.x, c.y) >> FP_SHIFT) + 6 * expect(ai, w, c.bankX[far], c.bankY[far], 2, 0);
    if (best < 0 || cost < bestCost) {
      best = k;
      bestCost = cost;
    }
  }
  return best;
}

/**
 * Scouts. Recon teams take posts in order: the central crossing, a hide in sight of the
 * enemy base (reached over a quiet outer ford), then the two outer fords. Drones fly a
 * round over the enemy base, his towns and whatever the army is attacking.
 */
function scouting(ai: Ai, w: World, out: Command[]): void {
  const map = w.map;
  // A commander with few eyes never sends a team to hide in sight of the enemy base.
  const taken = [false, ai.tune.eyes < 2, false, false];
  let slot = 0;
  for (const i of ai.scouts)
    if (w.kind[i] === KIND_RECON && ai.post[i] >= 0) taken[ai.post[i]] = true;
  const outer = ai.crossings.filter((c) => c.town[0] < 0 && c.town[1] < 0);
  const rounds: number[] = [ai.foeX, ai.foeY];
  for (let t = 0; t < map.townCount; t++) {
    if (bankOf(ai, map.townX[t], map.townY[t]) !== ai.side) rounds.push(map.townX[t], map.townY[t]);
  }
  const obj = ai.forces[0].obj;
  if (obj !== null && ai.forces[0].state !== F_IDLE) rounds.push(obj.x, obj.y, obj.x, obj.y);
  const turn = Math.trunc(w.tick / ai.tune.patrol);
  for (const i of ai.scouts) {
    if ((w.flags[i] & FLAG_MOVING) !== 0) continue;
    let tx = ai.stageX;
    let ty = ai.stageY;
    if (w.kind[i] === KIND_DRONE) {
      const k = (slot++ + turn) % (rounds.length >> 1);
      tx = rounds[2 * k];
      ty = rounds[2 * k + 1];
    } else {
      if (ai.post[i] < 0) {
        const free = taken.indexOf(false);
        ai.post[i] = free < 0 ? 0 : free;
        taken[ai.post[i]] = true;
        ai.leg[i] = 0;
      }
      const post = ai.post[i];
      const mid = ai.crossings.find((c) => c.town[ai.side] === ai.side);
      if (post === 0 && mid) {
        tx = mid.bankX[ai.side] + ai.fwd * fx(14);
        ty = mid.bankY[ai.side];
      } else if (post === 1) {
        // Leg 0: over a quiet ford. Leg 1: to a hide short of the enemy base.
        const ford = quietFord(ai, w, w.posX[i], w.posY[i]);
        const far = 1 - ai.side;
        if (ai.leg[i] === 0 && ford >= 0) {
          tx = ai.crossings[ford].bankX[far];
          ty = ai.crossings[ford].bankY[far];
          if (bankOf(ai, w.posX[i], w.posY[i]) === far) ai.leg[i] = 1;
        }
        if (ai.leg[i] === 1 || ford < 0) {
          tx = ai.foeX - ai.fwd * wide(62);
          ty = ai.foeY + (w.posY[i] < ai.foeY ? -wide(30) : wide(30));
        }
      } else if (post >= 2 && post - 2 < outer.length) {
        tx = outer[post - 2].bankX[ai.side];
        ty = outer[post - 2].bankY[ai.side];
      }
    }
    if (dist(w.posX[i], w.posY[i], tx, ty) > fx(10)) order(out, CMD_MOVE, [i], tx, ty);
  }
}

/** The worst intrusion on what the AI holds: its base, its towns, the sites it works. */
function findAlarm(ai: Ai, w: World): Alarm | null {
  if (ai.seen.length === 0) return null;
  const map = w.map;
  // x, y, radius, town or -1, site or -1, base flag: six numbers per asset.
  const assets: number[] = [];
  for (let s = 0; s < map.structCount; s++) {
    if (w.sTeam[s] === ai.team && w.sHp[s] > 0) {
      assets.push(structX(map, s), structY(map, s), wide(55), -1, -1, 1);
    }
  }
  for (let t = 0; t < map.townCount; t++) {
    if (w.townOwner[t] === ai.team || ai.garr[t].length > 0) {
      assets.push(map.townX[t], map.townY[t], map.townR[t] + wide(30), t, -1, 0);
    }
  }
  for (let k = 0; k < map.siteCount; k++) {
    if (ai.siteCap[k] > 0 || ai.siteBad[k] > w.tick) {
      assets.push(map.siteX[k], map.siteY[k], wide(45), -1, k, 0);
    }
  }
  const count = assets.length / 6;
  const sum = new Int32Array(count);
  const sx = new Float64Array(count);
  const sy = new Float64Array(count);
  const num = new Int32Array(count);
  for (const e of ai.seen) {
    const kind = w.kind[e];
    if (POWER[kind] <= 2) continue;
    const x = w.posX[e];
    const y = w.posY[e];
    for (let a = 0; a < count; a++) {
      const r = assets[6 * a + 2];
      const dx = x - assets[6 * a];
      const dy = y - assets[6 * a + 1];
      if (dx * dx + dy * dy > r * r) continue;
      sum[a] += Math.trunc((POWER[kind] * w.hp[e]) / kindOf(w, e).hp) + 1;
      sx[a] += x;
      sy[a] += y;
      num[a]++;
      if (assets[6 * a + 4] >= 0) ai.siteBad[assets[6 * a + 4]] = w.tick + 30 * TICK_RATE;
      break;
    }
  }
  let best = -1;
  for (let a = 0; a < count; a++) {
    if (sum[a] === 0) continue;
    // The base outranks everything else.
    const key = sum[a] + (assets[6 * a + 5] !== 0 ? 1000000 : 0);
    if (best < 0 || key > sum[best] + (assets[6 * best + 5] !== 0 ? 1000000 : 0)) best = a;
  }
  if (best < 0) return null;
  return {
    x: Math.trunc(sx[best] / num[best]),
    y: Math.trunc(sy[best] / num[best]),
    threat: sum[best],
    base: assets[6 * best + 5] !== 0,
    town: assets[6 * best + 3],
  };
}

/**
 * The reserve waits at the staging area and goes for whatever sets off an alarm, if it can
 * win there (it always fights for the base).
 */
function runReserve(ai: Ai, w: World, out: Command[]): void {
  let a = ai.alarm;
  // A slow commander: the intrusion has to last a while before anyone is sent.
  if (a !== null && w.tick - ai.alarmSince < (a.base ? ai.tune.react >> 1 : ai.tune.react))
    a = null;
  const hidden = takeCover(ai, w, out, ai.reserve, a?.x ?? ai.stageX, a?.y ?? ai.stageY);
  const units = ai.reserve.filter(
    (i) => (w.kind[i] !== KIND_STRIKE || a !== null) && !hidden.has(i),
  );
  if (a !== null && (a.base || strength(w, ai.reserve) * 100 >= a.threat * 70)) {
    const go = units.filter(
      (i) =>
        w.attack[i] === NO_TARGET &&
        dist(w.targetX[i], w.targetY[i], a.x, a.y) > wide(24) &&
        dist(w.posX[i], w.posY[i], a.x, a.y) > fx(12),
    );
    order(out, CMD_ATTACK_MOVE, go, a.x, a.y);
    return;
  }
  const back = units.filter(
    (i) =>
      (w.flags[i] & FLAG_MOVING) === 0 &&
      w.attack[i] === NO_TARGET &&
      dist(w.posX[i], w.posY[i], ai.stageX, ai.stageY) > wide(34),
  );
  order(out, CMD_ATTACK_MOVE, back, ai.stageX, ai.stageY);
}

/**
 * The way points from a point to an objective. On the same bank there are none. Across
 * the river: the two banks of the crossing that costs least, counting the distance, the enemy known to
 * stand on its far bank, and an enemy-held settlement in the way. So a defended bridge is
 * turned by a ford, not stormed, unless the bridge town is the objective itself.
 */
function route(ai: Ai, w: World, x: number, y: number, obj: Objective, raid: boolean): number[] {
  const from = bankOf(ai, x, y);
  const to = bankOf(ai, obj.x, obj.y);
  if (from === to || ai.crossings.length === 0) return [];
  let best = -1;
  let bestCost = 0;
  for (let k = 0; k < ai.crossings.length; k++) {
    const c = ai.crossings[k];
    let cost =
      (dist(x, y, c.bankX[from], c.bankY[from]) + dist(c.bankX[to], c.bankY[to], obj.x, obj.y)) >>
      FP_SHIFT;
    cost += 4 * expect(ai, w, c.bankX[to], c.bankY[to], 2, 0);
    const town = c.town[to];
    if (town >= 0 && !(obj.kind === OBJ_TOWN && obj.id === town)) {
      if (w.townOwner[town] === ai.enemy) cost += 150;
      else if (w.townOwner[town] !== ai.team) cost += 40;
    }
    // Raiders keep clear of settlements altogether; the hard AI varies its line of march.
    if (raid && town >= 0) cost += 400;
    if (ai.level === 'hard') cost += nextInt(ai.rng, 40);
    if (ai.lanes) {
      // Several ways, none of them obvious: no two attacks need come the same way, and a
      // raid goes where the army does not.
      cost += nextInt(ai.rng, 220);
      if (raid && k === ai.armyLane) cost += 300;
    }
    if (best < 0 || cost < bestCost) {
      best = k;
      bestCost = cost;
    }
  }
  const c = ai.crossings[best];
  if (!raid) ai.armyLane = best;
  // The way points end short of the objective: the last leg is the assault itself. A
  // town that is its own bridgehead is assaulted straight from the near bank.
  if (dist(c.bankX[to], c.bankY[to], obj.x, obj.y) < wide(60))
    return [c.bankX[from], c.bankY[from]];
  return [c.bankX[from], c.bankY[from], c.bankX[to], c.bankY[to]];
}

/**
 * What to attack next with `power`, from (x, y): the objective with the best value for
 * the resistance expected, among those it can expect to take. Null if there is none.
 */
function chooseObjective(ai: Ai, w: World, x: number, y: number, power: number): Objective | null {
  const map = w.map;
  const minute = Math.trunc(w.tick / MINUTE);
  const ratio = ai.tune.ratio;
  let best: Objective | null = null;
  let bestScore = -1000000;
  let fallback: Objective | null = null;
  let fallbackScore = -1000000;
  const consider = (obj: Objective, value: number, need: number) => {
    const score = Math.trunc((value * 2000) / (200 + need)) - (dist(x, y, obj.x, obj.y) >> 13);
    if (power * 100 >= need * ratio) {
      if (score > bestScore) {
        best = obj;
        bestScore = score;
      }
    } else if (power >= need && score > fallbackScore) {
      fallback = obj;
      fallbackScore = score;
    }
  };
  let foeTowns = 0;
  for (let t = 0; t < map.townCount; t++) {
    const owner = w.townOwner[t];
    if (owner === ai.enemy) foeTowns++;
    if (owner === ai.team) continue;
    const mine = bankOf(ai, map.townX[t], map.townY[t]) === ai.side;
    // Beaten there not long ago, and not a commander who tries again (its own side of the
    // map it always fights for).
    if (!mine && ai.shun[t] > w.tick) continue;
    // A town the enemy holds has a garrison whether or not it has shown itself: troops in
    // houses are seen only when they fire.
    const hidden = owner === ai.enemy ? Math.min(260, 50 + 8 * minute) : 0;
    const need = Math.max(
      ai.grudge[t],
      hidden,
      expect(ai, w, map.townX[t], map.townY[t], 3, mine ? 0 : Math.min(160, 8 * minute)),
    );
    let value = 100;
    if (ai.held[t] !== 0) value += 60;
    if (mine) value += 40;
    if (owner === ai.enemy) value += 30;
    consider({ kind: OBJ_TOWN, id: t, x: map.townX[t], y: map.townY[t] }, value, need);
  }
  for (let s = 0; s < map.structCount; s++) {
    if (ai.known[s] === 0 || w.sHp[s] <= 0 || w.sTeam[s] !== ai.enemy) continue;
    const sx = structX(map, s);
    const sy = structY(map, s);
    if (w.sType[s] === B_HQ || dist(sx, sy, ai.foeX, ai.foeY) < wide(110)) continue;
    // An outlying depot: his income, and usually the softest thing he owns.
    consider({ kind: OBJ_POINT, id: s, x: sx, y: sy }, 70, expect(ai, w, sx, sy, 2, 4 * minute));
  }
  // The base last: it is the furthest, a headquarters takes long to bring down, and an
  // enemy who still holds towns pays for a new army while it burns.
  const need = Math.max(
    ai.grudge[MAX_TOWNS],
    100 + 40 * foeTowns + expect(ai, w, ai.foeX, ai.foeY, 4, Math.min(300, 60 + 10 * minute)),
  );
  let value = 60;
  if (foeTowns === 0) value += 150;
  if (w.pop[ai.team] * 10 >= Math.min(w.popCap[ai.team], ai.tune.size) * 9) value += 100;
  if (power > 700) value += 100;
  if (ai.shun[MAX_TOWNS] <= w.tick) {
    consider({ kind: OBJ_BASE, id: -1, x: ai.foeX, y: ai.foeY }, value, need);
  }
  if (best !== null) return best;
  // Nothing it is sure of. An army that has grown large and has sat for four minutes goes
  // anyway, for the best of what it at least matches: waiting only helps the defender.
  // (For the small armies of the lower levels "large" is most of what they may keep.)
  const large = Math.min(3 * ai.tune.minArmy, 4 * ai.tune.size);
  if (power >= large && w.tick - ai.lastAttack > 4 * MINUTE) return fallback;
  return null;
}

/** A raid target: a resource site on the enemy bank, away from his base and his troops. */
function raidTarget(ai: Ai, w: World): Objective | null {
  const map = w.map;
  let best: Objective | null = null;
  let bestCost = 0;
  for (let k = 0; k < map.siteCount; k++) {
    const x = map.siteX[k];
    const y = map.siteY[k];
    if (bankOf(ai, x, y) === ai.side) continue;
    if (map.siteKind[k] !== SITE_FUEL && w.siteStock[k] <= 0) continue;
    if (dist(x, y, ai.foeX, ai.foeY) < wide(90)) continue;
    const cost = 10 * expect(ai, w, x, y, 2, 0) + nextInt(ai.rng, 60);
    if (best === null || cost < bestCost) {
      best = { kind: OBJ_POINT, id: -1, x, y };
      bestCost = cost;
    }
  }
  return best;
}

/**
 * Where a skirmishing party of this strength goes: a flag the enemy holds or nobody
 * does, a stockpile on his side, or a place where a few of his troops were seen lately.
 * Never his base, never where another party is going, and nowhere it expects to meet much
 * more than itself: the point is a fight it can walk away from.
 */
function probeTarget(ai: Ai, w: World, power: number): Objective | null {
  const map = w.map;
  let best: Objective | null = null;
  let bestCost = 0;
  const consider = (x: number, y: number) => {
    if (dist(x, y, ai.foeX, ai.foeY) < wide(110)) return;
    const there = expect(ai, w, x, y, 1, 0);
    if (there > 2 * power + 30) return;
    let cost =
      4 * there + (dist(x, y, ai.stageX, ai.stageY) >> (FP_SHIFT + 2)) + nextInt(ai.rng, 120);
    for (const o of ai.forces) {
      if (o.state !== F_IDLE && o.obj !== null && dist(x, y, o.obj.x, o.obj.y) < wide(60))
        cost += 400;
    }
    if (best === null || cost < bestCost) {
      best = { kind: OBJ_POINT, id: -1, x, y };
      bestCost = cost;
    }
  };
  // A level with a single party only answers the enemy: it goes where he holds a flag or
  // was seen, and takes no empty ground with it (easy stays small, decision 070).
  const grab = ai.tune.probes > 1;
  for (let t = 0; t < map.townCount; t++) {
    const owner = w.townOwner[t];
    if (owner === ai.enemy || (grab && owner !== ai.team)) consider(map.townX[t], map.townY[t]);
  }
  for (let k = 0; grab && k < map.siteCount; k++) {
    if (bankOf(ai, map.siteX[k], map.siteY[k]) === ai.side) continue;
    if (map.siteKind[k] !== SITE_FUEL && w.siteStock[k] <= 0) continue;
    consider(map.siteX[k], map.siteY[k]);
  }
  for (let c = 0; c < CC; c++) {
    if (ai.threat[c] <= 0 || w.tick - ai.seenAt[c] > 2 * MINUTE) continue;
    consider(((c % CD) << CS) + (1 << (CS - 1)), (Math.trunc(c / CD) << CS) + (1 << (CS - 1)));
  }
  return best;
}

/**
 * Where paratroops go: a flag the enemy holds or a stockpile on his side, away from his
 * base and from wherever his troops were seen, and for troops already down the nearer the
 * better. They are there to take ground behind him and to make him turn round.
 */
function dropTarget(
  ai: Ai,
  w: World,
  fromX: number,
  fromY: number,
  near: boolean,
): Objective | null {
  const map = w.map;
  let best: Objective | null = null;
  let bestCost = 0;
  const consider = (x: number, y: number, bonus: number) => {
    if (dist(x, y, ai.foeX, ai.foeY) < wide(80)) return;
    const there = expect(ai, w, x, y, 1, 0);
    if (there > 60) return;
    let cost = 6 * there - bonus + nextInt(ai.rng, 80);
    if (near) cost += dist(x, y, fromX, fromY) >> (FP_SHIFT + 1);
    if (best === null || cost < bestCost) {
      best = { kind: OBJ_POINT, id: -1, x, y };
      bestCost = cost;
    }
  };
  for (let t = 0; t < map.townCount; t++) {
    if (w.townOwner[t] === ai.enemy) consider(map.townX[t], map.townY[t], 150);
  }
  for (let k = 0; k < map.siteCount; k++) {
    if (bankOf(ai, map.siteX[k], map.siteY[k]) === ai.side) continue;
    if (map.siteKind[k] !== SITE_FUEL && w.siteStock[k] <= 0) continue;
    consider(map.siteX[k], map.siteY[k], 0);
  }
  return best;
}

const IS_AIR_KIND = KINDS.map((k) => k.cls === CLASS_AIR);
/** How far round a point each strike is reckoned to reach, for choosing where to call it. */
const STRIKE_FOOTPRINT = [0, fx(6), fx(14), fx(24)];
/** It keeps its jet away from air defence it knows of within this of the point. */
const STRIKE_AA_CLEAR = wide(40);
/** Bombs are not called this close to its own troops (the swarm only dives on the enemy). */
const STRIKE_OWN_CLEAR = [0, fx(12), fx(20), 0];

/**
 * The air strike (I7). Once it has the top tier and the strike is ready, every few seconds
 * it looks over what it can see of the enemy for the point where the strike would hit the
 * most (by POWER, armour counting most for the swarm), away from known air defence and
 * from its own men, and calls it there if that is worth `strikeWorth`.
 */
function airStrike(ai: Ai, w: World, out: Command[]): void {
  const tune = ai.tune;
  const team = ai.team;
  if (tune.strikeWorth <= 0 || w.tick < tune.strikeFrom) return;
  if (w.tick - ai.strikeLook < 5 * TICK_RATE) return;
  ai.strikeLook = w.tick;
  if (strikeStatus(w, team) !== STRIKE_READY) return;
  const type = strikeOf(w, team);
  const R = STRIKE_FOOTPRINT[type];
  const own = STRIKE_OWN_CLEAR[type];
  const seen = ai.seen;
  let best = -1;
  let bestWorth = tune.strikeWorth - 1;
  for (let a = 0; a < seen.length; a++) {
    const i = seen[a];
    if (IS_AIR_KIND[w.kind[i]]) continue;
    const x = w.posX[i];
    const y = w.posY[i];
    let worth = 0;
    let shy = false;
    for (let b = 0; b < seen.length && !shy; b++) {
      const j = seen[b];
      const d = dist(x, y, w.posX[j], w.posY[j]);
      if (w.kind[j] === KIND_AD && d < STRIKE_AA_CLEAR) shy = true;
      if (d >= R || IS_AIR_KIND[w.kind[j]]) continue;
      // Free-fall bombs are for what stands still: a column on the move is gone by then.
      if (type === AIR_STICK && w.inside[j] < 0 && (w.velX[j] !== 0 || w.velY[j] !== 0)) continue;
      // The swarm wants vehicles, and cannot find what is in a house.
      if (type === AIR_SWARM && (w.inside[j] >= 0 || FOOT(w.kind[j]))) {
        worth += w.inside[j] >= 0 ? 0 : POWER[w.kind[j]] >> 1;
      } else worth += POWER[w.kind[j]];
    }
    if (shy || worth <= bestWorth) continue;
    if (own > 0 && friendNear(w, team, x, y, own)) continue;
    best = i;
    bestWorth = worth;
  }
  if (best < 0) return;
  out.push({ type: CMD_AIRSTRIKE, team, x: w.posX[best], y: w.posY[best] });
  ai.plan = 'air strike';
}

/** Has `team` anyone on the ground within `r` of (x, y)? */
function friendNear(w: World, team: number, x: number, y: number, r: number): boolean {
  for (let j = 0; j < w.count; j++) {
    if (w.state[j] !== STATE_ALIVE || w.team[j] !== team || IS_AIR_KIND[w.kind[j]]) continue;
    if (dist(x, y, w.posX[j], w.posY[j]) < r) return true;
  }
  return false;
}

/**
 * The paratroops. With a planeload in reserve, the time come and a place worth it, the
 * plane is sent. Those on the ground go for their objective and hold it; once it is
 * theirs and quiet they pick the next one in reach.
 */
function airborne(ai: Ai, w: World, out: Command[]): void {
  const tune = ai.tune;
  const team = ai.team;
  if (
    tune.paras > 0 &&
    w.tick >= tune.dropFrom &&
    w.tick - ai.lastDrop >= tune.dropEvery &&
    w.paraReserve[team] >= Math.min(tune.paras, PARA_PLANE_LOAD) &&
    ai.airborne.length === 0 &&
    ai.alarm === null
  ) {
    const obj = dropTarget(ai, w, 0, 0, false);
    if (obj !== null) {
      out.push({ type: CMD_PARADROP, team, x: obj.x, y: obj.y });
      ai.dropX = obj.x;
      ai.dropY = obj.y;
      ai.lastDrop = w.tick;
      ai.plan = 'paratroops';
    }
  }
  const units = ai.airborne;
  if (units.length === 0) return;
  const [cx, cy] = centre(w, units);
  if (
    dist(cx, cy, ai.dropX, ai.dropY) < wide(26) &&
    expect(ai, w, ai.dropX, ai.dropY, 1, 0) === 0
  ) {
    // Nobody left here. If it is a flag, stay until it is taken.
    let taking = false;
    for (let t = 0; t < w.map.townCount; t++) {
      if (dist(w.map.townX[t], w.map.townY[t], ai.dropX, ai.dropY) > fx(8)) continue;
      taking = w.townOwner[t] !== team;
    }
    if (!taking) {
      const next = dropTarget(ai, w, cx, cy, true);
      if (next !== null && dist(next.x, next.y, ai.dropX, ai.dropY) > wide(20)) {
        ai.dropX = next.x;
        ai.dropY = next.y;
      }
    }
  }
  const idle = units.filter(
    (i) =>
      (w.flags[i] & FLAG_MOVING) === 0 &&
      w.attack[i] === NO_TARGET &&
      w.inside[i] < 0 &&
      dist(w.posX[i], w.posY[i], ai.dropX, ai.dropY) > fx(14),
  );
  order(out, CMD_ATTACK_MOVE, idle, ai.dropX, ai.dropY);
}

function setOut(ai: Ai, w: World, f: Force, units: number[], obj: Objective): void {
  const [cx, cy] = centre(w, units);
  if (f.role === R_ARMY) {
    const what = ['', 'the base', 'a depot'][obj.kind];
    ai.plan = `attack ${obj.kind === OBJ_TOWN ? w.map.townName[obj.id] : what}`;
  }
  f.obj = obj;
  f.wps = route(ai, w, cx, cy, obj, raiding(f.role));
  f.wp = 0;
  f.state = f.wps.length > 0 ? F_MARCH : F_ASSAULT;
  f.since = w.tick;
  f.quiet = 0;
  f.smoked = false;
  f.turned = false;
  f.arrived = 0;
}

/** Break off. A beaten army remembers what it was beaten with, and comes back with more. */
function retreat(ai: Ai, f: Force, w: World, beaten: boolean): void {
  const obj = f.obj;
  if (beaten && f.role === R_ARMY && obj !== null && obj.kind !== OBJ_POINT) {
    const k = obj.kind === OBJ_TOWN ? obj.id : MAX_TOWNS;
    if (f.launch > ai.grudge[k]) ai.grudge[k] = f.launch;
    if (ai.tune.sulk > 0) ai.shun[k] = w.tick + ai.tune.sulk;
  }
  if (f.role === R_ARMY) ai.restUntil = w.tick + ai.tune.rest;
  f.state = F_RETREAT;
  f.since = w.tick;
  f.obj = null;
}

/** One think of the field army (which = 0) or the raiding party (1). */
function runForce(ai: Ai, w: World, out: Command[], which: number): void {
  const f = ai.forces[which];
  const units = ai.members[which];
  const raid = which >= 1;
  const probe = which >= 2;
  const tick = w.tick;
  const tune = ai.tune;
  if (!raid && (f.state === F_IDLE || f.state === F_RETREAT) && ai.joining.length > 0) {
    for (const i of ai.joining) ai.role[i] = R_RESERVE;
    ai.reserve.push(...ai.joining);
    ai.joining.length = 0;
  }
  if (f.state === F_IDLE) {
    let busy: Set<number> | undefined;
    // Not while the base is under attack or the reserve has its hands full with an intruder.
    const al = ai.alarm;
    if (al !== null && (al.base || al.threat * 3 > strength(w, ai.reserve))) return;
    if (!raid && tick < ai.restUntil) return;
    if (probe) {
      if (which - 2 >= tune.probes || tick < tune.probeFrom) return;
      if (tick - ai.lastProbe < tune.probeEvery) return;
      // Squads that are whole, and one carrier with them if there is one: enough to be
      // worth shooting at, too few to be worth an army's while.
      const party: number[] = [];
      let carrier = -1;
      for (const i of ai.reserve) {
        if (w.hp[i] * 4 < kindOf(w, i).hp * 3) continue;
        if (FOOT(w.kind[i]) && party.length < tune.probeSize) party.push(i);
        else if (w.kind[i] === KIND_IFV && carrier < 0) carrier = i;
      }
      if (party.length < Math.min(3, tune.probeSize)) return;
      if (carrier >= 0 && tune.probeSize >= 5) party.push(carrier);
      const obj = probeTarget(ai, w, strength(w, party));
      if (obj === null) return;
      for (const i of party) ai.role[i] = f.role;
      ai.reserve = ai.reserve.filter((i) => ai.role[i] === R_RESERVE);
      f.launch = strength(w, party);
      f.done = 0;
      ai.lastProbe = tick;
      setOut(ai, w, f, party, obj);
      units.push(...party);
    } else if (raid) {
      if (tune.raids === 0 || tick < tune.raids || tick - ai.lastRaid < 3 * MINUTE) return;
      const ifvs = ai.reserve.filter(
        (i) => w.kind[i] === KIND_IFV && w.hp[i] * 2 > kindOf(w, i).hp,
      );
      if (ifvs.length < tune.raidParty) return;
      const obj = raidTarget(ai, w);
      if (obj === null) return;
      const party = ifvs.slice(0, tune.raidParty);
      for (const i of party) ai.role[i] = R_RAID;
      ai.reserve = ai.reserve.filter((i) => ai.role[i] === R_RESERVE);
      f.launch = strength(w, party);
      f.done = 0;
      ai.lastRaid = tick;
      setOut(ai, w, f, party, obj);
      units.push(...party);
      ai.plan = 'raid';
    } else {
      const power = strength(w, ai.reserve);
      if (power < tune.minArmy) return;
      const [cx, cy] = centre(w, ai.reserve);
      const obj = chooseObjective(ai, w, cx, cy, power);
      if (obj === null) return;
      // Across the river only when the time has come; its own bank it clears at once.
      if (across(ai, obj.x, obj.y) && tick < tune.firstAttack) return;
      for (const i of ai.reserve) ai.role[i] = R_ARMY;
      units.push(...ai.reserve);
      ai.reserve.length = 0;
      f.launch = power;
      f.done = 0;
      ai.lastAttack = tick;
      if (across(ai, obj.x, obj.y)) ai.attacks++;
      setOut(ai, w, f, units, obj);
      if (tune.carriers && f.wps.length > 0) busy = mount(w, out, f, units);
    }
    if (f.wps.length > 0) marchOrders(ai, w, out, f, units, true, busy);
    return;
  }
  if (units.length === 0) {
    f.state = F_IDLE;
    f.obj = null;
    return;
  }
  const power = strength(w, units) + ai.aboard[which];
  const [cx, cy] = centre(w, units);
  if (f.state === F_RETREAT) {
    let home = 0;
    for (const i of units) if (dist(w.posX[i], w.posY[i], ai.stageX, ai.stageY) < wide(45)) home++;
    if (home * 10 >= units.length * 6 || tick - f.since > 2 * MINUTE) {
      for (const i of units) ai.role[i] = R_RESERVE;
      f.state = F_IDLE;
      return;
    }
    const lost = units.filter(
      (i) =>
        (w.flags[i] & FLAG_MOVING) === 0 &&
        dist(w.posX[i], w.posY[i], ai.stageX, ai.stageY) > wide(40),
    );
    fallBack(ai, w, out, lost, ai.stageX, ai.stageY);
    return;
  }
  // Break off: too little left, the enemy in front too strong, or the base calling.
  const local = expect(ai, w, cx, cy, 2, 0);
  const a = ai.alarm;
  if (
    // (A skirmishing party is not there to win: it goes home as soon as it is hurt.)
    power * 100 < f.launch * (probe ? 70 : tune.breakOff) ||
    local > 2 * power + 40 ||
    (local * 10 > power * tune.odds && power * 10 < f.launch * 9) ||
    (a !== null && a.base && a.threat * 2 > 3 * strength(w, ai.reserve) + 20)
  ) {
    retreat(ai, f, w, true);
    fallBack(ai, w, out, units, ai.stageX, ai.stageY);
    if (!probe) ai.plan = raid ? 'raid breaks off' : 'army falls back';
    return;
  }
  if (!raid) {
    // Reinforcements: a reserve that has grown to a third of the army goes after it, once
    // the army is where it is going (on the march they would only string it out). They
    // count as part of it when they have caught up.
    const more = strength(w, ai.reserve);
    if (a === null && f.state === F_ASSAULT && more >= Math.max(100, Math.trunc(f.launch / 3))) {
      for (const i of ai.reserve) ai.role[i] = R_JOIN;
      order(out, CMD_ATTACK_MOVE, ai.reserve.slice(), cx, cy);
      ai.joining.push(...ai.reserve);
      ai.reserve.length = 0;
    }
    const lagging: number[] = [];
    for (const i of ai.joining) {
      if (dist(w.posX[i], w.posY[i], cx, cy) < wide(50)) {
        ai.role[i] = R_ARMY;
        units.push(i);
        f.launch += Math.trunc((POWER[w.kind[i]] * w.hp[i]) / kindOf(w, i).hp);
      } else if ((w.flags[i] & FLAG_MOVING) === 0 && w.attack[i] === NO_TARGET) lagging.push(i);
    }
    order(out, CMD_ATTACK_MOVE, lagging, cx, cy);
  }
  if (f.state === F_MARCH) {
    const tx = f.wps[2 * f.wp];
    const ty = f.wps[2 * f.wp + 1];
    let line = 0;
    let there = 0;
    for (const i of units) {
      if (!LINE[w.kind[i]]) continue;
      line++;
      if (dist(w.posX[i], w.posY[i], tx, ty) < wide(38)) there++;
    }
    // Move on when half the line has closed up: an army that arrives in a trickle is
    // beaten in a trickle.
    if (there * 2 >= line || tick - f.since > 75 * TICK_RATE) {
      f.since = tick;
      if (2 * (f.wp + 1) >= f.wps.length) {
        f.state = F_ASSAULT;
        f.quiet = 0;
      } else {
        // On the near bank, about to cross. Look again: if the enemy now stands on the far
        // bank in strength, take another crossing (once), or do not cross at all.
        const nx = f.wps[2 * f.wp + 2];
        const ny = f.wps[2 * f.wp + 3];
        if (!raid && expect(ai, w, nx, ny, 2, 0) * 10 > power * 6) {
          const again = f.turned ? f.wps : route(ai, w, cx, cy, f.obj!, false);
          if (!f.turned && (again[0] !== f.wps[0] || again[1] !== f.wps[1])) {
            f.turned = true;
            f.wps = again;
            f.wp = 0;
            ai.plan = 'army takes another crossing';
          } else {
            retreat(ai, f, w, true);
            fallBack(ai, w, out, units, ai.stageX, ai.stageY);
            ai.plan = 'army will not cross';
            return;
          }
        } else f.wp++;
        marchOrders(ai, w, out, f, units, true);
        return;
      }
    } else {
      marchOrders(ai, w, out, f, units, false);
      return;
    }
  }
  assault(ai, w, out, f, units, cx, cy, power);
}

/**
 * Mount up for the march: squads board the carriers the army has, the nearest first. The
 * army still keeps together at the pace of whoever walks (a mechanised spearhead that left
 * its walkers behind lost more games than it won in headless matches), but the squads
 * under armour arrive whole and get out when the enemy is near (see `dismount`).
 * Returns the units busy with boarding, to be left out of the march orders of this think.
 */
export function mount(w: World, out: Command[], f: Force, units: number[]): Set<number> {
  const carriers: number[] = [];
  let seats = 0;
  let sx = 0;
  let sy = 0;
  for (const i of units) {
    const free = kindOf(w, i).carry - w.load[i];
    if (free <= 0 || w.hp[i] * 2 < kindOf(w, i).hp) continue;
    carriers.push(i);
    seats += free;
    sx += w.posX[i];
    sy += w.posY[i];
  }
  const busy = new Set<number>();
  if (seats === 0) return busy;
  sx = Math.trunc(sx / carriers.length);
  sy = Math.trunc(sy / carriers.length);
  const foot = units.filter((i) => FOOT(w.kind[i]) && w.inside[i] < 0);
  if (foot.length === 0) return busy;
  foot.sort(
    (a, b) => dist(w.posX[a], w.posY[a], sx, sy) - dist(w.posX[b], w.posY[b], sx, sy) || a - b,
  );
  const riders = foot.slice(0, seats);
  out.push({ type: CMD_LOAD, units: riders, carriers });
  for (const i of riders) busy.add(i);
  for (const i of carriers) busy.add(i);
  f.boardUntil = w.tick + 30 * TICK_RATE;
  return busy;
}

/** Orders for the march: the line attack-moves on the way point, the rest keep behind it. */
export function marchOrders(
  ai: Ai,
  w: World,
  out: Command[],
  f: Force,
  units: number[],
  all: boolean,
  busy?: Set<number>,
): void {
  const tx = f.wps[2 * f.wp];
  const ty = f.wps[2 * f.wp + 1];
  // While the squads mount, they and the carriers they are walking to are left alone.
  const boarding = w.tick < f.boardUntil;
  const awaited = new Set<number>();
  if (boarding) {
    for (const i of units) if ((w.flags[i] & FLAG_BOARD) !== 0) awaited.add(w.orderUnit[i]);
  }
  const hidden = takeCover(ai, w, out, units, tx, ty);
  const line = units.filter((i) => {
    if (!LINE[w.kind[i]] || busy?.has(i) || hidden.has(i)) return false;
    if ((w.flags[i] & FLAG_BOARD) !== 0) return !boarding;
    if (awaited.has(i)) return false;
    return (
      all ||
      ((w.flags[i] & FLAG_MOVING) === 0 &&
        w.attack[i] === NO_TARGET &&
        dist(w.posX[i], w.posY[i], tx, ty) > wide(30))
    );
  });
  order(out, CMD_ATTACK_MOVE, line, tx, ty);
  const [cx, cy] = centre(w, units);
  follow(ai, w, out, units, cx, cy);
}

/**
 * The troops that do not fight in the line. Guns and strike drones wait a little behind
 * it, jammers and scouts in the middle of it. Strike drones go in when there is a vehicle
 * worth one: a gun, a jammer, air defence, a tank.
 */
export function follow(
  ai: Ai,
  w: World,
  out: Command[],
  units: number[],
  cx: number,
  cy: number,
): void {
  const d = dist(cx, cy, ai.stageX, ai.stageY);
  const bx = d < wide(30) ? cx : cx + Math.trunc(((ai.stageX - cx) * wide(24)) / d);
  const by = d < wide(30) ? cy : cy + Math.trunc(((ai.stageY - cy) * wide(24)) / d);
  const mid: number[] = [];
  const rear: number[] = [];
  const strikes: number[] = [];
  const gunships: number[] = [];
  // With no line there is nothing to keep behind: `cx, cy` is then the centre of these
  // very troops, and a place "behind" it moves away as fast as they close on it. They
  // would creep off toward the staging area against whatever sent them forward (drones
  // under a sub-commander flew back and forth). Whoever called places them; the strike
  // drones still go for a vehicle worth one.
  const led = units.some((i) => LINE[w.kind[i]]);
  for (const i of units) {
    const kind = w.kind[i];
    if (LINE[kind]) continue;
    if (kind === KIND_STRIKE) {
      if (w.attack[i] === NO_TARGET) strikes.push(i);
    } else if (kind === KIND_HELI) {
      if (w.attack[i] === NO_TARGET) gunships.push(i);
    } else if (!led) {
      continue;
    } else if (kind === KIND_ARTILLERY) {
      if ((w.flags[i] & (FLAG_BOMBARD | FLAG_SIEGE)) !== 0) continue;
      if (dist(w.posX[i], w.posY[i], bx, by) > wide(22)) rear.push(i);
    } else if (dist(w.posX[i], w.posY[i], cx, cy) > fx(16)) mid.push(i);
  }
  order(out, CMD_MOVE, mid, cx, cy);
  order(out, CMD_MOVE, rear, bx, by);
  escort(ai, w, out, gunships, cx, cy, led);
  if (strikes.length === 0) return;
  const worth = [3, 0, 0, 1, 5, 0, 0, 0, 4, 4, 2, 0, 0, 0, 0, 0, 0];
  let best = -1;
  let bestKey = 0;
  for (const e of ai.seen) {
    const v = worth[w.kind[e]];
    if (v === 0) continue;
    const de = dist(w.posX[e], w.posY[e], cx, cy);
    if (de > wide(120)) continue;
    const key = (ai.tune.focus ? v * wide(40) : 0) - de;
    if (best < 0 || key > bestKey) {
      best = e;
      bestKey = key;
    }
  }
  if (best >= 0) order(out, CMD_ATTACK_MOVE, strikes, w.posX[best], w.posY[best]);
  else if (led) {
    const far = strikes.filter((i) => dist(w.posX[i], w.posY[i], bx, by) > wide(22));
    order(out, CMD_MOVE, far, bx, by);
  }
}

// ---------------------------------------------------------------- cover (decision 147)

/**
 * The guns that kill men in the open (I3): from how far off each kind is feared. A tank
 * round or a gunship's rockets burst among squads, an autocannon mows them down. A little
 * more than the weapon reaches, more again for what flies, since it closes fast.
 */
const DREAD = KINDS.map((k, id) =>
  id === KIND_TANK || id === KIND_IFV ? k.range + fx(8) : id === KIND_HELI ? k.range + fx(14) : 0,
);
/** How far men go for a house or a ruin: this many cells either way. */
const COVER_CELLS = 3;
/** They keep to a house this long, then make for the next one nearer the objective. */
const HIDE_TICKS = 20 * TICK_RATE;
/** With no house ahead they go on in the open for this long before they look again. */
const DASH_TICKS = 30 * TICK_RATE;
const coverIn = new Map<number, number>();

/** A standing house within reach of unit `i` with room for it, or -1. With `ahead`, only one nearer (tx, ty). */
function houseNear(ai: Ai, w: World, i: number, tx: number, ty: number, ahead: boolean): number {
  const map = w.map;
  const x = w.posX[i];
  const y = w.posY[i];
  const cx = x >> CELL_SHIFT;
  const cy = y >> CELL_SHIFT;
  const own = w.inside[i];
  const from = dist(x, y, tx, ty);
  let best = -1;
  let bestD = 0;
  for (let gy = cy - COVER_CELLS; gy <= cy + COVER_CELLS; gy++) {
    if (gy < 0 || gy >= MAP_CELLS) continue;
    for (let gx = cx - COVER_CELLS; gx <= cx + COVER_CELLS; gx++) {
      if (gx < 0 || gx >= MAP_CELLS) continue;
      const s = map.structAt[gy * MAP_CELLS + gx];
      if (s < 0 || s === own || s === best || map.sKind[s] !== S_BUILDING) continue;
      if (w.sHp[s] * 3 < map.sMaxHp[s] || ai.occupied[s] > w.tick) continue;
      if (w.sOcc[s] > 0 && w.sOccTeam[s] !== ai.team) continue;
      const room = Math.min(map.sW[s] * map.sH[s], GARRISON_MAX);
      if (w.sOcc[s] + (coverIn.get(s) ?? 0) >= room) continue;
      const sx = structX(map, s);
      const sy = structY(map, s);
      const to = dist(sx, sy, tx, ty);
      if (ahead && to + fx(4) > from) continue;
      // Out of the open: the nearest. From house to house: the longest bound forward.
      const d = ahead ? to : dist(sx, sy, x, y);
      if (best < 0 || d < bestD) {
        best = s;
        bestD = d;
      }
    }
  }
  return best;
}

/** The nearest cell of rubble, trench or sandbags within reach of unit `i`, or -1. */
function ruinNear(w: World, i: number): number {
  const map = w.map;
  const cx = w.posX[i] >> CELL_SHIFT;
  const cy = w.posY[i] >> CELL_SHIFT;
  let best = -1;
  let bestD = 0;
  for (let gy = cy - COVER_CELLS; gy <= cy + COVER_CELLS; gy++) {
    if (gy < 0 || gy >= MAP_CELLS) continue;
    for (let gx = cx - COVER_CELLS; gx <= cx + COVER_CELLS; gx++) {
      if (gx < 0 || gx >= MAP_CELLS) continue;
      const c = gy * MAP_CELLS + gx;
      if (map.type[c] !== T_RUBBLE && !isCoverCell(map, c)) continue;
      const d = (gx - cx) * (gx - cx) + (gy - cy) * (gy - cy);
      if (best < 0 || d < bestD) {
        best = c;
        bestD = d;
      }
    }
  }
  return best;
}

/**
 * Open ground kills (I3), so men on foot keep out of it while an enemy tank, fighting
 * vehicle or gunship the army knows of is within reach of them: into the nearest standing
 * house, failing that onto rubble or into a field work. From there they fight on. A
 * house is held for HIDE_TICKS, then they bound to the next one nearer (tx, ty); with none
 * ahead they go on in the open for DASH_TICKS, which is what keeps an attack from sitting
 * down for good in front of a tank nobody can reach. Returns the units that are in cover
 * or on their way to it: whoever called leaves them out of his orders for this think.
 */
export function takeCover(
  ai: Ai,
  w: World,
  out: Command[],
  units: readonly number[],
  tx: number,
  ty: number,
): Set<number> {
  const held = new Set<number>();
  if (!ai.tune.cover) return held;
  const guns: number[] = [];
  for (const e of ai.seen) if (DREAD[w.kind[e]] > 0) guns.push(e);
  if (guns.length === 0) return held;
  const map = w.map;
  const tick = w.tick;
  coverIn.clear();
  for (const i of units) {
    if (w.inside[i] < 0 && (w.flags[i] & FLAG_GARRISON) !== 0) {
      coverIn.set(w.orderStruct[i], (coverIn.get(w.orderStruct[i]) ?? 0) + 1);
    }
  }
  const batches = new Map<number, number[]>();
  // In danger and in the open, with nowhere to go.
  const open: number[] = [];
  const enter = (i: number, s: number) => {
    coverIn.set(s, (coverIn.get(s) ?? 0) + 1);
    const list = batches.get(s);
    if (list) list.push(i);
    else batches.set(s, [i]);
    ai.hide[i] = tick + HIDE_TICKS;
    held.add(i);
  };
  for (const i of units) {
    const kind = kindOf(w, i);
    if (kind.cls !== CLASS_FOOT || !kind.garrison) continue;
    const flags = w.flags[i];
    if ((flags & (FLAG_BOARD | FLAG_STORM | FLAG_BREACH | FLAG_SIEGE)) !== 0) continue;
    const at = w.inside[i];
    if (at < 0 && (flags & FLAG_GARRISON) !== 0) {
      // On its way into a house already.
      held.add(i);
      continue;
    }
    const x = w.posX[i];
    const y = w.posY[i];
    // A missile team is the answer to armour, not its prey: it hides only from gunships.
    const hunter = w.kind[i] === KIND_ATGM;
    let danger = false;
    let above = false;
    for (const e of guns) {
      if (dist(x, y, w.posX[e], w.posY[e]) < DREAD[w.kind[e]]) {
        danger = true;
        if (w.kind[e] === KIND_HELI) above = true;
      }
    }
    if (!danger) continue;
    if (tick < ai.dash[i] || (hunter && !above)) {
      if (at < 0) open.push(i);
      continue;
    }
    if (at >= 0) {
      // (Nobody outruns a gunship: under one they stay where they are while the walls hold.)
      if ((above || tick < ai.hide[i]) && w.sHp[at] * 3 >= map.sMaxHp[at]) {
        held.add(i);
        continue;
      }
      const s = houseNear(ai, w, i, tx, ty, true);
      if (s >= 0) enter(i, s);
      else ai.dash[i] = tick + DASH_TICKS;
      continue;
    }
    const s = houseNear(ai, w, i, tx, ty, false);
    if (s >= 0) {
      enter(i, s);
      continue;
    }
    const here = cellAt(x, y);
    if (map.type[here] === T_RUBBLE || isCoverCell(map, here)) {
      if (ai.hide[i] <= tick - HIDE_TICKS) ai.hide[i] = tick + HIDE_TICKS;
      if (tick < ai.hide[i]) held.add(i);
      else ai.dash[i] = tick + DASH_TICKS;
      continue;
    }
    const c = ruinNear(w, i);
    if (c < 0) {
      open.push(i);
      continue;
    }
    held.add(i);
    if ((flags & FLAG_MOVING) === 0 || cellAt(w.targetX[i], w.targetY[i]) !== c) {
      out.push({ type: CMD_MOVE, units: [i], x: cellX(c), y: cellY(c) });
    }
  }
  for (const [structure, list] of batches) out.push({ type: CMD_GARRISON, units: list, structure });
  spreadOut(w, out, units, open);
  return held;
}

/** Men in the open under those guns stand at least this far from the next squad. */
const SPREAD = fx(4.5);
/** How far a squad steps aside to get there. */
const SPREAD_STEP = fx(4);

/**
 * With no cover to go to, the next best thing is not to stand in a bunch: one burst then
 * catches one squad, not four (a tank round reaches 3.5, a march formation stands 2.6
 * apart). Of `open`, the squads that have stopped with another of `units` on foot too
 * close step away from it. They shoot as they go.
 */
function spreadOut(
  w: World,
  out: Command[],
  units: readonly number[],
  open: readonly number[],
): void {
  if (open.length === 0) return;
  const map = w.map;
  const foot = units.filter((j) => kindOf(w, j).cls === CLASS_FOOT && w.inside[j] < 0);
  for (const i of open) {
    // Halted: with no order, or stopped on its way to shoot.
    if (w.velX[i] !== 0 || w.velY[i] !== 0) continue;
    // A missile team with a vehicle in its sights has better things to do.
    if (w.kind[i] === KIND_ATGM && w.attack[i] !== NO_TARGET && w.los[i] === 1) continue;
    const x = w.posX[i];
    const y = w.posY[i];
    let px = 0;
    let py = 0;
    let crowd = 0;
    for (const j of foot) {
      if (j === i) continue;
      const dx = x - w.posX[j];
      const dy = y - w.posY[j];
      if (dx >= SPREAD || dx <= -SPREAD || dy >= SPREAD || dy <= -SPREAD) continue;
      const d = isqrt(dx * dx + dy * dy);
      if (d >= SPREAD) continue;
      crowd++;
      if (d === 0) px += i < j ? -SPREAD : SPREAD;
      else {
        px += Math.trunc((dx * (SPREAD - d)) / d);
        py += Math.trunc((dy * (SPREAD - d)) / d);
      }
    }
    if (crowd === 0) continue;
    const len = isqrt(px * px + py * py);
    // Pushed equally from both sides: it is in the middle and the others make the room.
    if (len < fx(0.5)) continue;
    const gx = x + Math.trunc((px * SPREAD_STEP) / len);
    const gy = y + Math.trunc((py * SPREAD_STEP) / len);
    if (gx < 0 || gy < 0 || gx >= MAP_SIZE_FX || gy >= MAP_SIZE_FX) continue;
    const c = cellAt(gx, gy);
    // Only onto ground like the ground it stands on: no detours round a house or a river.
    if (map.structAt[c] >= 0 || map.type[c] !== map.type[cellAt(x, y)]) continue;
    out.push({ type: CMD_MOVE, units: [i], x: gx, y: gy });
  }
}

/**
 * Send `units` back to (x, y). Men on foot under an enemy tank's or a gunship's guns do
 * not run across the open with their backs to it: they go back from house to house.
 */
export function fallBack(
  ai: Ai,
  w: World,
  out: Command[],
  units: readonly number[],
  x: number,
  y: number,
): void {
  const held = takeCover(ai, w, out, units, x, y);
  order(
    out,
    CMD_MOVE,
    units.filter((i) => !held.has(i)),
    x,
    y,
  );
}

/** Engineers go in to lay charges on a house when the infantry is within this of it. */
const DEMOLISH_COVER = wide(45);

/** Gunships with a body go for an enemy the army knows of within this of the body's middle. */
const ESCORT_REACH = wide(150);
/** With nothing to go for they come back to the body when further from it than this. */
const ESCORT_LEASH = wide(26);
/** Air defence seen is remembered this long after it was last in sight. */
const AA_MEMORY = 90 * TICK_RATE;

/** Notes where enemy air defence is in sight, and forgets the old: gunships steer clear of it. */
function noteAirDefence(ai: Ai, w: World): void {
  const mem = ai.aaSeen;
  for (let k = mem.length - 3; k >= 0; k -= 3) {
    if (w.tick - mem[k + 2] > AA_MEMORY) mem.splice(k, 3);
  }
  for (const e of ai.seen) {
    if (w.kind[e] !== KIND_AD || w.inside[e] >= 0) continue;
    const x = w.posX[e];
    const y = w.posY[e];
    let at = -1;
    for (let k = 0; k < mem.length; k += 3) {
      if (dist(mem[k], mem[k + 1], x, y) < wide(20)) {
        at = k;
        break;
      }
    }
    if (at < 0 && mem.length < 3 * 12) mem.push(x, y, w.tick);
    else if (at >= 0) {
      mem[at] = x;
      mem[at + 1] = y;
      mem[at + 2] = w.tick;
    }
  }
}

/** Does the straight way from (ax, ay) to (bx, by) run through the reach of remembered air defence? */
function guarded(aa: readonly number[], ax: number, ay: number, bx: number, by: number): boolean {
  for (let k = 0; k < aa.length; k += 3) {
    if (passes(ax, ay, bx, by, aa[k], aa[k + 1], AA_AVOID)) return true;
  }
  return false;
}

/** Is the straight way from (ax, ay) to (bx, by) within `r` of the point (px, py)? */
function passes(ax: number, ay: number, bx: number, by: number, px: number, py: number, r: number) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / len2;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return dist(ax + Math.trunc(dx * t), ay + Math.trunc(dy * t), px, py) < r;
}

/**
 * Attack helicopters that belong to a body of troops. They used to be kept in the middle
 * of it with the jammers and the scouts, by plain move orders, every second: well behind
 * the line and out of reach (28) of anything the line was fighting, and pulled back the
 * moment one did get a shot. Now each one without a target goes for the nearest enemy the
 * army knows of round the body that it can hurt, a helicopter before anything on the
 * ground, fighting its way there; with nothing to go for it comes back over the body.
 */
function escort(
  ai: Ai,
  w: World,
  out: Command[],
  gunships: readonly number[],
  cx: number,
  cy: number,
  led: boolean,
): void {
  if (gunships.length === 0) return;
  noteAirDefence(ai, w);
  const aa = ai.aaSeen;
  const dmg = KINDS[KIND_HELI].damage;
  const prey: number[] = [];
  for (const e of ai.seen) {
    if (dmg[w.kind[e]] === 0 || w.inside[e] >= 0 || w.carrier[e] >= 0) continue;
    if (dist(w.posX[e], w.posY[e], cx, cy) > ESCORT_REACH) continue;
    // Not under the guns of air defence: the troops on the ground deal with those.
    let covered = false;
    for (let k = 0; k < aa.length && !covered; k += 3) {
      covered = dist(w.posX[e], w.posY[e], aa[k], aa[k + 1]) < AA_AVOID;
    }
    if (!covered) prey.push(e);
  }
  const home: number[] = [];
  const hunts = new Map<number, number[]>();
  for (const i of gunships) {
    // Inside the reach of air defence it knows of: out of it, straight away from the guns.
    let flee = -1;
    for (let k = 0; k < aa.length; k += 3) {
      if (dist(w.posX[i], w.posY[i], aa[k], aa[k + 1]) < AA_AVOID) {
        flee = k;
        break;
      }
    }
    if (flee >= 0) {
      const d = dist(w.posX[i], w.posY[i], aa[flee], aa[flee + 1]) || 1;
      const r = AA_AVOID + fx(14);
      out.push({
        type: CMD_MOVE,
        units: [i],
        x: aa[flee] + Math.trunc(((w.posX[i] - aa[flee]) * r) / d),
        y: aa[flee + 1] + Math.trunc(((w.posY[i] - aa[flee + 1]) * r) / d),
      });
      continue;
    }
    let best = -1;
    let bestKey = 0;
    for (const e of prey) {
      if (guarded(aa, w.posX[i], w.posY[i], w.posX[e], w.posY[e])) continue;
      const key =
        dist(w.posX[e], w.posY[e], w.posX[i], w.posY[i]) +
        (KINDS[w.kind[e]].cls === CLASS_AIR ? 0 : 2 * ESCORT_REACH);
      if (best < 0 || key < bestKey) {
        best = e;
        bestKey = key;
      }
    }
    const going = (w.flags[i] & (FLAG_MOVING | FLAG_AMOVE)) === (FLAG_MOVING | FLAG_AMOVE);
    if (best >= 0) {
      // Already on its way to about there: leave it be, a new order would only cost it time.
      if (going && dist(w.targetX[i], w.targetY[i], w.posX[best], w.posY[best]) < fx(14)) continue;
      const list = hunts.get(best);
      if (list) list.push(i);
      else hunts.set(best, [i]);
    } else if (
      led &&
      !going &&
      dist(w.posX[i], w.posY[i], cx, cy) > ESCORT_LEASH &&
      !guarded(aa, w.posX[i], w.posY[i], cx, cy)
    ) {
      home.push(i);
    }
  }
  for (const [e, list] of hunts) order(out, CMD_ATTACK_MOVE, list, w.posX[e], w.posY[e]);
  order(out, CMD_ATTACK_MOVE, home, cx, cy);
}

/**
 * The strong points of an objective: what has to be reduced before the infantry goes in.
 * Today these are the houses the enemy is known to hold in a town, and his base buildings.
 * Field works are not in this list (they are cells, not structures): `assault` picks
 * the nearest standing one on the way and sends engineers and guns against it.
 */
export function strongPoints(ai: Ai, w: World, obj: Objective): number[] {
  const map = w.map;
  const list: number[] = [];
  if (obj.kind === OBJ_TOWN) {
    for (const s of ai.houses[obj.id]) {
      if (
        w.sHp[s] > 0 &&
        ai.occupied[s] > w.tick &&
        (w.sOcc[s] === 0 || w.sOccTeam[s] !== ai.team)
      ) {
        list.push(s);
      }
    }
  } else {
    for (let s = 0; s < map.structCount; s++) {
      if (ai.known[s] === 0 || w.sHp[s] <= 0 || w.sTeam[s] !== ai.enemy) continue;
      if (dist(structX(map, s), structY(map, s), obj.x, obj.y) < wide(130)) list.push(s);
    }
  }
  return list;
}

function assault(
  ai: Ai,
  w: World,
  out: Command[],
  f: Force,
  units: number[],
  cx: number,
  cy: number,
  power: number,
): void {
  const map = w.map;
  const obj = f.obj!;
  const tick = w.tick;
  const raid = raiding(f.role);
  const probe = f.role >= R_PROBE;
  const reach = obj.kind === OBJ_TOWN ? map.townR[obj.id] + wide(30) : wide(70);
  let foes = 0;
  for (const e of ai.seen) {
    if (kindOf(w, e).cls !== CLASS_AIR && dist(w.posX[e], w.posY[e], obj.x, obj.y) < reach) foes++;
  }
  f.quiet = foes === 0 && dist(cx, cy, obj.x, obj.y) < reach ? f.quiet + 1 : 0;
  const points = strongPoints(ai, w, obj);
  // Each strong point in turn, the nearest first (the headquarters, once found, before
  // anything else: with it the game is won).
  let point = -1;
  let pointD = 0;
  for (const s of points) {
    const d =
      structDist2(w, s, cx, cy) - (w.sTeam[s] === ai.enemy && w.sType[s] === B_HQ ? 1e12 : 0);
    if (point < 0 || d < pointD) {
      point = s;
      pointD = d;
    }
  }
  ceaseFire(w, out, units, point);
  let done = false;
  if (obj.kind === OBJ_TOWN) {
    const owner = w.townOwner[obj.id];
    if (f.quiet >= 6 && points.length === 0) {
      // The town is quiet: leave a garrison in it, which also takes it.
      let need = Math.max(3, wantedIn(ai, w, obj.id)) - ai.garr[obj.id].length;
      for (let k = units.length - 1; k >= 0 && need > 0; k--) {
        const i = units[k];
        if (!FOOT(w.kind[i])) continue;
        ai.role[i] = R_TOWN + obj.id;
        units.splice(k, 1);
        need--;
      }
      if (owner === ai.team || f.quiet >= 40) done = true;
    }
  } else if (obj.kind === OBJ_BASE) {
    done = f.quiet >= 10 && points.length === 0;
  } else {
    done = f.quiet >= (raid ? 12 : 6) && (obj.id < 0 || w.sHp[obj.id] <= 0);
    if (probe) {
      // A minute at the place, fight or no fight; then home.
      if (f.arrived === 0 && dist(cx, cy, obj.x, obj.y) < reach) f.arrived = tick;
      done = f.arrived > 0 && tick - f.arrived > 60 * TICK_RATE;
    } else if (raid && tick - f.since > 90 * TICK_RATE) done = true;
  }
  if (done || tick - f.since > 6 * MINUTE) {
    f.done++;
    let next = raid
      ? f.done < 2 && !probe
        ? raidTarget(ai, w)
        : null
      : done
        ? chooseObjective(ai, w, cx, cy, power)
        : null;
    // One objective leads to the next, but not over the middle before its time has come.
    if (!raid && next !== null && across(ai, next.x, next.y) && tick < ai.tune.firstAttack) {
      next = null;
    }
    if (next === null) {
      retreat(ai, f, w, !done);
      fallBack(ai, w, out, units, ai.stageX, ai.stageY);
      return;
    }
    f.launch = power;
    setOut(ai, w, f, units, next);
    if (f.wps.length > 0) marchOrders(ai, w, out, f, units, true);
    return;
  }
  press(ai, w, out, f, units, cx, cy, points, point);
}

/**
 * Press an assault on the objective of `f`: smoke, a way through the enemy's field works,
 * the strong point `point` (of `points`, -1 for none) shelled, the line sent in, the rest
 * kept behind it. The staff of the player's sub-commanders attacks with this too.
 */
export function press(
  ai: Ai,
  w: World,
  out: Command[],
  f: Force,
  units: number[],
  cx: number,
  cy: number,
  points: number[],
  point: number,
): void {
  const map = w.map;
  const obj = f.obj!;
  // At night, a flare over the place for as long as the assault lasts: one gun, one shell,
  // again when the last has nearly burnt out. It lights the attackers too once they are in.
  if (w.night !== 0 && w.tick >= f.flareAt) {
    for (let n = units.length - 1; n >= 0; n--) {
      const i = units[n];
      if (w.kind[i] !== KIND_ARTILLERY) continue;
      out.push({ type: CMD_BOMBARD, units: [i], x: obj.x, y: obj.y, flare: true });
      f.flareAt = w.tick + FLARE_TICKS - 5 * TICK_RATE;
      break;
    }
  }
  // Smoke in front of a defended town, once, before the line closes with it.
  if (ai.tune.smoke && !f.smoked && obj.kind === OBJ_TOWN && points.length > 0) {
    const guns = units.filter((i) => w.kind[i] === KIND_ARTILLERY);
    if (guns.length >= 2) {
      const d = dist(cx, cy, obj.x, obj.y) || 1;
      const edge = map.townR[obj.id] >> 1;
      out.push({
        type: CMD_BOMBARD,
        units: guns.slice(0, guns.length >> 1),
        x: obj.x + Math.trunc(((cx - obj.x) * edge) / d),
        y: obj.y + Math.trunc(((cy - obj.y) * edge) / d),
        smoke: true,
      });
      f.smoked = true;
    }
  }
  const tx = point >= 0 ? structX(map, point) : obj.x;
  const ty = point >= 0 ? structY(map, point) : obj.y;
  // Enemy wire, walls or obstacles between it and the objective: the nearest is opened
  // by whoever can, while the rest of the line stands off.
  let gapCell = -1;
  let gapD = wide(60);
  for (let k = 0; k < w.workCount; k++) {
    const c = w.workCells[k];
    if (w.wTeam[c] === ai.team || !workStands(w, c) || !bars(w.wKind[c])) continue;
    const wx = cellX(c);
    const wy = cellY(c);
    const d = dist(wx, wy, cx, cy);
    if (d >= gapD || dist(wx, wy, tx, ty) > dist(cx, cy, tx, ty) + fx(8)) continue;
    gapD = d;
    gapCell = c;
  }
  const hidden = takeCover(ai, w, out, units, tx, ty);
  const sappers: number[] = [];
  const shell: number[] = [];
  const line: number[] = [];
  // Engineers lay charges on the house under attack (the Demolish order) once the line is
  // up with it: alone at the wall they would not last. Houses only; the guns do the rest.
  let covered = false;
  if (point >= 0 && map.sKind[point] === S_BUILDING) {
    for (const i of units) {
      if (!FOOT(w.kind[i]) || kindOf(w, i).engineer) continue;
      if (dist(w.posX[i], w.posY[i], tx, ty) < DEMOLISH_COVER) {
        covered = true;
        break;
      }
    }
  }
  for (const i of units) {
    const kind = w.kind[i];
    const flags = w.flags[i];
    // A gun that has a flare to fire fires it before anything else.
    if ((flags & FLAG_FLARE) !== 0) continue;
    if (
      gapCell >= 0 &&
      (KINDS[kind].engineer || kind === KIND_ARTILLERY) &&
      canBreach(KINDS[kind], w.wKind[gapCell])
    ) {
      const at = cellAt(w.aimX[i], w.aimY[i]);
      const busy = (flags & (FLAG_BREACH | FLAG_BOMBARD)) !== 0 && w.wKind[at] !== 0;
      if (!busy && w.attack[i] === NO_TARGET) sappers.push(i);
      continue;
    }
    if (covered && KINDS[kind].engineer && w.inside[i] < 0) {
      const busy = (flags & FLAG_SIEGE) !== 0 && w.orderStruct[i] === point;
      if (!busy && w.attack[i] === NO_TARGET) shell.push(i);
      continue;
    }
    if (
      point >= 0 &&
      (kind === KIND_ARTILLERY ||
        (kind === KIND_TANK && ai.tune.focus && w.attack[i] === NO_TARGET))
    ) {
      const busy = (flags & (FLAG_SIEGE | FLAG_BOMBARD)) !== 0 && w.orderStruct[i] === point;
      if (!busy) shell.push(i);
      continue;
    }
    if (!LINE[kind] || hidden.has(i)) continue;
    if ((flags & (FLAG_MOVING | FLAG_SIEGE)) !== 0 || w.attack[i] !== NO_TARGET) continue;
    if (dist(w.posX[i], w.posY[i], tx, ty) > wide(18)) line.push(i);
  }
  if (sappers.length > 0) {
    out.push({ type: CMD_BREACH, units: sappers, x: cellX(gapCell), y: cellY(gapCell) });
  }
  // A house the enemy holds is stormed (decision 085) when the squads at hand outnumber
  // what it can hold by enough: three to one against whole walls, two to one through a
  // breach or once it is gutted. Until then the guns and tanks work on it.
  if (point >= 0 && map.sKind[point] === S_BUILDING && ai.occupied[point] > w.tick) {
    const near: number[] = [];
    let going = 0;
    for (const i of units) {
      if (!FOOT(w.kind[i]) || !kindOf(w, i).garrison || w.inside[i] === point) continue;
      if ((w.flags[i] & FLAG_GARRISON) !== 0 && w.orderStruct[i] === point) going++;
      else if (dist(w.posX[i], w.posY[i], tx, ty) < wide(90)) near.push(i);
    }
    let open = stageOf(w, point) >= STAGE_GUTTED;
    for (let f = 0; f < 4; f++) open ||= w.sWall[4 * point + f] <= 0;
    // How many are inside it cannot know: it reckons with half a house full.
    const want = (open ? 8 : 12) + 1;
    if (going + near.length >= want && going < want + 4) {
      near.sort(
        (a, b) => dist(w.posX[a], w.posY[a], tx, ty) - dist(w.posX[b], w.posY[b], tx, ty) || a - b,
      );
      const squads = near.slice(0, want + 4 - going);
      if (squads.length > 0) {
        out.push({ type: CMD_GARRISON, units: squads, structure: point });
        const gone = new Set(squads);
        for (let k = line.length - 1; k >= 0; k--) if (gone.has(line[k])) line.splice(k, 1);
      }
    }
  }
  if (shell.length > 0) out.push({ type: CMD_ATTACK_STRUCTURE, units: shell, structure: point });
  order(out, CMD_ATTACK_MOVE, line, tx, ty);
  follow(ai, w, out, units, cx, cy);
}

/**
 * Tanks, guns and engineers told to bring a house down keep at it until it falls: the
 * order has no end of its own. So whoever is working on a house that is not the strong
 * point any more (`point`, or -1 for none) is stopped here, and the next orders pick him
 * up. With `every`, base buildings too: for troops that have been sent somewhere else.
 */
export function ceaseFire(
  w: World,
  out: Command[],
  units: readonly number[],
  point: number,
  every = false,
): void {
  for (const i of units) {
    if ((w.flags[i] & FLAG_SIEGE) === 0) continue;
    const s = w.orderStruct[i];
    if (s === point || (!every && w.map.sKind[s] !== S_BUILDING)) continue;
    out.push({ type: CMD_MOVE, units: [i], x: w.posX[i], y: w.posY[i] });
  }
}

/** Numbers for tests and for watching the AI play: what it has and what it is doing. */
export function aiReport(ai: Ai, w: World): string {
  const t = ai.team;
  const f = ai.forces[0];
  const states = ['idle', 'march', 'assault', 'retreat'];
  let towns = 0;
  for (let k = 0; k < w.map.townCount; k++) if (w.townOwner[k] === t) towns++;
  let garrison = 0;
  for (const g of ai.garr) garrison += g.length;
  let forts = 0;
  for (let k = 0; k < ai.houses.length; k++) {
    if (w.townOwner[k] !== t) continue;
    for (const s of ai.houses[k]) if (fortified(w, s)) forts++;
  }
  return (
    `t${t} ${ai.level} tier ${w.tier[t]} pop ${w.pop[t]}/${w.popCap[t]} ` +
    `S ${w.supplies[t]} F ${w.fuel[t]} C ${w.credits[t]} trucks ${ai.trucks.length} towns ${towns} ` +
    `garrison ${garrison} forts ${forts} reserve ${ai.reserve.length} army ${ai.members[0].length} ${states[f.state]} ` +
    `raid ${ai.members[1].length} probes ${ai.members
      .slice(2)
      .map((m) => m.length)
      .join('/')} scouts ${ai.scouts.length} seen ${ai.seen.length} ` +
    `wagons ${ai.wagons.length} hungry ${hungryPoints(w, t)} ` +
    `works ${ai.laid} foe works ${ai.foeWorks} units ${Array.from(ai.have).join(',')} | ${ai.plan}`
  );
}
