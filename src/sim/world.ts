// The simulation world: the block (structure, voxels, navigation) and the men in it.
// Integers only. Advanced by step() at a fixed 20 Hz from commands, hashed every tick.
import { createBlock, STOREY, type Block } from './block';
import { iatan2, isqrt } from './fixed';
import { FNV_OFFSET, hashArray, hashInt } from './hash';
import {
  buildNav,
  CELL,
  findPath,
  LEVELS,
  nearestWalkable,
  nodeCentre,
  nodeLevel,
  nodeOf,
  refreshNav,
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
const PATHS_PER_TICK = 1; // A* searches a tick: keeps the worst tick well inside budget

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
const WEAPON = [
  [200000, 6, 14, 16, 40, 60, 70, 30, 50, 210],
  [200000, 8, 3, 28, 40, 60, 120, 100, 130, 600],
  [260000, 7, 30, 5, 60, 40, 80, 10, 50, 100],
  [200000, 6, 14, 18, 40, 60, 70, 30, 50, 150],
  [200000, 6, 16, 18, 40, 60, 70, 30, 50, 210],
  [200000, 6, 20, 20, 40, 60, 70, 30, 50, 150],
];

// Wounds: below WALKING a man is walking wounded (slower, shakier aim); below DOWN he is down
// and bleeds one point a second until someone treats him. A buddy stops the bleeding; the
// medic patches him up enough to fight again.
export const HEALTH_WALKING = 70;
export const HEALTH_DOWN = 50;
const BLEED_TICKS = 20;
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
export interface Command {
  type: number;
  men: number[];
  x: number;
  z: number;
  level: number;
  pace: number;
  power?: number;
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
  cooldown: Int16Array;
  ammo: Int16Array;
  suppress: Int16Array;
  /** ticks left standing up after firing: a man who shoots shows himself */
  exposed: Int16Array;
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
    cooldown: new Int16Array(MAX_MEN),
    ammo: new Int16Array(MAX_MEN),
    suppress: new Int16Array(MAX_MEN),
    exposed: new Int16Array(MAX_MEN),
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
  if (c.type !== CMD_MOVE) return;
  // Spread the men over a small grid around the point so they do not stack.
  c.men.forEach((m, k) => {
    if (m < 0 || m >= w.count || w.state[m] !== STATE_OK || w.broken[m]) return;
    w.aid[m] = -1;
    w.aidTicks[m] = 0;
    const ox = ((k % 3) - 1) * 1500;
    const oz = (Math.trunc(k / 3) - 1) * 1500;
    const goal = nearestWalkable(w.nav, c.x + ox, c.z + oz, c.level, 8);
    if (goal < 0) return;
    w.goal[m] = goal;
    w.pace[m] = c.pace;
    w.wantPath[m] = 1;
  });
}

function planPaths(w: World): void {
  let done = 0;
  for (let n = 0; n < w.count && done < PATHS_PER_TICK; n++) {
    const i = (w.pathCursor + n) % w.count;
    if (!w.wantPath[i]) continue;
    w.wantPath[i] = 0;
    done++;
    const out = w.path.subarray(i * PATH_MAX, (i + 1) * PATH_MAX);
    const len = findPath(w.nav, w.node[i], w.goal[i], out);
    w.pathLen[i] = len < 0 ? 0 : len;
    w.pathAt[i] = 0;
  }
  if (w.count > 0) w.pathCursor = (w.pathCursor + 1) % w.count;
}

function move(w: World, i: number): void {
  if (w.pathAt[i] >= w.pathLen[i]) {
    if (w.exposed[i] > 0) w.exposed[i]--;
    else if (w.posture[i] === POSTURE_STAND) w.posture[i] = POSTURE_CROUCH;
    if (w.suppress[i] >= SUPPRESS_PINNED || w.broken[i]) w.posture[i] = POSTURE_PRONE;
    else if (w.posture[i] === POSTURE_PRONE) w.posture[i] = POSTURE_CROUCH;
    return;
  }
  const pinned = w.suppress[i] >= SUPPRESS_PINNED || w.broken[i] === 1;
  let speed = SPEED[w.pace[i]];
  if (pinned) speed = CRAWL;
  else if (
    (w.suppress[i] >= SUPPRESS_CROUCH || w.morale[i] < MORALE_SHAKEN) &&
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
  const ux = Math.trunc((dx * DIR_ONE) / d);
  const uy = Math.trunc((dy * DIR_ONE) / d);
  const uz = Math.trunc((dz * DIR_ONE) / d);
  return march(w.vox, sx, sy, sz, ux, uy, uz, d, 0) >= d - RAY_STEP;
}

function scan(w: World, i: number): void {
  const range = WEAPON[w.role[i]][0];
  const r2 = range * range;
  let tried = 0;
  let lastD = -1;
  let lastJ = -1;
  w.target[i] = -1;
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
    if (best < 0) return;
    tried++;
    if (canSee(w, i, best, true)) {
      w.target[i] = best;
      return;
    }
    lastD = bestD;
    lastJ = best;
  }
}

function fire(w: World, i: number): void {
  const t = w.target[i];
  const wp = WEAPON[w.role[i]];
  // Rise to fire over the cover, and stay exposed for a moment after.
  if (w.posture[i] === POSTURE_CROUCH && w.pathAt[i] >= w.pathLen[i]) w.posture[i] = POSTURE_STAND;
  w.exposed[i] = 30;
  const [sx, sy, sz] = eyeToward(w, i, w.x[t], w.z[t]);
  const ty = w.y[t] + Math.trunc((BODY[w.posture[t]] * 2) / 3);
  let dx = w.x[t] - sx;
  let dy = ty - sy;
  let dz = w.z[t] - sz;
  const dist = isqrt(dx * dx + dy * dy + dz * dz);
  if (dist === 0) return;
  let spread = wp[3];
  spread = Math.trunc((spread * (1000 + w.suppress[i])) / 1000);
  if (w.pathAt[i] < w.pathLen[i]) spread *= 2;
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
  for (let j = 0; j < w.count; j++) {
    if (j === i || j === hit || w.state[j] === STATE_DEAD) continue;
    const wx = w.x[j] - sx;
    const wy = w.y[j] + 800 - sy;
    const wz = w.z[j] - sz;
    const tAlong = Math.trunc((wx * ux + wy * uy + wz * uz) / DIR_ONE);
    if (tAlong <= 0 || tAlong > hitT + 1500) continue;
    const cx = Math.trunc((ux * tAlong) / DIR_ONE) - wx;
    const cy = Math.trunc((uy * tAlong) / DIR_ONE) - wy;
    const cz = Math.trunc((uz * tAlong) / DIR_ONE) - wz;
    if (cx * cx + cy * cy + cz * cz < 1500 * 1500)
      w.suppress[j] = Math.min(SUPPRESS_MAX, w.suppress[j] + wp[6]);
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
  if (!w.broken[i] && m < MORALE_BREAK) {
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
    if ((w.tick + i) % 10 === 0) scan(w, i);
    if (w.reload[i] > 0) {
      if (--w.reload[i] === 0) w.mag[i] = Math.min(w.ammo[i], WEAPON[w.role[i]][7]);
      continue;
    }
    if (w.cooldown[i] > 0) {
      w.cooldown[i]--;
      continue;
    }
    const t = w.target[i];
    if (t < 0 || w.state[t] !== STATE_OK || w.mag[i] <= 0) continue;
    if (w.suppress[i] >= SUPPRESS_PINNED) continue;
    if (w.pace[i] === PACE_RUN && w.pathAt[i] < w.pathLen[i]) continue;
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
