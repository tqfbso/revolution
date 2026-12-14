// The simulation world: the block (structure, voxels, navigation) and the men in it.
// Integers only. Advanced by step() at a fixed 20 Hz from commands, hashed every tick.
import { createBlock, STOREY, type Block } from './block';
import { iatan2, isqrt } from './fixed';
import { FNV_OFFSET, hashArray, hashInt } from './hash';
import {
  buildNav,
  CELL,
  clearWalk,
  findPath,
  LEVELS,
  nearestWalkable,
  nodeCentre,
  nodeLevel,
  nodeOf,
  refreshNav,
  straighten,
  type Nav,
} from './nav';
import { blockPieces, type Piece } from './pieces';
import { nextInt, seedRng } from './rng';
import { blast, createStructure, stepStructure, takeDirty, type Structure } from './structure';
import {
  createVoxels,
  DIR_ONE,
  march,
  RAY_STEP,
  refreshVoxels,
  stampPiece,
  type Voxels,
} from './voxels';

export const TICK_HZ = 20;
export const TICK_MS = 1000 / TICK_HZ;
export const MAX_MEN = 128;
export const PATH_MAX = 400;
// A* work a tick: searches run until this many nodes are expanded (at least one search), so a
// squad's order is planned in a tick or two, not one man a tick, and the worst tick stays
// inside budget.
const EXPAND_PER_TICK = 5000;

export const ROLE_RIFLE = 0;
export const ROLE_MG = 1;
export const ROLE_MARKSMAN = 2;
export const ROLE_AT = 3;
export const ROLE_LEADER = 4;
export const ROLE_MEDIC = 5;

export const STATE_OK = 0;
export const STATE_DOWN = 1;
export const STATE_DEAD = 2;

export const POSTURE_STAND = 0;
export const POSTURE_CROUCH = 1;
export const POSTURE_PRONE = 2;
export const EYE = [1600, 1050, 300];
export const BODY = [1800, 1250, 400];

export const PACE_WALK = 0;
export const PACE_RUN = 1;
export const PACE_SNEAK = 2;
const SPEED = [70, 175, 45]; // mm per tick
const CRAWL = 15;

export const SUPPRESS_CROUCH = 300;
export const SUPPRESS_PINNED = 600;
const SUPPRESS_MAX = 1000;
const SUPPRESS_DECAY = 6;

// Weapons by role: range, energy, cooldown ticks, spread per mille, damage min, damage span,
// suppression of a near miss, magazine rounds, reload ticks, rounds carried.
// Spread and damage set so that a firefight is an exchange that lasts minutes (M2, Fabio's
// playtest): most rounds miss, and a hit wounds more often than it kills outright.
const WEAPON = [
  [200000, 6, 14, 30, 22, 70, 70, 30, 50, 210],
  [200000, 8, 3, 50, 22, 70, 120, 100, 130, 600],
  [260000, 7, 30, 9, 45, 50, 80, 10, 50, 100],
  [200000, 6, 14, 32, 22, 70, 70, 30, 50, 150],
  [200000, 6, 16, 32, 22, 70, 70, 30, 50, 210],
  [200000, 6, 20, 36, 22, 70, 70, 30, 50, 150],
];

// Spotting: ticks to pick out an enemy = SPOT_BASE + distance / SPOT_PER_MM, times
// SPOT_POSTURE / 2 for his posture (standing, crouched, prone).
const SPOT_BASE = 8;
const SPOT_PER_MM = 2500;
const SPOT_POSTURE = [2, 3, 5];
const CALLOUT_RANGE = 20000;
/** a man fires back at rounds coming in for this long, with this chance per mille a tick */
const RETURN_FIRE_TICKS = 4 * TICK_HZ;
const RETURN_FIRE_CHANCE = 150;
/** a mate this close to the line of fire stops a man firing; he waits this long to look again */
const MATE_CLEAR = 900;
const MATE_WAIT = 5;
/** Cover: a man in the open with fire coming in, or an enemy in his sights, looks for
 * something solid between him and the threat within COVER_REACH of where he stands, and
 * runs to it. He looks again no sooner than COVER_EVERY. Cover is a solid voxel within
 * COVER_NEAR of him on the line to the threat: low cover hides him crouched and lets him fire
 * standing (a car, a low wall, rubble); full cover hides him altogether (a corner). */
const COVER_RINGS = [2000, 4000, 6000];
const COVER_EVERY = 6 * TICK_HZ;
const COVER_NEAR = 3000;
const COVER_THREAT = 2 * TICK_HZ;
/** ticks for the aim to settle on a new target */
const AIM_SETTLE = 60;

// Wounds: below WALKING a man is walking wounded (slower, shakier aim); below DOWN he is down
// and bleeds one point a second until someone treats him. A buddy stops the bleeding; the
// medic patches him up enough to fight again.
export const HEALTH_WALKING = 70;
export const HEALTH_DOWN = 50;
const BLEED_TICKS = 40; // a man down loses a point of health every two seconds until treated
const AID_REACH = 1500;
const BUDDY_TICKS = 100;
const MEDIC_TICKS = 220;
const MEDIC_HEALTH = 55;
const MEDIC_RANGE = 40000;
const BUDDY_RANGE = 10000;

// Morale, 0 to 1000. Fire wears it down, quiet and a nearby leader build it back, losses
// nearby knock it down at once. Shaken men shoot worse and will not run; broken men stop
// fighting and hug the ground until they have pulled themselves together.
export const MORALE_MAX = 1000;
export const MORALE_SHAKEN = 550;
export const MORALE_BREAK = 200;
export const MORALE_RALLY = 400;
export const MORALE_STEADY = 0;
export const MORALE_STATE_SHAKEN = 1;
export const MORALE_STATE_PINNED = 2;
export const MORALE_STATE_BROKEN = 3;
const LOSS_RANGE = 20000;
const LOSS_HIT = 150;
const LEADER_LOSS_HIT = 220;
const LEADER_RANGE = 15000;

export const CMD_MOVE = 1;
/** Set off a charge at (x, z) on a level, a metre above the floor; `power` 1 to 20. */
export const CMD_BLAST = 2;
export const BLAST_MAX = 20;
/** Stop where they are and hold. */
export const CMD_HOLD = 3;
/** Fire at a point (x, y, z) for SUPPRESS_TICKS whether or not they see anyone there. */
export const CMD_SUPPRESS = 4;
/** Run to the point firing as they go. */
export const CMD_ASSAULT = 5;
/** Clear the room at the point: a grenade in first, then in fast with quick reactions. */
export const CMD_CLEAR = 6;
/** One man (the AT gunner if he is there) plants a charge on the wall at the point and gets
 * back; it goes off CHARGE_FUSE ticks after it is planted. */
export const CMD_BREACH = 7;
/** Up to the roof of the building at the point. */
export const CMD_ROOF = 8;
/** Run back to the point; broken men obey this one too. */
export const CMD_FALLBACK = 9;
/** The first man throws smoke to the point, if it is within a throw. */
export const CMD_SMOKE = 10;
export const CMD_LAST = CMD_SMOKE;

export const ORDER_NONE = 0;
export const ORDER_HOLD = 1;
export const ORDER_SUPPRESS = 2;
export const ORDER_ASSAULT = 3;
export const ORDER_CLEAR = 4;
export const ORDER_BREACH = 5;
export const ORDER_FALLBACK = 6;

const SUPPRESS_TICKS = 15 * TICK_HZ;
const THROW_RANGE = 30000;
const GRENADE_FLIGHT = 30;
const FRAG_RADIUS = 5000;
const FRAG_DAMAGE = 130;
export const CHARGE_FUSE = 6 * TICK_HZ;
const PLANT_TICKS = 2 * TICK_HZ;
export const BREACH_POWER = 4;
export const SMOKE_RADIUS = 5000;
export const SMOKE_TICKS = 45 * TICK_HZ;
const SMOKE_GROW = 3 * TICK_HZ;

/** Charges, grenades and smoke in flight or burning: kind, x, y, z, ticks left, owner. */
export const THING_FIELDS = 6;
export const THING_FRAG = 1;
export const THING_SMOKE_FLYING = 2;
export const THING_CHARGE = 3;
/** Smoke clouds: x, y, z, ticks left. */
export const SMOKE_FIELDS = 4;

export interface Command {
  type: number;
  men: number[];
  x: number;
  z: number;
  level: number;
  pace: number;
  power?: number;
  /** height of the point (mm), for suppressing a window */
  y?: number;
  /** who sent it and its number, for measuring order delay; the simulation ignores both */
  seat?: number;
  seq?: number;
}

/** Shot events: shooter, start xyz, end xyz, man hit (-1 none). */
export const SHOT_FIELDS = 8;

export interface World {
  tick: number;
  rng: Uint32Array;
  block: Block;
  pieces: Piece[];
  vox: Voxels;
  nav: Nav;
  st: Structure;
  /** charges that went off this tick: x, y, z, radius (mm) */
  blasts: number[];
  count: number;
  team: Uint8Array;
  role: Uint8Array;
  state: Uint8Array;
  health: Int16Array;
  posture: Uint8Array;
  pace: Uint8Array;
  x: Int32Array;
  y: Int32Array;
  z: Int32Array;
  heading: Int32Array;
  node: Int32Array;
  goal: Int32Array;
  wantPath: Uint8Array;
  path: Int32Array;
  pathLen: Int32Array;
  pathAt: Int32Array;
  target: Int16Array;
  /** spotting: the enemy he is picking out, and for how many ticks he has watched him */
  spotOn: Int16Array;
  spotFor: Int16Array;
  /** ticks he has been aiming at his current target: the first rounds go wide */
  aimFor: Int16Array;
  /** where the last round that passed him came from (mm), and when: he fires back at it */
  threatX: Int32Array;
  threatY: Int32Array;
  threatZ: Int32Array;
  threatAt: Int32Array;
  /** last tick he looked for cover */
  coverAt: Int32Array;
  cooldown: Int16Array;
  ammo: Int16Array;
  suppress: Int16Array;
  /** ticks left standing up after firing: a man who shoots shows himself */
  exposed: Int16Array;
  /** the order he is carrying out (ORDER_*), its point and its timer */
  order: Uint8Array;
  orderX: Int32Array;
  orderY: Int32Array;
  orderZ: Int32Array;
  orderTicks: Int16Array;
  /** where he set out from, for the man who plants a breaching charge */
  homeNode: Int32Array;
  things: number[];
  smoke: number[];
  /** rounds left in the weapon; `ammo` is everything he carries, this magazine included */
  mag: Int16Array;
  /** ticks left changing magazines */
  reload: Int16Array;
  morale: Int16Array;
  /** 1 while broken, until morale climbs back to MORALE_RALLY */
  broken: Uint8Array;
  /** down men: 1 once the bleeding is stopped */
  treated: Uint8Array;
  /** the man he is giving first aid to (-1 none), and how long he has worked on him */
  aid: Int16Array;
  aidTicks: Int16Array;
  pathCursor: number;
  shots: number[];
  /** counters for tests and the debrief */
  fired: number;
  hits: number;
  treatedCount: number;
}

export function createWorld(seed: number): World {
  const block = createBlock(1);
  const pieces = blockPieces(block);
  const vox = createVoxels(block.minX, block.minZ, block.maxX, block.maxZ, LEVELS * STOREY + 2000);
  for (const p of pieces) stampPiece(vox, p);
  const nav = buildNav(block, pieces);
  const rng = new Uint32Array(1);
  const w: World = {
    tick: 0,
    rng,
    block,
    pieces,
    vox,
    nav,
    st: createStructure(block, rng),
    blasts: [],
    count: 0,
    team: new Uint8Array(MAX_MEN),
    role: new Uint8Array(MAX_MEN),
    state: new Uint8Array(MAX_MEN),
    health: new Int16Array(MAX_MEN),
    posture: new Uint8Array(MAX_MEN),
    pace: new Uint8Array(MAX_MEN),
    x: new Int32Array(MAX_MEN),
    y: new Int32Array(MAX_MEN),
    z: new Int32Array(MAX_MEN),
    heading: new Int32Array(MAX_MEN),
    node: new Int32Array(MAX_MEN),
    goal: new Int32Array(MAX_MEN).fill(-1),
    wantPath: new Uint8Array(MAX_MEN),
    path: new Int32Array(MAX_MEN * PATH_MAX),
    pathLen: new Int32Array(MAX_MEN),
    pathAt: new Int32Array(MAX_MEN),
    target: new Int16Array(MAX_MEN).fill(-1),
    spotOn: new Int16Array(MAX_MEN).fill(-1),
    spotFor: new Int16Array(MAX_MEN),
    aimFor: new Int16Array(MAX_MEN),
    threatX: new Int32Array(MAX_MEN),
    threatY: new Int32Array(MAX_MEN),
    threatZ: new Int32Array(MAX_MEN),
    threatAt: new Int32Array(MAX_MEN).fill(-100000),
    coverAt: new Int32Array(MAX_MEN).fill(-100000),
    cooldown: new Int16Array(MAX_MEN),
    ammo: new Int16Array(MAX_MEN),
    suppress: new Int16Array(MAX_MEN),
    exposed: new Int16Array(MAX_MEN),
    order: new Uint8Array(MAX_MEN),
    orderX: new Int32Array(MAX_MEN),
    orderY: new Int32Array(MAX_MEN),
    orderZ: new Int32Array(MAX_MEN),
    orderTicks: new Int16Array(MAX_MEN),
    homeNode: new Int32Array(MAX_MEN).fill(-1),
    things: [],
    smoke: [],
    mag: new Int16Array(MAX_MEN),
    reload: new Int16Array(MAX_MEN),
    morale: new Int16Array(MAX_MEN),
    broken: new Uint8Array(MAX_MEN),
    treated: new Uint8Array(MAX_MEN),
    aid: new Int16Array(MAX_MEN).fill(-1),
    aidTicks: new Int16Array(MAX_MEN),
    pathCursor: 0,
    shots: [],
    fired: 0,
    hits: 0,
    treatedCount: 0,
  };
  seedRng(w.rng, seed);
  return w;
}

/** Add a man standing on the nearest walkable cell to (x, z) on a level. Returns his id. */
export function addMan(
  w: World,
  team: number,
  role: number,
  x: number,
  z: number,
  level: number,
): number {
  const i = w.count++;
  const node = nearestWalkable(w.nav, x, z, level, 10);
  if (node < 0) throw new Error(`no room for a man at ${x},${z} level ${level}`);
  const [cx, cy, cz] = nodeCentre(w.nav, node);
  w.team[i] = team;
  w.role[i] = role;
  w.state[i] = STATE_OK;
  w.health[i] = 100;
  w.posture[i] = POSTURE_CROUCH;
  w.x[i] = cx;
  w.y[i] = cy;
  w.z[i] = cz;
  w.node[i] = node;
  w.heading[i] = team === 0 ? 0 : 32768;
  w.ammo[i] = WEAPON[role][9];
  w.mag[i] = WEAPON[role][7];
  w.morale[i] = MORALE_MAX;
  return i;
}

function applyCommand(w: World, c: Command): void {
  if (c.type === CMD_BLAST) {
    detonate(w, c.x, c.level * STOREY + 1000, c.z, Math.max(1, Math.min(BLAST_MAX, c.power ?? 4)));
    return;
  }
  const able = (m: number) =>
    m >= 0 &&
    m < w.count &&
    w.state[m] === STATE_OK &&
    (!w.broken[m] || c.type === CMD_FALLBACK || c.type === CMD_HOLD);
  const men = c.men.filter(able);
  // Spread offsets go by each man's place in the order as given, dead or alive.
  const spread = c.men.map((m) => (able(m) ? m : -1));
  if (men.length === 0) return;
  for (const m of men) {
    w.aid[m] = -1;
    w.aidTicks[m] = 0;
    w.order[m] = ORDER_NONE;
    w.orderTicks[m] = 0;
  }
  const y = c.y ?? c.level * STOREY + 1000;
  switch (c.type) {
    case CMD_MOVE:
      sendTo(w, spread, c.x, c.z, c.level, c.pace, ORDER_NONE);
      return;
    case CMD_ASSAULT:
      sendTo(w, spread, c.x, c.z, c.level, PACE_RUN, ORDER_ASSAULT);
      return;
    case CMD_FALLBACK:
      for (const m of men) {
        w.broken[m] = 0;
        w.morale[m] = Math.max(w.morale[m], MORALE_BREAK);
      }
      sendTo(w, spread, c.x, c.z, c.level, PACE_RUN, ORDER_FALLBACK);
      return;
    case CMD_ROOF: {
      const b = buildingAt(w, c.x, c.z);
      if (b < 0) return;
      sendTo(w, spread, c.x, c.z, w.block.buildings[b].floors, PACE_RUN, ORDER_NONE);
      return;
    }
    case CMD_HOLD:
      for (const m of men) {
        w.pathLen[m] = 0;
        w.pathAt[m] = 0;
        w.wantPath[m] = 0;
        w.goal[m] = -1;
        w.order[m] = ORDER_HOLD;
      }
      return;
    case CMD_SUPPRESS:
      for (const m of men) {
        w.order[m] = ORDER_SUPPRESS;
        w.orderX[m] = c.x;
        w.orderY[m] = y;
        w.orderZ[m] = c.z;
        w.orderTicks[m] = SUPPRESS_TICKS;
      }
      return;
    case CMD_CLEAR:
      sendTo(w, spread, c.x, c.z, c.level, PACE_RUN, ORDER_CLEAR);
      // The first man carries the grenade: he throws it once he is close with a clear line.
      w.orderTicks[men[0]] = 1;
      return;
    case CMD_SMOKE: {
      const m = men[0];
      if (dist3(w.x[m] - c.x, w.y[m] - y, w.z[m] - c.z) > THROW_RANGE) return;
      w.things.push(THING_SMOKE_FLYING, c.x, c.level * STOREY + 200, c.z, GRENADE_FLIGHT, m);
      w.exposed[m] = 20;
      return;
    }
    case CMD_BREACH: {
      let m = men[0];
      for (const k of men) if (w.role[k] === ROLE_AT) m = k;
      const goal = nearestWalkable(w.nav, c.x, c.z, c.level, 4);
      if (goal < 0) return;
      w.order[m] = ORDER_BREACH;
      w.orderX[m] = c.x;
      w.orderY[m] = c.level * STOREY + 1000;
      w.orderZ[m] = c.z;
      w.orderTicks[m] = 0;
      w.homeNode[m] = w.node[m];
      w.goal[m] = goal;
      w.pace[m] = PACE_RUN;
      w.wantPath[m] = 1;
      return;
    }
  }
}

function dist3(dx: number, dy: number, dz: number): number {
  return isqrt(dx * dx + dy * dy + dz * dz);
}

/** Send men to a point, spread over a small grid around it so they do not stack (-1: skip,
 * but keep his place in the grid). */
function sendTo(
  w: World,
  men: number[],
  x: number,
  z: number,
  level: number,
  pace: number,
  order: number,
): void {
  const one = men.length === 1;
  men.forEach((m, k) => {
    if (m < 0) return;
    const ox = one ? 0 : ((k % 3) - 1) * 1500;
    const oz = one ? 0 : (Math.trunc(k / 3) - 1) * 1500;
    const goal = nearestWalkable(w.nav, x + ox, z + oz, level, 8);
    if (goal < 0) return;
    w.goal[m] = goal;
    w.pace[m] = pace;
    w.wantPath[m] = 1;
    w.order[m] = order;
    w.orderX[m] = x;
    w.orderY[m] = level * STOREY + 1000;
    w.orderZ[m] = z;
  });
}

/** The building whose footprint holds (x, z), or -1. */
export function buildingAt(w: World, x: number, z: number): number {
  for (const b of w.block.buildings)
    if (x >= b.x0 && x < b.x1 && z >= b.z0 && z < b.z1) return b.id;
  return -1;
}

function planPaths(w: World): void {
  let work = 0;
  for (let n = 0; n < w.count && work < EXPAND_PER_TICK; n++) {
    const i = (w.pathCursor + n) % w.count;
    if (!w.wantPath[i]) continue;
    w.wantPath[i] = 0;
    const out = w.path.subarray(i * PATH_MAX, (i + 1) * PATH_MAX);
    const len = findPath(w.nav, w.node[i], w.goal[i], out);
    work += Math.max(1, w.nav.expanded);
    w.pathLen[i] = len < 0 ? 0 : straighten(w.nav, w.node[i], out, len);
    w.pathAt[i] = 0;
  }
  if (w.count > 0) w.pathCursor = (w.pathCursor + 1) % w.count;
}

function move(w: World, i: number): void {
  if (w.pathAt[i] >= w.pathLen[i]) {
    if (w.exposed[i] > 0) w.exposed[i]--;
    else if (w.posture[i] === POSTURE_STAND) w.posture[i] = POSTURE_CROUCH;
    // Under fire with nothing to do, a man in the open gets down.
    if (
      w.suppress[i] >= SUPPRESS_PINNED ||
      w.broken[i] ||
      (w.suppress[i] >= SUPPRESS_CROUCH && buildingAt(w, w.x[i], w.z[i]) < 0)
    )
      w.posture[i] = POSTURE_PRONE;
    else if (w.posture[i] === POSTURE_PRONE) w.posture[i] = POSTURE_CROUCH;
    return;
  }
  const pinned = w.suppress[i] >= SUPPRESS_PINNED || w.broken[i] === 1;
  let speed = SPEED[w.pace[i]];
  if (pinned) speed = CRAWL;
  else if (
    (w.suppress[i] >= SUPPRESS_CROUCH || w.morale[i] < MORALE_SHAKEN) &&
    w.order[i] !== ORDER_FALLBACK &&
    speed > SPEED[PACE_SNEAK]
  )
    speed = SPEED[PACE_SNEAK];
  if (w.health[i] < HEALTH_WALKING) speed = Math.trunc((speed * 3) / 5);
  w.posture[i] = pinned
    ? POSTURE_PRONE
    : w.pace[i] === PACE_SNEAK || speed === SPEED[PACE_SNEAK]
      ? POSTURE_CROUCH
      : POSTURE_STAND;
  let left = speed;
  while (left > 0 && w.pathAt[i] < w.pathLen[i]) {
    const next = w.path[i * PATH_MAX + w.pathAt[i]];
    const [tx, ty, tz] = nodeCentre(w.nav, next);
    const dx = tx - w.x[i];
    const dy = ty - w.y[i];
    const dz = tz - w.z[i];
    const d = isqrt(dx * dx + dy * dy + dz * dz);
    if (dx !== 0 || dz !== 0) w.heading[i] = iatan2(dz, dx);
    if (d <= left) {
      w.x[i] = tx;
      w.y[i] = ty;
      w.z[i] = tz;
      w.node[i] = next;
      w.pathAt[i]++;
      left -= d;
    } else {
      w.x[i] += Math.trunc((dx * left) / d);
      w.y[i] += Math.trunc((dy * left) / d);
      w.z[i] += Math.trunc((dz * left) / d);
      left = 0;
      // A straightened path crosses several cells between corners: keep his node current.
      const here = nodeOf(w.nav, w.x[i], w.z[i], nodeLevel(w.nav, w.node[i]));
      if (here >= 0 && w.nav.walk[here] && nodeLevel(w.nav, next) === nodeLevel(w.nav, here))
        w.node[i] = here;
    }
  }
}

/** A man looks and shoots from a little ahead of his feet toward his target: leaning into
 * a window or round a corner. Returns the eye point [x, y, z]. */
const LEAN = 600;
function eyeToward(
  w: World,
  i: number,
  tx: number,
  tz: number,
  peek = false,
): [number, number, number] {
  const dx = tx - w.x[i];
  const dz = tz - w.z[i];
  const h = isqrt(dx * dx + dz * dz);
  const lean = h > LEAN * 2 ? LEAN : 0;
  return [
    w.x[i] + (h > 0 ? Math.trunc((dx * lean) / h) : 0),
    w.y[i] + EYE[peek && w.posture[i] === POSTURE_CROUCH ? POSTURE_STAND : w.posture[i]],
    w.z[i] + (h > 0 ? Math.trunc((dz * lean) / h) : 0),
  ];
}

/** Can man i see man j? Eye to chest through the voxels. */
export function canSee(w: World, i: number, j: number, peek = false): boolean {
  const [sx, sy, sz] = eyeToward(w, i, w.x[j], w.z[j], peek);
  const ty = w.y[j] + Math.trunc((BODY[w.posture[j]] * 2) / 3);
  const dx = w.x[j] - sx;
  const dy = ty - sy;
  const dz = w.z[j] - sz;
  const d = isqrt(dx * dx + dy * dy + dz * dz);
  if (d === 0) return true;
  if (smokeBlocks(w, sx, sy, sz, dx, dy, dz, d)) return false;
  const ux = Math.trunc((dx * DIR_ONE) / d);
  const uy = Math.trunc((dy * DIR_ONE) / d);
  const uz = Math.trunc((dz * DIR_ONE) / d);
  return march(w.vox, sx, sy, sz, ux, uy, uz, d, 0) >= d - RAY_STEP;
}

/** Current radius of smoke cloud k: it billows out over a few seconds and thins at the end. */
export function smokeRadius(w: World, k: number): number {
  const left = w.smoke[k * SMOKE_FIELDS + 3];
  const age = SMOKE_TICKS - left;
  const grow =
    age < SMOKE_GROW ? Math.trunc((SMOKE_RADIUS * (age + 10)) / (SMOKE_GROW + 10)) : SMOKE_RADIUS;
  return left < SMOKE_GROW ? Math.trunc((grow * left) / SMOKE_GROW) : grow;
}

/** Does any smoke cloud lie across the segment from s, d long along (dx, dy, dz)? */
function smokeBlocks(
  w: World,
  sx: number,
  sy: number,
  sz: number,
  dx: number,
  dy: number,
  dz: number,
  d: number,
): boolean {
  const n = w.smoke.length / SMOKE_FIELDS;
  for (let k = 0; k < n; k++) {
    const o = k * SMOKE_FIELDS;
    const r = smokeRadius(w, k);
    const cx = w.smoke[o] - sx;
    const cy = w.smoke[o + 1] - sy;
    const cz = w.smoke[o + 2] - sz;
    // Closest approach of the segment to the centre, in mm along it.
    let t = Math.trunc((cx * dx + cy * dy + cz * dz) / d);
    if (t < 0) t = 0;
    if (t > d) t = d;
    const px = Math.trunc((dx * t) / d) - cx;
    const py = Math.trunc((dy * t) / d) - cy;
    const pz = Math.trunc((dz * t) / d) - cz;
    if (px * px + py * py + pz * pz < r * r) return true;
  }
  return false;
}

/** Ticks a man must watch an enemy before he opens fire on him: longer far off and when the
 * enemy keeps low, shorter when the enemy is firing (muzzle flash, noise) or moving, and in
 * room clearing. */
function spotTicks(w: World, i: number, j: number, d2: number): number {
  const d = isqrt(d2);
  let need = SPOT_BASE + Math.trunc(d / SPOT_PER_MM);
  need = Math.trunc((need * SPOT_POSTURE[w.posture[j]]) / 2);
  if (w.exposed[j] > 0) need = Math.trunc(need / 3);
  else if (w.pathAt[j] < w.pathLen[j] && w.pace[j] !== PACE_SNEAK)
    need = Math.trunc((need * 2) / 3);
  if (w.order[i] === ORDER_CLEAR) need = Math.trunc(need / 3);
  return need;
}

/** Look for enemies. A man keeps the enemy he is engaging while he can see him; otherwise he
 * picks out the nearest one he can see and engages him once he has watched him long enough
 * (a mate already firing at him calls him out, which halves the wait). */
function scan(w: World, i: number, elapsed: number): void {
  const range = WEAPON[w.role[i]][0];
  const r2 = range * range;
  const held = w.target[i];
  if (held >= 0 && w.state[held] === STATE_OK) {
    const dx = w.x[held] - w.x[i];
    const dy = w.y[held] - w.y[i];
    const dz = w.z[held] - w.z[i];
    if (dx * dx + dy * dy + dz * dz <= r2 && canSee(w, i, held, true)) return;
  }
  w.target[i] = -1;
  let tried = 0;
  let lastD = -1;
  let lastJ = -1;
  // Try the nearest enemies first, at most four sight lines a scan.
  while (tried < 4) {
    let best = -1;
    let bestD = 0;
    for (let j = 0; j < w.count; j++) {
      if (w.team[j] === w.team[i] || w.state[j] !== STATE_OK) continue;
      const dx = w.x[j] - w.x[i];
      const dy = w.y[j] - w.y[i];
      const dz = w.z[j] - w.z[i];
      const d = dx * dx + dy * dy + dz * dz;
      if (d > r2) continue;
      if (d < lastD || (d === lastD && j <= lastJ)) continue;
      if (best < 0 || d < bestD) {
        best = j;
        bestD = d;
      }
    }
    if (best < 0) break;
    tried++;
    if (canSee(w, i, best, true)) {
      const need = spotTicks(w, i, best, bestD);
      if (w.spotOn[i] === best) w.spotFor[i] += elapsed;
      else {
        w.spotOn[i] = best;
        w.spotFor[i] = 0;
        for (let k = 0; k < w.count; k++)
          if (
            k !== i &&
            w.team[k] === w.team[i] &&
            w.state[k] === STATE_OK &&
            w.target[k] === best &&
            dist3(w.x[k] - w.x[i], w.y[k] - w.y[i], w.z[k] - w.z[i]) < CALLOUT_RANGE
          ) {
            w.spotFor[i] = need >> 1;
            break;
          }
      }
      if (w.spotFor[i] >= need) {
        w.target[i] = best;
        w.aimFor[i] = 0;
      }
      return;
    }
    lastD = bestD;
    lastJ = best;
  }
  w.spotOn[i] = -1;
  w.spotFor[i] = 0;
}

/** Is there something solid within COVER_NEAR of (x, h, z) on the line toward (tx, ty, tz)? */
function shielded(
  w: World,
  x: number,
  h: number,
  z: number,
  tx: number,
  ty: number,
  tz: number,
): boolean {
  const dx = tx - x;
  const dy = ty - h;
  const dz = tz - z;
  const d = isqrt(dx * dx + dy * dy + dz * dz);
  if (d <= COVER_NEAR) return false;
  const ux = Math.trunc((dx * DIR_ONE) / d);
  const uy = Math.trunc((dy * DIR_ONE) / d);
  const uz = Math.trunc((dz * DIR_ONE) / d);
  return march(w.vox, x, h, z, ux, uy, uz, COVER_NEAR, 0) < COVER_NEAR;
}

/** 0 none, 1 full (hidden even standing), 2 low (hidden crouched, can fire standing). */
function coverAt(w: World, x: number, y: number, z: number, tx: number, ty: number, tz: number) {
  if (!shielded(w, x, y + 700, z, tx, ty, tz)) return 0;
  return shielded(w, x, y + EYE[POSTURE_STAND], z, tx, ty, tz) ? 1 : 2;
}

/** A man in the open under threat moves to the nearest cover he can walk straight to,
 * preferring low cover he can fire over. Returns true if he is moving to it. */
function takeCover(w: World, i: number): boolean {
  if (w.tick - w.coverAt[i] < COVER_EVERY) return false;
  const t = w.target[i];
  const fresh = w.tick - w.threatAt[i] < COVER_THREAT;
  const moving = w.pathAt[i] < w.pathLen[i];
  if (!fresh && (t < 0 || moving)) return false;
  if (buildingAt(w, w.x[i], w.z[i]) >= 0) return false;
  w.coverAt[i] = w.tick;
  const tx = fresh ? w.threatX[i] : w.x[t];
  const ty = fresh ? w.threatY[i] : w.y[t] + EYE[POSTURE_STAND];
  const tz = fresh ? w.threatZ[i] : w.z[t];
  if (coverAt(w, w.x[i], w.y[i], w.z[i], tx, ty, tz) === 2) return false;
  const level = nodeLevel(w.nav, w.node[i]);
  // Bearings from the threat, so the first tried are the ones off to his sides.
  const ax = w.x[i] - tx;
  const az = w.z[i] - tz;
  let full = -1;
  for (const r of COVER_RINGS)
    for (let k = 0; k < 8; k++) {
      // k: 0 left, 1 right, 2 back-left, 3 back-right, 4 back, 5 fwd-left, 6 fwd-right, 7 fwd
      const [fa, fs] = [
        [0, 1],
        [0, -1],
        [-1, 1],
        [-1, -1],
        [-1, 0],
        [1, 1],
        [1, -1],
        [1, 0],
      ][k];
      // forward (toward the threat) is -a; side is a rotated a quarter turn
      let dx = -fa * ax + fs * -az;
      let dz = -fa * az + fs * ax;
      const dl = isqrt(dx * dx + dz * dz) || 1;
      dx = Math.trunc((dx * r) / dl);
      dz = Math.trunc((dz * r) / dl);
      const x = w.x[i] + dx;
      const z = w.z[i] + dz;
      if (buildingAt(w, x, z) >= 0) continue;
      const node = nodeOf(w.nav, x, z, level);
      if (node < 0 || !w.nav.walk[node] || !clearWalk(w.nav, w.node[i], node)) continue;
      const c = coverAt(w, x, w.y[i], z, tx, ty, tz);
      if (c === 2) {
        sendTo(w, [i], x, z, level, PACE_RUN, ORDER_NONE);
        return true;
      }
      if (c === 1 && full < 0) full = node;
    }
  if (full < 0) return false;
  const [x, , z] = nodeCentre(w.nav, full);
  sendTo(w, [i], x, z, level, PACE_RUN, ORDER_NONE);
  return true;
}

function fire(w: World, i: number): void {
  const t = w.target[i];
  shoot(w, i, w.x[t], w.y[t] + Math.trunc((BODY[w.posture[t]] * 2) / 3), w.z[t]);
}

/** Fire discipline: no man fires with a mate (standing, crouched, lying or down) within
 * MATE_CLEAR of his line of fire short of the target. */
function mateInLine(w: World, i: number, tx: number, ty: number, tz: number): boolean {
  const sx = w.x[i];
  const sy = w.y[i] + EYE[w.posture[i]];
  const sz = w.z[i];
  const dx = tx - sx;
  const dy = ty - sy;
  const dz = tz - sz;
  const len2 = dx * dx + dy * dy + dz * dz;
  if (len2 === 0) return false;
  for (let j = 0; j < w.count; j++) {
    if (j === i || w.team[j] !== w.team[i] || w.state[j] === STATE_DEAD) continue;
    const lying = w.state[j] !== STATE_OK || w.posture[j] === POSTURE_PRONE;
    const body = lying ? BODY[POSTURE_PRONE] : BODY[w.posture[j]];
    const mx = w.x[j] - sx;
    const mz = w.z[j] - sz;
    // the nearest point of the line to him, as a share of its length (in 1/1024)
    const along = Math.trunc(
      ((mx * dx + (w.y[j] + (body >> 1) - sy) * dy + mz * dz) * 1024) / len2,
    );
    if (along <= 0 || along >= 1024) continue;
    const px = Math.trunc((dx * along) / 1024) - mx;
    const pz = Math.trunc((dz * along) / 1024) - mz;
    const py = sy + Math.trunc((dy * along) / 1024) - w.y[j];
    if (px * px + pz * pz < MATE_CLEAR * MATE_CLEAR && py > -300 && py < body + 600) return true;
  }
  return false;
}

/** One round from man i toward (tx, ty, tz). */
function shoot(w: World, i: number, tx: number, ty: number, tz: number): void {
  const wp = WEAPON[w.role[i]];
  if (mateInLine(w, i, tx, ty, tz)) {
    w.cooldown[i] = MATE_WAIT;
    return;
  }
  // Rise to fire over the cover, and stay exposed for a moment after.
  if (w.posture[i] === POSTURE_CROUCH && w.pathAt[i] >= w.pathLen[i]) w.posture[i] = POSTURE_STAND;
  w.exposed[i] = 30;
  const [sx, sy, sz] = eyeToward(w, i, tx, tz);
  let dx = tx - sx;
  let dy = ty - sy;
  let dz = tz - sz;
  const dist = isqrt(dx * dx + dy * dy + dz * dz);
  if (dist === 0) return;
  let spread = wp[3];
  spread = Math.trunc((spread * (1000 + w.suppress[i])) / 1000);
  // The first rounds at a new target go wide; the aim settles over AIM_SETTLE ticks.
  spread = Math.trunc((spread * (AIM_SETTLE + 3 * (AIM_SETTLE - w.aimFor[i]))) / AIM_SETTLE);
  if (w.pathAt[i] < w.pathLen[i]) spread *= 2;
  const t = w.target[i];
  if (t >= 0 && w.pathAt[t] < w.pathLen[t]) spread = Math.trunc((spread * 3) / 2); // a moving man
  if (w.morale[i] < MORALE_SHAKEN) spread = Math.trunc((spread * 13) / 10);
  if (w.health[i] < HEALTH_WALKING) spread = Math.trunc((spread * 3) / 2);
  if (w.posture[i] === POSTURE_PRONE) spread = Math.trunc(spread / 2);
  const off = (r: number) => Math.trunc((dist * spread * (r - 1000)) / 1000000);
  dx += off(nextInt(w.rng, 2001));
  dy += off(nextInt(w.rng, 2001));
  dz += off(nextInt(w.rng, 2001));
  const len = isqrt(dx * dx + dy * dy + dz * dz);
  const ux = Math.trunc((dx * DIR_ONE) / len);
  const uy = Math.trunc((dy * DIR_ONE) / len);
  const uz = Math.trunc((dz * DIR_ONE) / len);
  const stop = march(w.vox, sx, sy, sz, ux, uy, uz, wp[0], wp[1]);
  // The first man the round passes through is hit; anyone it passes close to is suppressed.
  let hit = -1;
  let hitT = stop;
  for (let j = 0; j < w.count; j++) {
    if (j === i || w.state[j] === STATE_DEAD) continue;
    const body = BODY[w.posture[j]];
    const wx = w.x[j] - sx;
    const wy = w.y[j] + (body >> 1) - sy;
    const wz = w.z[j] - sz;
    const tAlong = Math.trunc((wx * ux + wy * uy + wz * uz) / DIR_ONE);
    if (tAlong <= 0 || tAlong >= hitT) continue;
    const cx = Math.trunc((ux * tAlong) / DIR_ONE) - wx;
    const cy = Math.trunc((uy * tAlong) / DIR_ONE) + sy - w.y[j];
    const cz = Math.trunc((uz * tAlong) / DIR_ONE) - wz;
    const h2 = cx * cx + cz * cz;
    if (h2 < 300 * 300 && cy >= 0 && cy <= body) {
      hit = j;
      hitT = tAlong;
    }
  }
  // Near misses rattle the enemy; a man's own side knows the fire is theirs.
  for (let j = 0; j < w.count; j++) {
    if (j === hit || w.team[j] === w.team[i] || w.state[j] === STATE_DEAD) continue;
    const wx = w.x[j] - sx;
    const wy = w.y[j] + 800 - sy;
    const wz = w.z[j] - sz;
    const tAlong = Math.trunc((wx * ux + wy * uy + wz * uz) / DIR_ONE);
    if (tAlong <= 0 || tAlong > hitT + 1500) continue;
    const cx = Math.trunc((ux * tAlong) / DIR_ONE) - wx;
    const cy = Math.trunc((uy * tAlong) / DIR_ONE) - wy;
    const cz = Math.trunc((uz * tAlong) / DIR_ONE) - wz;
    if (cx * cx + cy * cy + cz * cz < 1500 * 1500) {
      w.suppress[j] = Math.min(SUPPRESS_MAX, w.suppress[j] + wp[6]);
      w.threatX[j] = sx;
      w.threatY[j] = sy;
      w.threatZ[j] = sz;
      w.threatAt[j] = w.tick;
    }
  }
  if (hit >= 0) {
    w.hits++;
    w.suppress[hit] = SUPPRESS_MAX;
    wound(w, hit, wp[4] + nextInt(w.rng, wp[5]));
  }
  w.fired++;
  w.ammo[i]--;
  w.mag[i]--;
  if (w.mag[i] <= 0 && w.ammo[i] > 0) w.reload[i] = wp[8];
  w.cooldown[i] = wp[2] + nextInt(w.rng, 1 + (wp[2] >> 1));
  // Under fire a man fires less and keeps his head down more between rounds.
  if (w.suppress[i] >= SUPPRESS_CROUCH) w.cooldown[i] = Math.trunc((w.cooldown[i] * 3) / 2);
  w.heading[i] = iatan2(dz, dx);
  w.shots.push(
    i,
    sx,
    sy,
    sz,
    sx + Math.trunc((ux * hitT) / DIR_ONE),
    sy + Math.trunc((uy * hitT) / DIR_ONE),
    sz + Math.trunc((uz * hitT) / DIR_ONE),
    hit,
  );
}

/** A charge goes off: the structure takes damage, men near it are hurt and pinned. */
function detonate(w: World, x: number, y: number, z: number, power: number): void {
  const r = blast(w.block, w.st, x, y, z, power);
  w.blasts.push(x, y, z, r);
  for (let i = 0; i < w.count; i++) {
    if (w.state[i] === STATE_DEAD) continue;
    const dx = w.x[i] - x;
    const dy = w.y[i] + 900 - y;
    const dz = w.z[i] - z;
    const d = isqrt(dx * dx + dy * dy + dz * dz);
    if (d < r * 2) w.suppress[i] = Math.min(SUPPRESS_MAX, w.suppress[i] + 800);
    if (d >= r) continue;
    wound(w, i, Math.trunc((140 * (r - d)) / r));
  }
}

/** A hand grenade: wounds men it can reach within FRAG_RADIUS, walls shelter them; pins
 * everyone within twice that. Leaves the building alone. */
function frag(w: World, x: number, y: number, z: number): void {
  w.blasts.push(x, y, z, FRAG_RADIUS);
  for (let i = 0; i < w.count; i++) {
    if (w.state[i] === STATE_DEAD) continue;
    const dx = w.x[i] - x;
    const dy = w.y[i] + 600 - y;
    const dz = w.z[i] - z;
    const d = isqrt(dx * dx + dy * dy + dz * dz);
    if (d < FRAG_RADIUS * 2) w.suppress[i] = Math.min(SUPPRESS_MAX, w.suppress[i] + 600);
    if (d >= FRAG_RADIUS) continue;
    if (d > 0) {
      const ux = Math.trunc((dx * DIR_ONE) / d);
      const uy = Math.trunc((dy * DIR_ONE) / d);
      const uz = Math.trunc((dz * DIR_ONE) / d);
      if (march(w.vox, x, y, z, ux, uy, uz, d, 0) < d - RAY_STEP) continue;
    }
    wound(w, i, Math.trunc((FRAG_DAMAGE * (FRAG_RADIUS - d)) / FRAG_RADIUS));
  }
}

/** Grenades in flight, planted charges and smoke clouds count down. */
function stepThings(w: World): void {
  const t = w.things;
  let out = 0;
  const done: number[] = [];
  for (let k = 0; k < t.length; k += THING_FIELDS) {
    t[k + 4]--;
    if (t[k + 4] > 0) {
      for (let f = 0; f < THING_FIELDS; f++) t[out + f] = t[k + f];
      out += THING_FIELDS;
    } else for (let f = 0; f < THING_FIELDS; f++) done.push(t[k + f]);
  }
  t.length = out;
  for (let k = 0; k < done.length; k += THING_FIELDS) {
    const [kind, x, y, z, , owner] = done.slice(k, k + THING_FIELDS);
    if (kind === THING_FRAG) {
      frag(w, x, y, z);
      // The rest of the room-clearing team goes in hard behind it.
      for (let i = 0; i < w.count; i++)
        if (w.order[i] === ORDER_CLEAR && w.team[i] === w.team[owner]) w.pace[i] = PACE_RUN;
    } else if (kind === THING_SMOKE_FLYING) w.smoke.push(x, y + 1500, z, SMOKE_TICKS);
    else if (kind === THING_CHARGE) detonate(w, x, y, z, BREACH_POWER);
  }
  const s = w.smoke;
  out = 0;
  for (let k = 0; k < s.length; k += SMOKE_FIELDS) {
    if (--s[k + 3] <= 0) continue;
    for (let f = 0; f < SMOKE_FIELDS; f++) s[out + f] = s[k + f];
    out += SMOKE_FIELDS;
  }
  s.length = out;
}

/** Carry out a man's order. Returns true when it keeps him from his own fire this tick. */
function stepOrder(w: World, i: number): boolean {
  const o = w.order[i];
  const arrived = w.pathAt[i] >= w.pathLen[i] && !w.wantPath[i];
  if (o === ORDER_ASSAULT || o === ORDER_FALLBACK) {
    if (arrived) w.order[i] = ORDER_NONE;
    return false;
  }
  if (o === ORDER_CLEAR) {
    if (w.orderTicks[i] === 1) {
      // The grenade man: close enough and a clear throw, and it goes in.
      const tx = w.orderX[i];
      const ty = w.orderY[i] - 700;
      const tz = w.orderZ[i];
      const dx = tx - w.x[i];
      const dy = ty - (w.y[i] + EYE[w.posture[i]]);
      const dz = tz - w.z[i];
      const d = dist3(dx, dy, dz);
      if (d <= 12000 && d > 0) {
        const sy = w.y[i] + EYE[w.posture[i]];
        const ux = Math.trunc((dx * DIR_ONE) / d);
        const uy = Math.trunc((dy * DIR_ONE) / d);
        const uz = Math.trunc((dz * DIR_ONE) / d);
        if (march(w.vox, w.x[i], sy, w.z[i], ux, uy, uz, d, 0) >= d - RAY_STEP) {
          w.things.push(THING_FRAG, tx, ty, tz, GRENADE_FLIGHT, i);
          w.orderTicks[i] = 0;
          w.exposed[i] = 20;
          w.cooldown[i] = Math.max(w.cooldown[i], GRENADE_FLIGHT);
          return true;
        }
      }
    }
    if (arrived && w.orderTicks[i] === 0) w.order[i] = ORDER_NONE;
    return false;
  }
  if (o === ORDER_SUPPRESS) {
    if (--w.orderTicks[i] <= 0) {
      w.order[i] = ORDER_NONE;
      return false;
    }
    if (w.reload[i] > 0 || w.cooldown[i] > 0 || w.mag[i] <= 0) return false;
    if (w.suppress[i] >= SUPPRESS_PINNED) return true;
    shoot(w, i, w.orderX[i], w.orderY[i], w.orderZ[i]);
    return true;
  }
  if (o === ORDER_BREACH) {
    if (!arrived) return true;
    const dx = w.orderX[i] - w.x[i];
    const dz = w.orderZ[i] - w.z[i];
    if (w.orderTicks[i] === 0 && dx * dx + dz * dz > 3000 * 3000) {
      w.order[i] = ORDER_NONE; // could not get to the wall
      return false;
    }
    w.posture[i] = POSTURE_CROUCH;
    if (dx !== 0 || dz !== 0) w.heading[i] = iatan2(dz, dx);
    if (++w.orderTicks[i] < PLANT_TICKS) return true;
    w.things.push(THING_CHARGE, w.orderX[i], w.orderY[i], w.orderZ[i], CHARGE_FUSE, i);
    w.order[i] = ORDER_NONE;
    w.orderTicks[i] = 0;
    if (w.homeNode[i] >= 0) {
      w.goal[i] = w.homeNode[i];
      w.pace[i] = PACE_RUN;
      w.wantPath[i] = 1;
    }
    return true;
  }
  return false;
}

function wound(w: World, i: number, dmg: number): void {
  if (dmg <= 0 || w.state[i] === STATE_DEAD) return;
  w.health[i] -= dmg;
  const was = w.state[i];
  if (w.health[i] <= 0) w.state[i] = STATE_DEAD;
  else if (w.health[i] < HEALTH_DOWN) w.state[i] = STATE_DOWN;
  else return;
  w.posture[i] = POSTURE_PRONE;
  w.pathLen[i] = 0;
  w.pathAt[i] = 0;
  w.target[i] = -1;
  w.aid[i] = -1;
  w.reload[i] = 0;
  if (w.state[i] === STATE_DEAD) w.treated[i] = 0;
  if (was === STATE_OK) lose(w, i);
}

/** Man i has just gone down or died: his side nearby feels it. */
function lose(w: World, i: number): void {
  const hit = w.role[i] === ROLE_LEADER ? LEADER_LOSS_HIT : LOSS_HIT;
  for (let j = 0; j < w.count; j++) {
    if (j === i || w.team[j] !== w.team[i] || w.state[j] !== STATE_OK) continue;
    const dx = w.x[j] - w.x[i];
    const dy = w.y[j] - w.y[i];
    const dz = w.z[j] - w.z[i];
    if (dx * dx + dy * dy + dz * dz > LOSS_RANGE * LOSS_RANGE) continue;
    w.morale[j] = Math.max(0, w.morale[j] - hit);
  }
}

function moraleStep(w: World, i: number): void {
  const s = w.suppress[i];
  let m = w.morale[i];
  if (s > SUPPRESS_CROUCH) m -= Math.trunc(s / 400);
  else if (s < 100) {
    m += 2;
    if ((w.tick + i) % 10 === 0 && w.role[i] !== ROLE_LEADER && leaderNear(w, i)) m += 10;
  }
  if (w.health[i] < HEALTH_WALKING && m > MORALE_SHAKEN + 100) m = MORALE_SHAKEN + 100;
  m = Math.max(0, Math.min(MORALE_MAX, m));
  w.morale[i] = m;
  if (!w.broken[i] && m < MORALE_BREAK && w.order[i] !== ORDER_FALLBACK) {
    w.broken[i] = 1;
    w.pathLen[i] = 0;
    w.pathAt[i] = 0;
    w.target[i] = -1;
    w.aid[i] = -1;
  } else if (w.broken[i] && m >= MORALE_RALLY) w.broken[i] = 0;
}

function leaderNear(w: World, i: number): boolean {
  for (let j = 0; j < w.count; j++) {
    if (w.role[j] !== ROLE_LEADER || w.team[j] !== w.team[i] || w.state[j] !== STATE_OK) continue;
    const dx = w.x[j] - w.x[i];
    const dy = w.y[j] - w.y[i];
    const dz = w.z[j] - w.z[i];
    if (dx * dx + dy * dy + dz * dz <= LEADER_RANGE * LEADER_RANGE) return true;
  }
  return false;
}

/** Morale state for the interface: steady, shaken, pinned or broken. */
export function moraleState(w: World, i: number): number {
  if (w.broken[i]) return MORALE_STATE_BROKEN;
  if (w.suppress[i] >= SUPPRESS_PINNED) return MORALE_STATE_PINNED;
  if (w.morale[i] < MORALE_SHAKEN) return MORALE_STATE_SHAKEN;
  return MORALE_STEADY;
}

/** Down men bleed until treated. Every second, each untreated man who is down and has no one
 * on the way gets the medic if he is free and near, else the nearest free buddy. */
function bleedAndCall(w: World): void {
  for (let d = 0; d < w.count; d++) {
    if (w.state[d] !== STATE_DOWN || w.treated[d]) continue;
    if ((w.tick + d) % BLEED_TICKS === 0) wound(w, d, 1);
    if (w.state[d] !== STATE_DOWN || (w.tick + d) % TICK_HZ !== 0) continue;
    let coming = false;
    for (let j = 0; j < w.count && !coming; j++) coming = w.aid[j] === d && w.state[j] === STATE_OK;
    if (coming) continue;
    let best = -1;
    let bestD = 0;
    for (let pass = 0; pass < 2 && best < 0; pass++) {
      const range = pass === 0 ? MEDIC_RANGE : BUDDY_RANGE;
      for (let j = 0; j < w.count; j++) {
        if (w.team[j] !== w.team[d] || w.state[j] !== STATE_OK || w.broken[j]) continue;
        if (w.aid[j] >= 0 || w.suppress[j] >= SUPPRESS_PINNED) continue;
        if (pass === 0 && w.role[j] !== ROLE_MEDIC) continue;
        const dx = w.x[j] - w.x[d];
        const dy = w.y[j] - w.y[d];
        const dz = w.z[j] - w.z[d];
        const dd = dx * dx + dy * dy + dz * dz;
        if (dd > range * range) continue;
        if (best < 0 || dd < bestD) {
          best = j;
          bestD = dd;
        }
      }
    }
    if (best < 0) continue;
    w.aid[best] = d;
    w.aidTicks[best] = 0;
    w.goal[best] = w.node[d];
    w.pace[best] = PACE_RUN;
    w.wantPath[best] = 1;
  }
}

/** Man i is giving aid: once beside the wounded man and still, he works on him. Returns true
 * while he is busy (he does not shoot). */
function giveAid(w: World, i: number): boolean {
  const d = w.aid[i];
  if (d < 0) return false;
  if (w.state[d] !== STATE_DOWN || w.treated[d]) {
    w.aid[i] = -1;
    w.aidTicks[i] = 0;
    return false;
  }
  if (w.pathAt[i] < w.pathLen[i] || w.wantPath[i]) return true;
  const dx = w.x[d] - w.x[i];
  const dy = w.y[d] - w.y[i];
  const dz = w.z[d] - w.z[i];
  if (dx * dx + dy * dy + dz * dz > AID_REACH * AID_REACH) {
    // Could not get there: give up and let someone else be called.
    w.aid[i] = -1;
    w.aidTicks[i] = 0;
    return false;
  }
  w.posture[i] = POSTURE_CROUCH;
  if (dx !== 0 || dz !== 0) w.heading[i] = iatan2(dz, dx);
  if (w.suppress[i] >= SUPPRESS_PINNED) return true;
  w.aidTicks[i]++;
  const medic = w.role[i] === ROLE_MEDIC;
  if (w.aidTicks[i] < (medic ? MEDIC_TICKS : BUDDY_TICKS)) return true;
  w.treatedCount++;
  if (medic) {
    w.state[d] = STATE_OK;
    w.health[d] = MEDIC_HEALTH;
    w.posture[d] = POSTURE_CROUCH;
    w.morale[d] = MORALE_SHAKEN;
    w.suppress[d] = 0;
  } else w.treated[d] = 1;
  w.aid[i] = -1;
  w.aidTicks[i] = 0;
  return false;
}

/**
 * After the structure changed: rebuild sight and navigation around it, drop men whose floor
 * went from under them to the level below, and send anyone on the move to find a new way.
 */
function settle(w: World): void {
  const d = takeDirty(w.st);
  if (!d) return;
  w.pieces = blockPieces(w.block, w.st);
  refreshVoxels(w.vox, w.pieces, d);
  const n = w.nav;
  refreshNav(
    n,
    w.block,
    w.pieces,
    w.st,
    Math.floor((d.x0 - n.minX) / CELL) - 1,
    Math.floor((d.x1 - n.minX) / CELL) + 1,
    Math.floor((d.z0 - n.minZ) / CELL) - 1,
    Math.floor((d.z1 - n.minZ) / CELL) + 1,
  );
  for (let i = 0; i < w.count; i++) {
    if (w.state[i] !== STATE_DEAD && w.pathAt[i] < w.pathLen[i] && w.goal[i] >= 0) {
      if (!n.walk[w.goal[i]]) {
        const [gx, , gz] = nodeCentre(n, w.goal[i]);
        w.goal[i] = nearestWalkable(n, gx, gz, nodeLevel(n, w.goal[i]), 8);
      }
      w.pathLen[i] = 0;
      w.pathAt[i] = 0;
      if (w.goal[i] >= 0) w.wantPath[i] = 1;
    }
    if (n.walk[w.node[i]]) continue;
    const from = nodeLevel(n, w.node[i]);
    // His floor fell: he lands on the nearest floor below. Otherwise he was buried or walled
    // in: out to the nearest open cell on the same level, or failing that the ground.
    let node = -1;
    for (let l = from - 1; l >= 0 && node < 0; l--) node = nearestWalkable(n, w.x[i], w.z[i], l, 3);
    if (node < 0) node = nearestWalkable(n, w.x[i], w.z[i], from, 6);
    if (node < 0) node = nearestWalkable(n, w.x[i], w.z[i], 0, 12);
    if (node < 0) continue;
    const to = nodeLevel(n, node);
    const [cx, , cz] = nodeCentre(n, node);
    w.x[i] = cx;
    w.z[i] = cz;
    w.node[i] = node;
    w.y[i] = to * STOREY;
    w.pathLen[i] = 0;
    w.pathAt[i] = 0;
    if (to < from) wound(w, i, 35 * (from - to) + nextInt(w.rng, 20));
  }
}

export function step(w: World, cmds: Command[] = []): void {
  w.shots.length = 0;
  w.blasts.length = 0;
  stepStructure(w.block, w.st);
  stepThings(w);
  for (const c of cmds) applyCommand(w, c);
  settle(w);
  bleedAndCall(w);
  planPaths(w);
  for (let i = 0; i < w.count; i++) {
    if (w.state[i] !== STATE_OK) continue;
    move(w, i);
    moraleStep(w, i);
    if (w.suppress[i] > 0) w.suppress[i] = Math.max(0, w.suppress[i] - SUPPRESS_DECAY);
    if (giveAid(w, i)) continue;
    if (w.broken[i]) continue;
    if (w.order[i] !== ORDER_NONE && stepOrder(w, i)) {
      if (w.cooldown[i] > 0) w.cooldown[i]--;
      continue;
    }
    const every = w.order[i] === ORDER_CLEAR ? 2 : 10;
    if ((w.tick + i) % every === 0) scan(w, i, every);
    if (
      (w.tick + i) % 10 === 5 &&
      w.order[i] === ORDER_NONE &&
      !w.wantPath[i] &&
      (w.pathAt[i] >= w.pathLen[i] || w.pace[i] !== PACE_RUN)
    )
      takeCover(w, i);
    if (w.target[i] >= 0 && w.aimFor[i] < AIM_SETTLE) w.aimFor[i]++;
    if (w.reload[i] > 0) {
      if (--w.reload[i] === 0) w.mag[i] = Math.min(w.ammo[i], WEAPON[w.role[i]][7]);
      continue;
    }
    if (w.cooldown[i] > 0) {
      w.cooldown[i]--;
      continue;
    }
    const t = w.target[i];
    if (w.mag[i] <= 0 || w.suppress[i] >= SUPPRESS_PINNED) continue;
    if (t < 0 || w.state[t] !== STATE_OK) {
      // Nobody in sight, but rounds coming in: fire back toward where they come from, a
      // round every so often, until he picks out the shooter or the fire stops.
      if (
        w.tick - w.threatAt[i] < RETURN_FIRE_TICKS &&
        w.pathAt[i] >= w.pathLen[i] &&
        nextInt(w.rng, 1000) < RETURN_FIRE_CHANCE
      ) {
        w.target[i] = -1;
        w.aimFor[i] = 0;
        shoot(w, i, w.threatX[i], w.threatY[i], w.threatZ[i]);
        w.cooldown[i] *= 2;
      }
      continue;
    }
    if (
      w.pace[i] === PACE_RUN &&
      w.pathAt[i] < w.pathLen[i] &&
      w.order[i] !== ORDER_ASSAULT &&
      w.order[i] !== ORDER_CLEAR
    )
      continue;
    fire(w, i);
  }
  w.tick++;
}

export function hashWorld(w: World): number {
  let h = hashInt(FNV_OFFSET, w.tick);
  h = hashInt(h, w.rng[0]);
  h = hashInt(h, w.count);
  const n = w.count;
  h = hashArray(h, w.state, n);
  h = hashArray(h, w.health, n);
  h = hashArray(h, w.posture, n);
  h = hashArray(h, w.x, n);
  h = hashArray(h, w.y, n);
  h = hashArray(h, w.z, n);
  h = hashArray(h, w.heading, n);
  h = hashArray(h, w.node, n);
  h = hashArray(h, w.pathAt, n);
  h = hashArray(h, w.pathLen, n);
  h = hashArray(h, w.target, n);
  h = hashArray(h, w.spotOn, n);
  h = hashArray(h, w.spotFor, n);
  h = hashArray(h, w.aimFor, n);
  h = hashArray(h, w.threatAt, n);
  h = hashArray(h, w.coverAt, n);
  h = hashArray(h, w.cooldown, n);
  h = hashArray(h, w.ammo, n);
  h = hashArray(h, w.exposed, n);
  h = hashArray(h, w.suppress, n);
  h = hashArray(h, w.mag, n);
  h = hashArray(h, w.reload, n);
  h = hashArray(h, w.morale, n);
  h = hashArray(h, w.broken, n);
  h = hashArray(h, w.treated, n);
  h = hashArray(h, w.aid, n);
  h = hashArray(h, w.aidTicks, n);
  h = hashArray(h, w.order, n);
  h = hashArray(h, w.orderTicks, n);
  h = hashInt(h, w.things.length);
  for (const v of w.things) h = hashInt(h, v);
  for (const v of w.smoke) h = hashInt(h, v);
  // The damage state is large and rarely changes: rehash it only when it has.
  const st = w.st;
  if (st.hashedVersion !== st.version) {
    let d = hashInt(FNV_OFFSET, st.version);
    d = hashArray(d, st.panel, st.panel.length);
    d = hashArray(d, st.slab, st.slab.length);
    d = hashArray(d, st.panelHp, st.panelHp.length);
    d = hashArray(d, st.slabHp, st.slabHp.length);
    st.hash = hashArray(d, st.rubble, st.rubble.length);
    st.hashedVersion = st.version;
  }
  h = hashInt(h, st.waveIn);
  return hashInt(h, st.hash);
}

export { nodeLevel, nodeOf };
