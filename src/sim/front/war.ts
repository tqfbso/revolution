// The rules of the Velna: two armies that build, haul, raise soldiers and vehicles, and fight over
// a real town. Everyone is ordered singly; what people do between orders (take cover, shoot at who
// comes near, keep together on the way) is here too. Whole numbers only, and nothing here knows
// about the screen, because co-op players will exchange orders, not positions: lengths are mm,
// angles 1/65536 of a turn, times ticks, chances out of 10000.
import { hashNum, FNV_OFFSET } from '../hash';
import { iatan2, icos, idiv, isin, isqrt, TRIG_ONE } from '../fixed';
import { nextInt, seedRng } from '../rng';
import { cellOf, cellX, cellZ, type Field, H, HALF, N } from '../company/field';
import { dir, downhill } from '../company/ways';
import { openGround, OWN, type Road } from './ground';
import { change, changes, complete, refill } from './keep';
import { ARMIES, type Army, never } from './armies';
import { type BuildingKind, BUILDINGS, laid, type Salvo, type UnitKind, UNITS } from './kinds';
import { type BattleMap, MAPS } from './places';

/** ticks in a second */
export const TPS = 20;
const s = (seconds: number) => Math.round(seconds * TPS);
const NEVER = -100000;
/** for what is said once in a battle */
const NEVER_AGAIN = 1 << 29;
const DEG = 182;

export type Side = 0 | 1;
/** one of the two on side 0, where each has an army of his own */
export type Seat = 0 | 1;
/** What somebody has been told, or is about by himself. */
export type Task = 'idle' | 'go' | 'rush' | 'hit' | 'house' | 'work' | 'haul';

/** People and vehicles sent off by one order. */
export interface Group {
  id: number;
  foot: Road | null;
  tracks: Road | null;
  x: number;
  z: number;
  n: number;
  /** how far short of it a howitzer stays, and a drone pilot */
  back: number;
  far: number;
  /** how many set out */
  all: number;
  /** the pace of the slowest, when they are to arrive together */
  pace: number;
}

export interface Unit {
  id: number;
  side: Side;
  /** whose of the two on side 0 it is, where two play with an army each; else 0 */
  by: Seat;
  kind: UnitKind;
  foot: boolean;
  x: number;
  z: number;
  yaw: number;
  /** mm a second; below 0 a vehicle backs */
  speed: number;
  hp: number;
  /** the tick he was hit or it was knocked out, 0 while it lives */
  dead: number;
  onBack: boolean;
  gone: boolean;
  task: Task;
  group: Group | null;
  /** where it is to stand, and whether it got there */
  slotX: number;
  slotZ: number;
  there: boolean;
  delay: number;
  told: number;
  /** what it was told to shoot at */
  fix: Target | null;
  /** the house he is in, the one he is going into, the building he works on; -1 for none */
  house: number;
  into: number;
  work: number;
  /** a few steps on his own account; for a howitzer the spot it is shelling */
  goX: number;
  goZ: number;
  going: boolean;
  /** 0 to 1000; pinned from 720 */
  fear: number;
  low: boolean;
  cover: number;
  contact: number;
  target: Target | null;
  scan: number;
  wait: number;
  shots: number;
  gap: number;
  rounds: number;
  fired: number;
  /** last seen by the other side */
  seen: number;
  /** ticks left of changing the magazine; for a howitzer the tick its shells come down */
  reload: number;
  /** ticks left of kneeling with the launcher up */
  tube: number;
  /** 0 to 999, his own for life */
  luck: number;
  /** a vehicle's turret against its hull, last on target, backing until, smoked, held up */
  turret: number;
  aimed: number;
  back: number;
  smoked: number;
  held: number;
  /** ticks a vehicle has spent close to its spot or to the end of the way */
  close: number;
  /** when a mine last went off under it, and the ticks it has waited in front of known ones */
  mine: number;
  halt: number;
  /** until when a man who has had enough stays back; when he last threw a grenade */
  shy: number;
  threw: number;
  /** the drone its gun is following */
  sky: Dart | Drone | null;
  /** a lorry's load, its place, and whether it is on the way home */
  load: number;
  fuel: number;
  haul: number;
  home: boolean;
  /** townspeople on a lorry */
  people: number;
  /** whose make it is, and which side's: another than its own if it was taken from the enemy; -1
   * for its own */
  army: Army;
  make: number;
  /** the tunnel he is on his way through, by the numbers of its two mouths, and the tick he comes
   * up again, 0 while he walks above ground */
  way: Tunnel | null;
  under: number;
  /** a wreck: everything of use has been taken from it; so much work has been done to get it going */
  bare: boolean;
  fixed: number;
  /** the wreck an engineer works on, by its number, or -1 */
  wreck: number;
  /** until when he shoots as one whom nobody has seen */
  sly: number;
}
/** Down at one mouth and up at another. */
export interface Tunnel {
  from: number;
  to: number;
  road: Road;
  /** how many are still on their way to it */
  n: number;
}

export interface Training {
  kind: UnitKind;
  left: number;
}
export interface Building {
  id: number;
  side: Side;
  by: Seat;
  kind: BuildingKind;
  /** the house it is set up in, or -1 */
  house: number;
  x: number;
  z: number;
  yaw: number;
  /** work done, and needed */
  done: number;
  need: number;
  hp: number;
  full: number;
  /** the tick it was lost, 0 while it stands */
  dead: number;
  /** seen by the other side at least once */
  known: boolean;
  queue: Training[];
  rally: { x: number; z: number; foot: Road | null; tracks: Road | null } | null;
  /** its own gun, or the next fire mission */
  target: Target | null;
  wait: number;
  shots: number;
  gap: number;
  fired: number;
  aim: number;
  hit: number;
  /** a bridge: the far end */
  x1: number;
  z1: number;
}
export type Target = Unit | Building;
export const isBuilding = (t: Target): t is Building => 'queue' in t;

type P3 = [number, number, number];
/** What happened, for the eyes and ears. Never read back by the rules. */
export type Event =
  | { t: 'shot'; m: Unit | Building; at: P3; to: P3; trace: boolean; mg: boolean }
  | { t: 'strike'; at: P3; wall: boolean; big: number }
  | { t: 'gun'; c: Unit | Building; at: P3; to: P3; big: boolean }
  | { t: 'rocket'; m: Unit; at: P3; to: P3 }
  | { t: 'grenade'; m: Unit; at: P3; to: P3; ticks: number; fire: boolean }
  | { t: 'blaze'; x: number; z: number; ticks: number }
  | { t: 'howl'; c: Unit }
  | { t: 'launch'; d: Dart }
  | { t: 'flak'; c: Unit; at: P3; to: P3 }
  | { t: 'downed'; at: P3; d: Dart | null }
  | { t: 'hole'; house: number; at: P3; n: [number, number]; r: number; soot: number }
  | { t: 'blast'; at: P3; r: number }
  | { t: 'smoke'; x: number; z: number; ticks: number }
  | { t: 'shell'; x: number; z: number; ticks: number }
  | { t: 'knocked'; c: Unit }
  | { t: 'fell'; house: number }
  | { t: 'lost'; b: Building }
  | { t: 'begun'; b: Building }
  | { t: 'built'; b: Building }
  | { t: 'raised'; u: Unit; from: Building | null }
  | { t: 'unloaded'; u: Unit; supplies: number; fuel: number }
  | { t: 'salvaged'; u: Unit; side: Side; supplies: number; fuel: number }
  | { t: 'arrived'; u: Unit; people: number }
  /** `by`: only one of the two on that side has to hear it, -1 for both */
  | { t: 'say'; side: Side; key: string; x: number; z: number; by: Seat | -1 };

/** An order, as a player or the computer gives it. Units and buildings go by their numbers. */
export type Command = { by?: Seat } & (
  | { k: 'go'; side: Side; units: number[]; x: number; z: number; rush: boolean }
  | { k: 'hit'; side: Side; units: number[]; unit: number; building: number }
  | { k: 'house'; side: Side; units: number[]; house: number }
  | { k: 'stop'; side: Side; units: number[] }
  | { k: 'work'; side: Side; units: number[]; building: number }
  | {
      k: 'build';
      side: Side;
      units: number[];
      kind: BuildingKind;
      x: number;
      z: number;
      yaw: number;
      house: number;
    }
  | { k: 'scrap'; side: Side; building: number }
  | { k: 'train'; side: Side; building: number; kind: UnitKind }
  | { k: 'cancel'; side: Side; building: number }
  | { k: 'rally'; side: Side; building: number; x: number; z: number }
  | { k: 'fire'; side: Side; what: 'he' | 'smoke' | 'eyes'; x: number; z: number }
);

type Later =
  | {
      at: number;
      k: 'gun';
      from: Unit | Building;
      t: Target;
      x: number;
      y: number;
      z: number;
      last: boolean;
      big: boolean;
    }
  | { at: number; k: 'rocket'; m: Unit; t: Target; x: number; y: number; z: number; hit: boolean }
  | { at: number; k: 'shell'; x: number; z: number; ticks: number }
  | { at: number; k: 'grenade'; m: Unit; t: Unit; x: number; z: number }
  | { at: number; k: 'bottle'; m: Unit; t: Unit; x: number; z: number }
  | { at: number; k: 'fall'; x: number; z: number; what: 'he' | 'smoke' | 'heavy' };

interface Hold {
  /** -1 nobody's */
  side: -1 | Side;
  since: number;
  /** what lies there to be fetched */
  supplies: number;
  fuel: number;
  /** the lorries that serve it, by their numbers, and how many it should have */
  lorries: number[];
  want: number;
  /** when the next lorry may set out */
  next: number;
  /** seconds the other side has been there alone: it takes `TAKE` of them */
  taking: number;
}

export interface Options {
  /** Brodna if not said */
  map?: BattleMap;
  /** the regular army on both sides if not said */
  armies?: readonly [Army, Army];
  /** what each side has in store at the start, and how much of the going rate it earns, in % */
  supplies?: [number, number];
  fuel?: [number, number];
  income?: [number, number];
  /** for measuring: so many more soldiers and vehicles for each side from the start */
  host?: number;
  /** seconds for which each side has to keep its grip on the town to win */
  grip?: [number, number];
  /** who comes to help each side once, when it is about to lose */
  reserves?: [Reserves, Reserves];
  /** what the battle is about, if not only about the town and the command posts */
  goal?: Goal;
  /** who comes along with each side besides what it always starts with */
  bring?: [Reserves, Reserves];
  /** more in store for a person's side */
  gift?: { supplies: number; fuel: number };
  /** places that are held from the start, by whom, and whether a bunker stands there */
  held?: { place: string; side: Side; men: Reserves; bunker: boolean }[];
  /** houses that are down already */
  ruins?: number[];
  /** and of those this near to some places, so many in a hundred */
  shelled?: { places: string[]; reach: number; share: number };
  /** two on side 0, each with a base, an army and a store of his own: see duo.ts */
  pair?: Pair;
}
export interface Pair {
  /** where the second one's command post stands; the first one's is that of the map */
  base: { x: number; z: number; yaw: number };
  /** what else stands in every base from the start: in both of theirs, and in the enemy's */
  built: [BuildingKind[], BuildingKind[]];
  /** training and building take so much of the usual time, and a lorry carries so much more, in % */
  time: number;
  load: number;
}
/** What side 0 has to do, by the names of places. Its command post must stand all the while.
 * `people`: lorries bring the townspeople who wait at places to the command post, `load` at a time;
 * `need` of them within the time win it. `stay`: hold one place for so long, all told. */
export type Goal =
  | { k: 'people'; from: string[]; each: number[]; load: number; need: number; seconds: number }
  | { k: 'stay'; place: string; seconds: number };
export type Reserves = Partial<Record<UnitKind, number>>;

/** Whoever holds this share of the places has the town in his grip: keep it so for some minutes and
 * the battle is won. Before `from` it does not count; what was gained runs back, half as fast, when it is broken. */
export const GRIP = { of: 9, places: 7, from: s(480), seconds: 240, warn: 60 } as const;
/** the last reserves of a person's side */
export const RESERVES: Reserves = { tank: 2, ifv: 2, rifle: 12, gunner: 3, rocket: 3 };

export const FIRE = {
  he: { supplies: 0, fuel: 25, wait: s(50), from: 'mortars' as const },
  smoke: { supplies: 0, fuel: 10, wait: s(30), from: 'mortars' as const },
  eyes: { supplies: 0, fuel: 10, wait: s(45), from: 'drones' as const },
};
/** how far mortars and drones reach; how wide a drone sees, how long it stays, how far it flies in a tick */
const MORTARS = 800000;
export const EYES = { wide: 130000, stay: s(28), pace: 2500 };

/** A drone in the air: out from its post, over a spot for a while, and home again. */
export interface Drone {
  side: Side;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  from: number;
  /** ticks it takes to get there */
  go: number;
  /** where it is now, and how high above the ground */
  x: number;
  z: number;
  y: number;
  /** brought down */
  done: boolean;
}

/** An attack drone on its way to what its pilot has picked out. */
export interface Dart {
  id: number;
  side: Side;
  m: Unit;
  t: Target;
  x: number;
  z: number;
  /** how high above the ground */
  y: number;
  from: number;
  /** it has struck, or come down */
  done: boolean;
}
/** Attack drones: how far one flies in a tick, how high; how near a jammer brings it down; how far
 * a carrier, an anti-air gun and a soldier can hit it from. */
export const DART = {
  pace: 1100,
  high: 14000,
  jam: 75000,
  flak: 170000,
  guns: 320000,
  small: 60000,
};
/** Drone pilots: how much nearer than their drones reach they go to what they are to attack, still
 * out of reach of a rifle, a machine gun and a carrier; how near an enemy lets them go no further toward him, and how near one makes
 * them move back; how far they go from where they were put. */
export const PILOT = { short: 80000, keep: 250000, flee: 130000, stray: 90000 } as const;
/** what brings drones down: rounds in a burst, how often it hits (in ten-thousandths), and the
 * ticks to the next */
const AIR = {
  ifv: { rounds: 1, hits: 4800, wait: [28, 44] },
  flak: { rounds: 5, hits: 7800, wait: [13, 19] },
} as const;

/** Howitzers: how near is too near, how far apart the shells fall and how far they fly in a tick;
 * the ticks between the rounds of a salvo and to the next one; how far behind the others one stays;
 * how long each round gives it away. */
export const HOWL = {
  near: 130000,
  wide: 13000,
  pace: 6500,
  rounds: 3,
  gap: 42,
  wait: [s(20), s(26)],
  behind: 150000,
  shown: s(8),
  fall: 8,
  what: 'heavy',
} as const satisfies Salvo & { behind: number };

/** Mines: what one takes of its field, how near a mine-clearing tank and an engineer find them; how
 * far a tank that has nothing to do goes for some, and how fast it drives with the plough down. */
export const MINES = {
  charge: 100,
  plough: 45000,
  engineer: 20000,
  idle: 100000,
  pace: 2400,
} as const;

/** what comes to a command post by itself, in a minute */
export const TRICKLE = { supplies: 200, fuel: 30 };
/** what a person starts with */
export const START = { supplies: 700, fuel: 100 };
/** what lies in a place that nobody has held yet, in halves of a minute of what it yields */
const READY = 3;
/** what a place can pile up, and what a lorry takes */
const PILE = 600;
export const LOAD = 300;
/** each lorry beyond the first, and a depot close by, make a place yield so much more, in % */
export const MORE = 50;
/** the most lorries one place keeps busy */
export const SERVE = 3;
/** how near a depot has to be, and how far around a place its holder may build */
export const NEAR = 130000;
export const GROUND = 75000;
/** seconds somebody has to stand alone in a place of the other side's to take it */
export const TAKE = 15;
/** Woods: so much of them between two hides one from the other, a line this high over the ground
 * goes over the tops, people among them are seen from no further than this (standing, running), and
 * vehicles make so much of their speed, in %. */
const WOOD = { deep: 38000, tops: 13000, still: 60000, runs: 110000, cars: 170000, pace: 50 };
/** how much farther out than other things a floating bridge may start */
const BRIDGE = 110000;
/** buckets of units: small ones for who stands next to whom, large ones for who is in sight */
const B = 8000;
const BN = idiv(2 * HALF, B);
const L = 48000;
const LN = idiv(2 * HALF, L);

/** From where a man is shot at when his cover does him half as much good, off the way he looks. */
const FLANK = 100 * DEG;
/** What a hit on a tank is worth from the front, the side and the rear, in %. */
export const PLATE = { front: 75, side: 125, rear: 190 } as const;
/** Grenades: how near, how far off anybody of his own side has to be, seconds to the next. */
const GRENADE = { reach: 30000, near: 9000, wait: [s(9), s(16)], pace: 900 } as const;
/** Petrol bombs, and what one does to a tank and to anything lighter. */
const BOTTLE = { reach: 27000, tank: [22, 40], light: [40, 75], burns: s(9) } as const;
/** Marksmen: how near to what they are sent against they stop. */
const SNIPER = { stand: 200000 } as const;
/** Tunnels: how fast one gets along on foot above ground, all told, and below it, in m/s times ten;
 * how long the climb takes, in ms; how much sooner, in %, he has to be there; and how far from the
 * other side's command post a mouth has to be. */
export const TUNNEL = { above: 26, below: 60, climb: 4000, gain: 75, clear: 150000 } as const;
/** What is taken from a wreck, in % of its price; how near one has to be; how far an engineer goes
 * for one that can be got going, the ticks of work it takes, and how whole it is then, in %. */
export const SALVAGE = {
  supplies: 25,
  fuel: 50,
  near: 9000,
  far: 45000,
  walk: 70000,
  time: s(30),
  hp: 45,
} as const;
/** The charge of a crawler: how near it has to come to a vehicle, how far it looks for something by
 * itself, and what it does to a tank, to other vehicles, to a building and to a house. */
export const CRAWLER = {
  near: 9500,
  looks: 110000,
  tank: [210, 280],
  light: 300,
  building: 520,
  house: 650,
} as const;
/** how far men look for a house to get into when they are shot at in the open, and how near a
 * vehicle of the other side's has to be to send those there who can do nothing about it */
const REFUGE = 17000;
const HUNTED = 80000;

export type War = ReturnType<typeof war>;

export function war(f: Field, seed: number, opt: Options = {}) {
  const rng = new Uint32Array(1);
  seedRng(rng, seed);
  const roll = (n: number) => nextInt(rng, n);
  const chance = (p: number) => nextInt(rng, 10000) < p;
  const span = (a: number, b: number) => a + nextInt(rng, b - a + 1);

  const map = opt.map ?? MAPS.brodna;
  const { places: PLACES, bases: BASES } = map;
  const armies = opt.armies ?? (['regular', 'regular'] as const);
  /** what each side is made of, and how it fights */
  const kit = armies.map((a) => ARMIES[a]);
  /** by whose make it is, not by who has it now */
  const specOf = (u: Unit) => ARMIES[u.army].units[u.kind];
  const planOf = (b: Building) => kit[b.side].buildings[b.kind];
  /** Rifles and machine guns do it harm. */
  const soft = (t: Target) => !isBuilding(t) && !t.foot && (t.kind === 'lorry' || !!specOf(t).soft);
  /** what is new with the Rebels must not touch the dice of a battle without them */
  const rebels = armies.includes('rebel');
  const g = openGround(f, PLACES[0]);
  const { at, place, hw } = g;
  const units: Unit[] = [];
  /** those still living, in the order they came */
  let live: Unit[] = [];
  const buildings: Building[] = [];
  const events: Event[] = [];
  const later: Later[] = [];
  const screens: { x: number; z: number; from: number; until: number }[] = [];
  const eyes: Drone[] = [];
  const darts: Dart[] = [];
  let launched = 0;
  /** how many attack drones have struck each side */
  const struck = [0, 0];
  const store = [
    { supplies: opt.supplies?.[0] ?? START.supplies, fuel: opt.fuel?.[0] ?? START.fuel },
    { supplies: opt.supplies?.[1] ?? START.supplies, fuel: opt.fuel?.[1] ?? START.fuel },
  ];
  const { pair } = opt;
  // The second one's, behind those of the sides.
  if (pair) store.push({ ...store[0] });
  /** where one of a side keeps what he has */
  const purse = (side: Side, by: Seat) => store[by && pair && !side ? 2 : side];
  /** the stores of a side: what comes in goes to both of the two in full */
  const purses = (side: Side) => (pair && !side ? [store[0], store[2]] : [store[side]]);
  const pile = pair ? idiv(PILE * pair.load, 100) : PILE;
  const lot = pair ? idiv(LOAD * pair.load, 100) : LOAD;
  const lasts = (ticks: number) => (pair ? idiv(ticks * pair.time, 100) : ticks);
  const income = opt.income ?? [100, 100];
  /** what the two earn, in % of what the tables say */
  const pays = pair ? income[0] : 100;
  /** for the end of the battle */
  const tally = [0, 1].map(() => ({ raised: 0, lost: 0, built: 0, ruined: 0, hauled: 0 }));
  const holds: Hold[] = PLACES.map((p) => ({
    side: -1,
    since: 0,
    supplies: idiv(p.supplies * READY, 2),
    fuel: idiv(p.fuel * READY, 2),
    lorries: [],
    want: 0,
    next: 0,
    taking: 0,
  }));
  /** people inside each house, and whose they are */
  const inN = new Int16Array(g.nHouses);
  const inSide = new Int8Array(g.nHouses).fill(-1);
  /** the building set up in a house, or -1 */
  const setUp = new Int32Array(g.nHouses).fill(-1);
  const none = -1;
  let tick = 0;
  let over: 0 | 1 | null = null;
  /** seconds each side has had the town in its grip, how many it needs, and whether it has now */
  const grip = {
    held: [0, 0],
    need: opt.grip ?? [GRIP.seconds, GRIP.seconds],
    on: [false, false],
    /** how many places it takes */
    places: idiv(PLACES.length * GRIP.places + GRIP.of - 1, GRIP.of),
    /** the battle was won so, and not by the fall of a command post */
    won: false,
  };
  /** whether each side has had its last reserves */
  const called = [false, false];
  let groups = 0;

  /** how the goal stands: people brought out or seconds held, and what it takes; the people who
   * still wait at each place */
  const { goal: quest } = opt;
  const goal = {
    k: quest?.k ?? null,
    done: 0,
    need: quest ? (quest.k === 'people' ? quest.need : quest.seconds) : 0,
    /** seconds the whole battle may take, 0 for as long as you like */
    seconds: quest?.k === 'people' ? quest.seconds : 0,
    waiting: PLACES.map((p) => {
      const i = quest?.k === 'people' ? quest.from.indexOf(p.key) : -1;
      return i < 0 || quest?.k !== 'people' ? 0 : quest.each[i];
    }),
    /** the places it is about, by their numbers */
    places: PLACES.flatMap((p, i) =>
      (quest?.k === 'people' ? quest.from.includes(p.key) : quest?.place === p.key) ? [i] : [],
    ),
    /** it is what decided the battle */
    won: false,
  };

  const said = new Map<string, number>();
  const say = (
    side: Side,
    key: string,
    x: number,
    z: number,
    every: number,
    by: Seat | -1 = -1,
  ) => {
    const k = by > 0 ? `${side}${key}:${by}` : `${side}${key}`;
    if (tick - (said.get(k) ?? -(1 << 30)) < every) return;
    said.set(k, tick);
    events.push({ t: 'say', side, key, x, z, by: pair ? by : -1 });
  };

  // ---------------------------------------------------------------- small sums
  const dist = (dx: number, dz: number) => isqrt(dx * dx + dz * dz);
  const swing = (a: number, b: number) => ((b - a + 32768) & 65535) - 32768;
  const turnTo = (a: number, b: number, k: number) => {
    const d = swing(a, b);
    return (a + (d < -k ? -k : d > k ? k : d)) & 65535;
  };
  /** the angle whose forward is (sin, cos) */
  const angle = (dx: number, dz: number) => iatan2(dx, dz);
  const other = (side: Side): Side => (side ? 0 : 1);
  const alive = (t: Target | null): t is Target =>
    !!t && !t.dead && !(!isBuilding(t) && (t.gone || t.under > 0));
  const up = g.up;
  const standing = (b: Building) => !b.dead && b.done >= b.need;

  // ---------------------------------------------------------------- who is near whom
  /** those on foot, and the vehicles */
  const heads = [new Int32Array(BN * BN), new Int32Array(BN * BN)];
  const links: number[] = [];
  /** the large ones of each side by itself; no lorries */
  const wide = [new Int32Array(LN * LN), new Int32Array(LN * LN)];
  const chain: number[] = [];
  const bucket = (v: number, size: number, n: number) => {
    const b = Math.floor((v + HALF) / size);
    return b < 0 ? 0 : b >= n ? n - 1 : b;
  };
  const sort = () => {
    heads[0].fill(-1);
    heads[1].fill(-1);
    wide[0].fill(-1);
    wide[1].fill(-1);
    for (let i = live.length - 1; i >= 0; i--) {
      const u = live[i];
      if (u.under) continue;
      const k = bucket(u.z, B, BN) * BN + bucket(u.x, B, BN);
      const h = heads[u.foot ? 0 : 1];
      links[u.id] = h[k];
      h[k] = u.id;
      if (u.kind === 'lorry') continue;
      const l = bucket(u.z, L, LN) * LN + bucket(u.x, L, LN);
      chain[u.id] = wide[u.side][l];
      wide[u.side][l] = u.id;
    }
  };
  const within = (h: Int32Array, x: number, z: number, r: number, call: (u: Unit) => void) => {
    const i0 = bucket(x - r, B, BN);
    const i1 = bucket(x + r, B, BN);
    const j0 = bucket(z - r, B, BN);
    const j1 = bucket(z + r, B, BN);
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++)
        for (let k = h[j * BN + i]; k >= 0; k = links[k]) {
          const u = units[k];
          if (!u.dead && !u.gone && u.x - x <= r && x - u.x <= r && u.z - z <= r && z - u.z <= r)
            call(u);
        }
  };
  /** Calls for each living soldier, vehicle or both within a square of a point, in a fixed order. */
  const menBy = (x: number, z: number, r: number, call: (u: Unit) => void) =>
    within(heads[0], x, z, r, call);
  const carsBy = (x: number, z: number, r: number, call: (u: Unit) => void) =>
    within(heads[1], x, z, r, call);
  const around = (x: number, z: number, r: number, call: (u: Unit) => void) => {
    menBy(x, z, r, call);
    carsBy(x, z, r, call);
  };
  /** Calls for each of one side's units, ring by ring from a point outward, until `far` says that
   * nobody at that distance or beyond is wanted. */
  const outward = (
    side: Side,
    x: number,
    z: number,
    far: (d: number) => boolean,
    call: (u: Unit) => void,
  ) => {
    const heads_ = wide[side];
    const ci = bucket(x, L, LN);
    const cj = bucket(z, L, LN);
    for (let r = 0; r < LN && !far((r - 1) * L); r++)
      for (let j = Math.max(0, cj - r); j <= Math.min(LN - 1, cj + r); j++)
        for (let i = ci - r; i <= ci + r; i += j === cj - r || j === cj + r ? 1 : 2 * r)
          if (i >= 0 && i < LN)
            for (let k = heads_[j * LN + i]; k >= 0; k = chain[k])
              if (!units[k].dead && !units[k].gone) call(units[k]);
  };
  /** Enemies each side can see just now, and enemy buildings it has found. */
  const inView: [Unit[], Unit[]] = [[], []];
  const found: [Building[], Building[]] = [[], []];
  /** the mines of the other side, whether it knows of them or not */
  const sown: [Building[], Building[]] = [[], []];
  const review = () => {
    for (const side of [0, 1] as Side[]) {
      inView[side] = live.filter((u) => u.side !== side && tick - u.seen < s(5) && !u.under);
      found[side] = buildings.filter(
        (b) => b.side !== side && !b.dead && b.known && b.kind !== 'mines',
      );
      sown[side] = buildings.filter((b) => b.side !== side && b.kind === 'mines' && standing(b));
    }
  };

  // ---------------------------------------------------------------- raising people and vehicles
  const raise = (
    side: Side,
    kind: UnitKind,
    x: number,
    z: number,
    yaw: number,
    spot = 0,
    army: Army = armies[side],
    by: Seat = 0,
  ): Unit => {
    const spec = ARMIES[army].units[kind];
    place(x, z, spec.foot ? g.foot : g.tracks);
    const u: Unit = {
      id: units.length,
      side,
      by,
      kind,
      foot: spec.foot,
      x: at.x,
      z: at.z,
      yaw: yaw & 65535,
      speed: 0,
      hp: spec.hp,
      dead: 0,
      onBack: false,
      gone: false,
      task: 'idle',
      group: null,
      slotX: at.x,
      slotZ: at.z,
      there: true,
      delay: tick,
      told: tick,
      fix: null,
      house: -1,
      into: -1,
      work: -1,
      goX: 0,
      goZ: 0,
      going: false,
      fear: 0,
      low: false,
      cover: 0,
      contact: NEVER,
      target: null,
      scan: tick + roll(TPS),
      wait: tick + roll(TPS),
      shots: 0,
      gap: 0,
      rounds: kind === 'gunner' ? 90 : 28,
      fired: NEVER,
      seen: NEVER,
      reload: 0,
      tube: 0,
      luck: roll(100) * 10 + (spot % 10),
      turret: 0,
      aimed: NEVER,
      back: NEVER,
      smoked: NEVER,
      held: 0,
      close: 0,
      mine: NEVER,
      halt: 0,
      shy: NEVER,
      threw: NEVER,
      sky: null,
      load: 0,
      fuel: 0,
      haul: -1,
      home: false,
      people: 0,
      army,
      make: none,
      way: null,
      under: 0,
      bare: false,
      fixed: 0,
      wreck: none,
      sly: NEVER,
    };
    units.push(u);
    live.push(u);
    links.push(-1);
    if (kind !== 'lorry') tally[side].raised++;
    return u;
  };

  // ---------------------------------------------------------------- the stores
  const used = (side: Side, by: Seat = 0) => {
    let n = 0;
    for (const u of live) if (u.side === side && u.by === by) n += specOf(u).room;
    for (const b of buildings)
      if (b.side === side && b.by === by && !b.dead)
        for (const t of b.queue) n += kit[side].units[t.kind].room * kit[side].units[t.kind].n;
    return n;
  };
  const afford = (side: Side, o: { supplies: number; fuel: number }, by: Seat = 0) =>
    purse(side, by).supplies >= o.supplies && purse(side, by).fuel >= o.fuel;
  /** What a side earns in a minute while its lorries get through. */
  const earns = (side: Side) => {
    const n = has(side, 'command') ? { ...TRICKLE } : { supplies: 0, fuel: 0 };
    PLACES.forEach((p, i) => {
      if (holds[i].side !== side) return;
      const k = rate(i);
      n.supplies += idiv(p.supplies * k, 100);
      n.fuel += idiv(p.fuel * k, 100);
    });
    if (!pair) return n;
    return { supplies: idiv(n.supplies * pays, 100), fuel: idiv(n.fuel * pays, 100) };
  };
  /** lorries each side has bought: they go where they bring most, one or two to a place */
  const fleet = [0, 0];
  /** How much of what it could a place yields, in %: more lorries and a depot close by. */
  const rate = (i: number): number => {
    const h = holds[i];
    const p = PLACES[i];
    const depot = buildings.some(
      (b) =>
        b.side === h.side && b.kind === 'depot' && standing(b) && dist(b.x - p.x, b.z - p.z) < NEAR,
    );
    return 100 + MORE * (Math.max(1, h.want) - 1 + (depot ? 1 : 0));
  };
  /** Shares the lorries out: one to every place held, then a second and a third where it pays most. */
  const allot = () => {
    for (const h of holds) h.want = h.side < 0 ? 0 : 1;
    for (const side of [0, 1] as Side[])
      for (let k = 0; k < fleet[side]; k++) {
        let best = -1;
        let bv = 0;
        PLACES.forEach((p, i) => {
          const h = holds[i];
          if (h.side !== side || h.want >= SERVE) return;
          const v = (SERVE - h.want) * 1000 + p.supplies + 2 * p.fuel;
          if (v > bv) [best, bv] = [i, v];
        });
        if (best < 0) break;
        holds[best].want++;
      }
  };
  /** How many more lorries a side has work for. */
  const lorryRoom = (side: Side): number => {
    let n = -fleet[side];
    for (const h of holds) if (h.side === side) n += SERVE - 1;
    for (const b of buildings)
      if (b.side === side && !b.dead) for (const t of b.queue) if (t.kind === 'lorry') n--;
    return n;
  };
  const pay = (side: Side, o: { supplies: number; fuel: number }, sign = -1, by: Seat = 0) => {
    const st = purse(side, by);
    st.supplies += sign * o.supplies;
    st.fuel += sign * o.fuel;
  };

  // ---------------------------------------------------------------- groups on the way
  /** He does not go by the tunnel any more. */
  const above = (u: Unit) => {
    const w = u.way;
    u.way = null;
    if (w && --w.n <= 0) g.drop(w.road);
  };
  const quit = (u: Unit) => {
    if (u.way) above(u);
    const q = u.group;
    u.group = null;
    if (!q || --q.n > 0) return;
    g.drop(q.foot);
    g.drop(q.tracks);
  };
  const farOff = (u: Unit) => u.kind === 'howitzer' || u.kind === 'pilot';
  /** Whether there is water on the straight line between two points. */
  const wetWay = (x0: number, z0: number, x1: number, z1: number): boolean => {
    if (!g.wet) return false;
    const n = idiv(dist(x1 - x0, z1 - z0), 5000) + 1;
    for (let i = 1; i < n; i++)
      if (g.water(cellOf(x0 + idiv((x1 - x0) * i, n), z0 + idiv((z1 - z0) * i, n)))) return true;
    return false;
  };
  /** Sets `at` to the ground before a building. */
  const door = (b: Building) => {
    if (b.house >= 0) return place(b.x, b.z, g.foot);
    const l = planOf(b).hl + 1700;
    place(b.x + idiv(isin(b.yaw) * l, TRIG_ONE), b.z + idiv(icos(b.yaw) * l, TRIG_ONE), g.foot);
  };
  const isMouth = (b: Building) =>
    kit[b.side].tunnels && (b.kind === 'forward' || b.kind === 'command') && standing(b);
  /** Which of some men get to a place much sooner by a tunnel, and by which one. */
  const below = (men: Unit[], x: number, z: number): Map<Unit, Tunnel> => {
    const by = new Map<Unit, Tunnel>();
    const side = men[0].side;
    const ends = buildings
      .filter((b) => b.side === side && isMouth(b))
      .map((b) => (door(b), { id: b.id, x: at.x, z: at.z }));
    if (ends.length < 2) return by;
    const walk = (x0: number, z0: number, x1: number, z1: number) =>
      idiv(dist(x1 - x0, z1 - z0) * (wetWay(x0, z0, x1, z1) ? 20 : 10), TUNNEL.above);
    const on = ends.map((b) => walk(b.x, b.z, x, z));
    // For each mouth the best one to come up at.
    const best = ends.map((a, i) => {
      let to = -1;
      let t = 1 << 30;
      ends.forEach((b, j) => {
        const v = idiv(dist(b.x - a.x, b.z - a.z) * 10, TUNNEL.below) + TUNNEL.climb + on[j];
        if (i !== j && v < t) [to, t] = [j, v];
      });
      return { to, t };
    });
    const made = new Map<number, { way: Tunnel; list: Unit[] }>();
    for (const u of men) {
      const straight = walk(u.x, u.z, x, z);
      if (straight < 15000) continue;
      let from = -1;
      let t = idiv(straight * TUNNEL.gain, 100);
      ends.forEach((a, i) => {
        if (best[i].t >= t) return;
        const v = walk(u.x, u.z, a.x, a.z) + best[i].t;
        if (v < t) [from, t] = [i, v];
      });
      if (from < 0) continue;
      let m = made.get(from);
      if (!m) {
        const way = { from: ends[from].id, to: ends[best[from].to].id, road: null!, n: 0 };
        made.set(from, (m = { way, list: [] }));
      }
      m.list.push(u);
      m.way.n++;
      by.set(u, m.way);
    }
    for (const [i, { way, list }] of made)
      way.road = g.road(
        false,
        ends[i].x,
        ends[i].z,
        list.map((u) => cellOf(u.x, u.z)),
      );
    return by;
  };
  /** Down he goes: from now on he is at the other end, but nobody sees him before he comes up. */
  const descend = (u: Unit, w: Tunnel) => {
    const [a, b] = [buildings[w.from], buildings[w.to]];
    above(u);
    door(b);
    u.under = tick + idiv(dist(b.x - a.x, b.z - a.z) * 10, TUNNEL.below * 50) + s(4);
    u.x = at.x;
    u.z = at.z;
    u.yaw = b.yaw;
    u.speed = 0;
    u.shots = 0;
    u.target = null;
    u.low = u.going = false;
  };
  /** Makes one group of some units bound for a place, each with a spot of its own there.
   * `behind`: others go there with them, by another order; `foe`: to fight somebody there. */
  const send = (
    list: Unit[],
    x: number,
    z: number,
    task: Task,
    spread = true,
    behind = false,
    foe = task === 'hit',
  ) => {
    if (!list.length) return;
    const lim = HALF - 8000;
    x = Math.max(-lim, Math.min(lim, Math.round(x)));
    z = Math.max(-lim, Math.min(lim, Math.round(z)));
    const men = list.filter((u) => u.foot);
    const cars = list.filter((u) => !u.foot);
    let mx = 0;
    let mz = 0;
    for (const u of list) [mx, mz] = [mx + u.x, mz + u.z];
    mx = idiv(mx, list.length);
    mz = idiv(mz, list.length);
    const face = angle(x - mx, z - mz);
    const [sn, cs] = [isin(face), icos(face)];
    const cellsOf = (l: Unit[]) => l.map((u) => cellOf(u.x, u.z));
    for (const u of list) quit(u);
    const ways = men.length && kit[men[0].side].tunnels ? below(men, x, z) : null;
    const feet = cellsOf(ways ? men.filter((u) => !ways.has(u)) : men);
    if (ways)
      for (const to of new Set([...ways.values()].map((w) => w.to))) {
        door(buildings[to]);
        feet.push(cellOf(at.x, at.z));
      }
    let pace = 0;
    if (men.length && cars.length)
      for (const u of list) {
        const v = specOf(u).walk;
        if (!pace || v < pace) pace = v;
      }
    const back =
      !behind && list.every(farOff) ? 0 : Math.min(HOWL.behind, idiv(dist(x - mx, z - mz), 3));
    const q: Group = {
      id: groups++,
      foot: men.length ? g.road(false, x, z, feet) : null,
      tracks: cars.length ? g.road(true, x, z, cellsOf(cars)) : null,
      x,
      z,
      // Howitzers and drone pilots go along with the others, but not all of the way.
      back,
      far: foe ? kit[list[0].side].units.pilot.reach - PILOT.short : back,
      n: list.length,
      all: list.length,
      pace,
    };
    const face_ = (across: number, back: number, cost: Uint8Array) =>
      place(
        x + idiv(cs * across - sn * back, TRIG_ONE),
        z + idiv(-sn * across - cs * back, TRIG_ONE),
        cost,
      );
    // Where the way itself ends; from there each can walk straight to his own spot.
    const spot = (across: number, back: number, cost: Uint8Array) => {
      const end = cost === g.foot ? q.foot! : q.tracks!;
      place(end.x, end.z, cost);
      const [ex, ez] = [at.x, at.z];
      for (let i = 0; i < 4; i++) {
        face_(across, back, cost);
        if (g.clearLine(ex, ez, at.x, at.z, cost)) return;
        across = idiv(across, 2);
        back = idiv(back, 2);
      }
      at.x = ex;
      at.z = ez;
    };
    // No two vehicles get the same spot: they would circle round each other for it.
    const given: number[] = [];
    const clash = () => {
      for (let i = 0; i < given.length; i += 2)
        if (Math.abs(given[i] - at.x) < 7000 && Math.abs(given[i + 1] - at.z) < 7000) return true;
      return false;
    };
    const spread_ = () => {
      if (clash()) {
        const end = q.tracks!;
        place(end.x, end.z, g.tracks);
        const [ex, ez] = [at.x, at.z];
        search: for (let r = 8000; r <= 72000; r += 8000)
          for (let i = 0; i < 16; i++) {
            const a = (face + 32768 + (i & 1 ? 1 : -1) * ((i + 1) >> 1) * 4096) & 65535;
            at.x = ex + idiv(isin(a) * r, TRIG_ONE);
            at.z = ez + idiv(icos(a) * r, TRIG_ONE);
            if (Math.abs(at.x) > lim || Math.abs(at.z) > lim || clash()) continue;
            if (g.clearLine(ex, ez, at.x, at.z, g.tracks)) break search;
            at.x = ex;
            at.z = ez;
          }
      }
      given.push(at.x, at.z);
    };
    // Those on the left stand on the left: nobody crosses anybody.
    const side = (u: Unit) => idiv((u.x - mx) * cs - (u.z - mz) * sn, TRIG_ONE);
    const lay = (l: Unit[], wide: number, gap: number, deep: number, back: number) => {
      const l2 = l.slice().sort((a, b) => side(a) - side(b) || a.id - b.id);
      const rows = Math.max(1, idiv(l2.length + wide - 1, wide));
      l2.forEach((u, i) => {
        // Column by column, so that a file stays a file.
        const col = idiv(i, rows);
        const cols = idiv(l2.length + rows - 1, rows);
        const row = i % rows;
        if (spread)
          spot(
            idiv((2 * col - cols + 1) * gap, 2) + (u.foot ? ((u.luck * 7) % 900) - 450 : 0),
            back + row * deep,
            u.foot ? g.foot : g.tracks,
          );
        else spot(0, 0, u.foot ? g.foot : g.tracks);
        if (!u.foot && spread) spread_();
        u.slotX = at.x;
        u.slotZ = at.z;
      });
    };
    // A big army stands wide rather than deep.
    const deep = (n: number, least: number) => Math.max(least, isqrt(n * 3));
    lay(cars, deep(cars.length, 6), 10000, 11000, 0);
    lay(men, deep(men.length, men.length > 24 ? 12 : 8), 3400, 3600, cars.length ? 9000 : 0);
    for (const u of list) {
      // A fresh word gets people off the ground, but not twice in a breath.
      if (tick - u.told > s(6)) u.fear = Math.min(idiv(u.fear * 6, 10), 480);
      u.told = tick;
      u.group = q;
      u.task = task;
      u.there = false;
      u.going = false;
      u.into = -1;
      u.work = -1;
      u.wreck = -1;
      u.way = ways?.get(u) ?? null;
      u.fix = null;
      u.held = u.close = u.halt = 0;
      u.back = NEVER;
      u.tube = 0;
      u.delay = tick + (u.foot ? u.luck % 7 : (u.id % 4) * 3);
      if (u.house >= 0) leave(u, x, z);
    }
  };
  const rest = (u: Unit) => {
    quit(u);
    u.task = 'idle';
    u.there = true;
    u.fix = null;
    u.wreck = -1;
    u.slotX = u.x;
    u.slotZ = u.z;
  };

  // ---------------------------------------------------------------- houses
  const holdsMen = (h: number) => Math.max(4, Math.min(24, idiv(g.space(h), 14)));
  /** Gets a man out of the house he is in, on the side that is nearer to a point. */
  const leave = (u: Unit, x: number, z: number) => {
    const h = u.house;
    u.into = -1;
    if (h < 0) return;
    const [hx, hz, c, sn] = [hw(h, H.x), hw(h, H.z), hw(h, H.c), hw(h, H.s)];
    const v = idiv(-(x - hx) * sn + (z - hz) * c, TRIG_ONE);
    const l = idiv(hw(h, H.hl) * (roll(1001) - 500), 1000);
    const w = (v < 0 ? -1 : 1) * (hw(h, H.hw) + 1700);
    place(hx + idiv(l * c - w * sn, TRIG_ONE), hz + idiv(l * sn + w * c, TRIG_ONE), g.foot);
    if (--inN[h] <= 0) inSide[h] = -1;
    u.house = -1;
    u.x = at.x;
    u.z = at.z;
    u.shots = 0;
  };
  const enter = (u: Unit, h: number) => {
    u.house = h;
    u.into = -1;
    u.going = false;
    u.x = hw(h, H.x);
    u.z = hw(h, H.z);
    u.speed = 0;
    u.low = false;
    inN[h]++;
    inSide[h] = u.side;
  };
  /** To the nearest bit of ground against its wall. */
  const goIn = (u: Unit, h: number) => {
    const [hx, hz, c, sn, hl, w] = [
      hw(h, H.x),
      hw(h, H.z),
      hw(h, H.c),
      hw(h, H.s),
      hw(h, H.hl),
      hw(h, H.hw),
    ];
    const l = idiv((u.x - hx) * c + (u.z - hz) * sn, TRIG_ONE);
    const v = idiv(-(u.x - hx) * sn + (u.z - hz) * c, TRIG_ONE);
    const L = Math.max(-hl + 1000, Math.min(hl - 1000, l));
    const V = (v < 0 ? -1 : 1) * (w + 1100);
    place(hx + idiv(L * c - V * sn, TRIG_ONE), hz + idiv(L * sn + V * c, TRIG_ONE), g.foot);
    u.goX = at.x;
    u.goZ = at.z;
    u.going = true;
    u.into = h;
  };

  // ---------------------------------------------------------------- seeing
  /** Where a man looks from: x, y, z and the way his wall faces (nx, nz in 1/16384). */
  const E = new Int32Array(5);
  const window_ = (h: number, spot: number, tx: number, tz: number) => {
    // The wall that faces him, a window along it, a floor.
    const [hx, hz, c, sn, hl, w] = [
      hw(h, H.x),
      hw(h, H.z),
      hw(h, H.c),
      hw(h, H.s),
      hw(h, H.hl),
      hw(h, H.hw),
    ];
    const dx = tx - hx;
    const dz = tz - hz;
    const l = idiv(dx * c + dz * sn, TRIG_ONE);
    const v = idiv(-dx * sn + dz * c, TRIG_ONE);
    const long = Math.abs(v) * hl > Math.abs(l) * w;
    const half = long ? hl : w;
    const n = Math.max(1, idiv(2 * half, 2800));
    const along = idiv((2 * ((spot * 5 + 2) % n) + 1 - n) * half, n);
    const sg = (long ? v : l) < 0 ? -1 : 1;
    const L = long ? along : sg * hl;
    const V = long ? sg * w : along;
    E[0] = hx + idiv(L * c - V * sn, TRIG_ONE);
    E[1] = hw(h, H.base) + ((spot * 3 + 1) % Math.max(1, hw(h, H.floors))) * hw(h, H.floorH) + 1500;
    E[2] = hz + idiv(L * sn + V * c, TRIG_ONE);
    E[3] = long ? -sg * sn : sg * c;
    E[4] = long ? sg * c : sg * sn;
  };
  const eye = (u: Target, tx: number, tz: number) => {
    if (u.house >= 0) {
      window_(u.house, u.id % 97, tx, tz);
      return;
    }
    E[0] = u.x;
    E[2] = u.z;
    E[3] = E[4] = 0;
    if (isBuilding(u)) E[1] = up(u.x, u.z) + 1700;
    else E[1] = up(u.x, u.z) + (u.foot ? (u.low ? 350 : 1150) : 2100);
  };
  const aim = (t: Target, fx: number, fz: number): P3 => {
    eye(t, fx, fz);
    return [E[0], isBuilding(t) || t.foot ? E[1] : E[1] - 800, E[2]];
  };
  /** What a target stands in or is, among the numbers in `ground.house`. */
  const shell = (t: Target) => (t.house >= 0 ? t.house : isBuilding(t) ? OWN + t.id : -1);
  /** How clear the view is, 0 to 100, between two points and the houses they stand in. */
  const sight = (a: P3, b: P3, ha: number, hb: number): number => {
    const dx = b[0] - a[0];
    const dz = b[2] - a[2];
    const dy = b[1] - a[1];
    const l = dist(dx, dz);
    const n = idiv(l, 1900) + 1;
    let trees = 0;
    for (let i = 1; i < n; i++) {
      const k = cellOf(a[0] + idiv(dx * i, n), a[2] + idiv(dz * i, n));
      const id = g.house[k];
      if (id >= 0 && id !== ha && id !== hb) return 0;
      const y = a[1] + idiv(dy * i, n) - g.height[k] * 10;
      if (y < -300) return 0;
      if (g.wood?.[k] && y < WOOD.tops && (trees += 1900) > WOOD.deep) return 0;
    }
    let clear = 100;
    for (const q of screens) {
      if (tick < q.from || tick > q.until) continue;
      const o = l ? idiv((q.x - a[0]) * dx + (q.z - a[2]) * dz, l) : 0;
      const t = o < 0 ? 0 : o > l ? l : o;
      const ex = a[0] + (l ? idiv(dx * t, l) : 0) - q.x;
      const ez = a[2] + (l ? idiv(dz * t, l) : 0) - q.z;
      if (ex * ex + ez * ez < 11000 * 11000) clear = idiv(clear * 12, 100);
    }
    return clear;
  };

  const wooded = (t: Target) => !!g.wood?.[cellOf(t.x, t.z)];
  /** Whether a lookout that the other side holds sees something: over the roofs, not into woods or
   * houses, and not behind a hill. */
  const watched = (t: Target): boolean => {
    for (let i = 0; i < PLACES.length; i++) {
      const p = PLACES[i];
      if (!p.sees || holds[i].side !== other(t.side)) continue;
      const [dx, dz] = [t.x - p.x, t.z - p.z];
      const l = dist(dx, dz);
      if (l > p.sees) continue;
      const y = up(p.x, p.z) + p.tower!;
      const dy = up(t.x, t.z) + 1200 - y;
      const n = idiv(l, 3000) + 1;
      let clear = true;
      // What stands round the foot of the tower is not in its way.
      for (let k = idiv(60000, 3000); k < n && clear; k++) {
        const c = cellOf(p.x + idiv(dx * k, n), p.z + idiv(dz * k, n));
        const h = g.house[c];
        const top =
          h >= 0 && h < OWN
            ? hw(h, H.base) + hw(h, H.h)
            : g.height[c] * 10 + (g.wood?.[c] ? 9000 : 0);
        if (top > y + idiv(dy * k, n)) clear = false;
      }
      if (clear) return true;
    }
    return false;
  };
  /** Whether anyone of the other side sees something, from no further than r. */
  const spotted = (t: Target, r: number): boolean => {
    const side = other(t.side);
    const hid = wooded(t) && (isBuilding(t) || t.foot);
    if (!hid && t.house < 0 && watched(t)) return true;
    for (const e of eyes)
      if (
        e.side === side &&
        !hid &&
        Math.abs(e.x - t.x) < EYES.wide &&
        Math.abs(e.z - t.z) < EYES.wide
      )
        if (dist(e.x - t.x, e.z - t.z) < EYES.wide && (isBuilding(t) || t.house < 0)) return true;
    // The nearest few that could: if none of them does, call it hidden for now.
    let n = 0;
    const near: Target[] = [];
    const ds: number[] = [];
    const ask = (o: Target) => {
      const d = Math.abs(o.x - t.x) + Math.abs(o.z - t.z);
      if (d > r + idiv(r, 3)) return;
      if (n === 6 && d >= ds[5]) return;
      let i = n < 6 ? n++ : 5;
      while (i > 0 && ds[i - 1] > d) {
        near[i] = near[i - 1];
        ds[i] = ds[i - 1];
        i--;
      }
      near[i] = o;
      ds[i] = d;
    };
    outward(side, t.x, t.z, (d) => d > r + idiv(r, 3) || (n === 6 && d >= ds[5]), ask);
    for (const b of buildings) if (b.side === side && standing(b) && b.kind !== 'pontoon') ask(b);
    for (let i = 0; i < n; i++) {
      const o = near[i];
      if (dist(o.x - t.x, o.z - t.z) > r) continue;
      const a = aim(o, t.x, t.z);
      if (sight(a, aim(t, o.x, o.z), shell(o), shell(t)) > 50) return true;
    }
    return false;
  };
  const lookOut = () => {
    for (const u of live) {
      if ((u.id + tick) % 10 || tick - u.seen < s(3) || u.under) continue;
      const trees = u.house < 0 && wooded(u);
      let r = !u.foot
        ? Math.abs(u.speed) > 600
          ? 380000
          : 260000
        : u.house >= 0
          ? 45000
          : u.speed > 600
            ? 230000
            : u.cover > 50 || u.low
              ? 90000
              : 150000;
      if (kit[u.side].hides && u.foot && u.speed <= 600) r = idiv(r * 6, 10);
      if (u.kind === 'crawler') r = idiv(r, 2);
      if (trees) r = Math.min(r, !u.foot ? WOOD.cars : u.speed > 600 ? WOOD.runs : WOOD.still);
      if (spotted(u, r)) u.seen = tick;
    }
    for (const b of buildings)
      if (!b.dead && !b.known && b.kind !== 'mines' && (b.id + tick) % 20 === 0)
        b.known = spotted(b, b.house >= 0 ? 70000 : isMouth(b) ? 100000 : 240000);
  };

  // ---------------------------------------------------------------- what fire does
  const bury = () => {
    live = live.filter((u) => !u.dead && !u.gone);
  };
  let fallen = false;
  const down = (u: Unit) => {
    u.dead = tick || 1;
    u.speed = 0;
    // Its passengers get out and walk back to where they came from.
    if (u.people) goal.waiting[u.haul] += u.people;
    u.people = 0;
    fallen = true;
    quit(u);
    if (u.house >= 0) {
      if (--inN[u.house] <= 0) inSide[u.house] = -1;
    }
    if (u.kind !== 'lorry') tally[u.side].lost++;
  };
  const hurt = (u: Unit, fx: number, fz: number, k = span(45, 130)) => {
    if (u.dead || !u.foot) return;
    u.hp -= k;
    u.contact = tick;
    if (u.hp > 0) {
      u.fear = Math.min(1000, u.fear + 260);
      return;
    }
    u.onBack = icos(swing(u.yaw, angle(fx - u.x, fz - u.z)) & 65535) > 0;
    down(u);
    say(u.side, 'down', u.x, u.z, s(50));
    around(u.x, u.z, 9000, (o) => {
      if (o.side === u.side) o.fear = Math.min(1000, o.fear + 110);
    });
  };
  const scare = (u: Unit, k: number) => {
    u.fear = Math.min(1000, u.fear + (u.house >= 0 ? idiv(k * 6, 10) : k));
    u.contact = tick;
  };
  const screen = (x: number, z: number, from: number, until: number) =>
    screens.push({ x, z, from: tick + from, until: tick + until });
  /** How much of a hit gets through, in %, by the side of the hull it comes from. */
  const plate = (u: Unit, fx: number, fz: number): number => {
    if (u.kind !== 'tank') return 100;
    const off = Math.abs(swing(u.yaw, angle(fx - u.x, fz - u.z)));
    if (off < 55 * DEG) return PLATE.front;
    say(u.side, 'flanked', u.x, u.z, s(40));
    return off < 130 * DEG ? PLATE.side : PLATE.rear;
  };
  /** Harm to a vehicle. */
  const smash = (u: Unit, k: number) => {
    if (u.dead || u.foot) return;
    u.hp -= k;
    u.seen = u.contact = tick;
    const spec = specOf(u);
    if (u.hp > 0) {
      if (u.kind === 'lorry') {
        say(u.side, 'convoyhit', u.x, u.z, s(40));
        return;
      }
      // Half gone: smoke, and backwards out of it, once in a while. An order comes first: not when
      // told to press on, and not for some time after any word from above.
      if (u.hp * 100 > spec.hp * 50 || tick - u.smoked < s(60) || u.task === 'rush') return;
      if (u.fix || tick - u.told < s(25)) return;
      u.smoked = tick;
      u.back = tick + s(7);
      const a = (u.yaw + u.turret) & 65535;
      const x = u.x + idiv(isin(a) * 11000, TRIG_ONE);
      const z = u.z + idiv(icos(a) * 11000, TRIG_ONE);
      events.push({ t: 'smoke', x, z, ticks: s(16) });
      screen(x, z, s(1), s(18));
      say(u.side, `hit:${u.kind}`, u.x, u.z, s(50));
      return;
    }
    down(u);
    if (u.kind === 'crawler') {
      // Half its charge goes off, and nothing is left of it.
      u.gone = true;
      events.push({ t: 'blast', at: [u.x, up(u.x, u.z) + 300, u.z], r: 1300 });
      burst(u.x, u.z, 5000, 4000, u.x, u.z + 1000);
      return;
    }
    events.push({ t: 'knocked', c: u });
    say(u.side, u.kind === 'lorry' ? 'convoyhit' : `lost:${u.kind}`, u.x, u.z, s(25));
  };
  const lose = (b: Building) => {
    if (b.dead) return;
    b.dead = tick || 1;
    b.hp = 0;
    if (b.done >= b.need) tally[b.side].ruined++;
    events.push({ t: 'lost', b });
    if (b.house >= 0) setUp[b.house] = -1;
    else if (b.kind === 'pontoon') g.sink(b.id);
    else g.clear(b.id, planOf(b).solid);
    for (const q of b.queue) pay(b.side, kit[b.side].units[q.kind], 1, b.by);
    b.queue.length = 0;
    if (b.rally) {
      g.drop(b.rally.foot);
      g.drop(b.rally.tracks);
      b.rally = null;
    }
    if (b.kind === 'pontoon')
      for (const u of live)
        if (g.water(cellOf(u.x, u.z))) {
          // Whoever was on it goes in with it.
          if (u.foot) hurt(u, u.x, u.z + 1000, 200);
          else smash(u, 1000);
        }
    if (!laid(b.kind)) say(b.side, 'baselost', b.x, b.z, s(12));
  };
  const batter = (b: Building, k: number) => {
    if (b.dead) return;
    b.hp -= k;
    b.known = true;
    b.hit = tick;
    if (b.kind === 'command') {
      say(b.side, 'posthit', b.x, b.z, s(45));
      if (b.hp * 10 < b.full * 4) say(other(b.side), 'finish', b.x, b.z, s(150));
    } else if (!laid(b.kind)) say(b.side, 'basehit', b.x, b.z, s(45));
    if (b.hp <= 0) lose(b);
  };
  /** Harm to a house: when it has had enough it falls on whoever is inside. */
  const wear = (h: number, k: number) => {
    if (g.fallen[h]) return;
    g.hp[h] -= k;
    if (setUp[h] >= 0) batter(buildings[setUp[h]], idiv(k * 6, 10));
    if (g.hp[h] > 0) return;
    if (setUp[h] >= 0) lose(buildings[setUp[h]]);
    for (const u of live)
      if (u.house === h && !u.dead) {
        if (chance(8200)) hurt(u, u.x, u.z + 1000, 200);
        else {
          leave(u, u.x + span(-9, 9), u.z + span(-9, 9));
          hurt(u, u.x, u.z, 60);
          u.fear = 1000;
          rest(u);
        }
      } else if (u.into === h) {
        u.into = -1;
        u.going = false;
      }
    inN[h] = 0;
    inSide[h] = -1;
    g.fell(h);
    events.push({ t: 'fell', house: h });
  };
  /** Metal and blast at a point, on people in the open and what stands there. */
  const burst = (x: number, z: number, r: number, k: number, fx: number, fz: number) => {
    around(x, z, r * 3, (u) => {
      if (!u.foot || u.house >= 0) return;
      const d = dist(u.x - x, u.z - z);
      if (d > r * 3) return;
      let p = d < r ? idiv(k * (r - d), r) : 0;
      if (u.low) p = idiv(p * 55, 100);
      p = idiv(p * (200 - u.cover), 200);
      if (p && chance(p)) hurt(u, fx, fz);
      else scare(u, idiv(520 * (r * 3 - d), r * 3) + 80);
    });
  };
  const near = (b: Building, x: number, z: number, r: number) => {
    const o = planOf(b);
    const [sn, cs] = [isin(b.yaw), icos(b.yaw)];
    const dx = x - b.x;
    const dz = z - b.z;
    const deep = b.kind === 'pontoon' ? idiv(dist(b.x1 - b.x, b.z1 - b.z), 2) : o.hl;
    return (
      Math.abs(idiv(dx * sn + dz * cs, TRIG_ONE)) < deep + r &&
      Math.abs(idiv(dx * cs - dz * sn, TRIG_ONE)) < o.hw + r
    );
  };
  /** What blast does to buildings that are not in a house. */
  const shake = (x: number, z: number, r: number, k: number) => {
    for (const b of buildings) if (!b.dead && b.house < 0 && near(b, x, z, r)) batter(b, k);
  };
  const breach = (
    h: number,
    p: P3,
    n: [number, number],
    r: number,
    soot: number,
    k: number,
    fear: number,
    fx: number,
    fz: number,
  ) => {
    events.push({ t: 'hole', house: h, at: p, n, r, soot });
    if (!inN[h]) return;
    for (const u of live) {
      if (u.house !== h || u.dead) continue;
      eye(u, fx, fz);
      const dx = E[0] - p[0];
      const dy = E[1] - p[1];
      const dz = E[2] - p[2];
      const d = isqrt(dx * dx + dy * dy + dz * dz);
      if (chance(idiv(k * Math.max(15, 100 - idiv(d, 90)), 100))) hurt(u, fx, fz);
      else scare(u, fear);
    }
  };

  // ---------------------------------------------------------------- choosing whom to shoot
  const picks: Target[] = [];
  const vals = new Int32Array(6);
  /**
   * The best of those in view, the nearest for choice: the six best are looked at in turn until one
   * can really be seen. `like` says how much further or nearer each kind counts, in percent; 0 is
   * not at all.
   */
  const pick = (
    by: Target,
    reach: number,
    like: { foot: number; cars: number; built: number },
    only?: (t: Target) => boolean,
  ): Target | null => {
    const { x, z } = by;
    let n = 0;
    const put = (t: Target, v: number) => {
      if (n === 6 && v >= vals[5]) return;
      let i = n < 6 ? n++ : 5;
      while (i > 0 && vals[i - 1] > v) {
        picks[i] = picks[i - 1];
        vals[i] = vals[i - 1];
        i--;
      }
      picks[i] = t;
      vals[i] = v;
    };
    for (const u of inView[by.side]) {
      if (u.dead || u.under || (only && !only(u))) continue;
      const k = u.foot ? like.foot : like.cars;
      if (!k) continue;
      const dx = u.x - x;
      const dz = u.z - z;
      if (dx > reach || dx < -reach || dz > reach || dz < -reach) continue;
      const d = dist(dx, dz);
      if (d > reach) continue;
      let v = idiv(d * k * (u.house >= 0 ? 13 : 10), 1000) + roll(12000);
      if (tick - u.fired < s(3)) v = idiv(v * 7, 10);
      if (u.kind === 'lorry') v = v * 2;
      if (by.kind === 'sniper' && u.kind !== 'rifle') v = idiv(v, 2);
      put(u, v);
    }
    if (like.built)
      for (const b of found[by.side]) {
        if (b.dead) continue;
        const d = Math.max(0, dist(b.x - x, b.z - z) - planOf(b).hl);
        if (d > reach) continue;
        const o = planOf(b);
        const arms = b.kind === 'bunker' || b.kind === 'gunpit' ? 60 : o.solid ? 130 : 400;
        put(b, idiv(d * like.built * arms, 10000) + 20000);
      }
    if (!n) return null;
    for (let i = 0; i < n; i++) {
      const t = picks[i];
      const to = aim(t, x, z);
      eye(by, to[0], to[2]);
      if (sight([E[0], E[1], E[2]], to, shell(by), shell(t)) > (by.house >= 0 ? 30 : 20)) return t;
    }
    return null;
  };

  // ---------------------------------------------------------------- shooting
  const bullet = (
    by: Target,
    t: Target,
    mg: boolean,
    last: boolean,
    fear: number,
    trace: boolean,
  ) => {
    const to = aim(t, by.x, by.z);
    eye(by, to[0], to[2]);
    const from: P3 = [E[0] + idiv(E[3] * 200, TRIG_ONE), E[1], E[2] + idiv(E[4] * 200, TRIG_ONE)];
    const d = dist(to[0] - from[0], to[2] - from[2]);
    by.fired = tick;
    if (isBuilding(by)) by.known = true;
    else by.seen = tick;
    const miss = 350 + idiv(d * 11 * (1000 + fear), 1000000);
    const e: P3 = [
      to[0] + span(-miss, miss),
      to[1] + idiv(span(-miss, miss) * 6, 10),
      to[2] + span(-miss, miss),
    ];
    events.push({ t: 'shot', m: by, at: from, to: e, trace, mg });
    const inside = t.house >= 0;
    const hard = inside || isBuilding(t) || !t.foot;
    if (chance(5000))
      events.push({
        t: 'strike',
        at: [e[0], hard ? e[1] : up(e[0], e[2]) + 50, e[2]],
        wall: hard,
        big: mg ? 1200 : 1000,
      });
    if (isBuilding(t)) {
      if (last) batter(t, mg ? 3 : 2);
      return;
    }
    if (!t.foot) {
      if (last && t.kind === 'lorry') smash(t, mg ? 8 : 4);
      else if (last && soft(t) && chance(Math.max(2200, 9000 - idiv(d, 30)))) smash(t, mg ? 8 : 4);
      return;
    }
    // From the side or from behind: what he lies behind is on the wrong side.
    const flank = !inside && Math.abs(swing(t.yaw, angle(by.x - t.x, by.z - t.z))) > FLANK ? 1 : 0;
    const k = idiv((mg ? 46 : 26) * (flank ? 16 : 10), 10);
    scare(t, k);
    if (!inside)
      around(t.x, t.z, 5000, (o) => {
        if (o !== t && o.side === t.side && o.foot && o.house < 0) scare(o, idiv(k, 2));
      });
    if (!last) return;
    // In ten-thousandths, for a burst at a man in the open 75 m away.
    let p = 420;
    p = idiv(
      p *
        (inside ? 30 : idiv((t.low ? 40 : 100) * (100 - idiv(t.cover * (flank ? 3 : 6), 10)), 100)),
      100,
    );
    p = idiv(p * Math.min(240, idiv(9000000, d + 15000)), 100);
    p = idiv(p * (1000 - idiv(fear * 7, 10)), 1000);
    if (mg) p = idiv(p * 18, 10);
    if (t.speed > 2600) p = idiv(p * 65, 100);
    if (!isBuilding(by) && tick < by.sly) p = idiv(p * 3, 2);
    if (chance(p)) hurt(t, by.x, by.z);
  };
  /** One round from a marksman. Most of the time nobody can tell where it came from. */
  const snipe = (u: Unit, t: Target) => {
    const to = aim(t, u.x, u.z);
    eye(u, to[0], to[2]);
    const from: P3 = [E[0] + idiv(E[3] * 200, TRIG_ONE), E[1], E[2] + idiv(E[4] * 200, TRIG_ONE)];
    const d = dist(to[0] - from[0], to[2] - from[2]);
    u.fired = tick;
    if (chance(3500)) u.seen = tick;
    const e: P3 = [to[0] + span(-500, 500), to[1] + span(-300, 300), to[2] + span(-500, 500)];
    events.push({ t: 'shot', m: u, at: from, to: e, trace: false, mg: false });
    if (isBuilding(t)) return;
    if (!t.foot) return smash(t, 12);
    scare(t, 260);
    around(t.x, t.z, 7000, (o) => {
      if (o !== t && o.side === t.side && o.foot) scare(o, 120);
    });
    let p = Math.max(2400, 6400 - idiv(d, 85));
    p = idiv(p * (t.house >= 0 ? 55 : idiv((t.low ? 65 : 100) * (250 - t.cover), 250)), 100);
    if (t.speed > 2600) p = idiv(p * 60, 100);
    if (chance(idiv(p * (1000 - idiv(u.fear * 7, 10)), 1000))) hurt(t, u.x, u.z, span(85, 170));
  };

  const rocket = (u: Unit, t: Target) => {
    const to = aim(t, u.x, u.z);
    eye(u, to[0], to[2]);
    const from: P3 = [
      E[0] + idiv(E[3] * 400, TRIG_ONE),
      E[1] + 200,
      E[2] + idiv(E[4] * 400, TRIG_ONE),
    ];
    const d = dist(to[0] - from[0], to[2] - from[2]);
    let p = isBuilding(t) ? 9500 : Math.max(2500, 7600 - idiv(d, 38));
    // From somebody nobody has seen it comes well aimed.
    if (kit[u.side].hides && tick - u.seen > s(8)) p = Math.min(9500, p + 1500);
    const hit = chance(idiv(p * (1000 - idiv(u.fear * 5, 10)), 1000));
    const x = to[0] + (hit ? 0 : span(-5000, 5000));
    const z = to[2] + (hit ? 0 : span(-5000, 5000));
    const y = hit ? to[1] : up(x, z);
    u.seen = u.fired = tick;
    events.push({ t: 'rocket', m: u, at: from, to: [x, y, z] });
    later.push({ at: tick + 1 + idiv(d, 7000), k: 'rocket', m: u, t, x, y, z, hit });
    if (!isBuilding(t) && !t.foot && t.kind !== 'lorry')
      say(t.side, `rocket:${t.kind}`, t.x, t.z, s(35));
  };

  const gun = (by: Unit | Building, t: Target, a: number, big: boolean, last: boolean) => {
    const to = aim(t, by.x, by.z);
    const L = big ? 6400 : 3200;
    const from: P3 = [
      by.x + idiv(isin(a) * L, TRIG_ONE),
      up(by.x, by.z) + (isBuilding(by) ? 1300 : 2100),
      by.z + idiv(icos(a) * L, TRIG_ONE),
    ];
    const d = dist(to[0] - by.x, to[2] - by.z);
    const sp = big ? 500 : 350 + idiv(d * 35, 10000);
    const e: P3 = [
      to[0] + span(-sp, sp),
      to[1] + idiv(span(-sp, sp) * 7, 10),
      to[2] + span(-sp, sp),
    ];
    by.fired = tick;
    if (isBuilding(by)) by.known = true;
    else by.seen = tick;
    events.push({ t: 'gun', c: by, at: from, to: e, big });
    later.push({
      at: tick + 1 + idiv(d, big ? 45000 : 35000),
      k: 'gun',
      from: by,
      t,
      x: e[0],
      y: e[1],
      z: e[2],
      last,
      big,
    });
  };

  // ---------------------------------------------------------------- attack drones
  /** Whether a point is within reach of one of a side's jammers; `known` asks only for those seen. */
  const jammed = (side: Side, x: number, z: number, known: boolean): boolean =>
    buildings.some(
      (b) =>
        b.side === side &&
        b.kind === 'jammer' &&
        standing(b) &&
        (!known || b.known) &&
        dist(b.x - x, b.z - z) < DART.jam,
    );
  const outdoors = (t: Target) => alive(t) && (isBuilding(t) ? t.house < 0 : !t.foot);
  /** The nearest armed enemy on the ground his side sees within `r` of a pilot. */
  const danger = (u: Unit, r: number): Unit | null => {
    let best: Unit | null = null;
    for (const e of inView[u.side]) {
      if (e.dead || e.kind === 'pilot' || e.kind === 'engineer') continue;
      if (e.kind === 'lorry' || e.kind === 'plough' || e.kind === 'howitzer') continue;
      if (e.kind === 'crawler') continue;
      const d = dist(e.x - u.x, e.z - u.z);
      if (d < r) [best, r] = [e, d];
    }
    return best;
  };
  /** A pilot fights from afar. True if he has come as near as he should: to what he was sent
   * against, or to an enemy who is in his way. */
  const enough = (u: Unit): boolean => {
    const q = u.group;
    if (!q || u.task === 'rush') return false;
    if (u.kind === 'sniper')
      return q.far > q.back && dist(q.x - u.x, q.z - u.z) < SNIPER.stand && !byWater(u.x, u.z);
    if (u.kind !== 'pilot') return false;
    if (dist(q.x - u.x, q.z - u.z) < q.far && !byWater(u.x, u.z)) return true;
    if ((tick + u.id) % 20) return false;
    const e = danger(u, PILOT.keep);
    // Away from them he may go.
    if (e && dist(u.slotX - e.x, u.slotZ - e.z) < dist(u.x - e.x, u.z - e.z)) u.shy = tick + 21;
    return false;
  };
  /** A pilot with nothing between him and an enemy close by: back, out of his way. */
  const backOff = (u: Unit) => {
    const e = danger(u, PILOT.flee);
    if (!e) return;
    const a = angle(u.x - e.x, u.z - e.z);
    let best = -1;
    for (let i = 0; i < 6; i++) {
      const b = (a + roll(20480) - 10240) & 65535;
      const d = 16000 + roll(18000);
      const x = u.x + idiv(isin(b) * d, TRIG_ONE);
      const z = u.z + idiv(icos(b) * d, TRIG_ONE);
      if (dist(x - u.slotX, z - u.slotZ) > PILOT.stray || !g.clearLine(u.x, u.z, x, z, g.foot))
        continue;
      const v = coverAt(x, z) + idiv(d, 500);
      if (v <= best) continue;
      best = v;
      [u.goX, u.goZ] = [x, z];
      u.going = true;
    }
    if (best >= 0) u.shy = Math.max(u.shy, tick + s(6));
  };
  /** What a drone would go for: armour first, then lorries, bunkers and guns. It needs no clear view
   * from the pilot, only that somebody of his side has seen it. */
  const prey = (side: Side, x: number, z: number, reach: number): Target | null => {
    let best: Target | null = null;
    let bv = 1 << 30;
    const { wired } = kit[side].units.pilot;
    const put = (t: Target, k: number, enough: number) => {
      const d = dist(t.x - x, t.z - z);
      if (d > reach) return;
      const v = idiv(d * k, 100) + roll(20000);
      if (v >= bv || (!wired && jammed(other(side), t.x, t.z, true))) return;
      let n = 0;
      for (const a of darts) if (a.t === t) n++;
      if (n < enough) [best, bv] = [t, v];
    };
    for (const u of inView[side])
      if (!u.foot && !u.dead && u.kind !== 'crawler')
        put(
          u,
          u.kind === 'tank' || u.kind === 'howitzer' ? 70 : u.kind === 'ifv' ? 100 : 170,
          1 + idiv(u.hp, 125),
        );
    for (const b of found[side])
      if (b.house < 0 && !b.dead && (b.kind === 'bunker' || b.kind === 'gunpit'))
        put(b, 180, 1 + idiv(b.hp, 200));
    return best;
  };
  const launch = (u: Unit, t: Target) => {
    const d: Dart = {
      id: launched++,
      side: u.side,
      m: u,
      t,
      x: u.x,
      z: u.z,
      y: 900,
      from: tick,
      done: false,
    };
    darts.push(d);
    u.fired = tick;
    events.push({ t: 'launch', d });
    say(u.side, 'launch', u.x, u.z, s(40));
  };
  const spotOf = (d: Dart | Drone): P3 => [d.x, up(d.x, d.z) + d.y, d.z];
  const drop = (d: Dart | Drone) => {
    if (d.done) return;
    d.done = true;
    events.push({ t: 'downed', at: spotOf(d), d: 'm' in d ? d : null });
  };
  const flak = (c: Unit, d: Dart | Drone, last: boolean) => {
    const a = (c.yaw + c.turret) & 65535;
    c.fired = c.seen = tick;
    events.push({
      t: 'flak',
      c,
      at: [
        c.x + idiv(isin(a) * 3200, TRIG_ONE),
        up(c.x, c.z) + 2300,
        c.z + idiv(icos(a) * 3200, TRIG_ONE),
      ],
      to: spotOf(d),
    });
    if (!last || !chance(AIR[c.kind as 'ifv'].hits)) return;
    drop(d);
    if (c.kind === 'flak') say(c.side, 'flak:down', c.x, c.z, s(30));
  };
  const strikeOf = (d: Dart) => {
    const { t, m } = d;
    const [x, y, z] = aim(t, d.x, d.z);
    d.done = true;
    events.push({ t: 'blast', at: [x, y, z], r: 850 });
    burst(x, z, 3500, 4500, d.x, d.z);
    struck[t.side]++;
    if (isBuilding(t)) return batter(t, 150);
    // One that moves is harder to hit just so.
    if (!chance(Math.abs(t.speed) > 1500 ? 7000 : 8800)) return;
    events.push({ t: 'strike', at: [x, y, z], wall: false, big: 5000 });
    smash(t, t.kind === 'tank' ? span(100, 160) : span(110, 190));
    if (t.dead && t.kind === 'tank') say(m.side, 'kill:pilot', t.x, t.z, s(45));
  };
  const fly = () => {
    for (const d of darts) {
      // Nobody at the sticks, or no signal: it falls where it is.
      if (d.m.dead || (!specOf(d.m).wired && jammed(other(d.side), d.x, d.z, false))) {
        drop(d);
        continue;
      }
      if (!outdoors(d.t)) {
        const t = prey(d.side, d.x, d.z, 90000);
        if (!t) {
          drop(d);
          continue;
        }
        d.t = t;
      }
      const dx = d.t.x - d.x;
      const dz = d.t.z - d.z;
      const l = dist(dx, dz);
      if (l < DART.pace + 600) {
        strikeOf(d);
        continue;
      }
      d.x += idiv(dx * DART.pace, l);
      d.z += idiv(dz * DART.pace, l);
      // Up, along, and down on it over the last fifty metres.
      d.y = Math.min(DART.high, 900 + (tick - d.from) * 450, 1500 + idiv(l * 25, 100));
      if (l < 160000 && !isBuilding(d.t)) say(d.t.side, 'drone', d.t.x, d.t.z, s(40));
      if ((tick + d.id) % 10 === 0) {
        let n = 0;
        around(d.x, d.z, DART.small, (u) => {
          if (u.side === d.side || !u.foot || u.fear > 650 || u.speed > 3600 || n >= 8 || d.done)
            return;
          n++;
          if (chance(4000)) {
            const from: P3 = [u.x, up(u.x, u.z) + 1500, u.z];
            events.push({
              t: 'shot',
              m: u,
              at: from,
              to: spotOf(d),
              trace: chance(3000),
              mg: u.kind === 'gunner',
            });
          }
          if (chance(u.kind === 'gunner' ? 320 : 170)) drop(d);
        });
      }
    }
    for (let i = darts.length - 1; i >= 0; i--) if (darts[i].done) darts.splice(i, 1);
  };
  /** Which drone each gun that can reach so high goes for: first those that strike, and an anti-air
   * gun those that only look as well. */
  const skyward = () => {
    for (const c of live) {
      if ((c.kind !== 'ifv' && c.kind !== 'flak') || c.dead) continue;
      const was = c.sky;
      c.sky = null;
      let bd = c.kind === 'flak' ? DART.guns : DART.flak;
      const ask = (d: Dart | Drone) => {
        if (d.side === c.side || d.done) return;
        const e = dist(d.x - c.x, d.z - c.z);
        if (e < bd) [c.sky, bd] = [d, e];
      };
      for (const d of darts) ask(d);
      if (!c.sky && c.kind === 'flak') for (const d of eyes) ask(d);
      // A burst at one drone is not finished on another, or on somebody below.
      if (c.sky === was) continue;
      c.shots = 0;
      if (c.sky && c.kind === 'flak') c.wait = Math.min(c.wait, tick + 8);
    }
  };
  /** A pilot: kneels, sends one off, and makes the next ready. */
  const pilot = (u: Unit) => {
    if (tick < u.scan) return;
    u.scan = tick + span(12, 26);
    const { reach } = specOf(u);
    let t: Target | null = null;
    if (u.fix) {
      if (!alive(u.fix)) rest(u);
      else if (outdoors(u.fix) && dist(u.fix.x - u.x, u.fix.z - u.z) < reach) t = u.fix;
    }
    if (tick > u.wait && u.fear < 650 && u.house < 0) t ??= prey(u.side, u.x, u.z, reach);
    u.target = t;
    if (!t || u.speed > 500 || tick <= u.wait || u.fear >= 650 || u.house >= 0) return;
    u.yaw = angle(t.x - u.x, t.z - u.z);
    u.tube = s(1.8);
    u.wait = tick + span(s(32), s(42));
  };

  const land = (l: Later) => {
    if (l.k === 'shell') {
      events.push({ t: 'shell', x: l.x, z: l.z, ticks: l.ticks });
      return;
    }
    if (l.k === 'grenade') {
      const { x, z, m, t } = l;
      if (t.house >= 0 && !t.dead) {
        eye(t, m.x, m.z);
        breach(t.house, [E[0], E[1], E[2]], [E[3], E[4]], 500, 250, 1500, 420, m.x, m.z);
        wear(t.house, 12);
        return;
      }
      events.push({ t: 'blast', at: [x, up(x, z), z], r: 420 });
      burst(x, z, 4200, 4200, m.x, m.z);
      return;
    }
    if (l.k === 'bottle') {
      const { x, z, m, t } = l;
      events.push({ t: 'blaze', x, z, ticks: BOTTLE.burns });
      burst(x, z, 2600, 1600, m.x, m.z);
      if (t.dead || dist(t.x - x, t.z - z) > 4800) return;
      smash(t, t.kind === 'tank' ? span(...BOTTLE.tank) : span(...BOTTLE.light));
      return;
    }
    if (l.k === 'rocket') {
      const { x, y, z, m, t } = l;
      if (l.hit && t.house >= 0) {
        eye(t, m.x, m.z);
        breach(t.house, [x, y, z], [E[3], E[4]], span(700, 1200), 700, 2600, 500, m.x, m.z);
        wear(t.house, 70);
        return;
      }
      events.push({ t: 'blast', at: [x, l.hit ? y - 400 : up(x, z), z], r: 550 });
      burst(x, z, 3000, 4000, m.x, m.z);
      if (!l.hit) return;
      if (isBuilding(t)) batter(t, 70);
      else {
        const k = t.kind === 'tank' ? idiv(span(60, 140) * plate(t, m.x, m.z), 100) : span(70, 160);
        smash(t, idiv(k * (specOf(m).bite ?? 100), 100));
      }
      return;
    }
    if (l.k === 'fall') {
      const { x, z } = l;
      const heavy = l.what === 'heavy';
      if (l.what === 'smoke') {
        events.push({ t: 'smoke', x, z, ticks: s(34) });
        screen(x + 4000, z - 1000, s(3), s(40));
        return;
      }
      const h = g.house[cellOf(x, z)];
      if (h >= 0 && h < OWN) {
        const y = hw(h, H.base) + hw(h, H.h) + idiv(hw(h, H.roof) * 45, 100);
        const r = heavy ? span(1700, 2500) : span(1300, 1900);
        breach(h, [x, y, z], [0, 0], r, 800, heavy ? 2300 : 1500, 500, x, z + 20000);
        wear(h, 130);
      } else {
        events.push({ t: 'blast', at: [x, Math.max(-800, up(x, z)), z], r: heavy ? 1700 : 1150 });
        burst(x, z, heavy ? 10500 : 7500, heavy ? 6000 : 4600, x, z + 1000);
        around(x, z, heavy ? 5500 : 4000, (u) => {
          if (!u.foot) smash(u, (u.kind === 'tank' ? 18 : 60) * (heavy ? 2 : 1));
        });
        shake(x, z, heavy ? 3500 : 2500, 75);
        if (heavy)
          carsBy(x, z, 45000, (u) => {
            if (u.kind === 'howitzer') say(u.side, 'howitzer:found', u.x, u.z, s(40));
          });
      }
      return;
    }
    const { from: c, t, x, y, z, big } = l;
    if (isBuilding(t) && t.house < 0) {
      events.push({ t: 'blast', at: [x, y - 300, z], r: big ? 800 : 280 });
      batter(t, big ? 85 : 9);
      return;
    }
    if (t.house >= 0) {
      const h = t.house;
      window_(h, t.id % 97, c.x, c.z);
      const n: [number, number] = [E[3], E[4]];
      if (big) {
        breach(h, [x, y, z], n, span(1250, 1900), 1000, 4200, 700, c.x, c.z);
        wear(h, 130);
      } else {
        events.push({ t: 'strike', at: [x, y, z], wall: true, big: 2200 });
        if (l.last) {
          breach(h, [x, y, z], n, span(450, 800), 400, 1500, 280, c.x, c.z);
          wear(h, 14);
        } else if (!isBuilding(t)) scare(t, 110);
      }
      return;
    }
    if (isBuilding(t)) return;
    if (!t.foot) {
      const d = dist(c.x - x, c.z - z);
      let p = big ? Math.max(3000, 8000 - idiv(d, 90)) : Math.max(2400, 6800 - idiv(d, 80));
      if (Math.abs(t.speed) > 1500) p = idiv(p * 75, 100);
      if (chance(p)) {
        events.push({ t: 'strike', at: [x, y, z], wall: false, big: big ? 5000 : 2000 });
        const light = isBuilding(c) || c.kind !== 'flak';
        let k = big ? span(75, 150) : t.kind === 'tank' ? (light ? 2 : 1) : light ? 15 : 6;
        if (!isBuilding(c)) k = Math.max(1, idiv(k * (specOf(c).bite ?? 100), 100));
        smash(t, big ? idiv(k * plate(t, c.x, c.z), 100) : k);
        if (t.dead && t.kind === 'tank')
          say(c.side, isBuilding(c) ? 'kill:tank' : `kill:${c.kind}`, t.x, t.z, s(45));
      } else events.push({ t: 'blast', at: [x, up(x, z), z], r: big ? 800 : 300 });
      return;
    }
    const gy = up(x, z);
    if (big) events.push({ t: 'blast', at: [x, gy, z], r: 1000 });
    else events.push({ t: 'strike', at: [x, gy + 100, z], wall: false, big: 2400 });
    burst(x, z, big ? 6000 : 2400, big ? 3800 : 1700, c.x, c.z);
  };

  // ---------------------------------------------------------------- people on foot
  const coverAt = (x: number, z: number): number => {
    const c = g.cover[cellOf(x, z)];
    if (c > 69) return c;
    let best = c;
    carsBy(x, z, 4600, () => (best = 70));
    return best;
  };
  const shelter = (u: Unit, r: number) => {
    let best = coverAt(u.x, u.z) - 5;
    for (let i = 0; i < 10; i++) {
      const a = roll(65536);
      const d = 1000 + roll(r);
      const x = u.x + idiv(isin(a) * d, TRIG_ONE);
      const z = u.z + idiv(icos(a) * d, TRIG_ONE);
      if (!g.clearLine(u.x, u.z, x, z, g.foot)) continue;
      const v = coverAt(x, z) - idiv(d * 3, 1000);
      if (v <= best) continue;
      let taken = false;
      menBy(x, z, 1500, (o) => {
        if (o !== u && o.house < 0) taken = true;
      });
      if (taken) continue;
      best = v;
      u.goX = x;
      u.goZ = z;
      u.going = true;
    }
  };
  /** Into the nearest house that has room and none of the other side in it; false if there is none. */
  const refuge = (u: Unit): boolean => {
    let best = -1;
    let bd = REFUGE;
    for (const h of g.housesBy(u.x, u.z, REFUGE + 14000)) {
      if (g.space(h) < 50 || inSide[h] === other(u.side) || inN[h] >= holdsMen(h)) continue;
      const d = dist(hw(h, H.x) - u.x, hw(h, H.z) - u.z) - hw(h, H.hw);
      if (d < bd) [best, bd] = [h, d];
    }
    if (best < 0) return false;
    goIn(u, best);
    if (g.clearLine(u.x, u.z, u.goX, u.goZ, g.foot)) return true;
    u.into = -1;
    u.going = false;
    return false;
  };
  /** A man who has had enough goes back some way, to cover if there is any, and stays there until he
   * has his breath again. Then he goes on with what he was told. Nobody runs who is told to press on,
   * and a fresh order holds everybody together for a while. */
  const waver = (u: Unit) => {
    if (u.task === 'rush' || u.fix || tick - u.told < s(7) || tick < u.shy + s(20)) return;
    let [x, z, n, of] = [0, 0, 0, 0];
    for (const e of inView[u.side]) {
      if (e.dead || Math.abs(e.x - u.x) > 110000 || Math.abs(e.z - u.z) > 110000) continue;
      if (e.foot ? e.kind === 'engineer' : e.kind === 'lorry') continue;
      n += e.foot ? 1 : 4;
      x += e.x - u.x;
      z += e.z - u.z;
      of++;
    }
    if (!of) return;
    let us = 0;
    around(u.x, u.z, 32000, (o) => {
      if (o.side === u.side && o.kind !== 'lorry' && o.kind !== 'engineer') us += o.foot ? 1 : 4;
    });
    if (u.hp >= 60 && n * 2 < us * 3) return;
    const a = angle(-x, -z);
    let best = -1;
    for (let i = 0; i < 7; i++) {
      const b = (a + roll(16384) - 8192) & 65535;
      const d = 14000 + roll(15000);
      const px = u.x + idiv(isin(b) * d, TRIG_ONE);
      const pz = u.z + idiv(icos(b) * d, TRIG_ONE);
      if (!g.clearLine(u.x, u.z, px, pz, g.foot)) continue;
      const v = coverAt(px, pz) + idiv(d, 1000);
      if (v <= best) continue;
      best = v;
      [u.goX, u.goZ] = [px, pz];
    }
    if (best < 0) return;
    u.going = true;
    u.into = -1;
    u.shy = tick + span(s(9), s(14));
    u.fear = 640;
    say(u.side, 'fallback', u.x, u.z, s(45));
  };
  /** Riflemen up close: a grenade over the wall or in at the window. */
  const throws = (u: Unit, e: Unit) => {
    if (tick - u.threw < GRENADE.wait[0] || u.fear > 600) return;
    const d = dist(e.x - u.x, e.z - u.z);
    if (d > GRENADE.reach || d < 8000 || (e.house < 0 && e.speed > 1500)) return;
    let ours = false;
    menBy(e.x, e.z, GRENADE.near, (o) => {
      if (o.side === u.side) ours = true;
    });
    if (ours) return;
    u.threw = tick + roll(GRENADE.wait[1] - GRENADE.wait[0]);
    const x = e.x + span(-2600, 2600);
    const z = e.z + span(-2600, 2600);
    const ticks = 12 + idiv(d, GRENADE.pace);
    u.seen = u.fired = tick;
    events.push({
      t: 'grenade',
      m: u,
      at: [u.x, up(u.x, u.z) + 1700, u.z],
      to: [x, up(x, z) + (e.house >= 0 ? 1500 : 0), z],
      ticks,
      fire: false,
    });
    later.push({ at: tick + ticks, k: 'grenade', m: u, t: e, x, z });
    say(u.side, 'grenade', u.x, u.z, s(35));
  };
  /** A petrol bomb at the nearest vehicle, if one is close enough. */
  const toss = (u: Unit) => {
    if (tick - u.threw < GRENADE.wait[0] || u.fear > 700) return;
    let e: Unit | null = null;
    let r: number = BOTTLE.reach;
    carsBy(u.x, u.z, r, (o) => {
      const d = dist(o.x - u.x, o.z - u.z);
      if (o.side !== u.side && o.kind !== 'crawler' && d < r) [e, r] = [o, d];
    });
    const t = e as Unit | null;
    if (!t) return;
    u.threw = tick + roll(GRENADE.wait[1] - GRENADE.wait[0]);
    const ticks = 12 + idiv(r, GRENADE.pace);
    // To where it will be by then.
    const on = idiv(t.speed * ticks, TPS);
    const x = t.x + idiv(isin(t.yaw) * on, TRIG_ONE) + span(-2600, 2600);
    const z = t.z + idiv(icos(t.yaw) * on, TRIG_ONE) + span(-2600, 2600);
    eye(u, t.x, t.z);
    u.seen = u.fired = tick;
    events.push({
      t: 'grenade',
      m: u,
      at: [E[0], E[1] + 500, E[2]],
      to: [x, up(x, z) + 900, z],
      ticks,
      fire: true,
    });
    later.push({ at: tick + ticks, k: 'bottle', m: u, t, x, z });
    say(u.side, 'bottle', u.x, u.z, s(35));
  };
  let ax = 0;
  let az = 0;
  const step = (u: Unit, dx: number, dz: number, v: number) => {
    // Keep off each other and out of the way of vehicles. Speeds are mm a second.
    ax = idiv(dx * v, 1024);
    az = idiv(dz * v, 1024);
    menBy(u.x, u.z, 1499, (o) => {
      if (o === u || o.house >= 0) return;
      const ex = u.x - o.x;
      const ez = u.z - o.z;
      const d = dist(ex, ez);
      if (d >= 1500) return;
      if (!d) {
        ax += (u.id & 1 ? 1 : -1) * 900;
        return;
      }
      ax += idiv(ex * (1500 - d) * 3, 2 * d);
      az += idiv(ez * (1500 - d) * 3, 2 * d);
    });
    carsBy(u.x, u.z, 5000, (o) => {
      const ex = u.x - o.x;
      const ez = u.z - o.z;
      const [sn, cs] = [isin(o.yaw), icos(o.yaw)];
      const along = idiv(ex * sn + ez * cs, TRIG_ONE);
      const off = idiv(ex * cs - ez * sn, TRIG_ONE);
      if (Math.abs(along) > 4400 || Math.abs(off) > 2400) return;
      const k = off < 0 ? -1 : 1;
      ax += idiv(cs * k * 2600, TRIG_ONE);
      az -= idiv(sn * k * 2600, TRIG_ONE);
    });
    if (g.foot[cellOf(u.x, u.z)] > 60) {
      // Caught in wire.
      ax = idiv(ax, 5);
      az = idiv(az, 5);
    }
    const nx = u.x + idiv(ax, TPS);
    const nz = u.z + idiv(az, TPS);
    const [ox, oz] = [u.x, u.z];
    if (g.free(nx, nz, g.foot)) {
      u.x = nx;
      u.z = nz;
    } else if (g.free(nx, u.z, g.foot)) u.x = nx;
    else if (g.free(u.x, nz, g.foot)) u.z = nz;
    else if (!g.free(u.x, u.z, g.foot)) {
      place(u.x, u.z, g.foot);
      u.x = at.x;
      u.z = at.z;
    }
    const l = dist(ax, az);
    u.speed = Math.min(l, v + 300, dist(u.x - ox, u.z - oz) * TPS);
    if (l > 300) u.yaw = turnTo(u.yaw, angle(ax, az), 20 * DEG);
  };
  /** Sets `dir` along the way to where a unit is bound; false if it is there or stuck. */
  const wayTo = (r: Road | null, u: Unit, tx: number, tz: number, close: number): boolean => {
    const dx = tx - u.x;
    const dz = tz - u.z;
    const d = dist(dx, dz);
    const cost = u.foot ? g.foot : g.tracks;
    if (r && (d > close || !g.clearLine(u.x, u.z, tx, tz, cost))) {
      const w = g.known(r);
      if (w) {
        if (downhill(w, u.x, u.z)) return true;
        g.more(r, u.x, u.z);
      }
    }
    dir.x = idiv(dx * 1024, d || 1);
    dir.z = idiv(dz * 1024, d || 1);
    return d > 0;
  };
  /** Of those in one order, how far each has still to go: worked out once a second. */
  const left: number[] = [];
  const muster = () => {
    const by = new Map<Group, Unit[]>();
    for (const u of live) {
      if (!u.group || u.there || !u.group.pace) continue;
      if (u.way || u.under) {
        paceOf[u.id] = 1 << 20;
        continue;
      }
      const l = by.get(u.group);
      if (l) l.push(u);
      else by.set(u.group, [u]);
    }
    for (const [q, l] of by) {
      // Most are there: the rest come as fast as they can.
      if (l.length * 2 < q.all) {
        for (const u of l) paceOf[u.id] = 1 << 20;
        continue;
      }
      const r = q.foot ?? q.tracks!;
      for (const u of l) {
        left[u.id] = g.along(r, u.x, u.z);
        if (left[u.id] < 0) paceOf[u.id] = q.pace;
      }
      // The nearest to the end first, so that thousands can be gone through once.
      const way = l
        .filter((u) => left[u.id] >= 0)
        .sort((a, b) => left[a.id] - left[b.id] || a.id - b.id);
      let [sum, first, next] = [0, 0, 0];
      for (const u of way) {
        const mine = left[u.id];
        // Those who are far behind or ahead are on a march of their own.
        while (next < way.length && left[way[next].id] - mine < 90000) sum += left[way[next++].id];
        while (mine - left[way[first].id] >= 90000) sum -= left[way[first++].id];
        const n = next - first;
        // Vehicles go a little ahead.
        const off = mine - idiv(sum, n) + (u.foot ? 0 : 8000);
        const k = Math.max(550, Math.min(1700, 1000 + idiv(off, 22)));
        paceOf[u.id] = idiv(q.pace * k, 1000);
      }
    }
  };
  const paceOf: number[] = [];

  const FOOT_LIKE = {
    rifle: { foot: 100, cars: 0, built: 100 },
    gunner: { foot: 100, cars: 0, built: 160 },
    engineer: { foot: 100, cars: 0, built: 0 },
    rocket: { foot: 0, cars: 100, built: 130 },
    pilot: { foot: 0, cars: 100, built: 180 },
    sniper: { foot: 100, cars: 0, built: 0 },
  };
  const LORRIES = { foot: 0, cars: 100, built: 0 };

  const manStep = (u: Unit) => {
    const spec = specOf(u);
    u.fear = Math.max(0, u.fear - 6);
    if (u.reload > 0) u.reload--;
    if (u.tube > 0) {
      u.tube--;
      u.speed = 0;
      if (u.tube === 18 && alive(u.target)) {
        if (u.kind === 'pilot') launch(u, u.target);
        else rocket(u, u.target);
      }
      return;
    }
    const contact = tick - u.contact < s(6);
    const rush = u.task === 'rush';
    const t = u.target;
    const busy = alive(t);
    if (u.house < 0) {
      let v = 0;
      dir.x = dir.z = 0;
      const pinned = u.fear > 720;
      if (pinned) {
        say(u.side, 'pinned', u.x, u.z, s(60));
        if ((tick + u.id) % 10 === 0 && !u.going) waver(u);
      }
      const wounded = u.hp < 50;
      const fast = wounded ? idiv(spec.run * 7, 10) : spec.run;
      if (u.going) {
        const dx = u.goX - u.x;
        const dz = u.goZ - u.z;
        const d = dist(dx, dz);
        if (d < (u.into >= 0 ? 900 : 600)) {
          u.going = false;
          if (u.into >= 0) arrive(u);
          if (u.house >= 0) return;
        } else {
          dir.x = idiv(dx * 1024, d);
          dir.z = idiv(dz * 1024, d);
          v = tick < u.shy ? fast : pinned ? 500 : contact || u.into >= 0 ? fast : 2000;
        }
      } else if (u.into >= 0) storm(u);
      else if (!u.there && tick > u.delay) {
        if (u.way && !(isMouth(buildings[u.way.from]) && isMouth(buildings[u.way.to]))) above(u);
        const { way } = u;
        const [tx, tz] = way ? [way.road.x, way.road.z] : [u.slotX, u.slotZ];
        const d = dist(tx - u.x, tz - u.z);
        // Meets somebody: fires, and goes on by bounds while others fire. Up close he stays.
        let on = !pinned && tick > u.shy;
        if (on && !rush && busy && u.task !== 'work') {
          const e = dist(t.x - u.x, t.z - u.z);
          const forced = u.fix && u.fix === t;
          if (forced || isBuilding(t) || e < (t.house < 0 ? 60000 : 32000)) on = false;
          else on = (idiv(tick, 80) + u.id) % 2 === 0;
          if (isBuilding(t) && e > 70000) on = true;
        }
        if (way && d < 2600) return descend(u, way);
        if (!way && (d < 1300 || enough(u))) {
          u.there = true;
          if (u.task === 'go' || u.task === 'rush') rest(u);
        } else if (on && wayTo(way ? way.road : (u.group?.foot ?? null), u, tx, tz, 24000)) {
          const quick = rush || contact || tick - u.told < s(4);
          v = u.group?.pace && !rush ? Math.min(paceOf[u.id] ?? u.group.pace, spec.run) : 0;
          if (!v) v = quick ? spec.run : spec.walk;
          v = Math.min(idiv(v * (950 + idiv(u.luck, 10)), 1000), fast);
        }
      } else if (u.there && !u.going) {
        if (contact && u.cover < 50 && roll(40) === 0 && !(u.cover < 40 && refuge(u)))
          shelter(u, 7000);
        // Armour close by, and nothing to be done about it: out of its sight.
        else if (u.kind !== 'rocket' && (tick + u.id) % 40 === 20 && hunted(u)) refuge(u);
        // Somebody is close by and he can not get a shot: a few steps to where he can.
        else if (u.kind === 'pilot') {
          if ((tick + u.id) % 40 === 0) backOff(u);
        } else if (!busy && u.task === 'idle' && !pinned && (tick + u.id) % 40 === 0) seek(u);
      }
      u.low = u.fear > 480 || (v === 0 && contact && u.cover < 50 && u.luck > 550);
      if (v > 0) {
        if (u.low && !pinned) u.low = false;
        step(u, dir.x, dir.z, v);
        // Against a wall for some seconds: whatever he was after, he makes do with less.
        if (u.speed > 400) u.held = Math.max(0, u.held - 2);
        else if (++u.held > s(4)) {
          u.held = 0;
          if (u.going) {
            u.going = false;
            if (u.into >= 0) {
              u.into = -1;
              rest(u);
            }
          } else if (u.way) above(u);
          else if (dist(u.slotX - u.x, u.slotZ - u.z) < 20000) {
            u.there = true;
            if (u.task !== 'work') rest(u);
          }
        }
      } else {
        if (!((tick + u.id) & 3)) step(u, 0, 0, 0);
        u.speed = 0;
      }
      if (!((tick + u.id) & 3)) u.cover = coverAt(u.x, u.z);
    }
    if (u.task === 'work' && u.there) return labour(u);
    if (u.kind === 'pilot') return pilot(u);
    if (u.kind === 'rifle' && kit[u.side].bottles && (tick + u.id) % 10 === 3) toss(u);

    // Shooting.
    if (tick >= u.scan) {
      u.scan = tick + span(12, 26);
      let like = FOOT_LIKE[u.kind as 'rifle'];
      let to: Target | null = null;
      if (u.fix) {
        if (!alive(u.fix)) rest(u);
        else to = inReach(u, u.fix, spec.reach) ? u.fix : null;
      }
      if (!to && !(rush && u.speed > 1000)) {
        // Rifles do nothing to armour, but they stop a lorry.
        to = pick(u, spec.reach, like);
        if (!to && u.kind !== 'rocket') {
          like = LORRIES;
          to = pick(u, 150000, like, rebels ? soft : undefined);
          if (to && !soft(to)) to = null;
        }
      }
      u.target = to;
      if (to && !isBuilding(to)) {
        if (u.foot && tick - u.contact > s(20)) say(u.side, 'contact', u.x, u.z, s(75));
        if (!(u.kind === 'rocket' && !to.foot && lying(u, to)) && !waits(u, to))
          u.contact = Math.max(u.contact, tick - s(2));
      }
    }
    if (u.speed > 500 || u.reload > 0) return;
    if (!alive(u.target)) return;
    const e = u.target;
    u.yaw = turnTo(u.yaw, angle(e.x - u.x, e.z - u.z), 14 * DEG);
    if (waits(u, e)) return;
    if (u.kind === 'sniper') {
      if (tick <= u.wait || !chance(10000 - idiv(u.fear * 90, 10))) return;
      snipe(u, e);
      u.wait = tick + idiv(span(s(5), s(8)) * (1000 + u.fear), 1000);
      return;
    }
    if (u.kind === 'rocket') {
      if (tick > u.wait && u.fear < 650 && !(!isBuilding(e) && u.fix !== e && lying(u, e))) {
        u.tube = s(2.2);
        u.wait = tick + span(s(11), s(16));
      }
      return;
    }
    if (u.kind === 'rifle' && (tick + u.id) % 20 === 0 && !isBuilding(e) && e.foot) throws(u, e);
    const mg = u.kind === 'gunner';
    if (u.shots > 0) {
      if (--u.gap <= 0) {
        u.shots--;
        u.rounds--;
        u.gap = mg ? 2 : 3;
        bullet(u, e, mg, u.shots === 0, u.fear, u.rounds % (mg ? 3 : 4) === 0);
        if (u.rounds <= 0) {
          u.reload = s(2.7);
          u.rounds = mg ? 90 : 28;
          u.shots = 0;
        }
      }
    } else if (tick > u.wait) {
      // A frightened man fires less, and less well.
      if (chance(10000 - idiv(u.fear * 95, 10))) u.shots = mg ? 5 + roll(6) : 1 + roll(3);
      if (u.shots && kit[u.side].hides && tick - u.seen > s(8)) u.sly = tick + s(3);
      u.wait = tick + idiv(span(28, 70) * (mg ? 75 : 100) * (1000 + u.fear), 100000);
    }
  };
  const inReach = (u: Target, t: Target, reach: number): boolean => {
    const out = isBuilding(t) ? planOf(t).hl : 0;
    if (dist(t.x - u.x, t.z - u.z) > reach + out) return false;
    const to = aim(t, u.x, u.z);
    eye(u, to[0], to[2]);
    return sight([E[0], E[1], E[2]], to, shell(u), shell(t)) > 20;
  };
  /** Whether a vehicle with a gun is close to a man who stands in the open. */
  const hunted = (u: Unit): boolean =>
    u.task === 'idle' &&
    u.cover < 60 &&
    inView[u.side].some(
      (e) =>
        !e.foot &&
        !e.dead &&
        (e.kind === 'tank' || e.kind === 'ifv') &&
        dist(e.x - u.x, e.z - u.z) < HUNTED,
    );
  /** Rocket teams nobody has seen let a vehicle that comes straight at them come nearer: up close
   * they rarely miss, and its side is thin. */
  const lying = (u: Unit, e: Unit): boolean =>
    u.task === 'idle' &&
    tick - u.contact > s(6) &&
    (u.house >= 0 || u.cover > 50) &&
    Math.abs(e.speed) > 300 &&
    dist(e.x - u.x, e.z - u.z) > 105000 &&
    Math.abs(swing(e.yaw, angle(u.x - e.x, u.z - e.z))) < 60 * DEG;

  /** People who fight from hiding let the others come close before they give themselves away, unless
   * those are shooting already. */
  const waits = (u: Unit, e: Target): boolean =>
    kit[u.side].hides &&
    u.kind !== 'sniper' &&
    u.task === 'idle' &&
    tick - u.contact > s(6) &&
    tick - u.seen > s(5) &&
    (u.house >= 0 || u.cover > 50) &&
    !isBuilding(e) &&
    e.foot &&
    tick - e.fired > s(3) &&
    dist(e.x - u.x, e.z - u.z) > 95000;

  /** An idle man with an enemy near whom he can not see goes a little way toward him. */
  const seek = (u: Unit) => {
    if (u.kind === 'engineer' || u.kind === 'pilot' || u.kind === 'sniper') return;
    let best: Unit | null = null;
    let bd = 75000;
    for (const e of inView[u.side]) {
      if (e.dead || (u.kind === 'rocket') === e.foot) continue;
      const d = dist(e.x - u.x, e.z - u.z);
      if (d < bd) [best, bd] = [e, d];
    }
    const home = dist(u.x - u.slotX, u.z - u.slotZ);
    if (!best) {
      // Quiet again: back to where he was put.
      if (home > 9000 && tick - u.contact > s(12)) {
        u.goX = u.slotX;
        u.goZ = u.slotZ;
        u.going = true;
      }
      return;
    }
    if (bd < 12000) return;
    const k = Math.min(9000, bd - 10000);
    const x = u.x + idiv((best.x - u.x) * k, bd);
    const z = u.z + idiv((best.z - u.z) * k, bd);
    if (dist(x - u.slotX, z - u.slotZ) > 34000 || !g.clearLine(u.x, u.z, x, z, g.foot)) return;
    u.goX = x;
    u.goZ = z;
    u.going = true;
  };

  // ---------------------------------------------------------------- into houses
  /** He is at the wall of the house he was sent to. */
  const arrive = (u: Unit) => {
    const h = u.into;
    if (g.fallen[h]) {
      u.into = -1;
      rest(u);
      return;
    }
    if (inSide[h] === other(u.side)) return;
    if (inN[h] >= holdsMen(h)) {
      u.into = -1;
      rest(u);
      shelter(u, 9000);
      return;
    }
    rest(u);
    enter(u, h);
  };
  /** Against the wall of a house with enemies in it: a grenade now and then, until it is empty. */
  const storm = (u: Unit) => {
    const h = u.into;
    if (g.fallen[h] || inSide[h] !== other(u.side)) return arrive(u);
    if (u.fear > 850) {
      u.into = -1;
      rest(u);
      return;
    }
    u.contact = tick;
    if ((tick + u.id * 7) % s(3)) return;
    const inside = live.filter((e) => e.house === h && !e.dead);
    if (!inside.length) return;
    const e = inside[roll(inside.length)];
    eye(e, u.x, u.z);
    breach(h, [E[0], E[1], E[2]], [E[3], E[4]], 450, 200, 1700, 260, u.x, u.z);
    if (chance(Math.min(2600, 420 * inside.length))) hurt(u, hw(h, H.x), hw(h, H.z));
  };
  /** Once a second: people who fight their way forward clear the houses that shoot at them. */
  const clearing = () => {
    const seenIn = new Set<number>();
    for (const side of [0, 1] as Side[])
      for (const e of inView[side]) if (e.house >= 0 && !e.dead) seenIn.add(e.house);
    for (const h of seenIn) {
      const foe = inSide[h];
      if (foe < 0) continue;
      const side = other(foe as Side);
      const l: Unit[] = [];
      let on = 0;
      around(hw(h, H.x), hw(h, H.z), 42000, (u) => {
        if (u.side !== side || !u.foot || u.kind === 'engineer' || u.house >= 0) return;
        if (u.into === h) on++;
        else if (u.task === 'go' && !u.going && u.fear < 520) l.push(u);
      });
      if (on || l.length < 4 || l.length < idiv(inN[h] * 3, 4)) continue;
      for (const u of l.slice(0, 8)) {
        u.task = 'house';
        goIn(u, h);
      }
    }
  };

  // ---------------------------------------------------------------- mines
  /** One goes off under a vehicle: it stops, and backs out unless it was told to run for it. */
  const tread = (c: Unit) => {
    if (tick - c.mine < s(1.5)) return;
    for (const b of sown[c.side]) {
      if (b.dead || Math.abs(b.x - c.x) > 9000 || Math.abs(b.z - c.z) > 9000) continue;
      if (!near(b, c.x, c.z, 1500)) continue;
      c.mine = tick;
      events.push({ t: 'blast', at: [c.x, up(c.x, c.z), c.z], r: 1250 });
      burst(c.x, c.z, 4500, 3600, c.x, c.z + 1000);
      batter(b, MINES.charge);
      c.speed = idiv(c.speed, 4);
      say(c.side, 'mines', c.x, c.z, s(25));
      smash(c, span(110, 170));
      if (c.dead || c.task === 'rush' || c.kind === 'lorry') return;
      rest(c);
      c.back = Math.max(c.back, tick + s(3));
      return;
    }
  };
  /** Whether known mines lie at a point. */
  const mined = (side: Side, x: number, z: number, r: number): Building | null => {
    for (const b of sown[side])
      if (
        b.known &&
        !b.dead &&
        Math.abs(b.x - x) < 9000 &&
        Math.abs(b.z - z) < 9000 &&
        near(b, x, z, r)
      )
        return b;
    return null;
  };
  /** The nearest mines of the other side's that a side knows of. */
  const nextMines = (side: Side, x: number, z: number, r: number): Building | null => {
    let best: Building | null = null;
    for (const b of sown[side]) {
      if (b.dead || !b.known) continue;
      const d = dist(b.x - x, b.z - z);
      if (d < r) [best, r] = [b, d];
    }
    return best;
  };
  /** A field has been taken up. */
  const lift = (b: Building, side: Side) => {
    if (b.dead) return;
    lose(b);
    if (!nextMines(side, b.x, b.z, 30000)) say(side, 'plough:clear', b.x, b.z, s(12));
  };
  /** Sends whoever can to clear some mines; the others only as far as they can go. */
  const toClear = (l: Unit[], b: Building) => {
    toWork(l, b);
    const p = l.filter((u) => u.kind === 'plough');
    send(p, b.x, b.z, 'hit', false);
    for (const u of p) u.fix = b;
  };
  /** Whether somebody is about who is clearing the way, or can. */
  const helped = (c: Unit): boolean => {
    let yes = false;
    around(c.x, c.z, 90000, (u) => {
      if (u.side !== c.side) return;
      if (u.kind === 'plough') yes = true;
      else if (u.kind === 'engineer' && u.work >= 0 && buildings[u.work].side !== u.side)
        yes = true;
    });
    return yes;
  };
  /** Once a second: mines come to light, and mine-clearing tanks with nothing to do see to them. */
  const sweep = () => {
    for (const side of [0, 1] as Side[])
      for (const b of sown[side]) {
        if (b.known || b.dead) continue;
        around(b.x, b.z, MINES.plough, (u) => {
          if (u.side !== side || b.known) return;
          const r = u.kind === 'plough' ? MINES.plough : u.kind === 'engineer' ? MINES.engineer : 0;
          if (dist(u.x - b.x, u.z - b.z) < r) b.known = true;
        });
        if (b.known) say(side, 'mines', b.x, b.z, s(25));
      }
    for (const u of live) {
      if (u.dead || u.kind !== 'plough' || u.task !== 'idle' || tick - u.told < s(4)) continue;
      const b = nextMines(u.side, u.x, u.z, MINES.idle);
      if (b) toClear([u], b);
    }
  };

  // ---------------------------------------------------------------- engineers
  /** Where an engineer stands to work on a building. */
  const bench = (u: Unit, b: Building) => {
    if (b.house >= 0) {
      const [hx, hz] = [hw(b.house, H.x), hw(b.house, H.z)];
      const [c, sn] = [hw(b.house, H.c), hw(b.house, H.s)];
      const v = idiv(-(u.x - hx) * sn + (u.z - hz) * c, TRIG_ONE) < 0 ? -1 : 1;
      const l = idiv(hw(b.house, H.hl) * ((u.luck % 100) * 12 - 600), 1000);
      const w = v * (hw(b.house, H.hw) + 1800);
      place(hx + idiv(l * c - w * sn, TRIG_ONE), hz + idiv(l * sn + w * c, TRIG_ONE), g.foot);
      return;
    }
    if (b.kind === 'pontoon') {
      const [ex, ez] = nearEnd(b, u.x, u.z);
      place(ex + ((u.luck * 7) % 5000) - 2500, ez + ((u.luck * 13) % 5000) - 2500, g.foot);
      return;
    }
    const o = planOf(b);
    const a = (angle(u.x - b.x, u.z - b.z) + ((u.luck * 41) % 14000) - 7000) & 65535;
    const r = (a - b.yaw) & 65535;
    const [sn, cs] = [isin(r), icos(r)];
    // On the edge of the rectangle, a step outside it.
    const kx = Math.abs(sn) * (o.hl + 1700) > Math.abs(cs) * (o.hw + 1700);
    const across = kx
      ? (sn < 0 ? -1 : 1) * (o.hw + 1700)
      : idiv(sn * (o.hl + 1700), Math.abs(cs) || 1);
    const ahead = kx
      ? idiv(cs * (o.hw + 1700), Math.abs(sn) || 1)
      : (cs < 0 ? -1 : 1) * (o.hl + 1700);
    const [ys, yc] = [isin(b.yaw), icos(b.yaw)];
    place(
      b.x + idiv(ys * ahead + yc * across, TRIG_ONE),
      b.z + idiv(yc * ahead - ys * across, TRIG_ONE),
      g.foot,
    );
  };
  const nearEnd = (b: Building, x: number, z: number): [number, number] => {
    // From the bank it was begun on.
    const [sn, cs] = [isin(b.yaw), icos(b.yaw)];
    const l = idiv(dist(b.x1 - b.x, b.z1 - b.z), 2) + 1000;
    const p = [b.x - idiv(sn * l, TRIG_ONE), b.z - idiv(cs * l, TRIG_ONE)] as [number, number];
    const q = [b.x + idiv(sn * l, TRIG_ONE), b.z + idiv(cs * l, TRIG_ONE)] as [number, number];
    return b.done < b.need || dist(p[0] - x, p[1] - z) < dist(q[0] - x, q[1] - z) ? p : q;
  };
  const toWork = (list: Unit[], b: Building) => {
    const l = list.filter((u) => u.kind === 'engineer');
    if (!l.length) return;
    const [x, z] = b.kind === 'pontoon' ? nearEnd(b, l[0].x, l[0].z) : [b.x, b.z];
    // To the ground beside it, because nobody can stand where it will be.
    bench(l[0], b);
    const [gx, gz] = b.kind === 'pontoon' ? [x, z] : [at.x, at.z];
    send(l, gx, gz, 'work', false);
    for (const u of l) {
      bench(u, b);
      // On the side they come from, where the way leads.
      if (!g.clearLine(gx, gz, at.x, at.z, g.foot))
        place(gx + ((u.luck * 7) % 5000) - 2500, gz + ((u.luck * 13) % 5000) - 2500, g.foot);
      if (!g.clearLine(gx, gz, at.x, at.z, g.foot)) place(gx, gz, g.foot);
      u.slotX = at.x;
      u.slotZ = at.z;
      u.work = b.id;
    }
  };
  const labour = (u: Unit) => {
    if (u.wreck >= 0) return tinker(u, units[u.wreck]);
    const b = buildings[u.work];
    u.yaw = turnTo(u.yaw, b ? angle(b.x - u.x, b.z - u.z) : u.yaw, 14 * DEG);
    if (b && !b.dead && b.side !== u.side) {
      // Mines of the other side's: taken up one by one.
      b.hp -= 2;
      if (b.hp <= 0) lift(b, u.side);
      return;
    }
    if (!b || b.dead || (b.done >= b.need && b.hp >= b.full)) {
      u.work = -1;
      rest(u);
      return;
    }
    if (b.done < b.need) {
      b.done++;
      b.hp = Math.min(b.full, b.hp + Math.max(1, idiv(b.full, b.need)));
      if (b.done < b.need) return;
      b.done = b.need;
      events.push({ t: 'built', b });
      tally[b.side].built++;
      if (b.kind === 'pontoon')
        g.lay(b.id, b.x, b.z, b.yaw, idiv(dist(b.x1 - b.x, b.z1 - b.z), 2) + 1000);
      else if (!laid(b.kind)) say(b.side, `built:${b.kind}`, b.x, b.z, 0, b.by);
    } else if (tick % 2 === 0) b.hp = Math.min(b.full, b.hp + 2);
  };
  /** Engineers with nothing to do look for something: a site, then what is damaged. */
  const handy = () => {
    for (const u of live) {
      if (u.kind !== 'engineer' || u.task !== 'idle' || tick - u.told < s(3)) continue;
      // A site nobody is at is worth any walk.
      const manned = new Set<number>();
      for (const e of live) if (!e.dead && e.kind === 'engineer') manned.add(e.work);
      if ((idiv(tick, 20) + u.id) % 2 || tick - u.contact < s(8)) continue;
      let best: Building | null = null;
      let bd = 1 << 30;
      for (const b of buildings) {
        if (b.side !== u.side || b.by !== u.by || b.dead) continue;
        const site = b.done < b.need;
        if (!site && b.kind === 'mines') continue;
        if (!site && (b.hp * 100 > b.full * 92 || tick - b.hit < s(10))) continue;
        const d = dist(b.x - u.x, b.z - u.z) + (site ? 0 : 40000);
        if (d > 110000 && (!site || manned.has(b.id))) continue;
        if (d < bd) [best, bd] = [b, d];
      }
      if (best) toWork([u], best);
    }
  };

  // ---------------------------------------------------------------- what is left of vehicles
  /** An engineer at a wreck of the other side's: when he is done it drives again, for him. */
  const tinker = (u: Unit, e: Unit) => {
    u.yaw = turnTo(u.yaw, angle(e.x - u.x, e.z - u.z), 14 * DEG);
    if (e.gone || dist(e.x - u.x, e.z - u.z) > 9000) return rest(u);
    if (++e.fixed < SALVAGE.time) return;
    e.gone = true;
    const c = raise(u.side, e.kind, e.x, e.z, e.yaw, 0, e.army, u.by);
    c.make = e.side;
    c.hp = idiv(specOf(c).hp * SALVAGE.hp, 100);
    c.turret = e.turret;
    events.push({ t: 'raised', u: c, from: null });
    say(u.side, `taken:${c.kind}`, c.x, c.z, 0);
    rest(u);
  };
  /** Can be got going again: armour, and only once. */
  const mends = (e: Unit) => !e.gone && e.make < 0 && !soft(e) && e.kind !== 'crawler';
  /** Once a second, for those who live off what others leave behind. */
  const scavenge = (side: Side) => {
    if (!kit[side].salvage) return;
    const calm = (u: Unit) => u.task === 'idle' && u.house < 0 && tick - u.contact > s(8);
    for (const e of wrecks) {
      if (e.gone || e.bare) continue;
      let by = false;
      let next: Unit | null = null;
      let r: number = SALVAGE.far;
      menBy(e.x, e.z, SALVAGE.far, (u) => {
        if (u.side !== side || u.house >= 0) return;
        const d = dist(u.x - e.x, u.z - e.z);
        if (d < SALVAGE.near && tick - u.contact > s(4)) by = true;
        if (u.kind === 'rifle' && calm(u) && !u.going && d < r) [next, r] = [u, d];
      });
      if (!by) {
        // Somebody with nothing to do goes over to it.
        const u = next as Unit | null;
        if (!u || inView[side].some((o) => !o.dead && dist(o.x - e.x, o.z - e.z) < 90000)) continue;
        const k = Math.max(0, r - 5000);
        const [x, z] = [u.x + idiv((e.x - u.x) * k, r), u.z + idiv((e.z - u.z) * k, r)];
        if (!g.clearLine(u.x, u.z, x, z, g.foot)) continue;
        [u.goX, u.goZ, u.going] = [x, z, true];
        continue;
      }
      e.bare = true;
      const o = specOf(e);
      const got =
        e.kind === 'lorry'
          ? { supplies: e.load + 20, fuel: e.fuel }
          : {
              supplies: idiv(o.supplies * SALVAGE.supplies, 100),
              fuel: idiv(o.fuel * SALVAGE.fuel, 100),
            };
      for (const st of purses(side)) {
        st.supplies += got.supplies;
        st.fuel += got.fuel;
      }
      events.push({ t: 'salvaged', u: e, side, ...got });
      say(side, 'salvage', e.x, e.z, s(60));
    }
    for (const u of live) {
      if (u.side !== side || u.kind !== 'engineer' || u.dead || !calm(u)) continue;
      if (tick - u.told < s(3)) continue;
      let best: Unit | null = null;
      let bd: number = SALVAGE.walk;
      for (const e of wrecks) {
        const d = dist(e.x - u.x, e.z - u.z);
        if (d < bd && mends(e)) [best, bd] = [e, d];
      }
      const e = best as Unit | null;
      if (!e || inView[side].some((o) => !o.dead && dist(o.x - e.x, o.z - e.z) < 70000)) continue;
      const a = (angle(u.x - e.x, u.z - e.z) + ((u.luck * 41) % 16000) - 8000) & 65535;
      place(e.x + idiv(isin(a) * 4200, TRIG_ONE), e.z + idiv(icos(a) * 4200, TRIG_ONE), g.foot);
      send([u], at.x, at.z, 'work', false);
      u.wreck = e.id;
    }
  };

  // ---------------------------------------------------------------- vehicles
  /** headings a driver tries, off the way he wants to go: straight on, then more and more */
  const TRY = [0, 14, -14, 28, -28, 45, -45, 65, -65, 90, -90].map((k) => k * DEG);
  const steered: [number, number] = [0, 0];
  /**
   * How far off his way a driver turns to get past what is in it, and how fast he can go. Behind
   * one that is moving his way he follows; round anything that stands he goes, on whichever side is
   * open. Held up for long he squeezes by, and in the end nothing holds him: no jam is for ever.
   */
  const steer = (c: Unit, a: number, road: Road | null): [number, number] => {
    steered[0] = 0;
    steered[1] = 1 << 20;
    // Keep to the right, so that two columns pass each other.
    const right = -7 * DEG;
    if (c.held > s(6)) return steered;
    // One who knows of mines goes round them where he can.
    const wary = c.kind !== 'plough' && c.task !== 'rush' && !!nextMines(c.side, c.x, c.z, 22000);
    const wide = c.held > s(3) ? 2700 : 3500;
    const by: Unit[] = [];
    // Whoever is further along the way goes first, so that in a crowd there is always one who can.
    const w = g.known(road);
    const mine = w ? w.d[cellOf(c.x, c.z)] : 0;
    carsBy(c.x, c.z, 15000, (e) => {
      if (e === c || (c.kind === 'crawler' && e === c.fix)) return;
      if (w && e.side === c.side && !e.there) {
        const his = w.d[cellOf(e.x, e.z)];
        if (his > mine || (his === mine && e.id > c.id)) return;
      }
      by.push(e);
    });
    for (const e of wrecks)
      if (!e.gone && Math.abs(e.x - c.x) < 15000 && Math.abs(e.z - c.z) < 15000) by.push(e);
    let best = 0;
    let bs = -(1 << 30);
    let follow = 1 << 20;
    for (const k of TRY) {
      const h = (a + right + k) & 65535;
      const [sn, cs] = [isin(h), icos(h)];
      let clear = 13000;
      for (let l = 2000; l <= 12000; l += 2000)
        if (
          !g.free(c.x + idiv(sn * l, TRIG_ONE), c.z + idiv(cs * l, TRIG_ONE), g.tracks) ||
          (wary && mined(c.side, c.x + idiv(sn * l, TRIG_ONE), c.z + idiv(cs * l, TRIG_ONE), 2200))
        ) {
          clear = l - 2000;
          break;
        }
      let slow = 1 << 20;
      for (const e of by) {
        const ex = e.x - c.x;
        const ez = e.z - c.z;
        const ahead = idiv(ex * sn + ez * cs, TRIG_ONE);
        const side = Math.abs(idiv(ex * cs - ez * sn, TRIG_ONE));
        if (ahead <= 0 || side > wide) continue;
        const gap = Math.max(0, ahead - 7500);
        const along = Math.abs(swing(h, e.yaw)) < 50 * DEG;
        if (along && e.speed > 1200) slow = Math.min(slow, e.speed + gap - 1500);
        else clear = Math.min(clear, gap);
      }
      const score = clear - idiv(Math.abs(k), DEG) * 70 - (slow < 2500 ? 1500 : 0);
      if (score > bs) {
        bs = score;
        best = k + right;
        follow = Math.min(slow, clear >= 12000 ? 1 << 20 : clear < 700 ? 0 : 900 + idiv(clear, 2));
      }
    }
    steered[0] = best;
    steered[1] = Math.max(0, follow);
    return steered;
  };
  const wrecks: Unit[] = [];
  /**
   * No hull stands in another. A hull is three rounds in a row; where one has got into somebody
   * else's, it is eased out the shortest way, at no more than a walk, as far as there is room.
   */
  const HULL = { round: 1650, apart: 2000, most: 110 } as const;
  const ROUNDS = [-HULL.apart, 0, HULL.apart];
  const apart = (c: Unit) => {
    if ((tick + c.id) & 1) return;
    const [sn, cs] = [isin(c.yaw), icos(c.yaw)];
    let px = 0;
    let pz = 0;
    carsBy(c.x, c.z, 7500, (e) => {
      if (e === c) return;
      const [se, ce] = [isin(e.yaw), icos(e.yaw)];
      let deep = 0;
      let bx = 0;
      let bz = 0;
      for (const i of ROUNDS)
        for (const j of ROUNDS) {
          const x = c.x - e.x + idiv(sn * i - se * j, TRIG_ONE);
          const z = c.z - e.z + idiv(cs * i - ce * j, TRIG_ONE);
          const d = dist(x, z);
          const k = 2 * HULL.round - d;
          if (k > deep) [deep, bx, bz] = [k, idiv(x * 1024, d || 1), idiv(z * 1024, d || 1)];
        }
      if (!deep) return;
      // Right on top of each other: each to its own side.
      if (!bx && !bz) bx = c.id > e.id ? 1024 : -1024;
      const by = Math.min(HULL.most, idiv(deep, 6) + 10);
      px += idiv(bx * by, 1024);
      pz += idiv(bz * by, 1024);
    });
    if (!px && !pz) return;
    if (g.free(c.x + px, c.z + pz, g.tracks)) {
      c.x += px;
      c.z += pz;
    } else if (g.free(c.x + px, c.z, g.tracks)) c.x += px;
    else if (g.free(c.x, c.z + pz, g.tracks)) c.z += pz;
  };
  /** Whether a vehicle has known mines right before it. */
  const before = (c: Unit, a: number): boolean => {
    const [sn, cs] = [isin(a), icos(a)];
    for (let l = 3000; l <= 9000; l += 2000)
      if (mined(c.side, c.x + idiv(sn * l, TRIG_ONE), c.z + idiv(cs * l, TRIG_ONE), 1800))
        return true;
    return false;
  };
  /** It stands before them while somebody clears the way; when nobody does, it stays there. */
  const waitFor = (c: Unit) => {
    if (++c.halt === 1) say(c.side, 'mines', c.x, c.z, s(25));
    if (c.kind === 'lorry' || c.halt % 40) return;
    if (c.halt >= s(60) || !helped(c)) rest(c);
  };
  /** The plough goes through whatever lies before it; now and then one goes off against it. */
  const clear = (c: Unit) => {
    if (c.fix && !alive(c.fix)) rest(c);
    if (c.speed < 200) return;
    const x = c.x + idiv(isin(c.yaw) * 4500, TRIG_ONE);
    const z = c.z + idiv(icos(c.yaw) * 4500, TRIG_ONE);
    const b = mined(c.side, x, z, 1200);
    if (!b) return;
    for (let i = 0; i < 2; i++)
      if (chance(4500))
        events.push({
          t: 'blast',
          at: [x + span(-1800, 1800), up(x, z), z + span(0, 900)],
          r: 650,
        });
    lift(b, c.side);
  };
  /** Stopped by a wreck, a driver leans on it until it is out of the way: no wreck closes a bridge. */
  const shove = (c: Unit): boolean => {
    const [sn, cs] = [isin(c.yaw), icos(c.yaw)];
    let any = false;
    for (const e of wrecks) {
      const ex = e.x - c.x;
      const ez = e.z - c.z;
      if (e.gone || ex > 9000 || ex < -9000 || ez > 9000 || ez < -9000) continue;
      const ahead = idiv(ex * sn + ez * cs, TRIG_ONE);
      const side = idiv(ex * cs - ez * sn, TRIG_ONE);
      if (ahead < 0 || Math.abs(side) > 3600) continue;
      any = true;
      // Aside if there is room on that side, else on the other, else along.
      const first = side < 0 ? -1 : 1;
      const tries = [
        [first * 110, 30],
        [-first * 110, 30],
        [0, 90],
      ];
      for (const [a, b] of tries) {
        const x = e.x + idiv(cs * a + sn * b, TRIG_ONE);
        const z = e.z + idiv(cs * b - sn * a, TRIG_ONE);
        if (!g.free(x, z, g.tracks)) continue;
        e.x = x;
        e.z = z;
        break;
      }
    }
    return any;
  };
  /** A vehicle that has stopped in the way of another of its side makes room: to the side if it can,
   * else further on. */
  const ASIDE = [
    [9000, 0],
    [-9000, 0],
    [12000, 8000],
    [-12000, 8000],
    [16000, 0],
    [-16000, 0],
    [0, 16000],
    [22000, 12000],
    [-22000, 12000],
    [0, 30000],
    [0, 46000],
  ];
  const makeWay = (c: Unit) => {
    const a = angle(dir.x, dir.z);
    const [sn, cs] = [isin(a), icos(a)];
    let e: Unit | null = null;
    let near_ = 13000;
    carsBy(c.x, c.z, 13000, (o) => {
      if (o === c || o.side !== c.side || !o.there || o.kind === 'lorry') return;
      const ahead = idiv((o.x - c.x) * sn + (o.z - c.z) * cs, TRIG_ONE);
      const side = Math.abs(idiv((o.x - c.x) * cs - (o.z - c.z) * sn, TRIG_ONE));
      if (ahead > 0 && ahead < near_ && side < 4200) [e, near_] = [o, ahead];
    });
    const o = e as Unit | null;
    if (!o || (alive(o.target) && tick - o.aimed < s(5))) return;
    const right = (o.x - c.x) * cs - (o.z - c.z) * sn >= 0 ? 1 : -1;
    for (const [across, on] of ASIDE) {
      const w = across * right;
      const x = o.x + idiv(cs * w + sn * on, TRIG_ONE);
      const z = o.z + idiv(cs * on - sn * w, TRIG_ONE);
      if (Math.abs(x) > HALF - 8000 || Math.abs(z) > HALF - 8000) continue;
      if (!g.clearLine(o.x, o.z, x, z, g.tracks)) continue;
      let taken = false;
      carsBy(x, z, 6500, (q) => {
        if (q !== o) taken = true;
      });
      if (taken) continue;
      quit(o);
      o.slotX = x;
      o.slotZ = z;
      o.there = false;
      o.delay = tick;
      o.held = o.close = 0;
      return;
    }
  };
  const CAR_LIKE = {
    tank: { foot: 120, cars: 45, built: 110 },
    ifv: { foot: 80, cars: 100, built: 160 },
    flak: { foot: 80, cars: 130, built: 190 },
    howitzer: { foot: 100, cars: 100, built: 100 },
    plough: { foot: 0, cars: 0, built: 0 },
    lorry: { foot: 0, cars: 0, built: 0 },
    crawler: { foot: 0, cars: 100, built: 100 },
  };

  /** On a bridge, or on the bank where it would be in the way of one. */
  const byWater = (x: number, z: number): boolean => {
    for (let i = 0; i < 8; i++) {
      const [dx, dz] = [isin(i * 8192) * 16, icos(i * 8192) * 16];
      if (g.water(cellOf(x + idiv(dx * 1000, TRIG_ONE), z + idiv(dz * 1000, TRIG_ONE))))
        return true;
    }
    return false;
  };
  /** What a howitzer shells: anything somebody of its side has seen that keeps still, with none of
   * its own side near. Guns that shoot back come first, then where the most stand together. A command post only
   * when told to: a match is not to end by itself. */
  const mark = (c: Unit): Target | null => {
    const { near: least } = specOf(c).salvo ?? HOWL;
    const { reach } = specOf(c);
    let best: Target | null = null;
    let bv = 1 << 30;
    const put = (t: Target, k: number) => {
      const d = dist(t.x - c.x, t.z - c.z);
      if (d < least || d > reach) return;
      const v = idiv(d, 10) + roll(30000) + k;
      if (v >= bv) return;
      let near_ = false;
      let n = 0;
      around(t.x, t.z, 40000, (o) => {
        if (o.side === c.side) near_ = true;
        else if (Math.abs(o.x - t.x) < 14000 && Math.abs(o.z - t.z) < 14000) n++;
      });
      if (!near_ && v - Math.min(10, n) * 5000 < bv) [best, bv] = [t, v - Math.min(10, n) * 5000];
    };
    for (const u of inView[c.side])
      if (!u.dead && Math.abs(u.speed) < 2000 && u.kind !== 'lorry')
        put(u, u.kind === 'howitzer' ? -60000 : u.house >= 0 ? 25000 : u.foot ? 0 : -15000);
    for (const b of found[c.side])
      if (!b.dead && !laid(b.kind) && b.kind !== 'command')
        put(b, b.kind === 'bunker' || b.kind === 'gunpit' ? -30000 : 20000);
    return best;
  };
  /** A howitzer's gun: a salvo at a spot out of sight, whose shells come down almost together. */
  const howl = (c: Unit) => {
    const o = specOf(c);
    const { near: least, wide: far, pace, rounds, gap, fall, wait, shown, what } = o.salvo ?? HOWL;
    if (tick >= c.scan && !c.shots) {
      c.scan = tick + span(16, 34);
      const f = c.fix;
      if (f) {
        const d = dist(f.x - c.x, f.z - c.z);
        const seen = isBuilding(f) || tick - f.seen < s(5);
        if (!alive(f)) rest(c);
        c.target = alive(f) && seen && d >= least && d <= o.reach ? f : null;
      } else if (tick > c.wait - s(3)) c.target = c.task === 'rush' ? null : mark(c);
    }
    const still = Math.abs(c.speed) < 200;
    if (c.shots && !still) c.shots = 0;
    const t = c.target;
    if (!c.shots && !alive(t)) {
      if (tick > c.fired + s(4)) c.turret = turnTo(c.turret, 0, 150);
      return;
    }
    const [x, z] = c.shots ? [c.goX, c.goZ] : [t!.x, t!.z];
    const a = (angle(x - c.x, z - c.z) - c.yaw) & 65535;
    c.turret = turnTo(c.turret, a, 260);
    if (!c.shots) {
      if (!still || tick <= c.wait || Math.abs(swing(c.turret, a)) > 200) return;
      c.shots = rounds;
      c.gap = 0;
      [c.goX, c.goZ] = [x, z];
      c.reload = tick + s(4) + idiv(dist(x - c.x, z - c.z), pace);
      c.wait = tick + span(wait[0], wait[1]);
      say(other(c.side), 'shelled', x, z, s(75));
    }
    if (--c.gap > 0) return;
    const b = roll(65536);
    const r = isqrt(roll(1000001)) * idiv(far, 1000);
    const px = x + idiv(isin(b) * r, TRIG_ONE);
    const pz = z + idiv(icos(b) * r, TRIG_ONE);
    const when = c.reload + (rounds - c.shots) * fall;
    c.shots--;
    c.gap = gap;
    c.fired = tick;
    // Their radar follows the shell back to the gun.
    c.seen = tick + shown;
    events.push({ t: 'howl', c });
    later.push({ at: when - 30, k: 'shell', x: px, z: pz, ticks: 30 });
    later.push({ at: when, k: 'fall', x: px, z: pz, what });
  };

  /** An unmanned charge: goes for what it was sent against, or for what comes near it, and goes up
   * beside it. */
  const charge = (c: Unit) => {
    const by = (t: Target) =>
      !isBuilding(t)
        ? dist(t.x - c.x, t.z - c.z) < CRAWLER.near
        : t.house < 0
          ? near(t, c.x, c.z, 4000)
          : dist(t.x - c.x, t.z - c.z) < hw(t.house, H.hl) + 5000;
    if (alive(c.fix) && by(c.fix)) return boom(c);
    if ((tick + c.id) % 10) return;
    if (c.fix && !alive(c.fix)) rest(c);
    let t = c.fix as Target | null;
    if (!t && c.task === 'idle') {
      let r: number = CRAWLER.looks;
      const ask = (o: Target) => {
        const d = dist(o.x - c.x, o.z - c.z);
        if (d < r) [t, r] = [o, d];
      };
      for (const e of inView[c.side])
        if (!e.foot && !e.dead && e.kind !== 'lorry' && e.kind !== 'crawler') ask(e);
      for (const b of found[c.side])
        if (!b.dead && (b.kind === 'bunker' || b.kind === 'gunpit')) ask(b);
    }
    if (!t) return;
    // Sent off, or sent on because what it was after has moved.
    const q = c.group;
    if (c.fix && q && dist(t.x - q.x, t.z - q.z) < 14000 && !c.there) return;
    if (c.fix && (tick + c.id) % 40) return;
    send([c], t.x, t.z, 'hit', false);
    c.fix = t;
  };
  const boom = (c: Unit) => {
    const { x, z } = c;
    const t = c.fix;
    down(c);
    c.gone = true;
    events.push({ t: 'blast', at: [x, up(x, z) + 300, z], r: 2300 });
    burst(x, z, 8000, 6500, x, z + 1000);
    const cars: Unit[] = [];
    carsBy(x, z, CRAWLER.near + 500, (u) => void cars.push(u));
    for (const u of cars)
      if (dist(u.x - x, u.z - z) < CRAWLER.near + 500)
        smash(u, u.kind === 'tank' ? span(...CRAWLER.tank) : CRAWLER.light);
    shake(x, z, 4500, CRAWLER.building);
    for (const h of g.housesBy(x, z, 40000)) {
      const [dx, dz, cs, sn] = [x - hw(h, H.x), z - hw(h, H.z), hw(h, H.c), hw(h, H.s)];
      const l = Math.abs(idiv(dx * cs + dz * sn, TRIG_ONE)) - hw(h, H.hl);
      const v = Math.abs(idiv(-dx * sn + dz * cs, TRIG_ONE)) - hw(h, H.hw);
      if (l > 5000 || v > 5000) continue;
      window_(h, 3, x, z);
      breach(h, [E[0], hw(h, H.base) + 1800, E[2]], [E[3], E[4]], 2600, 1200, 3000, 600, x, z);
      wear(h, CRAWLER.house);
    }
    say(c.side, 'crawler', x, z, s(20));
    if (t?.dead && !isBuilding(t) && t.kind === 'tank') say(c.side, 'kill:pilot', x, z, s(45));
  };

  const carStep = (c: Unit) => {
    const spec = specOf(c);
    const lorry = c.kind === 'lorry';
    const tank = c.kind === 'tank';
    const quick = c.kind === 'flak';
    const lobs = c.kind === 'howitzer';
    const t = c.target;
    const busy = alive(t) && tick - c.aimed < s(5);
    let want = 0;
    const digs = c.kind === 'plough' ? nextMines(c.side, c.x, c.z, MINES.plough) : null;
    if (c.back > tick) {
      want = -3800;
      const [sn, cs] = [isin(c.yaw), icos(c.yaw)];
      if (!g.free(c.x - idiv(sn * 5500, TRIG_ONE), c.z - idiv(cs * 5500, TRIG_ONE), g.tracks))
        c.back = NEVER;
      carsBy(c.x - idiv(sn * 5000, TRIG_ONE), c.z - idiv(cs * 5000, TRIG_ONE), 5000, (e) => {
        if (e === c) return;
        const ex = e.x - c.x;
        const ez = e.z - c.z;
        const behind = -idiv(ex * sn + ez * cs, TRIG_ONE);
        if (behind > 0 && Math.abs(idiv(ex * cs - ez * sn, TRIG_ONE)) < 3400) c.back = NEVER;
      });
      if (c.there) {
        c.slotX = c.x;
        c.slotZ = c.z;
      }
    } else if (!c.there && tick > c.delay) {
      const d = dist(c.slotX - c.x, c.slotZ - c.z);
      const road = lorry ? haulRoad(c) : (c.group?.tracks ?? null);
      const short = lobs && c.group && c.task !== 'rush' ? c.group.back : 0;
      if (d < (lorry ? 13000 : 4000) || (d < short && !byWater(c.x, c.z))) {
        c.there = true;
        if (c.task === 'go' || c.task === 'rush') rest(c);
      } else if (wayTo(road, c, c.slotX, c.slotZ, 26000)) {
        // The plough goes for any mines near its way first.
        const off_ = !!digs && g.clearLine(c.x, c.z, digs.x, digs.z, g.tracks);
        const a = off_ ? angle(digs.x - c.x, digs.z - c.z) : angle(dir.x, dir.z);
        const rush = c.task === 'rush';
        want = rush || lorry ? spec.run : spec.walk;
        if (c.group?.pace && !rush) want = Math.min(paceOf[c.id] ?? c.group.pace, spec.run);
        // Stops to shoot, then on again; for what it was told to destroy it stays.
        if (lobs) {
          const f = c.fix;
          if (f && dist(f.x - c.x, f.z - c.z) < spec.reach - 15000) want = 0;
          else if (c.shots || (!rush && alive(t) && tick > c.wait - s(2))) want = 0;
        } else if (busy && !rush && !lorry) {
          if (t === c.fix) want = 0;
          else if (isBuilding(t) || !t.foot || dist(t.x - c.x, t.z - c.z) < 60000) want = 0;
          else if (idiv(tick + c.id * 34, 100) % 2 === 0) want = 0;
        }
        if (want > 0) {
          const [turn, most] = steer(c, a, road);
          const to = (a + turn) & 65535;
          if (!rush && c.kind !== 'plough' && before(c, to)) {
            c.speed = Math.max(0, c.speed - 260);
            waitFor(c);
            want = 0;
          } else c.halt = 0;
          c.yaw = turnTo(c.yaw, to, tank ? 420 : 520);
          const off = Math.abs(swing(c.yaw, to));
          if (off > 63 * DEG) want = idiv(want * 12, 100);
          else if (off > 28 * DEG) want = idiv(want, 2);
          want = Math.min(want, most);
          if (digs && dist(digs.x - c.x, digs.z - c.z) < 14000) want = Math.min(want, MINES.pace);
          const pushing = !c.halt && c.held > s(1.5) && shove(c);
          if (c.held > s(1) && tick % 10 === c.id % 10) makeWay(c);
          if (pushing) want = Math.max(want, 1300);
          // Counts up while it is held, and down again slowly, so that it gets clear of the place.
          if (c.halt) c.held = 0;
          else if (c.held > s(6)) c.held = c.held > s(7) ? c.held - 1 : 0;
          else if (pushing) c.held = Math.min(c.held, s(3));
          else if (c.speed >= 700) c.held = Math.max(0, c.held - 2);
          else if (++c.held > s(6)) c.held = s(12);
          // By the end of the way, but it can not get to its spot: this will do.
          const w = lorry || d < 26000 ? null : g.known(road);
          if (!lorry && (d < 26000 || (w && w.d[cellOf(c.x, c.z)] < 60))) c.close++;
          if (!lorry && ((c.held > s(3) && d < 14000) || c.close > s(9))) {
            c.there = true;
            if (c.task === 'go' || c.task === 'rush') rest(c);
          }
        }
      }
    }
    if (g.wood?.[cellOf(c.x, c.z)]) want = idiv(want * WOOD.pace, 100);
    const lift = want - c.speed;
    c.speed += lift > 90 ? 90 : lift < -260 ? -260 : lift;
    if (Math.abs(c.speed) > 20) {
      const st = idiv(c.speed, TPS);
      // Wedged for long: along the way itself, whichever way the hull points.
      const wedged = c.held > s(6) && st > 0 && !c.there;
      const nx = c.x + (wedged ? idiv(dir.x * st, 1024) : idiv(isin(c.yaw) * st, TRIG_ONE));
      const nz = c.z + (wedged ? idiv(dir.z * st, 1024) : idiv(icos(c.yaw) * st, TRIG_ONE));
      if (g.free(nx, nz, g.tracks)) {
        c.x = nx;
        c.z = nz;
      } else {
        place(nx, nz, g.tracks);
        const k = wedged ? 30 : 6;
        c.x += idiv((at.x - c.x) * k, 100);
        c.z += idiv((at.z - c.z) * k, 100);
        if (!wedged) c.speed = Math.min(c.speed, 500);
      }
    }
    apart(c);
    if (c.kind === 'plough') return clear(c);
    if (Math.abs(c.speed) > 200 && (tick + c.id) % 3 === 0) tread(c);
    if (c.dead || lorry) return;
    if (c.kind === 'crawler') return charge(c);
    if (lobs) return howl(c);
    // A drone comes before anything on the ground.
    if (c.sky && !c.sky.done) {
      const a = (angle(c.sky.x - c.x, c.sky.z - c.z) - c.yaw) & 65535;
      c.turret = turnTo(c.turret, a, 900);
      const o = AIR[c.kind as 'ifv'];
      if (c.shots > 0) {
        if (--c.gap > 0) return;
        c.gap = 2;
        flak(c, c.sky, --c.shots === 0);
      } else if (Math.abs(swing(c.turret, a)) < 1300 && tick > c.wait) {
        c.shots = o.rounds - 1;
        c.gap = 2;
        flak(c, c.sky, o.rounds === 1);
        c.wait = tick + span(o.wait[0], o.wait[1]);
      }
      return;
    }
    if (tick >= c.scan) {
      c.scan = tick + span(14, 30);
      let to: Target | null = null;
      if (c.fix) {
        if (!alive(c.fix)) rest(c);
        else to = inReach(c, c.fix, spec.reach) ? c.fix : null;
      }
      // Keeps at what it is shooting at, unless something better turns up.
      if (!to) {
        if (alive(c.target) && !chance(4500) && inReach(c, c.target, spec.reach)) to = c.target;
        else to = pick(c, spec.reach, CAR_LIKE[c.kind as 'tank']);
      }
      c.target = to;
    }
    const e = c.target;
    if (!alive(e)) {
      c.turret = turnTo(c.turret, 0, 180);
      return;
    }
    // A tank that stands turns its thick front to whatever can hurt it.
    const bites = isBuilding(e) ? e.kind === 'gunpit' : e.kind === 'tank' || e.kind === 'rocket';
    if (tank && bites && !want && Math.abs(c.speed) < 200) {
      const was = c.yaw;
      c.yaw = turnTo(c.yaw, angle(e.x - c.x, e.z - c.z), 200);
      c.turret = (c.turret - swing(was, c.yaw)) & 65535;
    }
    const a = (angle(e.x - c.x, e.z - c.z) - c.yaw) & 65535;
    c.turret = turnTo(c.turret, a, tank ? 360 : 480);
    const off = Math.abs(swing(c.turret, a));
    if (off < 600) c.aimed = tick;
    if (c.shots > 0) {
      if (--c.gap <= 0) {
        c.shots--;
        c.gap = quick ? 3 : 5;
        gun(c, e, (c.yaw + c.turret) & 65535, tank, c.shots === 0);
      }
    } else if (off < 320 && tick > c.wait && (!tank || Math.abs(c.speed) < 2600)) {
      c.shots = tank ? 1 : quick ? 6 + roll(3) : 3 + roll(3);
      c.gap = 0;
      c.wait = tick + (tank ? span(115, 165) : quick ? span(52, 88) : span(60, 105));
    }
  };

  // ---------------------------------------------------------------- lorries and what they fetch
  /** Ways that serve all battle: to each place, and to each building that takes in loads. */
  const placeRoads: (Road | null)[] = PLACES.map(() => null);
  const storeRoads = new Map<number, Road>();
  const roadToPlace = (i: number) =>
    (placeRoads[i] ??= (place(PLACES[i].x, PLACES[i].z, g.tracks), g.road(true, at.x, at.z)));
  const gate = (b: Building) => {
    const o = planOf(b);
    if (b.house >= 0) place(b.x, b.z, g.tracks);
    else
      place(
        b.x + idiv(isin(b.yaw) * (o.hl + 6000), TRIG_ONE),
        b.z + idiv(icos(b.yaw) * (o.hl + 6000), TRIG_ONE),
        g.tracks,
      );
  };
  const roadToStore = (b: Building): Road => {
    let r = storeRoads.get(b.id);
    if (!r) {
      gate(b);
      storeRoads.set(b.id, (r = g.road(true, at.x, at.z)));
    }
    return r;
  };
  const haulRoad = (c: Unit): Road | null => {
    if (!c.home) return roadToPlace(c.haul);
    const b = buildings[c.work];
    return b && !b.dead ? roadToStore(b) : null;
  };
  const stores = (side: Side) =>
    buildings.filter(
      (b) => b.side === side && standing(b) && (b.kind === 'depot' || b.kind === 'command'),
    );
  /** `post`: only a command post will do. */
  const nearestStore = (side: Side, x: number, z: number, post = false): Building | null => {
    let best: Building | null = null;
    let bd = 1 << 30;
    const r = placeRoads.findIndex((_, i) => PLACES[i].x === x && PLACES[i].z === z);
    for (const b of stores(side)) {
      if (post && b.kind !== 'command') continue;
      // By road, where that is known already.
      const w = r >= 0 && placeRoads[r] ? g.along(placeRoads[r]!, b.x, b.z) : -1;
      const d = w >= 0 ? w : dist(b.x - x, b.z - z) * 2;
      if (d < bd) [best, bd] = [b, d];
    }
    return best;
  };
  const toPlace = (c: Unit) => {
    const r = roadToPlace(c.haul);
    c.home = false;
    c.slotX = r.x;
    c.slotZ = r.z;
    c.there = false;
    c.delay = tick;
  };
  const toStore = (c: Unit): boolean => {
    const p = PLACES[c.haul];
    const b = nearestStore(c.side, p.x, p.z, c.people > 0);
    if (!b) return false;
    const r = roadToStore(b);
    c.home = true;
    c.work = b.id;
    c.slotX = r.x;
    c.slotZ = r.z;
    c.there = false;
    c.delay = tick;
    return true;
  };
  /** Twice a second: what the places yield, and what the lorries are about. */
  const haul = () => {
    allot();
    PLACES.forEach((p, i) => {
      const h = holds[i];
      for (let j = h.lorries.length - 1; j >= 0; j--) {
        const c = units[h.lorries[j]];
        if (!c.dead && !c.gone && c.side === h.side) continue;
        // Shot up, or its place is lost: this one goes home and stays there.
        if (!c.dead && !c.gone) {
          if (!c.home && !toStore(c)) c.gone = fallen = true;
          if (c.there) c.gone = fallen = true;
          else if (c.side !== h.side && h.side >= 0) strays.push(c);
        }
        h.lorries.splice(j, 1);
        h.next = tick + s(25);
      }
      const { side } = h;
      // The enemy of two lives on what is sent to him.
      if (side === -1 || (pair && side)) return;
      // In halves of a second, the odd fraction by the clock.
      const share = (v: number) =>
        idiv(v * income[side] * (tick + 10), 120000) - idiv(v * income[side] * tick, 120000);
      const k = rate(i);
      h.supplies = Math.min(pile, h.supplies + share(idiv(p.supplies * k, 100)));
      h.fuel = Math.min(pile, h.fuel + share(idiv(p.fuel * k, 100)));
      const b = h.lorries.length < h.want && tick >= h.next ? nearestStore(side, p.x, p.z) : null;
      if (b) {
        gate(b);
        const u = raise(side, 'lorry', at.x, at.z, b.yaw);
        u.task = 'haul';
        u.haul = i;
        h.lorries.push(u.id);
        h.next = tick + s(4);
        toPlace(u);
      }
      for (const id of h.lorries.slice()) fetch(units[id], h, p.fuel);
    });
    for (let i = strays.length - 1; i >= 0; i--) {
      const u = strays[i];
      if (!u.dead && !u.there) continue;
      if (!u.dead) {
        bring(u);
        u.gone = fallen = true;
      }
      strays.splice(i, 1);
    }
  };
  /** One lorry at one end of its way or the other. */
  const fetch = (u: Unit, h: Hold, hasFuel: number) => {
    if (!u.there) return;
    if (u.home) {
      bring(u);
      // One too many here now.
      if (h.lorries.length > h.want) {
        h.lorries.splice(h.lorries.indexOf(u.id), 1);
        u.gone = fallen = true;
      } else toPlace(u);
      return;
    }
    const wait = u.side === 0 && quest?.k === 'people' ? goal.waiting[u.haul] : 0;
    if (!wait && h.supplies + h.fuel < 60) return;
    if (wait && quest?.k === 'people') {
      u.people = Math.min(quest.load, wait);
      goal.waiting[u.haul] -= u.people;
    }
    u.load = Math.min(lot, h.supplies);
    u.fuel = Math.min(lot - u.load, h.fuel);
    // Where there is fuel, it comes first.
    if (hasFuel && h.fuel > u.fuel) {
      u.fuel = Math.min(pair ? idiv(lot * 3, 5) : 180, h.fuel);
      u.load = Math.min(lot - u.fuel, h.supplies);
    }
    h.supplies -= u.load;
    h.fuel -= u.fuel;
    if (!toStore(u)) u.there = true;
  };
  const strays: Unit[] = [];
  const bring = (u: Unit) => {
    for (const st of purses(u.side)) {
      st.supplies += u.load;
      st.fuel += u.fuel;
    }
    tally[u.side].hauled += u.load + u.fuel;
    events.push({ t: 'unloaded', u, supplies: u.load, fuel: u.fuel });
    if (u.load + u.fuel)
      events.push({ t: 'say', side: u.side, key: 'brought', x: u.x, z: u.z, by: -1 });
    u.load = u.fuel = 0;
    if (!u.people) return;
    goal.done += u.people;
    events.push({ t: 'arrived', u, people: u.people });
    u.people = 0;
  };

  /**
   * Whoever has people in a place, and the other has not, holds it: at once if it was nobody's,
   * after a while if it was the other's. A bunker or a gun standing there keeps the other out.
   * Two who play together need not look for the last man in hiding: where they are five to one, he
   * holds nothing.
   */
  const claim = () => {
    PLACES.forEach((p, i) => {
      const n = [0, 0];
      around(p.x, p.z, p.r, (u) => {
        if (u.kind !== 'lorry' && u.kind !== 'crawler' && dist(u.x - p.x, u.z - p.z) < p.r)
          n[u.side] += u.foot ? 1 : 3;
      });
      if (pair && n[0] >= 5 * n[1] && n[0] >= 5) n[1] = 0;
      const h = holds[i];
      const guns = [false, false];
      for (const b of buildings)
        if ((b.kind === 'bunker' || b.kind === 'gunpit') && standing(b))
          if (dist(b.x - p.x, b.z - p.z) < p.r) guns[b.side] = true;
      const was = h.taking;
      h.taking = 0;
      for (const side of [0, 1] as Side[])
        if (h.side !== side && n[side] >= 2 && !n[other(side)] && !guns[other(side)]) {
          if (h.side >= 0 && was < TAKE) {
            h.taking = was + 1;
            if (!was) say(other(side), `losing:${p.key}`, p.x, p.z, s(30));
            continue;
          }
          if (h.side >= 0) say(other(side), `gone:${p.key}`, p.x, p.z, s(15));
          if (h.side >= 0) h.supplies = idiv(h.supplies, 2);
          h.side = side;
          h.since = tick;
          say(side, `took:${p.key}`, p.x, p.z, s(15));
        }
    });
  };

  const end = (winner: Side) => {
    over = winner;
    const how = goal.won ? `:${goal.k}` : '';
    say(other(winner), how ? `lostgoal${how}` : grip.won ? 'lostheld' : 'lostwar', 0, 0, 0);
    say(winner, how ? `wongoal${how}` : grip.won ? 'held' : 'won', 0, 0, 0);
  };
  /** Once a second: how far side 0 has come with its goal, and what the other does about it. */
  const pursue = () => {
    if (!quest || over !== null) return;
    if (quest.k === 'people') {
      const t = idiv(tick, TPS);
      if (goal.done >= goal.need) say(0, 'enough', 0, 0, NEVER_AGAIN);
      if (t >= goal.seconds - 120) say(0, 'lasttrips', 0, 0, NEVER_AGAIN);
      if (t * 2 >= goal.seconds) relieve(1);
      const left =
        goal.waiting.some((n) => n > 0) ||
        live.some((u) => u.kind === 'lorry' && u.people > 0 && !u.dead && !u.gone);
      if (t < goal.seconds && left) return;
      goal.won = true;
      return end(goal.done >= goal.need ? 0 : 1);
    }
    const h = holds[goal.places[0]];
    if (h.side !== 0) return;
    if (!goal.done++) say(0, 'onair', 0, 0, NEVER_AGAIN);
    if (goal.done * 2 >= goal.need) {
      say(0, 'halfway', 0, 0, NEVER_AGAIN);
      relieve(1);
    }
    if (goal.done < goal.need) return;
    goal.won = true;
    end(0);
  };
  /** Once a second: who has the town in his grip, and for how long. */
  const press = () => {
    if (over !== null || pair) return;
    for (const side of [0, 1] as Side[]) {
      // Whoever has something else to do does not win by holding the town.
      if (quest && side === 0) continue;
      const has_ = holds.reduce((n, h) => n + (h.side === side ? 1 : 0), 0) >= grip.places;
      const on = has_ && tick >= GRIP.from;
      const foe = other(side);
      if (on && !grip.on[side]) {
        say(side, 'grip', 0, 0, s(45));
        say(foe, 'gripped', 0, 0, s(45));
      } else if (!on && grip.on[side] && grip.held[side] > 30) {
        say(side, 'slipped', 0, 0, s(45));
        say(foe, 'broke', 0, 0, s(45));
      }
      grip.on[side] = on;
      if (on) grip.held[side]++;
      // Half as fast back: what was gained counts for something.
      else if (idiv(tick, TPS) % 2) grip.held[side] = Math.max(0, grip.held[side] - 1);
      const left = grip.need[side] - grip.held[side];
      if (on && left === GRIP.warn) {
        say(side, 'nearly', 0, 0, s(45));
        say(foe, 'lastminute', 0, 0, s(45));
      }
      if (on && grip.held[side] >= 12) relieve(foe);
      if (on && left <= 0) {
        grip.won = true;
        return end(side);
      }
    }
  };
  /** Some more come from outside, in rows of six, and are off to where they are wanted. */
  const reinforce = (
    side: Side,
    men: Reserves,
    x: number,
    z: number,
    px: number,
    pz: number,
    by: Seat = 0,
    task: 'go' | 'rush' = 'rush',
  ): Unit[] => {
    const list: Unit[] = [];
    const face = angle(px - x, pz - z);
    for (const kind of ['tank', 'ifv', 'rifle', 'gunner', 'rocket'] as const)
      for (let i = 0; i < (men[kind] ?? 0); i++) {
        const n = list.length;
        const wide = kit[side].units[kind].foot ? 2500 : 9000;
        const u = raise(
          side,
          kind,
          x + ((n % 6) - 3) * wide,
          z + (idiv(n, 6) - 1) * wide,
          face,
          i,
          armies[side],
          by,
        );
        list.push(u);
        events.push({ t: 'raised', u, from: null });
      }
    send(
      list.filter((u) => !u.foot),
      px,
      pz,
      'go',
    );
    send(
      list.filter((u) => u.foot),
      px,
      pz,
      task,
    );
    return list;
  };
  /** The last reserves of a side come up the road behind its base, once in a battle. */
  const relieve = (side: Side) => {
    const post = buildings.find((b) => b.side === side && b.kind === 'command' && standing(b));
    if (called[side] || !post) return;
    called[side] = true;
    const [to, from] = [BASES[side], BASES[other(side)]];
    const d = dist(to.x - from.x, to.z - from.z) || 1;
    const lim = HALF - 16000;
    const back = 300000;
    const x = Math.max(-lim, Math.min(lim, to.x + idiv((to.x - from.x) * back, d)));
    const z = Math.max(-lim, Math.min(lim, to.z + idiv((to.z - from.z) * back, d)));
    // To the front of the base, the vehicles ahead of the others.
    const [px, pz] = [
      post.x - idiv((to.x - from.x) * 45000, d),
      post.z - idiv((to.z - from.z) * 45000, d),
    ];
    reinforce(side, kit[side].relief(opt.reserves?.[side] ?? RESERVES), x, z, px, pz);
    say(side, 'reserves', x, z, 0);
    say(other(side), 'theirreserves', 0, 0, 0);
  };

  /** Tells a side when several of the enemy are on its own bank or, where no river runs, near its
   * command post. */
  const watch = (side: Side) => {
    const post = buildings.find((b) => b.side === side && b.kind === 'command' && !b.dead);
    if (!post) return;
    let n = 0;
    for (const e of inView[side]) {
      if (e.dead || e.kind === 'lorry') continue;
      if (!g.wet) {
        if (dist(e.x - post.x, e.z - post.z) < 150000 && ++n > 3)
          return say(side, 'close', e.x, e.z, s(240));
        continue;
      }
      const steps = Math.max(1, idiv(dist(e.x - post.x, e.z - post.z), 4000));
      let i = 0;
      while (i < steps) {
        const x = post.x + idiv((e.x - post.x) * i, steps);
        const z = post.z + idiv((e.z - post.z) * i, steps);
        if (g.water(cellOf(x, z))) break;
        i++;
      }
      if (i < steps) continue;
      if (++n > 3) return say(side, 'crossing', e.x, e.z, s(240));
    }
  };

  // ---------------------------------------------------------------- buildings
  /** Is a point on ground where a side may build? */
  const mayBuild = (side: Side, x: number, z: number, more = 0): boolean => {
    for (const b of buildings) {
      if (b.side !== side || !standing(b)) continue;
      const r = planOf(b).zone;
      if (r && dist(b.x - x, b.z - z) < r + more) return true;
    }
    // Around a place it holds, too.
    for (let i = 0; i < PLACES.length; i++)
      if (holds[i].side === side && dist(PLACES[i].x - x, PLACES[i].z - z) < GROUND + more)
        return true;
    return false;
  };
  /** `by`: only one of the two; what a building asks for may be the other one's */
  const has = (side: Side, kind: BuildingKind, by: Seat | -1 = -1) =>
    buildings.some(
      (b) => b.side === side && b.kind === kind && (by < 0 || b.by === by) && standing(b),
    );
  const suits = (side: Side, kind: BuildingKind, h: number) =>
    !g.fallen[h] &&
    setUp[h] < 0 &&
    kit[side].buildings[kind].inside.includes(g.style(h)) &&
    g.space(h) >= kit[side].buildings[kind].space;
  const price = (side: Side, kind: BuildingKind, inHouse: boolean) => {
    const o = kit[side].buildings[kind];
    return inHouse
      ? { supplies: idiv(o.supplies, 2), fuel: idiv(o.fuel, 2) }
      : { supplies: o.supplies, fuel: o.fuel };
  };
  /** Why something can not be built somewhere, or '' if it can. */
  const refuse = (
    side: Side,
    kind: BuildingKind,
    x: number,
    z: number,
    yaw: number,
    house: number,
    by: Seat = 0,
  ): string => {
    if (never(armies[side], kind)) return 'never';
    const o = kit[side].buildings[kind];
    if (o.needs && !has(side, o.needs)) return `needs:${o.needs}`;
    if (!afford(side, price(side, kind, house >= 0), by)) return 'poor';
    if (kind === 'pontoon') {
      const c = g.crossing(x, z);
      if (!c) return 'river';
      if (!mayBuild(side, c.x0, c.z0, BRIDGE) && !mayBuild(side, c.x1, c.z1, BRIDGE)) return 'far';
      if (buildings.some((b) => !b.dead && b.kind === 'pontoon' && dist(b.x - x, b.z - z) < 24000))
        return 'ground';
      return '';
    }
    if (house >= 0) {
      if (!suits(side, kind, house)) return 'house';
      if (inSide[house] === other(side)) return 'enemy';
      [x, z] = [hw(house, H.x), hw(house, H.z)];
    } else if (!g.spot(kind, x, z, yaw)) return 'ground';
    if (kind === 'forward' && kit[side].tunnels) {
      // Dug anywhere, but not under their very noses.
      for (const b of buildings)
        if (b.side !== side && b.kind === 'command' && !b.dead)
          if (dist(b.x - x, b.z - z) < TUNNEL.clear) return 'post';
    } else if (!mayBuild(side, x, z)) return 'far';
    let foe = false;
    around(x, z, 35000, (u) => {
      if (u.side !== side && tick - u.seen < s(5)) foe = true;
    });
    return foe ? 'enemy' : '';
  };
  const found_ = (
    side: Side,
    kind: BuildingKind,
    x: number,
    z: number,
    yaw: number,
    house: number,
    by: Seat = 0,
  ): Building => {
    const o = kit[side].buildings[kind];
    const inHouse = house >= 0;
    const b: Building = {
      id: buildings.length,
      side,
      by,
      kind,
      house,
      x,
      z,
      yaw: yaw & 65535,
      done: 0,
      need: lasts(inHouse ? idiv(o.time, 2) : o.time),
      hp: idiv(o.hp, 10),
      full: o.hp,
      dead: 0,
      known: false,
      queue: [],
      rally: null,
      target: null,
      wait: tick,
      shots: 0,
      gap: 0,
      fired: NEVER,
      aim: yaw & 65535,
      hit: NEVER,
      x1: x,
      z1: z,
    };
    if (inHouse) {
      b.x = hw(house, H.x);
      b.z = hw(house, H.z);
      setUp[house] = b.id;
    } else if (kind === 'pontoon') {
      // From our own bank.
      const c = g.crossing(x, z)!;
      const turn = !mayBuild(side, c.x0, c.z0, BRIDGE);
      const [x0, z0, x1, z1] = turn ? [c.x1, c.z1, c.x0, c.z0] : [c.x0, c.z0, c.x1, c.z1];
      const mx = idiv(x0 + x1, 2);
      const mz = idiv(z0 + z1, 2);
      b.x = mx;
      b.z = mz;
      b.yaw = turn ? (c.yaw + 32768) & 65535 : c.yaw;
      b.x1 = mx + (x1 - x0);
      b.z1 = mz + (z1 - z0);
    } else g.stand(b.id, kind, x, z, yaw);
    buildings.push(b);
    return b;
  };

  /** Men and vehicles come out at the front. */
  const come = (b: Building, kind: UnitKind) => {
    const spec = kit[b.side].units[kind];
    const cost = spec.foot ? g.foot : g.tracks;
    const list: Unit[] = [];
    let [x, z, a] = [b.x, b.z, b.yaw];
    if (b.house >= 0) {
      place(b.x, b.z, cost);
      [x, z] = [at.x, at.z];
      a = angle(x - b.x, z - b.z);
    } else {
      const l = planOf(b).hl + (spec.foot ? 1500 : 5000);
      x += idiv(isin(a) * l, TRIG_ONE);
      z += idiv(icos(a) * l, TRIG_ONE);
    }
    for (let i = 0; i < spec.n; i++) {
      const u = raise(
        b.side,
        kind,
        x + (spec.foot ? ((i % 2) * 2 - 1) * 900 : 0),
        z + (spec.foot ? idiv(i, 2) * 1500 : 0),
        a,
        i,
        armies[b.side],
        b.by,
      );
      list.push(u);
      events.push({ t: 'raised', u, from: b });
    }
    say(b.side, `up:${kind}`, b.x, b.z, s(20), b.by);
    const r = b.rally;
    if (r) send(list, r.x, r.z, 'go');
    else {
      const l = spec.foot ? 9000 + roll(7000) : 14000 + roll(9000);
      const w = span(-9000, 9000);
      send(
        list,
        x + idiv(isin(a) * l + icos(a) * w, TRIG_ONE),
        z + idiv(icos(a) * l - isin(a) * w, TRIG_ONE),
        'go',
      );
    }
  };
  const BUNKER = { foot: 100, cars: 0, built: 0 };
  const GUNPIT = { foot: 300, cars: 60, built: 0 };
  const buildingStep = (b: Building) => {
    const q = b.queue[0];
    if (q && --q.left <= 0) {
      b.queue.shift();
      if (q.kind === 'lorry') fleet[b.side]++;
      else come(b, q.kind);
    }
    if (
      b.kind === 'forward' ||
      b.kind === 'motors' ||
      b.kind === 'armour' ||
      b.kind === 'command'
    ) {
      if ((tick + b.id) % 20 === 0)
        around(b.x, b.z, 42000, (u) => {
          if (u.side !== b.side || tick - u.contact < s(5)) return;
          const full = specOf(u).hp;
          if (u.foot && (b.kind === 'forward' || b.kind === 'command'))
            u.hp = Math.min(full, u.hp + 4);
          else if (!u.foot) u.hp = Math.min(full, u.hp + idiv(full * 2, 100));
        });
    }
    // The other side in the same house takes it apart.
    if (b.house >= 0 && inSide[b.house] === other(b.side) && tick % 20 === 0)
      batter(b, 20 * inN[b.house] + 20);
    const armed = b.kind === 'bunker' || b.kind === 'gunpit';
    if (!armed || b.dead) return;
    const big = b.kind === 'gunpit';
    if ((tick + b.id) % 20 === 0) {
      if (!alive(b.target) || !inReach(b, b.target, big ? 380000 : 260000) || chance(3000))
        b.target = pick(b, big ? 380000 : 260000, big ? GUNPIT : BUNKER);
    }
    const t = b.target;
    if (!alive(t)) return;
    const a = angle(t.x - b.x, t.z - b.z);
    b.aim = turnTo(b.aim, a, big ? 300 : 900);
    if (Math.abs(swing(b.aim, a)) > 500) return;
    if (b.shots > 0) {
      if (--b.gap <= 0) {
        b.shots--;
        b.gap = big ? 5 : 2;
        if (big) gun(b, t, b.aim, true, true);
        else bullet(b, t, true, b.shots === 0, 0, b.shots % 3 === 0);
      }
    } else if (tick > b.wait) {
      b.shots = big ? 1 : 6 + roll(6);
      b.gap = 0;
      b.wait = tick + (big ? span(120, 160) : span(30, 60));
    }
  };

  /** Mortars and drones: from the building of that kind that is ready and near enough. */
  const ready = (side: Side, what: 'he' | 'smoke' | 'eyes', x: number, z: number, by: Seat = 0) =>
    buildings.find(
      (b) =>
        b.side === side &&
        b.by === by &&
        b.kind === FIRE[what].from &&
        standing(b) &&
        tick >= b.wait &&
        dist(b.x - x, b.z - z) < MORTARS,
    );
  const fire = (side: Side, what: 'he' | 'smoke' | 'eyes', x: number, z: number, by: Seat) => {
    const o = FIRE[what];
    const b = ready(side, what, x, z, by);
    if (!b || !afford(side, o, by)) return;
    pay(side, o, -1, by);
    b.wait = tick + o.wait;
    b.fired = tick;
    b.aim = angle(x - b.x, z - b.z);
    if (what === 'eyes') {
      const go = Math.max(20, idiv(dist(x - b.x, z - b.z), EYES.pace));
      const to = { x0: b.x, z0: b.z, x1: x, z1: z };
      eyes.push({ side, ...to, from: tick, go, x: b.x, z: b.z, y: 25000, done: false });
      return;
    }
    say(side, what === 'he' ? 'shot' : 'smokeshot', x, z, 0);
    const n = what === 'he' ? 9 : 6;
    for (let i = 0; i < n; i++) {
      const a = roll(65536);
      const r = isqrt(roll(1000001)) * (what === 'he' ? 17 : 6);
      const px = x + (what === 'smoke' ? (i * 2 - 5) * 4000 : idiv(isin(a) * r, TRIG_ONE));
      const pz = z + idiv(icos(a) * r, TRIG_ONE);
      const when = tick + s(5.5) + (what === 'he' ? i * span(12, 22) : i * 9);
      later.push({ at: when - 30, k: 'shell', x: px, z: pz, ticks: 30 });
      later.push({ at: when, k: 'fall', x: px, z: pz, what });
    }
  };

  // ---------------------------------------------------------------- orders
  const mine = (side: Side, ids: number[], by: Seat): Unit[] => {
    const out = new Set<Unit>();
    for (const id of ids) {
      const u = units[id];
      if (u && u.side === side && u.by === by && !u.dead && !u.gone && u.kind !== 'lorry')
        out.add(u);
    }
    return [...out];
  };
  const own = (side: Side, id: number): Building | null => {
    const b = buildings[id];
    return b && b.side === side && !b.dead ? b : null;
  };
  /** Carries an order out; false if it can not be. */
  const run = (c: Command): boolean => {
    const { side, by = 0 } = c;
    if (over !== null) return false;
    if (c.k === 'go') {
      const l = mine(side, c.units, by);
      send(l, c.x, c.z, c.rush ? 'rush' : 'go');
      return l.length > 0;
    }
    if (c.k === 'stop') {
      for (const u of mine(side, c.units, by)) {
        rest(u);
        u.going = false;
        u.into = u.work = -1;
        u.told = tick;
      }
      return true;
    }
    if (c.k === 'hit') {
      const t: Target | undefined = c.unit >= 0 ? units[c.unit] : buildings[c.building];
      const l = mine(side, c.units, by);
      if (!t || !alive(t) || t.side === side || !l.length) return false;
      if (isBuilding(t) && t.kind === 'mines') {
        if (!t.known) return false;
        const can = (u: Unit) => u.kind === 'plough' || u.kind === 'engineer';
        toClear(l.filter(can), t);
        send(
          l.filter((u) => !can(u)),
          t.x,
          t.z,
          'go',
        );
        return true;
      }
      send(l, t.x, t.z, 'hit');
      for (const u of l) {
        const like = u.foot ? FOOT_LIKE[u.kind as 'rifle'] : CAR_LIKE[u.kind as 'tank'];
        // Riflemen do not chase tanks: they go along and fight what they can.
        if (isBuilding(t) ? like.built : t.foot ? like.foot : like.cars) u.fix = t;
        else u.task = 'go';
        u.scan = tick;
      }
      return true;
    }
    if (c.k === 'house') {
      const h = c.house;
      if (h < 0 || h >= g.nHouses || g.fallen[h]) return false;
      const l = mine(side, c.units, by);
      const foe = inSide[h] === other(side);
      // Pilots go in only by themselves, into a house with none of the others in it.
      const enters = (u: Unit) => u.foot && (u.kind !== 'pilot' || (!foe && l.every(farOff)));
      const men = l.filter(enters);
      const cars = l.filter((u) => !enters(u));
      const [x, z] = [hw(h, H.x), hw(h, H.z)];
      if (cars.length) send(cars, x, z, 'go', true, men.length > 0, foe);
      if (!men.length) return cars.length > 0;
      const free = foe ? 1 << 20 : holdsMen(h) - inN[h];
      place(x, z, g.foot);
      const near_ = men
        .map((u) => ({ u, d: dist(u.x - x, u.z - z) }))
        .sort((a, b) => a.d - b.d || a.u.id - b.u.id)
        .map((o) => o.u);
      const going = near_.filter((u, i) => u.house !== h && i < free);
      const [gx, gz] = [at.x, at.z];
      send(going, gx, gz, 'house', false);
      for (const u of going) u.fix = null;
      for (const u of going) bound[u.id] = h;
      const over_ = near_.filter((u, i) => u.house !== h && i >= free);
      send(over_, gx, gz, 'go');
      return true;
    }
    if (c.k === 'work') {
      const b = own(side, c.building);
      if (!b) return false;
      toWork(mine(side, c.units, by), b);
      return true;
    }
    if (c.k === 'build') {
      if (refuse(side, c.kind, c.x, c.z, c.yaw, c.house, by)) return false;
      pay(side, price(side, c.kind, c.house >= 0), -1, by);
      const b = found_(side, c.kind, c.x, c.z, c.yaw, c.house, by);
      events.push({ t: 'begun', b });
      let l = mine(side, c.units, by).filter((u) => u.kind === 'engineer');
      if (!l.length) {
        // Nobody named: the two nearest who are free, else the nearest there is.
        const all = live
          .filter((u) => u.side === side && u.by === by && u.kind === 'engineer')
          .map((u) => ({ u, d: dist(u.x - b.x, u.z - b.z) + (u.task === 'work' ? 400000 : 0) }))
          .sort((p, q) => p.d - q.d || p.u.id - q.u.id);
        l = all.filter((o, i) => i < 2 && (i === 0 || o.d < 400000)).map((o) => o.u);
        // Everyone is busy: they come to it when they are done.
        if (l[0]?.task === 'work') l = [];
      }
      toWork(l, b);
      return true;
    }
    if (c.k === 'fire') {
      fire(side, c.what, c.x, c.z, by);
      return true;
    }
    const b = own(side, c.building);
    if (!b || b.by !== by) return false;
    if (c.k === 'scrap') {
      if (b.kind === 'command') return false;
      const back = price(side, b.kind, b.house >= 0);
      // Half of it comes back; all of it if nobody has begun.
      const k = b.done ? 2 : 1;
      pay(side, { supplies: idiv(back.supplies, k), fuel: idiv(back.fuel, k) }, 1, by);
      lose(b);
      return true;
    }
    if (c.k === 'train') {
      const o = kit[side].units[c.kind];
      if (!standing(b) || !planOf(b).trains.includes(c.kind)) return false;
      if (o.needs && !has(side, o.needs)) return false;
      if (!afford(side, o, by)) return false;
      if (c.kind === 'lorry' && lorryRoom(side) < 1) return false;
      pay(side, o, -1, by);
      b.queue.push({ kind: c.kind, left: lasts(o.time) });
      return true;
    }
    if (c.k === 'cancel') {
      const q = b.queue.pop();
      if (q) pay(side, kit[side].units[q.kind], 1, by);
      return !!q;
    }
    b.rally = { x: c.x, z: c.z, foot: null, tracks: null };
    return true;
  };
  /** the house somebody on a 'house' task is bound for */
  const bound: number[] = [];

  // ---------------------------------------------------------------- the start and the clock
  const begin = (side: Side, o: { x: number; z: number; yaw: number }, by: Seat = 0) => {
    const b = found_(side, 'command', o.x, o.z, o.yaw, -1, by);
    b.done = b.need;
    b.hp = b.full;
    const [sn, cs] = [isin(o.yaw), icos(o.yaw)];
    const out = (across: number, ahead: number): [number, number] => [
      o.x + idiv(sn * ahead + cs * across, TRIG_ONE),
      o.z + idiv(cs * ahead - sn * across, TRIG_ONE),
    ];
    const { start } = kit[side];
    for (let i = 0; i < (start.engineer ?? 0); i++)
      raise(side, 'engineer', ...out(-6000 + i * 1800, 16000), o.yaw, i, armies[side], by);
    for (let i = 0; i < (start.rifle ?? 0); i++)
      raise(
        side,
        'rifle',
        ...out(3000 + (i % 4) * 1900, 16000 + idiv(i, 4) * 2200),
        o.yaw,
        i,
        armies[side],
        by,
      );
    for (let i = 0; i < (start.sniper ?? 0); i++)
      raise(side, 'sniper', ...out(-6000 + i * 1800, 19000), o.yaw, i, armies[side], by);
    for (let i = 0; i < (start.ifv ?? 0); i++)
      raise(side, 'ifv', ...out(14000, 20000), o.yaw, 0, armies[side], by);
    // In every twenty: ten riflemen, four gunners, four rocket teams, a carrier and a tank.
    for (let i = 0; i < (opt.host ?? 0); i++) {
      const kind = i % 20 < 10 ? 'rifle' : i % 10 < 4 ? 'gunner' : i % 10 < 8 ? 'rocket' : 'ifv';
      const k = kind === 'ifv' && i % 10 === 9 && armies[side] === 'regular' ? 'tank' : kind;
      raise(
        side,
        k,
        ...out(((i % 30) - 15) * 5000, 30000 + idiv(i, 30) * 6000),
        o.yaw,
        i,
        armies[side],
        by,
      );
    }
    // In rows ahead of the base: the men first, the vehicles behind them.
    let row = 0;
    const come_ = opt.bring?.[side];
    if (come_)
      for (const foot of [true, false]) {
        const list = (Object.keys(UNITS) as UnitKind[])
          .filter((k) => UNITS[k].foot === foot)
          .flatMap((k) => Array.from({ length: come_[k] ?? 0 }, () => k));
        const [wide, gap] = foot ? [12, 2200] : [5, 9000];
        list.forEach((k, i) => {
          const across = ((i % wide) * 2 - wide + 1) * idiv(gap, 2);
          raise(
            side,
            k,
            ...out(across, 30000 + row + idiv(i, wide) * gap),
            o.yaw,
            i,
            armies[side],
            by,
          );
        });
        row += (idiv(list.length + wide - 1, wide) + 1) * gap;
      }
    if (!pair) return;
    // The rest of the base, in a ring about the post, with room for vehicles in between.
    const put: Building[] = [b];
    for (const kind of pair.built[side])
      for (let i = 0; i < 400; i++) {
        const a = (o.yaw + 16384 + i * 9000) & 65535;
        const r = 38000 + i * 130;
        const [x, z] = [o.x + idiv(isin(a) * r, TRIG_ONE), o.z + idiv(icos(a) * r, TRIG_ONE)];
        if (put.some((e) => dist(e.x - x, e.z - z) < 32000) || !g.spot(kind, x, z, o.yaw)) continue;
        const e = found_(side, kind, x, z, o.yaw, -1, by);
        e.done = e.need;
        e.hp = e.full;
        put.push(e);
        break;
      }
  };
  begin(0, BASES[0]);
  begin(1, BASES[1]);
  if (pair) begin(0, pair.base, 1);
  for (const h of opt.ruins ?? []) if (h < g.nHouses && !g.fallen[h]) g.fell(h);
  if (opt.shelled)
    for (const p of PLACES)
      if (opt.shelled.places.includes(p.key))
        for (const h of g.housesBy(p.x, p.z, opt.shelled.reach))
          if (
            (h * 7919) % 100 < opt.shelled.share &&
            dist(hw(h, H.x) - p.x, hw(h, H.z) - p.z) < opt.shelled.reach
          )
            g.fell(h);
  if (opt.gift) {
    store[0].supplies += opt.gift.supplies;
    store[0].fuel += opt.gift.fuel;
  }
  for (const o of opt.held ?? []) {
    const i = PLACES.findIndex((p) => p.key === o.place);
    if (i < 0) continue;
    const p = PLACES[i];
    holds[i].side = o.side;
    const base = BASES[other(o.side)];
    const yaw = angle(base.x - p.x, base.z - p.z);
    let n = 0;
    for (const kind of Object.keys(UNITS) as UnitKind[])
      for (let j = 0; j < (o.men[kind] ?? 0); j++, n++) {
        const a = (n * 24000) & 65535;
        const r = 7000 + n * 700;
        const [x, z] = [p.x + idiv(isin(a) * r, TRIG_ONE), p.z + idiv(icos(a) * r, TRIG_ONE)];
        raise(o.side, kind, x, z, yaw, n);
      }
    // The nearest ground that takes one, looking the way the others will come.
    for (let j = 0, done = !o.bunker; !done && j < 200; j++) {
      const a = (yaw + j * 24000) & 65535;
      const r = 6000 + j * 160;
      const [x, z] = [p.x + idiv(isin(a) * r, TRIG_ONE), p.z + idiv(icos(a) * r, TRIG_ONE)];
      if (!g.spot('bunker', x, z, yaw)) continue;
      const b = found_(o.side, 'bunker', x, z, yaw, -1);
      b.done = b.need;
      b.hp = b.full;
      done = true;
    }
  }
  const founded = buildings.length;
  tally[0].raised = tally[1].raised = 0;
  PLACES.forEach((_, i) => roadToPlace(i));
  for (const b of buildings) if (b.kind === 'command') roadToStore(b);
  sort();
  review();

  // ---------------------------------------------------------------- saved and read back
  /** Everything that goes on from one tick to the next: a new variable of that sort belongs here
   * too (tests/saves.test.ts plays on from it and compares). */
  const keep = (exact = false) => ({
    ground: g.keep(exact),
    rng: rng[0],
    units,
    live,
    buildings,
    later,
    screens,
    eyes,
    darts,
    launched,
    struck,
    store,
    tally,
    holds,
    inN: changes(inN, 0),
    inSide: changes(inSide, none),
    setUp: changes(setUp, none),
    tick,
    over,
    grip,
    goal,
    called,
    groups,
    said,
    heads: heads.map((h) => changes(h, none)),
    links,
    wide: wide.map((h) => changes(h, none)),
    chain,
    inView,
    found,
    sown,
    fleet,
    fallen,
    paceOf,
    wrecks,
    placeRoads,
    storeRoads,
    strays,
    bound,
  });
  type Kept = ReturnType<typeof keep>;
  const put_ = (o: Kept) => {
    const was = keep();
    // What has come in since the battle was saved keeps the value it starts with.
    for (const k of Object.keys(was) as (keyof Kept)[])
      if (o[k] === undefined) Object.assign(o, { [k]: was[k] });
    if (o.holds.length !== holds.length) throw new Error('another map');
    if (o.units.some((u, i) => u.id !== i || !Object.hasOwn(UNITS, u.kind)))
      throw new Error('units');
    if (o.buildings.some((b, i) => b.id !== i || !Object.hasOwn(BUILDINGS, b.kind)))
      throw new Error('buildings');
    complete(o.units, units[0]);
    if (o.units.some((u) => !Object.hasOwn(ARMIES, u.army))) throw new Error('armies');
    complete(o.buildings, buildings[0]);
    o.holds.forEach((h, i) => complete([h], holds[i]));
    g.put(o.ground);
    rng[0] = o.rng;
    ({ live, launched, tick, over, groups, fallen } = o);
    const lists: [unknown[], readonly unknown[]][] = [
      [units, o.units],
      [buildings, o.buildings],
      [later, o.later],
      [screens, o.screens],
      [eyes, o.eyes],
      [darts, o.darts],
      [struck, o.struck],
      [store, o.store],
      [tally, o.tally],
      [holds, o.holds],
      [called, o.called],
      [links, o.links],
      [chain, o.chain],
      [fleet, o.fleet],
      [paceOf, o.paceOf],
      [wrecks, o.wrecks],
      [placeRoads, o.placeRoads],
      [strays, o.strays],
      [bound, o.bound],
      ...[0, 1].flatMap((i): [unknown[], readonly unknown[]][] => [
        [inView[i], o.inView[i]],
        [found[i], o.found[i]],
        [sown[i], o.sown[i]],
      ]),
    ];
    for (const [to, by] of lists) if (to !== by) refill(to, by);
    for (const [to, by] of [
      [said, o.said],
      [storeRoads, o.storeRoads],
    ] as [Map<unknown, unknown>, Map<unknown, unknown>][]) {
      const l = [...by];
      to.clear();
      for (const [k, v] of l) to.set(k, v);
    }
    Object.assign(grip, o.grip);
    Object.assign(goal, o.goal);
    change(inN, 0, o.inN);
    change(inSide, none, o.inSide);
    change(setUp, none, o.setUp);
    for (const i of [0, 1]) {
      change(heads[i], none, o.heads[i]);
      change(wide[i], none, o.wide[i]);
    }
    events.length = 0;
  };

  const self = {
    keep,
    put: put_,
    field: f,
    ground: g,
    map,
    units,
    buildings,
    armies,
    kit,
    specOf,
    planOf,
    soft,
    isMouth,
    wrecks,
    mends,
    holds,
    store,
    screens,
    eyes,
    darts,
    struck,
    events,
    tally,
    inN,
    inSide,
    setUp,
    get live() {
      return live;
    },
    get tick() {
      return tick;
    },
    /** the side that has won, or null */
    get over() {
      return over;
    },
    inView,
    found,
    sown,
    alive,
    standing,
    used,
    afford,
    earns,
    rate,
    fleet,
    lorryRoom,
    price,
    has,
    suits,
    mayBuild,
    refuse,
    ready,
    holdsMen,
    grip,
    goal,
    called,
    dist,
    run,
    purse,
    pays,
    lasts,
    /** how many buildings there were before anybody built */
    founded,
    /** the two on side 0, if there are two */
    pair,
    /** For whoever directs a battle: more people from outside, something in store for both of the
     * two, what is said to side 0, and the end. */
    reinforce,
    grant(supplies: number, fuel: number) {
      for (const st of purses(0)) {
        st.supplies += supplies;
        st.fuel += fuel;
      }
    },
    say,
    end,
    /** Works out every way at once, before anything moves. */
    prepare() {
      g.work(1 << 30);
    },
    step() {
      tick++;
      g.work(30000);
      sort();
      for (let i = 0; i < later.length;) {
        if (later[i].at <= tick) land(later.splice(i, 1)[0]);
        else i++;
      }
      for (let i = screens.length - 1; i >= 0; i--)
        if (screens[i].until < tick) screens.splice(i, 1);
      for (let i = eyes.length - 1; i >= 0; i--) {
        const e = eyes[i];
        const t = tick - e.from;
        const k = Math.min(e.go, t, 2 * e.go + EYES.stay - t);
        e.x = e.x0 + idiv((e.x1 - e.x0) * Math.max(0, k), e.go);
        e.z = e.z0 + idiv((e.z1 - e.z0) * Math.max(0, k), e.go);
        if (tick % 5 === 0 && jammed(other(e.side), e.x, e.z, false)) drop(e);
        if (k < 0) e.done = true;
        if (e.done) eyes.splice(i, 1);
      }
      if (tick % 5 === 0) review();
      if (tick % 20 === 3) muster();
      if (tick % 20 === 7) {
        claim();
        press();
        pursue();
      }
      if (tick % 100 === 11) watch(0);
      if (tick % 100 === 61) watch(1);
      if (tick % 20 === 11) clearing();
      if (tick % 20 === 15) handy();
      if (tick % 20 === 17) sweep();
      if (rebels && tick % 20 === 19) for (const side of [0, 1] as Side[]) scavenge(side);
      if (tick % 10 === 0) haul();
      if (tick % 60 === 0)
        for (const side of [0, 1] as Side[])
          if (has(side, 'command')) {
            for (const st of purses(side)) {
              st.supplies += idiv(TRICKLE.supplies * income[side], 2000);
              st.fuel += idiv(TRICKLE.fuel * income[side], 2000);
            }
          }
      for (const u of live) {
        if (u.dead || u.gone) continue;
        if (u.under) {
          if (tick < u.under) continue;
          u.under = 0;
        }
        if (u.foot) {
          // Near enough to the house he was sent to: to its wall.
          if (u.task === 'house' && u.into < 0 && u.house < 0 && bound[u.id] >= 0) {
            const h = bound[u.id];
            if (dist(hw(h, H.x) - u.x, hw(h, H.z) - u.z) < hw(h, H.hl) + 16000 || u.there) {
              if (g.fallen[h]) rest(u);
              else {
                goIn(u, h);
                // Something is in between: first all of the way.
                if (!u.there && !g.clearLine(u.x, u.z, u.goX, u.goZ, g.foot)) {
                  u.into = -1;
                  u.going = false;
                }
              }
              if (u.into >= 0 || u.task !== 'house') bound[u.id] = -1;
            }
          }
          manStep(u);
        } else carStep(u);
      }
      for (const b of buildings) if (standing(b)) buildingStep(b);
      if (tick % 5 === 0 && darts.length + eyes.length) skyward();
      if (darts.length) fly();
      lookOut();
      if (fallen) {
        fallen = false;
        for (const u of live) if (u.dead && !u.foot) wrecks.push(u);
        bury();
      }
      // The dead lie for some minutes, wrecks stay.
      if (tick % 100 === 0)
        for (const u of units) if (u.dead && u.foot && tick - u.dead > s(240)) u.gone = true;
      if (tick % 20 === 13 && over === null)
        for (const side of [0, 1] as Side[])
          if (over === null) {
            const l = buildings.filter(
              (b) => b.side === side && b.kind === 'command' && standing(b),
            );
            if (!l.length) end(other(side));
            // Half gone, and the only one: now or never.
            else if (l.length === 1 && l[0].hp * 2 < l[0].full) relieve(side);
          }
    },
    hash(): number {
      let h = hashNum(FNV_OFFSET, tick);
      h = hashNum(h, rng[0]);
      for (const d of darts) h = hashNum(h, d.x * 31 + d.z);
      for (const u of live) {
        h = hashNum(h, u.x);
        h = hashNum(h, u.z);
        h = hashNum(h, u.yaw * 1024 + u.hp);
        h = hashNum(h, u.fear * 8192 + u.house + 1);
      }
      for (const b of buildings) h = hashNum(h, b.hp * 8192 + b.done);
      for (const st of store) h = hashNum(h, st.supplies * 65536 + st.fuel);
      for (const p of holds) h = hashNum(h, (p.side + 1) * 65536 + p.supplies);
      h = hashNum(h, fleet[0] * 65536 + fleet[1]);
      h = hashNum(h, grip.held[0] * 65536 + grip.held[1]);
      if (quest) h = hashNum(h, goal.done);
      return h;
    },
  };
  return self;
}
export { cellOf, cellX, cellZ, N };
