// The enemy on the attack: a squad sent to take a building back. It runs in the simulation
// beside the defending commander (ai.ts) and speaks only through the same commands a player
// gives. It comes up to a start line about 22 m off the facade that faces it, puts smoke
// down in front of the wall, fireteam B suppresses the windows while fireteam A assaults to
// the wall, then A clears the ground floor and the two teams take turns clearing upward.
// A raid that has lost two men in three, or whose survivors are mostly broken, falls back
// the way it came.
import { SIDE_E, SIDE_N, SIDE_S, SIDE_W, STOREY } from './block';
import {
  CMD_ASSAULT,
  CMD_CLEAR,
  CMD_FALLBACK,
  CMD_MOVE,
  CMD_SMOKE,
  CMD_SUPPRESS,
  PACE_RUN,
  PACE_WALK,
  STATE_OK,
  TICK_HZ,
  type Command,
  type World,
} from './world';

const STAGE_APPROACH = 0;
const STAGE_ASSAULT = 1;
const STAGE_CLEAR = 2;
const STAGE_BROKEN = 3;

/** how far off the facade the start line is, and the smoke */
const START_LINE = 22000;
const SMOKE_AT = 9000;
/** close enough to the start line to go, or long enough on the way */
const ARRIVED = 7000;
const APPROACH_MAX = 70 * TICK_HZ;
/** time between one floor's clearing and the next */
const CLEAR_EVERY = 15 * TICK_HZ;

export interface Raid {
  team: number;
  men: number[];
  building: number;
  stage: number;
  stageAt: number;
  side: number;
  /** where it came from: it falls back there */
  homeX: number;
  homeZ: number;
  /** the floor the next clearing goes to */
  floor: number;
  /** commands queued for later ticks */
  pending: { at: number; cmd: Command }[];
}

const OUT: Record<number, [number, number]> = {
  [SIDE_N]: [0, -1],
  [SIDE_E]: [1, 0],
  [SIDE_S]: [0, 1],
  [SIDE_W]: [-1, 0],
};

/** The facade of a building that faces a point outside it. */
export function facing(w: World, building: number, x: number, z: number): number {
  const b = w.block.buildings[building];
  const dx = x - (b.x0 + b.x1) / 2;
  const dz = z - (b.z0 + b.z1) / 2;
  const hx = (b.x1 - b.x0) / 2;
  const hz = (b.z1 - b.z0) / 2;
  if (Math.abs(dx) * hz > Math.abs(dz) * hx) return dx > 0 ? SIDE_E : SIDE_W;
  return dz > 0 ? SIDE_S : SIDE_N;
}

const up = (w: World, men: number[]) => men.filter((m) => w.state[m] === STATE_OK);

/** A point `d` mm out from the middle of the raid's facade (negative: inside). */
function off(w: World, r: Raid, d: number): [number, number] {
  const b = w.block.buildings[r.building];
  const [ox, oz] = OUT[r.side];
  const mx = Math.trunc((b.x0 + b.x1) / 2);
  const mz = Math.trunc((b.z0 + b.z1) / 2);
  const fx = r.side === SIDE_E ? b.x1 : r.side === SIDE_W ? b.x0 : mx;
  const fz = r.side === SIDE_S ? b.z1 : r.side === SIDE_N ? b.z0 : mz;
  return [fx + ox * d, fz + oz * d];
}

export function startRaid(w: World, team: number, men: number[], building: number): Raid {
  let x = 0;
  let z = 0;
  for (const m of men) {
    x += w.x[m];
    z += w.z[m];
  }
  x = Math.trunc(x / Math.max(1, men.length));
  z = Math.trunc(z / Math.max(1, men.length));
  const r: Raid = {
    team,
    men,
    building,
    stage: STAGE_APPROACH,
    stageAt: w.tick,
    side: facing(w, building, x, z),
    homeX: x,
    homeZ: z,
    floor: 0,
    pending: [],
  };
  const [sx, sz] = off(w, r, START_LINE);
  r.pending.push({
    at: w.tick,
    cmd: { type: CMD_MOVE, men, x: sx, z: sz, level: 0, pace: PACE_RUN },
  });
  return r;
}

/** Orders the raids give this tick. */
export function thinkRaids(w: World, raids: Raid[]): Command[] {
  const out: Command[] = [];
  raids.forEach((r, k) => {
    if ((w.tick + k * 5) % TICK_HZ === 0) think(w, r);
    r.pending = r.pending.filter((p) => {
      if (p.at > w.tick) return true;
      const men = p.cmd.men.filter((m) => w.state[m] === STATE_OK);
      if (men.length > 0) out.push({ ...p.cmd, men });
      return false;
    });
  });
  return out;
}

function think(w: World, r: Raid): void {
  const t = w.tick;
  const alive = up(w, r.men);
  if (r.stage === STAGE_BROKEN || alive.length === 0) return;
  const broken = alive.filter((m) => w.broken[m]).length;
  if (alive.length * 3 < r.men.length || broken * 2 > alive.length) {
    r.pending = [];
    r.pending.push({
      at: t,
      cmd: { type: CMD_FALLBACK, men: alive, x: r.homeX, z: r.homeZ, level: 0, pace: PACE_RUN },
    });
    r.stage = STAGE_BROKEN;
    r.stageAt = t;
    return;
  }
  const a = r.men.slice(0, 5);
  const b = r.men.slice(5);
  if (r.stage === STAGE_APPROACH) {
    const [sx, sz] = off(w, r, START_LINE);
    let near = 0;
    for (const m of alive) {
      const dx = w.x[m] - sx;
      const dz = w.z[m] - sz;
      if (dx * dx + dz * dz < ARRIVED * ARRIVED) near++;
    }
    if (near * 2 < alive.length && t - r.stageAt < APPROACH_MAX) return;
    const second = TICK_HZ;
    const [mx, mz] = off(w, r, SMOKE_AT);
    const [wx, wz] = off(w, r, 1500);
    const [fx, fz] = off(w, r, 0);
    r.pending.push(
      { at: t, cmd: { type: CMD_SMOKE, men: a, x: mx, z: mz, level: 0, pace: 0 } },
      {
        at: t + 2 * second,
        cmd: { type: CMD_SUPPRESS, men: b, x: fx, z: fz, level: 1, pace: 0, y: STOREY + 1300 },
      },
      { at: t + 5 * second, cmd: { type: CMD_ASSAULT, men: a, x: wx, z: wz, level: 0, pace: 0 } },
    );
    r.stage = STAGE_ASSAULT;
    r.stageAt = t;
    return;
  }
  if (r.stage === STAGE_ASSAULT) {
    if (t - r.stageAt < 15 * TICK_HZ) return;
    r.stage = STAGE_CLEAR;
    r.stageAt = t - CLEAR_EVERY;
  }
  if (r.stage === STAGE_CLEAR) {
    if (t - r.stageAt < CLEAR_EVERY) return;
    const top = w.block.buildings[r.building].floors - 1;
    const [ix, iz] = off(w, r, -3500);
    const team = r.floor % 2 === 0 ? a : b;
    const goers = up(w, team).length >= 2 ? team : alive;
    if (r.floor <= top) {
      r.pending.push({
        at: t,
        cmd: { type: CMD_CLEAR, men: goers, x: ix, z: iz, level: r.floor, pace: 0 },
      });
      // the other team follows in behind, a floor down
      const rest = goers === a ? b : a;
      r.pending.push({
        at: t + 4 * TICK_HZ,
        cmd: {
          type: CMD_MOVE,
          men: rest,
          x: ix,
          z: iz,
          level: Math.max(0, r.floor - 1),
          pace: PACE_WALK,
        },
      });
      r.floor++;
    } else if (r.floor === top + 1) {
      // all floors gone through: go round again from the bottom, for anyone missed
      r.floor = 0;
    }
    r.stageAt = t;
  }
}

/** The raid's men still fighting: up, and not broken. */
export function raidStrength(w: World, r: Raid): number {
  return up(w, r.men).filter((m) => !w.broken[m]).length;
}
