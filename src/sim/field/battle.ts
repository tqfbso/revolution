// The battle-feel prototype's simulation: a reinforced platoon attacks a defending platoon
// over 1.2 km of fields (docs/ROADMAP.md, "B1 The battle, reinvented"; DECISIONS 007).
//
// The player commands elements (squads, a weapons team, an IFV, mortars, a drone), never
// men. Each element runs a list of steps (move, rush, sneak, fire, hold, assault, smoke),
// any of which may wait for a go-code. Standing orders decide what a squad does by itself on
// contact, under a drone, when pinned and when a man goes down. Fire suppresses first;
// casualties come from men caught moving in the open, from flanks and from high explosive.
// Morale is a state per element and per side; a side that breaks has lost.
//
// Integer millimetres, ticks of 100 ms, a seeded generator: the same orders give the same
// battle in every engine.
import { iatan2, icos, isin, isqrt, TURN } from '../fixed';
import { FNV_OFFSET, hashArray, hashInt } from '../hash';
import { nextInt, seedRng } from '../rng';
import {
  type Cloud,
  coverFrom,
  createFieldMap,
  dist,
  type FieldMap,
  findPath,
  HALF,
  sight,
  T_BUILDING,
  T_CROP,
  T_HEDGE,
  T_ORCHARD,
  T_WOOD,
  typeAt,
} from './map';

export const TICK_HZ = 10;
export const TICK_MS = 100;

// ---- enumerations -------------------------------------------------------------------------

export const SIDE_PLAYER = 0;
export const SIDE_ENEMY = 1;

export const R_RIFLE = 0;
export const R_LMG = 1;
export const R_MARKSMAN = 2;
export const R_AT = 3;
export const R_LEADER = 4;
export const R_MEDIC = 5;
export const R_GPMG = 6;
export const R_ATGM = 7;
export const R_IFV = 8;

export const ST_OK = 0;
export const ST_LIGHT = 1; // lightly wounded, fights on
export const ST_DOWN = 2;
export const ST_DEAD = 3;

export const P_STAND = 0;
export const P_CROUCH = 1;
export const P_PRONE = 2;

export const K_SQUAD = 0;
export const K_WEAPONS = 1;
export const K_IFV = 2;
export const K_MORTAR = 3;
export const K_DRONE = 4;

/** the seven verbs */
export const V_MOVE = 0;
export const V_RUSH = 1;
export const V_SNEAK = 2;
export const V_FIRE = 3;
export const V_HOLD = 4;
export const V_ASSAULT = 5;
export const V_SMOKE = 6;
export const VERBS = ['move', 'rush', 'sneak', 'fire', 'hold', 'assault', 'smoke'] as const;

/** element states, for the cards */
export const E_IDLE = 0;
export const E_MOVING = 1;
export const E_WAITING = 2; // for a go-code
export const E_CONTACT = 3;
export const E_PINNED = 4;
export const E_FROZEN = 5; // a drone overhead
export const E_BROKEN = 6;
export const E_FIRING = 7;
export const E_GONE = 8; // nobody left who can fight
export const E_SHAKEN = 9;

export const PHASE_PLAN = 0;
export const PHASE_FIGHT = 1;
export const PHASE_OVER = 2;

export const RESULT_NONE = 0;
export const RESULT_WON = 1;
export const RESULT_LOST = 2;
export const RESULT_WITHDREW = 3;

export const MORALE_STEADY = 0;
export const MORALE_WAVERING = 1;
export const MORALE_BROKEN = 2;

// Standing orders: six rules per element, each a small choice.
export const RULE_CONTACT = 0; // 0 return fire (halt), 1 keep moving, 2 break contact
export const RULE_FIRE = 1; // 0 at will, 1 return fire only, 2 hold fire
export const RULE_DRONE = 2; // 0 freeze, 1 keep going
export const RULE_WOUNDED = 3; // 0 treat, 1 push on
export const RULE_PINNED = 4; // 0 stay down, 1 pull back
export const RULE_RANGE = 5; // 0 max range, 1 400 m, 2 150 m
export const RULES = 6;
export const PRESETS: Record<'steady' | 'assault' | 'recon', number[]> = {
  steady: [0, 0, 0, 0, 0, 1],
  assault: [1, 0, 1, 1, 0, 1],
  recon: [2, 2, 0, 0, 1, 2],
};

// events, for the client's alerts
export const EV_CONTACT = 1;
export const EV_DOWN = 2;
export const EV_KILLED = 3;
export const EV_PINNED = 4;
export const EV_BROKEN = 5;
export const EV_RALLIED = 6;
export const EV_WAVERING = 7;
export const EV_SIDE_BROKEN = 8;
export const EV_MORTAR_CALLED = 9;
export const EV_MORTAR_LANDING = 10;
export const EV_DRONE_OVER = 11;
export const EV_VEHICLE_HIT = 12;
export const EV_VEHICLE_KILLED = 13;
export const EV_CODE = 14;
export const EV_FLANKED = 15;
export const EV_OBJECTIVE = 16;
export const EV_FALLBACK = 17;
export const EV_SMOKE = 18;
export const EV_STEADY = 19;
export const EV_ARRIVED = 20;

// weapons
export const W_RIFLE = 0;
export const W_LMG = 1;
export const W_GPMG = 2;
export const W_MARKSMAN = 3;
export const W_CANNON = 4;
export const W_RPG = 5;
export const W_ATGM = 6;
export const W_COAX = 7;
export const W_GRENADE = 8;
export const W_MORTAR = 9;

interface Weapon {
  range: number;
  rounds: number;
  cooldown: number;
  /** chance per round per 10,000 at 100 m against a man standing still in the open */
  p0: number;
  /** 2: falls with the square of range (aimed fire), 1: linear (a machine gun's beaten zone) */
  fall: number;
  /** near misses suppress within this radius (mm), by this much per round */
  sr: number;
  sa: number;
}

const WEAPONS: Weapon[] = [
  { range: 450_000, rounds: 2, cooldown: 40, p0: 650, fall: 2, sr: 4_000, sa: 30 },
  { range: 700_000, rounds: 6, cooldown: 35, p0: 260, fall: 1, sr: 6_000, sa: 28 },
  { range: 1_000_000, rounds: 10, cooldown: 28, p0: 240, fall: 1, sr: 9_000, sa: 32 },
  { range: 800_000, rounds: 1, cooldown: 45, p0: 3_500, fall: 2, sr: 2_000, sa: 70 },
  { range: 1_000_000, rounds: 3, cooldown: 40, p0: 0, fall: 1, sr: 0, sa: 0 },
  { range: 300_000, rounds: 1, cooldown: 120, p0: 0, fall: 1, sr: 0, sa: 0 },
  { range: 2_500_000, rounds: 1, cooldown: 150, p0: 0, fall: 1, sr: 0, sa: 0 },
  { range: 800_000, rounds: 8, cooldown: 30, p0: 230, fall: 1, sr: 8_000, sa: 30 },
];

/** knowledge of an enemy man, 0 to KNOW_MAX: heard at HEARD (a rough position), seen at SEEN */
export const HEARD = 25_000;
export const SEEN = 50_000;
export const KNOW_MAX = 100_000;

const SUPP_MAX = 1000;
export const SUPPRESSED = 250;
export const PINNED = 650;

const VIS_EVERY = 8; // ticks between refreshes of one sight pair
const MAX_SIGHT = 1_100_000;

/** speeds, mm per tick: walk, rush, sneak, assault */
const INF_SPEED = [200, 400, 110, 330];
const IFV_SPEED = [500, 900, 250, 700];

/** mortar call to first round, ticks: 60 to 90 s */
const MORTAR_DELAY = 600;
const MORTAR_SPREAD = 300;

// ---- state --------------------------------------------------------------------------------

export interface Step {
  verb: number;
  x: number;
  y: number;
  /** 0 none, 1 to 3 waits for go-code A, B or C */
  code: number;
}

export interface Element {
  id: number;
  side: number;
  kind: number;
  name: string;
  men: number[];
  steps: Step[];
  stepAt: number;
  /** the step at stepAt has been started */
  started: boolean;
  rules: number[];
  /** reference point the men form on */
  ax: number;
  ay: number;
  facing: number; // turns
  path: number[];
  pathAt: number;
  pace: number; // -1 halted, else 0 walk, 1 rush, 2 sneak, 3 assault
  fireX: number;
  fireY: number;
  hasFire: boolean;
  cohesion: number;
  broken: boolean;
  shaken: boolean;
  /** halted by its own drill (contact, drone) until this tick passes quietly */
  drillHalt: boolean;
  /** a player order moves it on under fire until this tick */
  pressOnUntil: number;
  lastContact: number;
  contactSince: number;
  pinnedSince: number;
  lastPullBack: number;
  smoke: number;
  /** mortar: HE and smoke missions left; drone: orbit centre in ax, ay, the drone at dx, dy */
  he: number;
  smokeMissions: number;
  dx: number;
  dy: number;
  /** bearing (turns) of the last fire it took, and when */
  fireFrom: number;
  fireFromTick: number;
  flankedUntil: number;
  /** the state shown on the cards (E_*) */
  state: number;
  /** men lost (down or dead) so far */
  lost: number;
  /** AI: the defensive position it holds and its fallback */
  aiStage: number;
}

export interface Mission {
  side: number;
  el: number;
  kind: number; // 0 HE, 1 smoke
  x: number;
  y: number;
  landTick: number;
  rounds: number;
  spread: number;
}

export interface SmokeCloud extends Cloud {
  until: number;
  born: number;
}

export interface Battle {
  map: FieldMap;
  tick: number;
  phase: number;
  result: number;
  rng: Uint32Array;
  count: number;
  side: Uint8Array;
  el: Int16Array;
  role: Uint8Array;
  x: Int32Array;
  y: Int32Array;
  heading: Int32Array;
  posture: Uint8Array;
  state: Uint8Array;
  supp: Int16Array;
  cooldown: Int16Array;
  target: Int16Array;
  aimTicks: Int16Array;
  firedTick: Int32Array;
  underFireTick: Int32Array;
  moving: Uint8Array; // 0 still, 1 walk, 2 rush, 3 sneak
  sx: Int32Array; // where the man is going
  sy: Int32Array;
  dug: Uint8Array;
  dugFacing: Int32Array;
  health: Int16Array; // vehicles
  rockets: Uint8Array; // RPGs or missiles left
  setup: Int16Array; // GPMG set up, ticks
  downTick: Int32Array;
  treated: Uint8Array;
  treating: Int16Array; // the casualty this man is treating, -1
  treatTicks: Int16Array;
  /** vis[j * count + i]: how well man j sees man i, per mille, refreshed every VIS_EVERY ticks */
  vis: Uint16Array;
  /** know[s * count + i]: what side s knows of man i; lastX/Y where it thinks he is */
  know: Int32Array;
  lastX: Int32Array;
  lastY: Int32Array;
  elements: Element[];
  missions: Mission[];
  clouds: SmokeCloud[];
  /** go-codes fired: index 1 to 3 */
  codes: number[];
  morale: number[]; // per side
  moraleState: number[];
  objectiveTicks: number;
  heldBuildings: number;
  // this tick, for the client
  shots: number[];
  blasts: number[];
  events: number[];
  stats: { down: number[]; killed: number[]; light: number[] };
}

export const SHOT_FIELDS = 8; // sx, sy, ex, ey, weapon, rounds, hits, shooter
export const BLAST_FIELDS = 3; // x, y, weapon
export const EVENT_FIELDS = 5; // type, side, element, x, y

// ---- setup --------------------------------------------------------------------------------

interface ElementSpec {
  side: number;
  kind: number;
  name: string;
  roles: number[];
  x: number;
  y: number;
  facing: number; // degrees, 0 north, clockwise
  dug?: boolean;
  /** spread the men over the buildings or the hedge instead of a line */
  spots?: [number, number][];
}

const m = (v: number) => v * 1000;
const SQUAD = [R_LEADER, R_RIFLE, R_LMG, R_RIFLE, R_AT, R_RIFLE, R_LMG, R_MARKSMAN, R_MEDIC];
const ESQUAD = [R_LEADER, R_RIFLE, R_LMG, R_RIFLE, R_AT, R_RIFLE, R_LMG, R_RIFLE];

function forces(): ElementSpec[] {
  return [
    // the player's reinforced platoon, behind the treeline along the south edge
    { side: 0, kind: K_SQUAD, name: '1st Squad', roles: SQUAD, x: m(-250), y: m(-530), facing: 0 },
    { side: 0, kind: K_SQUAD, name: '2nd Squad', roles: SQUAD, x: m(-60), y: m(-530), facing: 0 },
    { side: 0, kind: K_SQUAD, name: '3rd Squad', roles: SQUAD, x: m(140), y: m(-530), facing: 0 },
    {
      side: 0,
      kind: K_WEAPONS,
      name: 'Weapons',
      roles: [R_GPMG, R_RIFLE, R_ATGM, R_RIFLE],
      x: m(-150),
      y: m(-545),
      facing: 0,
    },
    { side: 0, kind: K_IFV, name: 'IFV', roles: [R_IFV], x: m(40), y: m(-560), facing: 0 },
    { side: 0, kind: K_MORTAR, name: 'Mortars', roles: [], x: m(0), y: m(-700), facing: 0 },
    { side: 0, kind: K_DRONE, name: 'Drone', roles: [], x: m(0), y: m(-520), facing: 0 },
    // the defending platoon
    {
      side: 1,
      kind: K_SQUAD,
      name: 'Outpost',
      roles: ESQUAD,
      x: m(60),
      y: m(155),
      facing: 180,
      dug: true,
      spots: [
        [m(-30), m(156)],
        [m(0), m(157)],
        [m(25), m(157)],
        [m(50), m(158)],
        [m(75), m(158)],
        [m(100), m(158)],
        [m(125), m(158)],
        [m(150), m(158)],
      ],
    },
    {
      side: 1,
      kind: K_SQUAD,
      name: 'Farm',
      roles: ESQUAD,
      x: m(95),
      y: m(265),
      facing: 180,
      spots: [
        [m(55), m(266)],
        [m(64), m(268)],
        [m(52), m(273)],
        [m(122), m(280)],
        [m(136), m(281)],
        [m(128), m(290)],
        [m(138), m(226)],
        [m(143), m(224)],
      ],
    },
    {
      side: 1,
      kind: K_SQUAD,
      name: 'Hamlet',
      roles: ESQUAD,
      x: m(-230),
      y: m(180),
      facing: 160,
      spots: [
        [m(-272), m(148)],
        [m(-267), m(152)],
        [m(-238), m(203)],
        [m(-231), m(205)],
        [m(-236), m(208)],
        [m(-190), m(193)],
        [m(-188), m(198)],
        [m(-193), m(196)],
      ],
    },
    {
      side: 1,
      kind: K_WEAPONS,
      name: 'MG nest',
      roles: [R_GPMG, R_RIFLE, R_RIFLE],
      x: m(-20),
      y: m(205),
      facing: 190,
      dug: true,
      spots: [
        [m(-22), m(203)],
        [m(-16), m(205)],
        [m(-28), m(206)],
      ],
    },
    { side: 1, kind: K_IFV, name: 'Enemy IFV', roles: [R_IFV], x: m(110), y: m(362), facing: 180 },
    { side: 1, kind: K_MORTAR, name: 'Enemy mortars', roles: [], x: m(0), y: m(700), facing: 180 },
    { side: 1, kind: K_DRONE, name: 'Enemy drone', roles: [], x: m(60), y: m(300), facing: 180 },
  ];
}

export function createBattle(seed = 1): Battle {
  const map = createFieldMap();
  const specs = forces();
  const count = specs.reduce((n, s) => n + s.roles.length, 0);
  const b: Battle = {
    map,
    tick: 0,
    phase: PHASE_PLAN,
    result: RESULT_NONE,
    rng: new Uint32Array(1),
    count,
    side: new Uint8Array(count),
    el: new Int16Array(count),
    role: new Uint8Array(count),
    x: new Int32Array(count),
    y: new Int32Array(count),
    heading: new Int32Array(count),
    posture: new Uint8Array(count),
    state: new Uint8Array(count),
    supp: new Int16Array(count),
    cooldown: new Int16Array(count),
    target: new Int16Array(count).fill(-1),
    aimTicks: new Int16Array(count),
    firedTick: new Int32Array(count).fill(-1000),
    underFireTick: new Int32Array(count).fill(-1000),
    moving: new Uint8Array(count),
    sx: new Int32Array(count),
    sy: new Int32Array(count),
    dug: new Uint8Array(count),
    dugFacing: new Int32Array(count),
    health: new Int16Array(count).fill(100),
    rockets: new Uint8Array(count),
    setup: new Int16Array(count),
    downTick: new Int32Array(count).fill(-1),
    treated: new Uint8Array(count),
    treating: new Int16Array(count).fill(-1),
    treatTicks: new Int16Array(count),
    vis: new Uint16Array(count * count),
    know: new Int32Array(2 * count),
    lastX: new Int32Array(2 * count),
    lastY: new Int32Array(2 * count),
    elements: [],
    missions: [],
    clouds: [],
    codes: [0, 0, 0, 0],
    morale: [1000, 900],
    moraleState: [MORALE_STEADY, MORALE_STEADY],
    objectiveTicks: 0,
    heldBuildings: 0,
    shots: [],
    blasts: [],
    events: [],
    stats: { down: [0, 0], killed: [0, 0], light: [0, 0] },
  };
  seedRng(b.rng, seed);
  let i = 0;
  for (const s of specs) {
    const facing = Math.floor(((s.facing % 360) * TURN) / 360);
    const e: Element = {
      id: b.elements.length,
      side: s.side,
      kind: s.kind,
      name: s.name,
      men: [],
      steps: [],
      stepAt: 0,
      started: false,
      rules: s.kind === K_WEAPONS ? [0, 0, 0, 0, 0, 0] : [...PRESETS.steady],
      ax: s.x,
      ay: s.y,
      facing,
      path: [],
      pathAt: 0,
      pace: -1,
      fireX: 0,
      fireY: 0,
      hasFire: false,
      cohesion: s.side === SIDE_PLAYER ? 1000 : 950,
      broken: false,
      shaken: false,
      drillHalt: false,
      pressOnUntil: 0,
      lastContact: -10_000,
      contactSince: -1,
      pinnedSince: -1,
      lastPullBack: -10_000,
      smoke: s.kind === K_SQUAD ? 2 : s.kind === K_IFV ? 1 : 0,
      he: s.kind === K_MORTAR ? (s.side === SIDE_PLAYER ? 4 : 3) : 0,
      smokeMissions: s.kind === K_MORTAR ? (s.side === SIDE_PLAYER ? 2 : 1) : 0,
      dx: s.x,
      dy: s.y,
      fireFrom: 0,
      fireFromTick: -10_000,
      flankedUntil: 0,
      state: E_IDLE,
      lost: 0,
      aiStage: 0,
    };
    // the defenders hold their fire until the attackers are within 400 m
    if (s.side === SIDE_ENEMY) e.rules = [0, 0, 1, 0, 0, 1];
    b.elements.push(e);
    s.roles.forEach((role, k) => {
      e.men.push(i);
      b.side[i] = s.side;
      b.el[i] = e.id;
      b.role[i] = role;
      const [px, py] = s.spots?.[k] ?? lineSlot(s.x, s.y, facing, k, s.roles.length);
      b.x[i] = b.sx[i] = px;
      b.y[i] = b.sy[i] = py;
      b.heading[i] = facing;
      b.posture[i] = P_CROUCH;
      b.dug[i] = s.dug ? 1 : 0;
      b.dugFacing[i] = facing;
      b.rockets[i] = role === R_AT ? 3 : role === R_ATGM ? 3 : role === R_IFV ? 30 : 0;
      i++;
    });
  }
  return b;
}

/** Bearing in turns of the vector (dx, dy): 0 north, clockwise. */
export function bearing(dx: number, dy: number): number {
  return iatan2(dx, dy);
}

function angleDiff(a: number, b: number): number {
  const d = (((a - b) % TURN) + TURN) % TURN;
  return d > TURN / 2 ? TURN - d : d;
}

/** x, y of slot k of n in a line abreast facing `facing`, 6 m apart, every other man 2 m back. */
function lineSlot(ax: number, ay: number, facing: number, k: number, n: number): [number, number] {
  const lateral = (2 * k - (n - 1)) * 3_000;
  const back = k % 2 === 1 ? -2_000 : 0;
  return rot(ax, ay, facing, lateral, back);
}

/** A point at (right, forward) from (ax, ay) facing `facing`. */
function rot(ax: number, ay: number, facing: number, right: number, fwd: number): [number, number] {
  // facing 0 = north (+y); right = +x when facing north
  const s = sinT(facing);
  const c = cosT(facing);
  return [
    ax + Math.trunc((right * c + fwd * s) / 16384),
    ay + Math.trunc((-right * s + fwd * c) / 16384),
  ];
}

// integer trig scaled by 16384 (TRIG_ONE), from fixed.ts
function sinT(a: number) {
  return isin(a);
}
function cosT(a: number) {
  return icos(a);
}

// ---- commands -----------------------------------------------------------------------------

export type Command =
  | { t: 'order'; el: number; verb: number; x: number; y: number; code: number; queue: boolean }
  | { t: 'clear'; el: number }
  | { t: 'rules'; el: number; rules: number[] }
  | { t: 'deploy'; el: number; x: number; y: number }
  | { t: 'code'; code: number }
  | { t: 'go' }
  | { t: 'withdraw' };

export function apply(b: Battle, c: Command, side = SIDE_PLAYER): void {
  if (b.phase === PHASE_OVER) return;
  switch (c.t) {
    case 'order': {
      const e = b.elements[c.el];
      if (!e || e.side !== side || e.broken) return;
      if (!VERBS[c.verb]) return;
      const step: Step = {
        verb: c.verb,
        x: clampMap(c.x),
        y: clampMap(c.y),
        code: c.code >= 1 && c.code <= 3 ? c.code : 0,
      };
      if (c.queue && e.steps.length - e.stepAt < 12) e.steps.push(step);
      else {
        e.steps = [step];
        e.stepAt = 0;
        e.started = false;
        if (step.code === 0 || b.codes[step.code]) stopMoving(e);
      }
      if (b.phase === PHASE_FIGHT) {
        e.drillHalt = false;
        e.pressOnUntil = b.tick + 300;
      }
      break;
    }
    case 'clear': {
      const e = b.elements[c.el];
      if (!e || e.side !== side || e.broken) return;
      e.steps = [];
      e.stepAt = 0;
      e.started = false;
      e.hasFire = false;
      stopMoving(e);
      break;
    }
    case 'rules': {
      const e = b.elements[c.el];
      if (!e || e.side !== side || c.rules.length !== RULES) return;
      e.rules = c.rules.map((v) => (v >= 0 && v <= 2 ? Math.trunc(v) : 0));
      break;
    }
    case 'deploy': {
      const e = b.elements[c.el];
      if (b.phase !== PHASE_PLAN || !e || e.side !== side) return;
      const d = b.map.deploy;
      if (c.x < d.x0 || c.x > d.x1 || c.y < d.y0 || c.y > d.y1) return;
      if (e.kind === K_MORTAR) return;
      e.ax = e.dx = c.x;
      e.ay = e.dy = c.y;
      e.men.forEach((i, k) => {
        const [px, py] = lineSlot(c.x, c.y, e.facing, k, e.men.length);
        b.x[i] = b.sx[i] = px;
        b.y[i] = b.sy[i] = py;
      });
      break;
    }
    case 'code':
      if (b.phase !== PHASE_FIGHT || c.code < 1 || c.code > 3 || b.codes[c.code]) return;
      b.codes[c.code] = 1;
      event(b, EV_CODE, side, c.code, 0, 0);
      break;
    case 'go':
      if (b.phase === PHASE_PLAN) b.phase = PHASE_FIGHT;
      break;
    case 'withdraw':
      if (b.phase === PHASE_FIGHT && side === SIDE_PLAYER) {
        b.phase = PHASE_OVER;
        b.result = RESULT_WITHDREW;
      }
      break;
  }
}

function clampMap(v: number): number {
  const lim = HALF - 5_000;
  const t = Math.trunc(v);
  return t < -lim ? -lim : t > lim ? lim : t;
}

function stopMoving(e: Element) {
  e.path = [];
  e.pathAt = 0;
  e.pace = -1;
}

function event(b: Battle, type: number, side: number, el: number, x: number, y: number) {
  b.events.push(type, side, el, x, y);
}

// ---- the tick -----------------------------------------------------------------------------

export function step(b: Battle, commands: readonly Command[] = []): void {
  b.shots = [];
  b.blasts = [];
  b.events = [];
  for (const c of commands) apply(b, c);
  if (b.phase !== PHASE_FIGHT) return;
  b.tick++;
  for (const e of b.elements) thinkElement(b, e);
  for (let i = 0; i < b.count; i++) moveMan(b, i);
  refreshSight(b);
  spot(b);
  for (let i = 0; i < b.count; i++) fire(b, i);
  missions(b);
  casualtyCare(b);
  suppressionDecay(b);
  morale(b);
  b.clouds = b.clouds.filter((c) => c.until > b.tick);
  for (const c of b.clouds) {
    const age = b.tick - c.born;
    c.r = age >= 50 ? 16_000 : 4_000 + Math.floor((12_000 * age) / 50);
  }
  judge(b);
}

/** Men of the element who can still act. */
function able(b: Battle, i: number): boolean {
  return b.state[i] <= ST_LIGHT;
}

function aliveMen(b: Battle, e: Element): number[] {
  return e.men.filter((i) => able(b, i));
}

// ---- elements: orders, drills, movement ---------------------------------------------------

function thinkElement(b: Battle, e: Element): void {
  if (e.kind === K_MORTAR) {
    runSteps(b, e);
    return;
  }
  if (e.kind === K_DRONE) {
    runSteps(b, e);
    flyDrone(e);
    return;
  }
  const alive = aliveMen(b, e);
  if (alive.length === 0) {
    e.state = E_GONE;
    return;
  }
  if (e.broken) {
    // running for the rear until it steadies
    const ry = e.side === SIDE_PLAYER ? -HALF + 50_000 : HALF - 30_000;
    if (e.pace === -1 && Math.abs(e.ay - ry) > 30_000) {
      e.path = findPath(b.map, e.ax, e.ay, e.ax, ry, e.kind === K_IFV);
      e.pathAt = 0;
      e.pace = 1;
    }
    advance(b, e, alive);
    e.state = E_BROKEN;
    return;
  }
  const inContact = b.tick - e.lastContact < 60;
  const pinnedMen = alive.filter((i) => b.supp[i] >= PINNED).length;
  const pinned = pinnedMen * 2 > alive.length;
  if (pinned && e.pinnedSince < 0) {
    e.pinnedSince = b.tick;
    event(b, EV_PINNED, e.side, e.id, e.ax, e.ay);
  }
  if (!pinned) e.pinnedSince = -1;

  // standing orders
  const pressing = b.tick < e.pressOnUntil;
  if (pinned && e.rules[RULE_PINNED] === 1 && b.tick - e.pinnedSince > 50) pullBack(b, e);
  const droneNear = enemyDroneNear(b, e);
  const frozen =
    droneNear &&
    e.rules[RULE_DRONE] === 0 &&
    !inContact &&
    e.kind !== K_IFV &&
    e.pace !== 3 &&
    !pressing;
  if (e.drillHalt && b.tick - e.lastContact > 200) e.drillHalt = false;

  runSteps(b, e);
  const halted = e.drillHalt || frozen || (pinned && e.pace !== 3) || (e.shaken && e.pace === 3);
  if (!halted) advance(b, e, alive);
  else formHalted(b, e, alive);

  e.state = frozen
    ? E_FROZEN
    : pinned
      ? E_PINNED
      : e.shaken && !inContact
        ? E_SHAKEN
        : inContact
          ? E_CONTACT
          : e.pace >= 0 && !halted
            ? E_MOVING
            : waiting(b, e)
              ? E_WAITING
              : e.hasFire
                ? E_FIRING
                : E_IDLE;
}

function waiting(b: Battle, e: Element): boolean {
  const s = e.steps[e.stepAt];
  return !!s && s.code > 0 && !b.codes[s.code];
}

/** Start and finish steps. */
function runSteps(b: Battle, e: Element): void {
  for (let guard = 0; guard < 4; guard++) {
    const s = e.steps[e.stepAt];
    if (!s) return;
    if (s.code > 0 && !b.codes[s.code]) return;
    if (!e.started) {
      e.started = true;
      startStep(b, e, s);
    }
    if (e.pace >= 0 && e.kind !== K_MORTAR && e.kind !== K_DRONE) return; // still on the way
    e.stepAt++;
    e.started = false;
  }
}

function startStep(b: Battle, e: Element, s: Step): void {
  if (e.kind === K_MORTAR) {
    callMission(b, e, s);
    return;
  }
  if (e.kind === K_DRONE) {
    e.ax = s.x;
    e.ay = s.y;
    return;
  }
  switch (s.verb) {
    case V_MOVE:
    case V_RUSH:
    case V_SNEAK:
    case V_ASSAULT:
      e.path = findPath(b.map, e.ax, e.ay, s.x, s.y, e.kind === K_IFV);
      e.pathAt = 0;
      e.pace = s.verb === V_MOVE ? 0 : s.verb === V_RUSH ? 1 : s.verb === V_SNEAK ? 2 : 3;
      if (s.verb !== V_ASSAULT) e.hasFire = false;
      else {
        e.hasFire = true;
        e.fireX = s.x;
        e.fireY = s.y;
      }
      e.drillHalt = false;
      break;
    case V_FIRE:
      e.hasFire = true;
      e.fireX = s.x;
      e.fireY = s.y;
      e.facing = bearing(s.x - e.ax, s.y - e.ay);
      stopMoving(e);
      break;
    case V_HOLD:
      e.hasFire = false;
      e.facing = bearing(s.x - e.ax, s.y - e.ay);
      stopMoving(e);
      e.drillHalt = false;
      for (const i of e.men) settle(b, e, i, true);
      break;
    case V_SMOKE:
      throwSmoke(b, e, s.x, s.y);
      break;
  }
}

function throwSmoke(b: Battle, e: Element, x: number, y: number): void {
  if (e.smoke <= 0) return;
  // a squad throws as far as 40 m, an IFV's launchers put it 30 m out toward the point
  const reach = e.kind === K_IFV ? 35_000 : 40_000;
  const d = dist(e.ax, e.ay, x, y);
  let tx = x;
  let ty = y;
  if (d > reach) {
    tx = e.ax + Math.trunc(((x - e.ax) * reach) / d);
    ty = e.ay + Math.trunc(((y - e.ay) * reach) / d);
  }
  e.smoke--;
  addCloud(b, tx, ty, 600);
  if (e.kind === K_IFV) {
    const f = bearing(x - e.ax, y - e.ay);
    const [lx, ly] = rot(tx, ty, f, -14_000, 0);
    const [rx, ry] = rot(tx, ty, f, 14_000, 0);
    addCloud(b, lx, ly, 600);
    addCloud(b, rx, ry, 600);
  }
  event(b, EV_SMOKE, e.side, e.id, tx, ty);
}

function addCloud(b: Battle, x: number, y: number, ticks: number): void {
  b.clouds.push({ x, y, r: 4_000, born: b.tick, until: b.tick + ticks });
  b.blasts.push(x, y, -1);
}

function pullBack(b: Battle, e: Element): void {
  if (b.tick - e.lastPullBack < 300) return;
  e.lastPullBack = b.tick;
  // 70 m away from where the fire comes from
  const away = (e.fireFrom + TURN / 2) % TURN;
  const [tx, ty] = rot(e.ax, e.ay, away, 0, 70_000);
  // back out, then the rest of the plan (whatever waits for a go-code still waits)
  const rest = e.steps.slice(e.stepAt + (e.started ? 1 : 0));
  e.steps = [
    { verb: V_RUSH, x: clampMap(tx), y: clampMap(ty), code: 0 },
    { verb: V_HOLD, x: e.ax, y: e.ay, code: 0 },
    ...rest,
  ];
  e.stepAt = 0;
  e.started = false;
  e.drillHalt = false;
  e.hasFire = false;
  e.pressOnUntil = b.tick + 150;
  event(b, EV_FALLBACK, e.side, e.id, e.ax, e.ay);
}

function enemyDroneNear(b: Battle, e: Element): boolean {
  for (const d of b.elements)
    if (d.kind === K_DRONE && d.side !== e.side && dist(d.dx, d.dy, e.ax, e.ay) < 170_000)
      return true;
  return false;
}

/** Move the element's reference point along its path and its men with it. */
function advance(b: Battle, e: Element, alive: number[]): void {
  if (e.pace < 0 || e.pathAt >= e.path.length) {
    if (e.pace >= 0) {
      // arrived
      const verb = e.steps[e.stepAt]?.verb;
      e.pace = -1;
      e.path = [];
      if (verb === V_ASSAULT) e.hasFire = false;
      if (e.side === SIDE_PLAYER) event(b, EV_ARRIVED, e.side, e.id, e.ax, e.ay);
      for (const i of e.men) settle(b, e, i, true);
    }
    formHalted(b, e, alive);
    return;
  }
  const vehicle = e.kind === K_IFV;
  let speed = (vehicle ? IFV_SPEED : INF_SPEED)[e.pace];
  if (e.kind === K_WEAPONS && e.pace === 1) speed = 220; // the gun and missiles are heavy
  if (e.shaken) speed = Math.trunc((speed * 3) / 4);
  if (!vehicle) {
    // wait for the men to keep up
    let lag = 0;
    let n = 0;
    for (const i of alive) {
      if (b.treating[i] >= 0) continue;
      lag += dist(b.x[i], b.y[i], b.sx[i], b.sy[i]);
      n++;
    }
    if (n > 0 && lag / n > 14_000) speed = Math.trunc(speed / 4);
  }
  let left = speed;
  while (left > 0 && e.pathAt < e.path.length) {
    const tx = e.path[e.pathAt];
    const ty = e.path[e.pathAt + 1];
    const d = dist(e.ax, e.ay, tx, ty);
    if (d > 0) e.facing = bearing(tx - e.ax, ty - e.ay);
    if (d <= left) {
      e.ax = tx;
      e.ay = ty;
      e.pathAt += 2;
      left -= d;
    } else {
      e.ax += Math.trunc(((tx - e.ax) * left) / d);
      e.ay += Math.trunc(((ty - e.ay) * left) / d);
      left = 0;
    }
  }
  const mv = e.pace === 1 ? 2 : e.pace === 2 ? 3 : e.pace === 3 ? 2 : 1;
  e.men.forEach((i, k) => {
    if (!able(b, i) || b.treating[i] >= 0) return;
    if (vehicle) {
      b.sx[i] = e.ax;
      b.sy[i] = e.ay;
    } else {
      const [px, py] = lineSlot(e.ax, e.ay, e.facing, k, e.men.length);
      b.sx[i] = px;
      b.sy[i] = py;
    }
    b.moving[i] = mv;
  });
}

/** A halted element: men hold the spots they took. */
function formHalted(b: Battle, e: Element, alive: number[]): void {
  for (const i of alive) {
    if (b.treating[i] >= 0) continue;
    if ((b.tick + i) % 50 === 0) settle(b, e, i, false);
  }
}

/**
 * Pick where a halted man goes: the best cover within about 12 m of his place in the line,
 * against where the threat is (the last fire, or the way the element faces).
 */
function settle(b: Battle, e: Element, i: number, fresh: boolean): void {
  if (!able(b, i) || e.kind === K_IFV) {
    if (e.kind === K_IFV) {
      b.sx[i] = e.ax;
      b.sy[i] = e.ay;
    }
    return;
  }
  const k = e.men.indexOf(i);
  // garrisons keep their spots
  if (!fresh && typeAt(b.map, b.sx[i], b.sy[i]) === T_BUILDING) return;
  const [bx, by] = lineSlot(e.ax, e.ay, e.facing, k, e.men.length);
  const threat =
    b.tick - e.fireFromTick < 300
      ? e.fireFrom
      : e.hasFire
        ? bearing(e.fireX - e.ax, e.fireY - e.ay)
        : e.facing;
  const [tx, ty] = rot(bx, by, threat, 0, 200_000);
  // look 10 m round; if nothing there covers him, as far as 25 m
  const near = searchCover(b, e, i, bx, by, tx, ty, 10_000);
  const pick = near[2] < 300 ? searchCover(b, e, i, bx, by, tx, ty, 25_000) : near;
  const px = pick[0];
  const py = pick[1];
  b.sx[i] = px;
  b.sy[i] = py;
}

function searchCover(
  b: Battle,
  e: Element,
  i: number,
  bx: number,
  by: number,
  tx: number,
  ty: number,
  r: number,
): [number, number, number] {
  let best = -1_000_000;
  let res: [number, number, number] = [bx, by, 0];
  for (let dy = -r; dy <= r; dy += 5_000)
    for (let dx = -r; dx <= r; dx += 5_000) {
      const cx = bx + dx;
      const cy = by + dy;
      const cover = coverFrom(b.map, cx, cy, tx, ty);
      const d = isqrt(dx * dx + dy * dy);
      if (d > r) continue;
      // spots near a mate are worse: men do not bunch
      let crowd = 0;
      for (const j of e.men)
        if (j !== i && able(b, j) && dist(b.sx[j], b.sy[j], cx, cy) < 3_000) crowd += 200;
      const score = cover * 2 - Math.trunc(d / 50) - crowd;
      if (score > best) {
        best = score;
        res = [cx, cy, cover];
      }
    }
  return res;
}

function moveMan(b: Battle, i: number): void {
  if (!able(b, i)) return;
  const e = b.elements[b.el[i]];
  const vehicle = b.role[i] === R_IFV;
  // treating a casualty: go to him first
  if (b.treating[i] >= 0) {
    const c = b.treating[i];
    b.sx[i] = b.x[c];
    b.sy[i] = b.y[c] - 1_000;
  }
  const d = dist(b.x[i], b.y[i], b.sx[i], b.sy[i]);
  const pinned = b.supp[i] >= PINNED && e.pace !== 3;
  let speed = vehicle ? IFV_SPEED[Math.max(0, e.pace)] : INF_SPEED[Math.max(0, e.pace)];
  if (e.pace < 0) speed = vehicle ? IFV_SPEED[0] : INF_SPEED[0];
  if (!vehicle) speed = Math.trunc((speed * 14) / 10);
  if (b.state[i] === ST_LIGHT) speed = Math.trunc((speed * 6) / 10);
  if (pinned && b.treating[i] < 0) speed = Math.trunc(speed / 6); // crawls
  if (b.supp[i] >= SUPPRESSED && e.pace === 0) speed = Math.trunc(speed / 2);
  if (d > 600 && speed > 0) {
    const s = Math.min(d, speed);
    b.x[i] += Math.trunc(((b.sx[i] - b.x[i]) * s) / d);
    b.y[i] += Math.trunc(((b.sy[i] - b.y[i]) * s) / d);
    if (b.target[i] < 0 || vehicle) b.heading[i] = bearing(b.sx[i] - b.x[i], b.sy[i] - b.y[i]);
    if (b.moving[i] === 0) b.moving[i] = e.pace === 1 || e.pace === 3 ? 2 : e.pace === 2 ? 3 : 1;
    b.dug[i] = b.dug[i] && d < 3_000 ? 1 : 0;
    b.setup[i] = 0;
  } else {
    b.moving[i] = 0;
    if (b.setup[i] < 1000) b.setup[i]++;
  }
  // posture
  if (vehicle) {
    b.posture[i] = P_STAND;
    return;
  }
  const inBuilding = typeAt(b.map, b.x[i], b.y[i]) === T_BUILDING;
  if (b.moving[i] !== 0) {
    b.posture[i] = pinned ? P_PRONE : b.moving[i] === 3 ? P_CROUCH : P_STAND;
  } else if (inBuilding) {
    b.posture[i] = P_CROUCH;
  } else if (b.supp[i] >= SUPPRESSED || b.tick - b.underFireTick[i] < 100) {
    b.posture[i] = P_PRONE;
  } else if (e.state === E_FROZEN || e.state === E_CONTACT || b.dug[i]) {
    b.posture[i] = b.dug[i] ? P_CROUCH : P_PRONE;
  } else {
    b.posture[i] = P_CROUCH;
  }
  if (b.role[i] === R_GPMG && b.moving[i] === 0) b.posture[i] = P_PRONE;
}

// ---- drones -------------------------------------------------------------------------------

const DRONE_SPEED = 1_300; // mm per tick
const DRONE_ORBIT = 60_000;
export const DRONE_FOOTPRINT = 140_000;

function flyDrone(e: Element): void {
  // circle the orbit centre (ax, ay)
  const d = dist(e.dx, e.dy, e.ax, e.ay);
  let tx: number;
  let ty: number;
  if (d > DRONE_ORBIT + 10_000) {
    tx = e.ax;
    ty = e.ay;
  } else {
    const a = (bearing(e.dx - e.ax, e.dy - e.ay) + TURN / 12) % TURN;
    [tx, ty] = rot(e.ax, e.ay, a, 0, DRONE_ORBIT);
  }
  const dd = dist(e.dx, e.dy, tx, ty);
  if (dd > 0) {
    const s = Math.min(dd, DRONE_SPEED);
    e.dx += Math.trunc(((tx - e.dx) * s) / dd);
    e.dy += Math.trunc(((ty - e.dy) * s) / dd);
  }
  e.state = d > DRONE_ORBIT + 10_000 ? E_MOVING : E_IDLE;
}

// ---- sight and spotting -------------------------------------------------------------------

function eyeHeight(b: Battle, i: number): number {
  if (b.role[i] === R_IFV) return 2_600;
  return b.posture[i] === P_STAND ? 1_650 : b.posture[i] === P_CROUCH ? 1_050 : 400;
}

function bodyHeight(b: Battle, i: number): number {
  if (b.role[i] === R_IFV) return 1_600;
  return b.posture[i] === P_STAND ? 1_200 : b.posture[i] === P_CROUCH ? 750 : 250;
}

function refreshSight(b: Battle): void {
  const n = b.count;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      if (b.side[i] === b.side[j]) continue;
      if ((j * 7 + i + b.tick) % VIS_EVERY !== 0) continue;
      const k = j * n + i;
      if (b.state[j] >= ST_DOWN || b.state[i] === ST_DEAD) {
        b.vis[k] = 0;
        continue;
      }
      const d = dist(b.x[j], b.y[j], b.x[i], b.y[i]);
      b.vis[k] =
        d > MAX_SIGHT
          ? 0
          : sight(
              b.map,
              b.x[j],
              b.y[j],
              eyeHeight(b, j),
              b.x[i],
              b.y[i],
              bodyHeight(b, i),
              b.clouds,
            );
    }
  }
}

/** How many ticks a man watching takes to pick out this man (before sight and distance). */
function concealment(b: Battle, i: number): number {
  let mult =
    b.role[i] === R_IFV
      ? 25
      : b.posture[i] === P_STAND
        ? 50
        : b.posture[i] === P_CROUCH
          ? 100
          : 260;
  const mv = b.moving[i];
  if (mv === 1) mult = Math.trunc((mult * 40) / 100);
  else if (mv === 2) mult = Math.trunc((mult * 25) / 100);
  else if (mv === 3) mult = Math.trunc((mult * 80) / 100);
  if (b.tick - b.firedTick[i] < 30) mult = Math.trunc((mult * 12) / 100);
  if (b.role[i] !== R_IFV) {
    const t = typeAt(b.map, b.x[i], b.y[i]);
    if (t === T_CROP && b.posture[i] === P_PRONE) mult *= 2;
    else if (t === T_HEDGE || t === T_WOOD || t === T_ORCHARD) mult = Math.trunc((mult * 18) / 10);
    else if (t === T_BUILDING) mult = Math.trunc((mult * 15) / 10);
    if (b.dug[i]) mult = Math.trunc((mult * 15) / 10);
  }
  return Math.max(4, mult);
}

function spot(b: Battle): void {
  const n = b.count;
  for (let s = 0; s < 2; s++) {
    // the side's drone, if any
    const drone = b.elements.find((e) => e.kind === K_DRONE && e.side === s);
    for (let i = 0; i < n; i++) {
      if (b.side[i] === s) continue;
      const k = s * n + i;
      if (b.state[i] === ST_DEAD) {
        b.know[k] = Math.max(0, b.know[k] - 400);
        continue;
      }
      const conceal = concealment(b, i);
      let rate = 0;
      let top = 0;
      for (let j = 0; j < n; j++) {
        if (b.side[j] !== s || b.state[j] >= ST_DOWN) continue;
        const v = b.vis[j * n + i];
        if (v === 0) continue;
        const dm = Math.trunc(dist(b.x[j], b.y[j], b.x[i], b.y[i]) / 1000);
        let ticks = Math.trunc(((30 + Math.trunc((dm * 45) / 100)) * conceal) / 100);
        if (b.supp[j] >= PINNED) ticks *= 3;
        else if (b.supp[j] >= SUPPRESSED) ticks = Math.trunc((ticks * 3) / 2);
        if (b.role[j] === R_IFV || b.role[j] === R_MARKSMAN) ticks = Math.trunc((ticks * 6) / 10);
        const r = Math.trunc((SEEN * v) / 1000 / Math.max(1, ticks));
        rate += r;
        if (r > top) top = r;
      }
      if (drone && b.role[i] !== R_IFV) {
        const dd = dist(drone.dx, drone.dy, b.x[i], b.y[i]);
        if (dd < DRONE_FOOTPRINT) {
          const t = typeAt(b.map, b.x[i], b.y[i]);
          const v = t === T_BUILDING ? 0 : t === T_WOOD ? 150 : t === T_ORCHARD ? 600 : 1000;
          let ticks = 40;
          if (b.moving[i] === 0) ticks = b.posture[i] === P_PRONE ? 160 : 80;
          if (t === T_CROP && b.posture[i] === P_PRONE && b.moving[i] === 0) ticks = 400;
          if (b.tick - b.firedTick[i] < 30) ticks = 15;
          const r = Math.trunc((SEEN * v) / 1000 / ticks);
          rate += r;
          if (r > top) top = r;
        }
      } else if (drone && b.role[i] === R_IFV) {
        if (dist(drone.dx, drone.dy, b.x[i], b.y[i]) < DRONE_FOOTPRINT) {
          rate += SEEN / 20;
          top = Math.max(top, SEEN / 20);
        }
      }
      if (rate > top * 3) rate = top * 3;
      if (rate > 0) {
        b.know[k] = Math.min(KNOW_MAX, b.know[k] + rate);
        if (b.know[k] >= SEEN) {
          b.lastX[k] = b.x[i];
          b.lastY[k] = b.y[i];
        }
      } else {
        b.know[k] = Math.max(0, b.know[k] - (b.know[k] > SEEN ? 300 : 80));
      }
    }
  }
}

/** A shot is heard: the other side learns roughly where the shooter is. */
function heard(b: Battle, i: number): void {
  const s = 1 - b.side[i];
  const k = s * b.count + i;
  if (b.know[k] >= SEEN) return;
  // the nearest listener sets how rough the guess is
  let near = 2_000_000;
  for (let j = 0; j < b.count; j++)
    if (b.side[j] === s && able(b, j)) near = Math.min(near, dist(b.x[j], b.y[j], b.x[i], b.y[i]));
  if (near > 1_300_000) return;
  const err = Math.trunc(near / 12);
  if (b.know[k] < HEARD + 5_000) {
    b.know[k] = HEARD + 5_000;
    b.lastX[k] = b.x[i] + (err > 0 ? nextInt(b.rng, 2 * err + 1) - err : 0);
    b.lastY[k] = b.y[i] + (err > 0 ? nextInt(b.rng, 2 * err + 1) - err : 0);
  } else {
    b.know[k] = Math.min(SEEN - 1, b.know[k] + 1_500);
  }
}

export function knows(b: Battle, s: number, i: number): number {
  return b.know[s * b.count + i];
}

// ---- fire ---------------------------------------------------------------------------------

function weaponOf(b: Battle, i: number): number {
  switch (b.role[i]) {
    case R_LMG:
      return W_LMG;
    case R_GPMG:
      return W_GPMG;
    case R_MARKSMAN:
      return W_MARKSMAN;
    case R_IFV:
      return W_COAX;
    default:
      return W_RIFLE;
  }
}

function fire(b: Battle, i: number): void {
  if (!able(b, i) || b.treating[i] >= 0) return;
  if (b.target[i] >= 0 && b.aimTicks[i] < 1000) b.aimTicks[i]++;
  if (b.cooldown[i] > 0) {
    b.cooldown[i]--;
    return;
  }
  const e = b.elements[b.el[i]];
  if (e.broken) return;
  const s = b.side[i];
  const n = b.count;
  const vehicle = b.role[i] === R_IFV;
  // anti-armour first: an RPG or missile at an enemy vehicle in reach
  if ((b.role[i] === R_AT || b.role[i] === R_ATGM) && b.rockets[i] > 0 && b.moving[i] === 0) {
    const wpn = b.role[i] === R_AT ? W_RPG : W_ATGM;
    for (let t = 0; t < n; t++) {
      if (b.role[t] !== R_IFV || b.side[t] === s || b.state[t] === ST_DEAD) continue;
      if (b.know[s * n + t] < SEEN || b.vis[i * n + t] < 300) continue;
      const d = dist(b.x[i], b.y[i], b.x[t], b.y[t]);
      if (d > WEAPONS[wpn].range) continue;
      fireAntiArmour(b, i, t, wpn, d);
      return;
    }
  }
  if (e.rules[RULE_FIRE] === 2 && e.pace !== 3) {
    // hold fire, unless an enemy is close or the element is being fired upon now
    if (b.tick - e.fireFromTick > 30 && !enemyClose(b, i, 60_000)) return;
  }
  let w = weaponOf(b, i);
  if (w === W_GPMG && b.setup[i] < 40) w = W_RIFLE; // the gun is not set up yet
  const wp = WEAPONS[w];
  let range = wp.range;
  if (e.rules[RULE_RANGE] === 1) range = Math.min(range, 400_000);
  if (e.rules[RULE_RANGE] === 2) range = Math.min(range, 150_000);
  // keep the target while it can be seen
  let t = b.target[i];
  if (t >= 0 && (b.state[t] >= ST_DOWN || b.know[s * n + t] < SEEN || b.vis[i * n + t] < 150))
    t = -1;
  if (t >= 0 && dist(b.x[i], b.y[i], b.x[t], b.y[t]) > range) t = -1;
  const returnOnly = e.rules[RULE_FIRE] === 1 && b.tick - e.fireFromTick > 50;
  if (t < 0) {
    let best = 0x7fffffff;
    for (let c = 0; c < n; c++) {
      if (b.side[c] === s || b.state[c] >= ST_DOWN || b.role[c] === R_IFV) continue;
      if (b.know[s * n + c] < SEEN || b.vis[i * n + c] < 150) continue;
      if (returnOnly && b.tick - b.firedTick[c] > 50) continue;
      const d = dist(b.x[i], b.y[i], b.x[c], b.y[c]);
      if (d > range) continue;
      // nearer first; the one his element fires at first of all
      let score = d;
      if (e.hasFire && dist(b.x[c], b.y[c], e.fireX, e.fireY) < 25_000) score -= 500_000;
      if (score < best) {
        best = score;
        t = c;
      }
    }
  }
  if (t !== b.target[i]) {
    b.target[i] = t;
    b.aimTicks[i] = 0;
  }
  let ax: number;
  let ay: number;
  let area = false;
  if (t >= 0) {
    ax = b.x[t];
    ay = b.y[t];
  } else if (e.hasFire && !returnOnly) {
    // area fire at the point the player gave
    const d = dist(b.x[i], b.y[i], e.fireX, e.fireY);
    if (d > wp.range) return;
    if ((b.tick + i) % 4 !== 0) return;
    if (sight(b.map, b.x[i], b.y[i], eyeHeight(b, i), e.fireX, e.fireY, 1_500, b.clouds) < 200)
      return;
    ax = e.fireX + nextInt(b.rng, 12_001) - 6_000;
    ay = e.fireY + nextInt(b.rng, 12_001) - 6_000;
    area = true;
  } else {
    // fire at a heard contact's rough position, if in reach and his fire is free
    if (e.rules[RULE_FIRE] !== 0 || (b.tick + i) % 10 !== 0) return;
    let c = -1;
    let best = 0x7fffffff;
    for (let k = 0; k < n; k++) {
      if (b.side[k] === s || b.state[k] >= ST_DOWN) continue;
      const kn = b.know[s * n + k];
      if (kn < HEARD || kn >= SEEN || b.tick - b.firedTick[k] > 60) continue;
      const d = dist(b.x[i], b.y[i], b.lastX[s * n + k], b.lastY[s * n + k]);
      if (d < best && d < range) {
        best = d;
        c = k;
      }
    }
    if (c < 0) return;
    ax = b.lastX[s * n + c] + nextInt(b.rng, 16_001) - 8_000;
    ay = b.lastY[s * n + c] + nextInt(b.rng, 16_001) - 8_000;
    if (sight(b.map, b.x[i], b.y[i], eyeHeight(b, i), ax, ay, 1_500, b.clouds) < 200) return;
    area = true;
  }
  b.heading[i] = bearing(ax - b.x[i], ay - b.y[i]);
  const d = dist(b.x[i], b.y[i], ax, ay);
  // the IFV's cannon for men in buildings or far off, while its rounds last; else the coax
  if (vehicle && b.rockets[i] > 0 && (d > 350_000 || typeAt(b.map, ax, ay) === T_BUILDING)) {
    b.rockets[i]--;
    fireCannon(b, i, ax, ay);
    return;
  }
  let cd = wp.cooldown;
  if (b.supp[i] >= PINNED) cd *= 4;
  else if (b.supp[i] >= SUPPRESSED) cd *= 2;
  b.cooldown[i] = cd + nextInt(b.rng, 1 + Math.trunc(cd / 3));
  if (b.supp[i] >= PINNED && nextInt(b.rng, 2) === 0) return; // keeps his head down
  b.firedTick[i] = b.tick;
  heard(b, i);
  let rounds = wp.rounds;
  if (area) rounds = Math.max(1, rounds - (w === W_RIFLE ? 1 : 2));
  // chance per round, per million
  let p = 0;
  if (t >= 0 && !area) {
    const dm = Math.max(30, Math.trunc(d / 1000));
    const f = Math.min(
      3000,
      wp.fall === 2 ? Math.trunc(10_000_000 / (dm * dm)) : Math.trunc(100_000 / dm),
    );
    p = Math.trunc((wp.p0 * f) / 10);
    p = Math.trunc((p * [1000, 650, 330][b.posture[t]]) / 1000);
    if (b.moving[t] === 2) p = Math.trunc((p * 7) / 10);
    p = Math.trunc((p * (1000 - protection(b, t, b.x[i], b.y[i]))) / 1000);
    p = Math.trunc((p * Math.min(1000, 400 + b.aimTicks[i] * 20)) / 1000);
    if (b.supp[i] >= PINNED) p = Math.trunc(p / 5);
    else if (b.supp[i] >= SUPPRESSED) p = Math.trunc(p / 2);
    if (b.moving[i] !== 0) p = Math.trunc((p * 35) / 100);
    if (b.state[i] === ST_LIGHT) p = Math.trunc((p * 7) / 10);
    if (b.vis[i * n + t] < 600) p = Math.trunc((p * b.vis[i * n + t]) / 600);
  }
  let hits = 0;
  for (let r = 0; r < rounds; r++) if (p > 0 && nextInt(b.rng, 1_000_000) < p) hits++;
  let ex = ax;
  let ey = ay;
  if (hits === 0) {
    ex += nextInt(b.rng, 8_001) - 4_000;
    ey += nextInt(b.rng, 8_001) - 4_000;
  }
  b.shots.push(b.x[i], b.y[i], ex, ey, w, rounds, hits, i);
  suppressAround(b, i, ax, ay, wp.sr, wp.sa * rounds);
  for (let h = 0; h < hits; h++) if (b.state[t] <= ST_LIGHT) wound(b, t, i, false);
}

/** Cover against a round from (sx, sy), with a dug-in man's hole facing one way. */
function protection(b: Battle, t: number, sx: number, sy: number): number {
  let c = coverFrom(b.map, b.x[t], b.y[t], sx, sy);
  if (b.dug[t]) {
    const off = angleDiff(bearing(sx - b.x[t], sy - b.y[t]), b.dugFacing[t]);
    c = Math.max(c, off < TURN / 5 ? 750 : 300);
  }
  return c;
}

function enemyClose(b: Battle, i: number, r: number): boolean {
  const s = b.side[i];
  for (let c = 0; c < b.count; c++)
    if (
      b.side[c] !== s &&
      b.state[c] <= ST_LIGHT &&
      b.know[s * b.count + c] >= SEEN &&
      dist(b.x[i], b.y[i], b.x[c], b.y[c]) < r
    )
      return true;
  return false;
}

/** Rounds landing about (x, y) suppress every enemy of the shooter near it. */
function suppressAround(
  b: Battle,
  shooter: number,
  x: number,
  y: number,
  r: number,
  amount: number,
) {
  const s = b.side[shooter];
  for (let k = 0; k < b.count; k++) {
    if (b.side[k] === s || b.state[k] >= ST_DOWN || b.role[k] === R_IFV) continue;
    const d = dist(b.x[k], b.y[k], x, y);
    if (d > r * 2) continue;
    b.underFireTick[k] = b.tick;
    noteFire(b, k, shooter);
    let a = d <= r ? amount : Math.trunc(amount / 3);
    const cover = protection(b, k, b.x[shooter], b.y[shooter]);
    a = Math.trunc((a * (1000 - Math.trunc(cover / 2))) / 1000);
    if (b.posture[k] === P_PRONE) a = Math.trunc((a * 8) / 10);
    b.supp[k] = Math.min(SUPP_MAX, b.supp[k] + a);
  }
}

/** The element of man k learns it is under fire, and from where. */
function noteFire(b: Battle, k: number, shooter: number): void {
  const e = b.elements[b.el[k]];
  const from = bearing(b.x[shooter] - e.ax, b.y[shooter] - e.ay);
  // fire from well off the way it faces, or from two directions far apart at once: flanked
  const offFront = angleDiff(from, e.facing) > (TURN * 100) / 360;
  const twoWays = b.tick - e.fireFromTick < 100 && angleDiff(from, e.fireFrom) > (TURN * 100) / 360;
  if ((offFront || twoWays) && e.kind !== K_IFV && b.tick > e.flankedUntil) {
    e.flankedUntil = b.tick + 150;
    event(b, EV_FLANKED, e.side, e.id, e.ax, e.ay);
  }
  if (b.tick - e.fireFromTick > 100 || angleDiff(from, e.facing) < TURN / 6) e.fireFrom = from;
  e.fireFromTick = b.tick;
  contact(b, e);
}

/** The element is in contact: start its drill once. */
function contact(b: Battle, e: Element): void {
  const fresh = b.tick - e.lastContact > 300;
  e.lastContact = b.tick;
  if (fresh) {
    e.contactSince = b.tick;
    event(b, EV_CONTACT, e.side, e.id, e.ax, e.ay);
  }
  if (!fresh || e.pace < 0 || e.pace === 3 || b.tick < e.pressOnUntil || e.kind === K_IFV) return;
  const rule = e.rules[RULE_CONTACT];
  if (rule === 0 && !e.drillHalt) {
    e.drillHalt = true;
    for (const i of e.men) settle(b, e, i, false);
  } else if (rule === 2) pullBack(b, e);
}

function fireAntiArmour(b: Battle, i: number, t: number, w: number, d: number): void {
  b.rockets[i]--;
  b.cooldown[i] = WEAPONS[w].cooldown;
  b.firedTick[i] = b.tick;
  heard(b, i);
  b.heading[i] = bearing(b.x[t] - b.x[i], b.y[t] - b.y[i]);
  let p: number;
  if (w === W_ATGM) p = 850;
  else p = d < 100_000 ? 650 : Math.max(150, 650 - Math.trunc(((d - 100_000) * 500) / 200_000));
  if (b.moving[t] !== 0) p = Math.trunc((p * 8) / 10);
  const hit = nextInt(b.rng, 1000) < p;
  const ex = hit ? b.x[t] : b.x[t] + nextInt(b.rng, 16_001) - 8_000;
  const ey = hit ? b.y[t] : b.y[t] + nextInt(b.rng, 16_001) - 8_000;
  b.shots.push(b.x[i], b.y[i], ex, ey, w, 1, hit ? 1 : 0, i);
  b.blasts.push(ex, ey, w);
  if (hit) damageVehicle(b, t, w === W_ATGM ? 100 : 55);
}

function damageVehicle(b: Battle, t: number, amount: number): void {
  b.health[t] -= amount;
  const e = b.elements[b.el[t]];
  if (b.health[t] <= 0) {
    b.health[t] = 0;
    b.state[t] = ST_DEAD;
    b.stats.killed[b.side[t]]++;
    e.lost++;
    b.morale[b.side[t]] -= 150;
    event(b, EV_VEHICLE_KILLED, b.side[t], e.id, b.x[t], b.y[t]);
    b.blasts.push(b.x[t], b.y[t], W_MORTAR);
  } else event(b, EV_VEHICLE_HIT, b.side[t], e.id, b.x[t], b.y[t]);
}

function fireCannon(b: Battle, i: number, ax: number, ay: number): void {
  const d = dist(b.x[i], b.y[i], ax, ay);
  b.cooldown[i] = WEAPONS[W_CANNON].cooldown + nextInt(b.rng, 10);
  b.firedTick[i] = b.tick;
  heard(b, i);
  // the coax at close men in the open, the cannon at the rest
  const err = Math.max(2_000, Math.trunc(d / 60));
  for (let r = 0; r < 3; r++) {
    const ex = ax + nextInt(b.rng, 2 * err + 1) - err;
    const ey = ay + nextInt(b.rng, 2 * err + 1) - err;
    b.shots.push(b.x[i], b.y[i], ex, ey, W_CANNON, 1, 0, i);
    blast(b, ex, ey, W_CANNON, i);
  }
}

/** High explosive at (x, y). */
function blast(b: Battle, x: number, y: number, w: number, by: number): void {
  b.blasts.push(x, y, w);
  const r = w === W_MORTAR ? 16_000 : w === W_GRENADE ? 6_000 : w === W_RPG ? 5_000 : 4_000;
  const base = w === W_MORTAR ? 500 : w === W_GRENADE ? 550 : 500;
  const bySide = by >= 0 ? b.side[by] : -1;
  const shaken = new Set<number>();
  for (let k = 0; k < b.count; k++) {
    if (b.state[k] === ST_DEAD) continue;
    const d = dist(b.x[k], b.y[k], x, y);
    if (b.role[k] === R_IFV) {
      if (w === W_CANNON && d < 2_500 && bySide !== b.side[k]) damageVehicle(b, k, 35);
      continue;
    }
    if (d > r * 4) continue;
    if (b.state[k] <= ST_LIGHT) {
      const add = d < r * 2 ? 600 : 250;
      b.supp[k] = Math.min(SUPP_MAX, b.supp[k] + add);
      b.underFireTick[k] = b.tick;
      if (by >= 0 && b.side[k] !== bySide) noteFire(b, k, by);
      if (d < r * 2 && !shaken.has(b.el[k])) {
        shaken.add(b.el[k]);
        b.elements[b.el[k]].cohesion -= w === W_MORTAR ? 15 : 2;
      }
    }
    if (d >= r) continue;
    let p = Math.trunc((base * (r - d)) / r);
    const t = typeAt(b.map, b.x[k], b.y[k]);
    if (b.posture[k] === P_PRONE) p = Math.trunc(p / 2);
    if (t === T_BUILDING) p = Math.trunc((p * (w === W_MORTAR ? 35 : 50)) / 100);
    if (t === T_WOOD && w === W_MORTAR) p = Math.trunc((p * 12) / 10); // tree bursts
    if (b.dug[k]) p = Math.trunc((p * 3) / 10);
    if (nextInt(b.rng, 1000) < p && b.state[k] <= ST_LIGHT) wound(b, k, by, true);
  }
}

/** Man t is hit. Three in four hits wound rather than kill. */
function wound(b: Battle, t: number, by: number, he: boolean): void {
  const roll = nextInt(b.rng, 100);
  const e = b.elements[b.el[t]];
  const s = b.side[t];
  if (b.state[t] === ST_OK && roll >= (he ? 70 : 72)) {
    b.state[t] = ST_LIGHT;
    b.stats.light[s]++;
    b.supp[t] = Math.min(SUPP_MAX, b.supp[t] + 300);
    return;
  }
  const killed = roll < (he ? 20 : 15);
  b.state[t] = killed ? ST_DEAD : ST_DOWN;
  b.posture[t] = P_PRONE;
  b.moving[t] = 0;
  b.downTick[t] = b.tick;
  b.target[t] = -1;
  if (b.treating[t] >= 0) b.treating[t] = -1;
  if (killed) b.stats.killed[s]++;
  else b.stats.down[s]++;
  e.lost++;
  e.cohesion -= b.role[t] === R_LEADER ? 260 : 170;
  b.morale[s] -= s === SIDE_ENEMY ? 32 : 22;
  event(b, killed ? EV_KILLED : EV_DOWN, s, e.id, b.x[t], b.y[t]);
  void by;
}

// ---- fire missions ------------------------------------------------------------------------

function callMission(b: Battle, e: Element, s: Step): void {
  const smoke = s.verb === V_SMOKE;
  if (smoke ? e.smokeMissions <= 0 : e.he <= 0) return;
  if (b.missions.some((mi) => mi.el === e.id)) return; // one at a time
  if (smoke) e.smokeMissions--;
  else e.he--;
  // observed fire lands tighter: someone on the side sees the point, or the drone is over it
  let observed = false;
  const drone = b.elements.find((d) => d.kind === K_DRONE && d.side === e.side);
  if (drone && dist(drone.dx, drone.dy, s.x, s.y) < DRONE_FOOTPRINT) observed = true;
  for (let i = 0; i < b.count && !observed; i++)
    if (
      b.side[i] === e.side &&
      able(b, i) &&
      dist(b.x[i], b.y[i], s.x, s.y) < 900_000 &&
      sight(b.map, b.x[i], b.y[i], eyeHeight(b, i), s.x, s.y, 1_000, b.clouds) > 300
    )
      observed = true;
  b.missions.push({
    side: e.side,
    el: e.id,
    kind: smoke ? 1 : 0,
    x: s.x,
    y: s.y,
    landTick: b.tick + MORTAR_DELAY + nextInt(b.rng, MORTAR_SPREAD + 1),
    rounds: smoke ? 4 : 8,
    spread: observed ? 14_000 : 35_000,
  });
  event(b, EV_MORTAR_CALLED, e.side, e.id, s.x, s.y);
}

function missions(b: Battle): void {
  for (const mi of b.missions) {
    if (b.tick === mi.landTick - 50) event(b, EV_MORTAR_LANDING, mi.side, mi.el, mi.x, mi.y);
    if (b.tick < mi.landTick || mi.rounds <= 0) continue;
    if ((b.tick - mi.landTick) % 12 !== 0) continue;
    mi.rounds--;
    const x = mi.x + nextInt(b.rng, 2 * mi.spread + 1) - mi.spread;
    const y = mi.y + nextInt(b.rng, 2 * mi.spread + 1) - mi.spread;
    if (mi.kind === 1) addCloud(b, x, y, 900);
    else blast(b, x, y, W_MORTAR, firstMan(b, mi.side));
  }
  b.missions = b.missions.filter((mi) => mi.rounds > 0);
}

function firstMan(b: Battle, side: number): number {
  for (let i = 0; i < b.count; i++) if (b.side[i] === side) return i;
  return -1;
}

// ---- the wounded --------------------------------------------------------------------------

function casualtyCare(b: Battle): void {
  for (let c = 0; c < b.count; c++) {
    if (b.state[c] !== ST_DOWN || b.treated[c]) continue;
    // untreated for five minutes: some die
    if (b.tick - b.downTick[c] === 3000) {
      if (nextInt(b.rng, 100) < 25) {
        b.state[c] = ST_DEAD;
        b.stats.down[b.side[c]]--;
        b.stats.killed[b.side[c]]++;
      } else b.treated[c] = 1;
      continue;
    }
    const e = b.elements[b.el[c]];
    if (e.rules[RULE_WOUNDED] !== 0 || e.broken) continue;
    if ((b.tick + c) % 20 !== 0) continue;
    if (e.men.some((i) => b.treating[i] === c)) continue;
    // the medic, or the nearest man not firing right now
    let best = -1;
    let bd = 60_000;
    for (const i of e.men) {
      if (!able(b, i) || b.treating[i] >= 0 || b.role[i] === R_GPMG) continue;
      let d = dist(b.x[i], b.y[i], b.x[c], b.y[c]);
      if (b.role[i] === R_MEDIC) d = Math.trunc(d / 3);
      else if (b.tick - b.firedTick[i] < 30) d += 20_000;
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    if (best >= 0) {
      b.treating[best] = c;
      b.treatTicks[best] = 0;
    }
  }
  for (let i = 0; i < b.count; i++) {
    const c = b.treating[i];
    if (c < 0) continue;
    if (!able(b, i) || b.state[c] !== ST_DOWN) {
      b.treating[i] = -1;
      continue;
    }
    if (dist(b.x[i], b.y[i], b.x[c], b.y[c]) < 2_500) {
      b.treatTicks[i]++;
      if (b.treatTicks[i] >= (b.role[i] === R_MEDIC ? 100 : 160)) {
        b.treated[c] = 1;
        b.treating[i] = -1;
        settle(b, b.elements[b.el[i]], i, false);
      }
    }
  }
}

// ---- suppression and morale ---------------------------------------------------------------

function suppressionDecay(b: Battle): void {
  for (let i = 0; i < b.count; i++) {
    if (b.supp[i] <= 0) continue;
    if (b.tick - b.underFireTick[i] < 15) continue;
    const cover = coverFrom(b.map, b.x[i], b.y[i], b.x[i], b.y[i] + 1);
    const fall = cover >= 400 || b.dug[i] ? 25 : 15;
    b.supp[i] = Math.max(0, b.supp[i] - fall);
  }
}

function morale(b: Battle): void {
  for (const e of b.elements) {
    if (e.kind === K_MORTAR || e.kind === K_DRONE) continue;
    const alive = aliveMen(b, e);
    if (alive.length === 0) continue;
    let supp = 0;
    for (const i of alive) supp += b.supp[i];
    supp = Math.trunc(supp / alive.length);
    if (supp > 500 && b.tick % 5 === 0) e.cohesion -= 1;
    if (b.tick < e.flankedUntil) e.cohesion -= 1;
    const quiet = b.tick - e.lastContact > 150 && supp < 150;
    if (quiet) e.cohesion += e.broken ? 3 : 1;
    // a squad that has lost most of its men does not get its nerve back fully
    const cap = 1000 - Math.trunc((e.lost * 600) / Math.max(1, e.men.length));
    if (e.cohesion > cap) e.cohesion = cap;
    if (e.cohesion < 0) e.cohesion = 0;
    if (e.kind === K_IFV) continue;
    if (!e.broken && e.cohesion < 300) {
      e.broken = true;
      e.steps = [];
      e.stepAt = 0;
      e.started = false;
      e.hasFire = false;
      stopMoving(e);
      for (const i of e.men) b.dug[i] = 0;
      b.morale[e.side] -= 80;
      event(b, EV_BROKEN, e.side, e.id, e.ax, e.ay);
    } else if (e.broken && e.cohesion >= 500) {
      e.broken = false;
      stopMoving(e);
      for (const i of e.men) settle(b, e, i, true);
      event(b, EV_RALLIED, e.side, e.id, e.ax, e.ay);
    }
    const wasShaken = e.shaken;
    e.shaken = !e.broken && e.cohesion < 550;
    if (wasShaken && !e.shaken && !e.broken) event(b, EV_STEADY, e.side, e.id, e.ax, e.ay);
  }
  for (let s = 0; s < 2; s++) {
    if (b.tick % 50 === 0 && b.morale[s] < 1000) {
      // a side recovers slowly while none of it is in contact
      const quiet = b.elements.every((e) => e.side !== s || b.tick - e.lastContact > 300);
      if (quiet) b.morale[s] += 5;
    }
    const st =
      b.morale[s] < 300 ? MORALE_BROKEN : b.morale[s] < 560 ? MORALE_WAVERING : MORALE_STEADY;
    if (st > b.moraleState[s]) {
      b.moraleState[s] = st;
      event(b, st === MORALE_BROKEN ? EV_SIDE_BROKEN : EV_WAVERING, s, -1, 0, 0);
    } else if (st < b.moraleState[s] && b.moraleState[s] !== MORALE_BROKEN) {
      b.moraleState[s] = st;
    }
  }
}

// ---- the end ------------------------------------------------------------------------------

export const OBJECTIVE_HOLD = 300;
export const TIME_LIMIT = 45 * 60 * TICK_HZ;

function judge(b: Battle): void {
  const o = b.map.objective;
  const inObj = (i: number) => b.x[i] >= o.x0 && b.x[i] <= o.x1 && b.y[i] >= o.y0 && b.y[i] <= o.y1;
  let mine = 0;
  let theirs = 0;
  for (let i = 0; i < b.count; i++) {
    if (!able(b, i) || !inObj(i)) continue;
    if (b.side[i] === SIDE_PLAYER) mine++;
    else if (!b.elements[b.el[i]].broken) theirs++;
  }
  if (mine >= 3 && theirs === 0) {
    if (b.objectiveTicks === 0) event(b, EV_OBJECTIVE, SIDE_PLAYER, -1, 0, 0);
    b.objectiveTicks++;
  } else b.objectiveTicks = 0;
  const fighting = (s: number) => {
    let n = 0;
    for (let i = 0; i < b.count; i++)
      if (b.side[i] === s && able(b, i) && !b.elements[b.el[i]].broken) n++;
    return n;
  };
  const mineLeft = fighting(SIDE_PLAYER);
  const theirsLeft = fighting(SIDE_ENEMY);
  const enemyGone =
    theirsLeft === 0 ||
    (b.moraleState[SIDE_ENEMY] === MORALE_BROKEN &&
      Array.from({ length: b.count }, (_, i) => i).every(
        (i) => b.side[i] !== SIDE_ENEMY || !able(b, i) || b.y[i] > HALF - 60_000,
      ));
  if (b.objectiveTicks >= OBJECTIVE_HOLD || enemyGone) {
    b.phase = PHASE_OVER;
    b.result = RESULT_WON;
  } else if (
    mineLeft === 0 ||
    b.moraleState[SIDE_PLAYER] === MORALE_BROKEN ||
    b.tick >= TIME_LIMIT
  ) {
    b.phase = PHASE_OVER;
    b.result = RESULT_LOST;
  }
}

// ---- hash ---------------------------------------------------------------------------------

export function hashBattle(b: Battle): number {
  let h = FNV_OFFSET;
  h = hashInt(h, b.tick);
  h = hashInt(h, b.phase);
  h = hashInt(h, b.rng[0]);
  h = hashArray(h, b.x);
  h = hashArray(h, b.y);
  h = hashArray(h, b.state);
  h = hashArray(h, b.supp);
  h = hashArray(h, b.know);
  for (const e of b.elements) {
    h = hashInt(h, e.ax);
    h = hashInt(h, e.ay);
    h = hashInt(h, e.cohesion);
    h = hashInt(h, e.stepAt);
  }
  h = hashInt(h, b.morale[0]);
  h = hashInt(h, b.morale[1]);
  return h;
}
