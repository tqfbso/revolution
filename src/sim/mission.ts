// The mission, "Hold the crossroads": a full round of 20 to 30 minutes. It runs in the
// simulation, so every machine in a co-op game sees the same objectives fall and the same
// enemy arrive.
//
// Your platoon, three squads of ten, forms up out of sight in the south-west corner. An enemy
// squad holds A (the corner block on the two streets) and another holds C (the tall block
// at the far end of the north street); a third waits in B, the terrace between them, as the
// reserve, looking north out of the fight until it is sent. Take A and C: a building is
// taken once your men are in it and no enemy able to fight is, for ten seconds running. A
// garrison down to its last two men, with three of yours inside, pulls out for the north
// edge after eight seconds rather than hold out room by room. When the first one falls the
// reserve comes out of B to take it back. When both are yours the enemy counter-attacks: two
// fresh squads from the south and the east, and a third three minutes later. Hold both for
// six minutes.
//
// Lost: your whole platoon out of the fight, both buildings back in enemy hands while you
// hold, or the assault not done in 22 minutes.
import { SIDE_N } from './block';
import { createAi, defendBuilding, startSpots, thinkAi, type Ai } from './ai';
import { raidStrength, startRaid, thinkRaids, type Raid } from './raid';
import { SQUAD } from './scenario';
import { mm } from './fixed';
import {
  addMan,
  buildingAt,
  CMD_FALLBACK,
  PACE_RUN,
  STATE_OK,
  TICK_HZ,
  type Command,
  type World,
} from './world';

export const PHASE_ASSAULT = 0;
export const PHASE_HOLD = 1;
export const PHASE_WON = 2;
export const PHASE_LOST = 3;

/** news, sent with the tick it happened in: [kind, building] */
export const NEWS_TAKEN = 1;
export const NEWS_RETAKEN = 2;
export const NEWS_RESERVE = 3;
export const NEWS_COUNTER = 4;
export const NEWS_WAVE = 5;
export const NEWS_WON = 6;
export const NEWS_LOST = 7;
export const NEWS_WITHDRAW = 8;

/** why a mission ended */
export const END_NONE = 0;
export const END_HELD = 1;
export const END_ROUTED = 2;
export const END_WIPED = 3;
export const END_RETAKEN = 4;
export const END_TIME = 5;

const MINUTE = 60 * TICK_HZ;
const TAKE_TICKS = 10 * TICK_HZ;
const RETAKE_TICKS = 20 * TICK_HZ;
const ASSAULT_LIMIT = 22 * MINUTE;
const HOLD_FOR = 6 * MINUTE;
const COUNTER_AFTER = 20 * TICK_HZ;
const WAVE_AFTER = 3 * MINUTE;
/** a garrison down to this many, with at least LAST_STAND_INSIDE of your men in the building
 * for LAST_STAND_TICKS, pulls out rather than die room by room */
const LAST_STAND = 2;
const LAST_STAND_INSIDE = 3;
const LAST_STAND_TICKS = 8 * TICK_HZ;
/** where a garrison that pulls out runs to, m: the north edge of the map */
const WITHDRAW_Z = -57;

/** A and C, by building id; the reserve waits in B */
const OBJECTIVES = [0, 2];
const RESERVE_IN = 1;
/** where the counter-attacks come from, m: south of F, and east of C */
const COUNTER_FROM: [number, number][] = [
  [-6, 52],
  [52, -6],
];

export interface Objective {
  building: number;
  /** true once your men hold it */
  ours: boolean;
  /** both sides have men able to fight in it */
  contested: boolean;
  /** ticks your men have held it clear, or the enemy has held it alone */
  clearFor: number;
  enemyFor: number;
  /** ticks the garrison has been down to its last men with yours inside */
  lastStandFor: number;
}

export interface Mission {
  phase: number;
  end: number;
  /** tick the phase began */
  phaseAt: number;
  objectives: Objective[];
  ai: Ai;
  raids: Raid[];
  reserveSent: boolean;
  /** waves of the counter-attack sent */
  waves: number;
  /** this tick's news, [kind, building] pairs */
  news: number[];
  /** orders the mission itself gives this tick (a garrison pulling out) */
  orders: Command[];
  /** the squads the player has, by first man */
  playerSquads: number;
}

/** ids of player squad s's ten men (squads interleave with the enemy's, as in scenario.ts) */
export const missionSquadMen = (s: number) => Array.from({ length: 10 }, (_, k) => s * 20 + k);

/** Place both sides and arm the enemy. */
export function setupMission(w: World, playerSquads = 3): Mission {
  const ai = createAi();
  const m: Mission = {
    phase: PHASE_ASSAULT,
    end: END_NONE,
    phaseAt: 0,
    objectives: OBJECTIVES.map((b) => ({
      building: b,
      ours: false,
      contested: false,
      clearFor: 0,
      lastStandFor: 0,
      enemyFor: 0,
    })),
    ai,
    raids: [],
    reserveSent: false,
    waves: 0,
    news: [],
    orders: [],
    playerSquads,
  };
  // Squads go in pairs, one of yours then one of theirs, so squad s's men are s * 20 + k.
  const holds = [OBJECTIVES[0], OBJECTIVES[1], RESERVE_IN];
  for (let s = 0; s < 3; s++) {
    for (let k = 0; k < 10; k++)
      addMan(w, 0, SQUAD[k], mm(-55 + (k % 3) * 1.5 + s * 5), mm(46 + Math.trunc(k / 3) * 1.5), 0);
    const first = w.count;
    const ids = Array.from({ length: 10 }, (_, k) => first + k);
    const sq = defendBuilding(w, ai, 1, ids, holds[s], SIDE_N);
    const at = startSpots(sq);
    for (let k = 0; k < 10; k++) {
      const p = at[k % at.length];
      addMan(w, 1, SQUAD[k], p.x, p.z + (k >= at.length ? 1000 : 0), p.level);
    }
  }
  return m;
}

const fighting = (w: World, i: number) => w.state[i] === STATE_OK && !w.broken[i];

/** Spawn a fresh enemy squad at (x, z) m and send it at a building. */
function sendSquad(w: World, m: Mission, x: number, z: number, building: number): void {
  const men: number[] = [];
  for (let k = 0; k < 10; k++)
    men.push(addMan(w, 1, SQUAD[k], mm(x + (k % 3) * 1.5), mm(z + Math.trunc(k / 3) * 1.5), 0));
  m.raids.push(startRaid(w, 1, men, building));
}

/** The mission's events and the enemy's orders (the defenders' commander and the raids)
 * this tick. Call once a tick, before step(). */
export function thinkMission(w: World, m: Mission): Command[] {
  m.news = [];
  m.orders = [];
  if (m.phase !== PHASE_WON && m.phase !== PHASE_LOST && w.tick % TICK_HZ === 0) judge(w, m);
  return [...thinkAi(w, m.ai), ...thinkRaids(w, m.raids), ...m.orders];
}

function news(m: Mission, kind: number, building = -1): void {
  m.news.push(kind, building);
}

function finish(w: World, m: Mission, won: boolean, end: number): void {
  m.phase = won ? PHASE_WON : PHASE_LOST;
  m.end = end;
  m.phaseAt = w.tick;
  news(m, won ? NEWS_WON : NEWS_LOST);
}

/** The last of a garrison pulls out of its building and runs for the north edge. */
function withdraw(w: World, m: Mission, o: Objective): void {
  o.lastStandFor = 0;
  const k = m.ai.squads.findIndex((s) => s.building === o.building);
  if (k < 0) return;
  const men = m.ai.squads[k].teams.flatMap((f) => f.men).filter((i) => w.state[i] === STATE_OK);
  m.ai.squads.splice(k, 1);
  if (men.length === 0) return;
  const b = w.block.buildings[o.building];
  m.orders.push({
    type: CMD_FALLBACK,
    men,
    x: Math.trunc((b.x0 + b.x1) / 2),
    z: mm(WITHDRAW_Z),
    level: 0,
    pace: PACE_RUN,
  });
  news(m, NEWS_WITHDRAW, o.building);
}

/** Once a second: who holds what, and what the enemy does about it. */
function judge(w: World, m: Mission): void {
  const t = w.tick;
  const step = TICK_HZ;
  let mine = 0;
  let foes = 0;
  const ours = new Map<number, number>();
  const theirs = new Map<number, number>();
  for (let i = 0; i < w.count; i++) {
    if (!fighting(w, i)) continue;
    const b = buildingAt(w, w.x[i], w.z[i]);
    if (w.team[i] === 0) {
      mine++;
      if (b >= 0) ours.set(b, (ours.get(b) ?? 0) + 1);
    } else {
      foes++;
      if (b >= 0) theirs.set(b, (theirs.get(b) ?? 0) + 1);
    }
  }
  for (const o of m.objectives) {
    const p = ours.get(o.building) ?? 0;
    const e = theirs.get(o.building) ?? 0;
    o.contested = p > 0 && e > 0;
    o.clearFor = p > 0 && e === 0 ? o.clearFor + step : 0;
    o.enemyFor = e > 0 && p === 0 ? o.enemyFor + step : 0;
    o.lastStandFor =
      !o.ours && e > 0 && e <= LAST_STAND && p >= LAST_STAND_INSIDE ? o.lastStandFor + step : 0;
    if (o.lastStandFor >= LAST_STAND_TICKS) withdraw(w, m, o);
    if (!o.ours && o.clearFor >= TAKE_TICKS) {
      o.ours = true;
      news(m, NEWS_TAKEN, o.building);
      // The reserve comes out to take the first one back.
      if (!m.reserveSent && m.phase === PHASE_ASSAULT) {
        m.reserveSent = true;
        const k = m.ai.squads.findIndex((s) => s.building === RESERVE_IN);
        if (k >= 0) {
          const sq = m.ai.squads[k];
          m.ai.squads.splice(k, 1);
          const men = sq.teams.flatMap((f) => f.men);
          m.raids.push(startRaid(w, 1, men, o.building));
          news(m, NEWS_RESERVE, o.building);
        }
      }
    } else if (o.ours && o.enemyFor >= RETAKE_TICKS) {
      o.ours = false;
      o.clearFor = 0;
      news(m, NEWS_RETAKEN, o.building);
    }
  }
  if (mine === 0) return finish(w, m, false, END_WIPED);
  const held = m.objectives.filter((o) => o.ours).length;
  if (m.phase === PHASE_ASSAULT) {
    if (held === m.objectives.length) {
      m.phase = PHASE_HOLD;
      m.phaseAt = t;
      news(m, NEWS_COUNTER);
    } else if (t >= ASSAULT_LIMIT) return finish(w, m, false, END_TIME);
    return;
  }
  // Holding.
  const since = t - m.phaseAt;
  if (m.waves === 0 && since >= COUNTER_AFTER) {
    m.waves = 1;
    COUNTER_FROM.forEach(([x, z], k) => sendSquad(w, m, x, z, m.objectives[k].building));
  } else if (m.waves === 1 && since >= WAVE_AFTER) {
    m.waves = 2;
    // the third goes at whichever building has fewer of your men in it
    const weak = m.objectives
      .map((o) => [o.building, ours.get(o.building) ?? 0] as const)
      .sort((a, b) => a[1] - b[1])[0][0];
    sendSquad(w, m, COUNTER_FROM[0][0] + 12, COUNTER_FROM[0][1], weak);
    news(m, NEWS_WAVE, weak);
  }
  if (held === 0) return finish(w, m, false, END_RETAKEN);
  const attacking = m.raids.reduce((n, r) => n + raidStrength(w, r), 0);
  if (since >= HOLD_FOR) return finish(w, m, true, END_HELD);
  if (m.waves === 2 && (foes === 0 || attacking === 0) && held === m.objectives.length)
    return finish(w, m, true, END_ROUTED);
}

/** The mission for the snapshot: phase, end, seconds into the phase and left in it, and per
 * objective [building, ours, contested, progress 0..100]. */
export function missionInfo(w: World, m: Mission): Int16Array {
  const left =
    m.phase === PHASE_ASSAULT
      ? ASSAULT_LIMIT - w.tick
      : m.phase === PHASE_HOLD
        ? HOLD_FOR - (w.tick - m.phaseAt)
        : 0;
  const out = new Int16Array(4 + m.objectives.length * 4 + m.news.length);
  out[0] = m.phase;
  out[1] = m.end;
  out[2] = Math.trunc(Math.max(0, left) / TICK_HZ);
  out[3] = m.objectives.length;
  m.objectives.forEach((o, k) => {
    const p = 4 + k * 4;
    out[p] = o.building;
    out[p + 1] = o.ours ? 1 : 0;
    out[p + 2] = o.contested ? 1 : 0;
    out[p + 3] = o.ours
      ? Math.max(0, 100 - Math.trunc((o.enemyFor * 100) / RETAKE_TICKS))
      : Math.min(100, Math.trunc((o.clearFor * 100) / TAKE_TICKS));
  });
  out.set(m.news, 4 + m.objectives.length * 4);
  return out;
}
