// The enemy squad's commander: a defence in depth of one building. It runs in the
// simulation (every machine in a co-op game runs it and gets the same orders) and speaks
// only through the same commands a player gives.
//
// The building is held as a ladder of positions from the front facade back: first floor
// front windows, second floor front windows, the middle of each floor, the rear windows.
// Fireteam A starts at the first, B at the second (the depth). A fireteam that is pressed
// (an enemy close, men lost, pinned down) falls back two rungs, but only after the other
// fireteam has opened suppressive fire on the threat. An enemy who gets into the building
// (a breach or a door) is counter-attacked by whichever fireteam is not in contact: a
// grenade and in, then back to its position.
import { PANEL_WINDOW, SIDE_E, SIDE_N, SIDE_S, SIDE_W, STOREY } from './block';
import { nodeLevel } from './nav';
import {
  buildingAt,
  CMD_CLEAR,
  CMD_FALLBACK,
  CMD_MOVE,
  CMD_SUPPRESS,
  MORALE_SHAKEN,
  PACE_SNEAK,
  STATE_DEAD,
  STATE_OK,
  TICK_HZ,
  type Command,
  type World,
} from './world';

const THINK = TICK_HZ; // each squad thinks once a second
const MEMORY = 10 * TICK_HZ; // an enemy seen is remembered this long
const CLOSE = 10000; // an enemy this close to a fireteam presses it
const HEARD = 8000; // and is known without being seen
const PINNED_THINKS = 4;
const FALLBACK_COOLDOWN = 20 * TICK_HZ;
const COVER_LEAD = 2 * TICK_HZ; // the cover fire starts this long before the move
const COUNTER_COOLDOWN = 40 * TICK_HZ;
const COUNTER_RETURN = 25 * TICK_HZ;
/** an enemy known this close to the building, off a side the squad is not watching, turns
 * the fireteam not in contact to the windows on that side */
const FLANK_RANGE = 70000;
const FLANK_COOLDOWN = 15 * TICK_HZ;
/** a known muzzle this close to an enemy gives him away */
const SHOOTER_NEAR = 3000;

export interface Spot {
  x: number;
  z: number;
  level: number;
}

interface Fireteam {
  men: number[];
  /** rung of the ladder it holds */
  at: number;
  /** casualties it had when it took that rung */
  lostAt: number;
  pinned: number;
  movedAt: number;
  /** the facade it is turned to watch, -1 its rung's own */
  facing: number;
}

export interface AiSquad {
  team: number;
  building: number;
  front: number;
  ladder: Spot[][];
  teams: Fireteam[];
  pending: { at: number; cmd: Command }[];
  counterAt: number;
}

export interface Ai {
  squads: AiSquad[];
  /** last tick each man was seen by the other side's commander */
  seen: Int32Array;
}

export function createAi(): Ai {
  return { squads: [], seen: new Int32Array(256).fill(-1e9) };
}

const OPPOSITE = [SIDE_S, SIDE_W, SIDE_N, SIDE_E];

/** Points 1.2 m inside each window of a facade, in mm: where a man stands to fire out. */
export function windowSpots(
  w: World,
  building: number,
  level: number,
  side: number,
): [number, number][] {
  const out: [number, number][] = [];
  for (const p of w.block.panels) {
    if (p.building !== building || p.floor !== level || p.side !== side || p.kind !== PANEL_WINDOW)
      continue;
    const mx = (p.ax + p.bx) / 2;
    const mz = (p.az + p.bz) / 2;
    const inX = side === SIDE_E ? -1200 : side === SIDE_W ? 1200 : 0;
    const inZ = side === SIDE_S ? -1200 : side === SIDE_N ? 1200 : 0;
    out.push([mx + inX, mz + inZ]);
  }
  return out;
}

/** Window spots of a facade moved `depth` mm further into the building. */
function spotsIn(w: World, building: number, level: number, side: number, depth: number): Spot[] {
  const dx = side === SIDE_E ? -depth : side === SIDE_W ? depth : 0;
  const dz = side === SIDE_S ? -depth : side === SIDE_N ? depth : 0;
  return windowSpots(w, building, level, side).map(([x, z]) => ({ x: x + dx, z: z + dz, level }));
}

/** Five spots spread along a line of spots (a fireteam's position). */
function five(spots: Spot[]): Spot[] {
  if (spots.length <= 5) return spots;
  const out: Spot[] = [];
  for (let k = 0; k < 5; k++) out.push(spots[Math.trunc(((2 * k + 1) * spots.length) / 10)]);
  return out;
}

/** Set ten men to hold a building whose `front` facade faces the enemy. They are placed on
 * the first two rungs at once. */
export function defendBuilding(
  w: World,
  ai: Ai,
  team: number,
  men: number[],
  building: number,
  front: number,
): AiSquad {
  const b = w.block.buildings[building];
  const across = front === SIDE_N || front === SIDE_S ? b.z1 - b.z0 : b.x1 - b.x0;
  const mid = Math.trunc(across / 2) - 1200;
  const top = Math.min(2, b.floors - 1);
  const ladder: Spot[][] = [];
  for (const depth of [0, mid])
    for (let level = 1; level <= top; level++)
      ladder.push(five(spotsIn(w, building, level, front, depth)));
  for (let level = 1; level <= top; level++)
    ladder.push(
      five(windowSpots(w, building, level, OPPOSITE[front]).map(([x, z]) => ({ x, z, level }))),
    );
  const sq: AiSquad = {
    team,
    building,
    front,
    ladder: ladder.filter((l) => l.length > 0),
    teams: [
      { men: men.slice(0, 5), at: 0, lostAt: 0, pinned: 0, movedAt: -1e9, facing: -1 },
      { men: men.slice(5), at: 1, lostAt: 0, pinned: 0, movedAt: -1e9, facing: -1 },
    ],
    pending: [],
    counterAt: -1e9,
  };
  ai.squads.push(sq);
  return sq;
}

/** The first two rungs, where the men of a new squad should be placed. */
export function startSpots(sq: AiSquad): Spot[] {
  return [...sq.ladder[0], ...sq.ladder[Math.min(1, sq.ladder.length - 1)]];
}

const alive = (w: World, men: number[]) => men.filter((m) => w.state[m] === STATE_OK);
const lost = (w: World, men: number[]) => men.filter((m) => w.state[m] !== STATE_OK).length;

function centre(w: World, men: number[]): [number, number, number] {
  let x = 0;
  let y = 0;
  let z = 0;
  for (const m of men) {
    x += w.x[m];
    y += w.y[m];
    z += w.z[m];
  }
  const n = Math.max(1, men.length);
  return [Math.trunc(x / n), Math.trunc(y / n), Math.trunc(z / n)];
}

/** The nearest enemy the commander knows of to a point, and its squared distance. */
function nearestKnown(
  w: World,
  ai: Ai,
  team: number,
  x: number,
  y: number,
  z: number,
): [number, number] {
  let best = -1;
  let bestD = 0;
  for (let j = 0; j < w.count; j++) {
    if (w.team[j] === team || w.state[j] === STATE_DEAD) continue;
    if (w.tick - ai.seen[j] > MEMORY) continue;
    const dx = w.x[j] - x;
    const dy = (w.y[j] - y) * 2; // a floor apart is further than it looks
    const dz = w.z[j] - z;
    const d = dx * dx + dy * dy + dz * dz;
    if (best < 0 || d < bestD) {
      best = j;
      bestD = d;
    }
  }
  return [best, bestD];
}

/** Orders a spot at a time, so each man takes his own window. */
function goTo(
  sq: AiSquad,
  at: number,
  men: number[],
  spots: Spot[],
  type: number,
  pace: number,
): void {
  men.forEach((m, k) => {
    const s = spots[k % spots.length];
    sq.pending.push({ at, cmd: { type, men: [m], x: s.x, z: s.z, level: s.level, pace } });
  });
}

/** Orders the AI gives this tick. Call once a tick, before step(). */
export function thinkAi(w: World, ai: Ai): Command[] {
  // What the commanders know: every enemy one of their men has in his sights, and anyone
  // moving close enough to be heard.
  for (let i = 0; i < w.count; i++) {
    if (w.state[i] !== STATE_OK) continue;
    const t = w.target[i];
    if (t >= 0) ai.seen[t] = w.tick;
  }
  // Rounds coming in tell where they come from: the enemy nearest the muzzle is known.
  if (w.tick % 5 === 0)
    for (let i = 0; i < w.count; i++) {
      if (w.state[i] !== STATE_OK || w.tick - w.threatAt[i] > 5) continue;
      let best = -1;
      let bestD = SHOOTER_NEAR * SHOOTER_NEAR;
      for (let j = 0; j < w.count; j++) {
        if (w.team[j] === w.team[i] || w.state[j] !== STATE_OK) continue;
        const dx = w.x[j] - w.threatX[i];
        const dz = w.z[j] - w.threatZ[i];
        const d = dx * dx + dz * dz;
        if (d < bestD) {
          best = j;
          bestD = d;
        }
      }
      if (best >= 0) ai.seen[best] = w.tick;
    }
  if (w.tick % 5 === 0)
    for (let i = 0; i < w.count; i++)
      for (let j = 0; j < w.count; j++) {
        if (w.team[i] === w.team[j] || w.state[i] !== STATE_OK) continue;
        const dx = w.x[j] - w.x[i];
        const dy = w.y[j] - w.y[i];
        const dz = w.z[j] - w.z[i];
        if (dx * dx + dy * dy * 4 + dz * dz < HEARD * HEARD) ai.seen[j] = w.tick;
      }

  const out: Command[] = [];
  ai.squads.forEach((sq, k) => {
    if ((w.tick + k * 7) % THINK === 0) think(w, ai, sq);
    sq.pending = sq.pending.filter((p) => {
      if (p.at > w.tick) return true;
      out.push(p.cmd);
      return false;
    });
  });
  return out;
}

function think(w: World, ai: Ai, sq: AiSquad): void {
  if (counterAttack(w, ai, sq)) return;
  if (watchFlank(w, ai, sq)) return;
  const t = w.tick;
  for (let f = 0; f < sq.teams.length; f++) {
    const ft = sq.teams[f];
    const other = sq.teams[1 - f];
    const up = alive(w, ft.men);
    if (up.length === 0) continue;
    const [cx, cy, cz] = centre(w, up);
    const [enemy, d2] = nearestKnown(w, ai, sq.team, cx, cy, cz);
    let suppressed = 0;
    for (const m of up) suppressed += w.suppress[m];
    ft.pinned = suppressed / up.length >= 500 ? ft.pinned + 1 : 0;
    const pressed =
      enemy >= 0 &&
      (d2 < CLOSE * CLOSE || lost(w, ft.men) - ft.lostAt >= 2 || ft.pinned >= PINNED_THINKS);
    // One fireteam moves at a time, and not too often.
    if (!pressed || t - ft.movedAt < FALLBACK_COOLDOWN || t - other.movedAt < COVER_LEAD * 4)
      continue;
    const next = rungBehind(w, ai, sq, ft.at, other.at);
    if (next < 0) continue;
    // Cover first: the other fireteam opens up on the threat if it is outside, then this
    // one moves. Inside the building, firing blind would hit their own.
    const outside = buildingAt(w, w.x[enemy], w.z[enemy]) !== sq.building;
    const cover = outside ? alive(w, other.men).filter((m) => !w.broken[m]) : [];
    if (cover.length > 0)
      sq.pending.push({
        at: t,
        cmd: {
          type: CMD_SUPPRESS,
          men: cover,
          x: w.x[enemy],
          z: w.z[enemy],
          y: w.y[enemy] + 1000,
          level: nodeLevel(w.nav, w.node[enemy]),
          pace: 0,
        },
      });
    sq.pending = sq.pending.filter((p) => !p.cmd.men.some((m) => up.includes(m)));
    goTo(sq, t + (cover.length > 0 ? COVER_LEAD : 0), up, sq.ladder[next], CMD_FALLBACK, 0);
    ft.at = next;
    ft.facing = -1;
    ft.lostAt = lost(w, ft.men);
    ft.pinned = 0;
    ft.movedAt = t;
    return;
  }
}

/** The facade of the building that faces a point outside it. */
function sideToward(w: World, building: number, x: number, z: number): number {
  const b = w.block.buildings[building];
  const dx = x - (b.x0 + b.x1) / 2;
  const dz = z - (b.z0 + b.z1) / 2;
  const hx = (b.x1 - b.x0) / 2;
  const hz = (b.z1 - b.z0) / 2;
  // compare against the half sizes so a long building is judged by its own proportions
  if (Math.abs(dx) * hz > Math.abs(dz) * hx) return dx > 0 ? SIDE_E : SIDE_W;
  return dz > 0 ? SIDE_S : SIDE_N;
}

/** An enemy coming at a side nobody watches: the fireteam not in contact turns to the windows
 * on that side, on the floor it holds. Returns true if it moved. */
function watchFlank(w: World, ai: Ai, sq: AiSquad): boolean {
  const b = w.block.buildings[sq.building];
  const cx = Math.trunc((b.x0 + b.x1) / 2);
  const cz = Math.trunc((b.z0 + b.z1) / 2);
  const [e, d2] = nearestKnown(w, ai, sq.team, cx, STOREY, cz);
  if (e < 0 || d2 > FLANK_RANGE * FLANK_RANGE) return false;
  if (buildingAt(w, w.x[e], w.z[e]) === sq.building) return false;
  const side = sideToward(w, sq.building, w.x[e], w.z[e]);
  const watched = (ft: Fireteam) => (ft.facing >= 0 ? ft.facing : sq.front);
  if (sq.teams.some((ft) => alive(w, ft.men).length > 0 && watched(ft) === side)) return false;
  // the fireteam with fewer men engaging
  let pick = -1;
  let fewest = 1e9;
  sq.teams.forEach((ft, f) => {
    const up = alive(w, ft.men).filter((m) => !w.broken[m]);
    if (up.length === 0 || w.tick - ft.movedAt < FLANK_COOLDOWN) return;
    const busy = up.filter((m) => w.target[m] >= 0).length;
    if (busy < fewest) {
      fewest = busy;
      pick = f;
    }
  });
  if (pick < 0) return false;
  const ft = sq.teams[pick];
  const up = alive(w, ft.men).filter((m) => !w.broken[m]);
  const level = sq.ladder[ft.at][0].level;
  const spots = five(windowSpots(w, sq.building, level, side).map(([x, z]) => ({ x, z, level })));
  if (spots.length === 0) return false;
  sq.pending = sq.pending.filter((p) => !p.cmd.men.some((m) => up.includes(m)));
  goTo(sq, w.tick, up, spots, CMD_MOVE, 0);
  ft.facing = side;
  ft.movedAt = w.tick;
  return true;
}

/** The nearest rung further back than `from` that the other fireteam does not hold and no
 * known enemy is close to; -1 if there is none. */
function rungBehind(w: World, ai: Ai, sq: AiSquad, from: number, taken: number): number {
  for (let r = from + 1; r < sq.ladder.length; r++) {
    if (r === taken) continue;
    const spots = sq.ladder[r];
    let x = 0;
    let z = 0;
    for (const s of spots) {
      x += s.x;
      z += s.z;
    }
    x = Math.trunc(x / spots.length);
    z = Math.trunc(z / spots.length);
    const [e, d2] = nearestKnown(w, ai, sq.team, x, spots[0].level * STOREY, z);
    if (e < 0 || d2 >= CLOSE * CLOSE) return r;
  }
  return -1;
}

/** Counter-attack whoever has got into the building, with the fireteam further from him
 * (the one he is not pinning down). Returns true if it went in. */
function counterAttack(w: World, ai: Ai, sq: AiSquad): boolean {
  const t = w.tick;
  if (t - sq.counterAt < COUNTER_COOLDOWN) return false;
  let inside = -1;
  for (let j = 0; j < w.count && inside < 0; j++)
    if (
      w.team[j] !== sq.team &&
      w.state[j] === STATE_OK &&
      t - ai.seen[j] <= THINK &&
      buildingAt(w, w.x[j], w.z[j]) === sq.building
    )
      inside = j;
  if (inside < 0) return false;
  let best = -1;
  let bestD = 0;
  sq.teams.forEach((ft, f) => {
    const up = alive(w, ft.men).filter((m) => !w.broken[m] && w.morale[m] >= MORALE_SHAKEN);
    if (up.length < 3) return;
    const [cx, cy, cz] = centre(w, up);
    const dx = w.x[inside] - cx;
    const dy = w.y[inside] - cy;
    const dz = w.z[inside] - cz;
    const d = dx * dx + dy * dy + dz * dz;
    if (best < 0 || d > bestD) {
      best = f;
      bestD = d;
    }
  });
  if (best < 0) return false;
  const ft = sq.teams[best];
  const up = alive(w, ft.men).filter((m) => !w.broken[m]);
  const level = Math.max(0, Math.round(w.y[inside] / STOREY));
  sq.pending = sq.pending.filter((p) => !p.cmd.men.some((m) => up.includes(m)));
  sq.pending.push({
    at: t,
    cmd: { type: CMD_CLEAR, men: up, x: w.x[inside], z: w.z[inside], level, pace: 0 },
  });
  goTo(sq, t + COUNTER_RETURN, up, sq.ladder[ft.at], CMD_MOVE, PACE_SNEAK);
  sq.counterAt = t;
  ft.movedAt = t;
  ft.facing = -1;
  return true;
}
