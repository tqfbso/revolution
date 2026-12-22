// Nerve and distance: how fighting works on the large ground (Heartland). A shot does less
// the further it goes; fire wears down the nerve of men on foot whether it hits or not;
// squads that have had enough go to ground, then break, run for cover and rally.
//
// On the small ground of the first game nothing here runs: men are pinned by machine guns
// in the open (PIN_TICKS) and fight to the last, as they always have.
import { CLASS_FOOT, T_FOREST, T_RUBBLE, cellOfPos, type GameMap } from './map';
import { isCover } from './works';
import { fx, isqrt } from './fixed';
import { clearLine } from './path';
import { LARGE } from './size';
import {
  BREAK_TICKS,
  FALL_FROM,
  FALL_TO,
  KINDS,
  KIND_AD,
  KIND_ATGM,
  KIND_HELI,
  KIND_STRIKE,
  STRESS_BREAK,
  STRESS_EASE,
  STRESS_EASE_COVER,
  STRESS_MAX,
  STRESS_PIN,
  STRESS_RALLIED,
} from './units';
import { MAP_SIZE_FX, STATE_ALIVE, type World } from './world';

const ON_FOOT = KINDS.map((k) => k.cls === CLASS_FOOT);
/** Rounds that steer themselves, or are flown in: as good at the end of their range as at the start. */
const GUIDED = KINDS.map(
  (_, k) => k === KIND_ATGM || k === KIND_STRIKE || k === KIND_AD || k === KIND_HELI,
);
/** How often nerve is looked at, in ticks. */
const PERIOD = 10;

/** Percent of its damage a shot of kind `k` does at distance `d` out of `range`. */
export function falloff(k: number, d: number, range: number): number {
  if (GUIDED[k]) return 100;
  const near = Math.trunc((range * FALL_FROM) / 100);
  if (d <= near) return 100;
  if (d >= range) return FALL_TO;
  return 100 - Math.trunc(((100 - FALL_TO) * (d - near)) / (range - near));
}

/** `pct` percent of `n`, the fraction going now one way and now the other so that nothing is lost. */
export function share(w: World, i: number, n: number, pct: number): number {
  return Math.trunc((n * pct + ((w.tick * 37 + i * 53) % 100)) / 100);
}

/** Is the ground under `c` something to lie behind? */
const shelter = (map: GameMap, c: number): boolean => {
  const t = map.type[c];
  return t === T_FOREST || t === T_RUBBLE || isCover(t);
};

/** Fire from (x, y) hits or passes close to unit `t`: `amount` of its nerve goes. */
export function scare(w: World, t: number, amount: number, x: number, y: number): void {
  if (!LARGE || !ON_FOOT[w.kind[t]] || amount <= 0) return;
  // Walls take the edge off it, a trench or a ruin some.
  if (w.inside[t] >= 0) amount = (amount * 45) / 100;
  else if (shelter(w.map, cellOfPos(w.posX[t], w.posY[t]))) amount = (amount * 65) / 100;
  const v = w.stress[t] + Math.max(1, Math.trunc(amount));
  w.stress[t] = v > STRESS_MAX ? STRESS_MAX : v;
  w.threatX[t] = x;
  w.threatY[t] = y;
}

/** Has the squad had enough, and is it on its way out? */
export const broken = (w: World, i: number): boolean => w.broken[i] > w.tick;

/** Nerve comes back, men go to ground, squads break and rally. */
export function updateNerve(w: World): void {
  const tick = w.tick;
  for (let i = tick % PERIOD; i < w.count; i += PERIOD) {
    if (w.state[i] !== STATE_ALIVE || w.stress[i] === 0) continue;
    if (w.carrier[i] >= 0) {
      w.stress[i] = 0;
      continue;
    }
    if (w.broken[i] > tick) continue;
    if (w.broken[i] !== 0) {
      // Rallied: shaken, but back in hand.
      w.broken[i] = 0;
      w.stress[i] = STRESS_RALLIED;
    }
    const inside = w.inside[i] >= 0;
    const hidden = inside || shelter(w.map, cellOfPos(w.posX[i], w.posY[i]));
    const v = w.stress[i];
    // A squad that has lost most of its men breaks sooner.
    const left = Math.trunc((w.hp[i] * 100) / (KINDS[w.kind[i]].hp || 1));
    const limit = left < 50 ? STRESS_BREAK - 50 : STRESS_BREAK;
    if (v >= limit && !inside) {
      w.broken[i] = tick + BREAK_TICKS;
      w.pinned[i] = 0;
      continue;
    }
    if (v >= STRESS_PIN) w.pinned[i] = tick + PERIOD + 1;
    const ease = hidden ? STRESS_EASE_COVER : STRESS_EASE;
    w.stress[i] = v > ease ? v - ease : 0;
  }
}

/** Where a broken squad runs, as a velocity (see `flight`). */
export const run = { vx: 0, vy: 0 };
/** Directions tried, as turns from straight away from the fire (cosine and sine, Q10). */
const TURNS = [
  [1024, 0],
  [724, 724],
  [724, -724],
  [0, 1024],
  [0, -1024],
] as const;
const STEP = fx(10);

/** Set `run` for broken unit `i`: away from the fire at speed `s`, stopping where there is cover. */
export function flight(w: World, i: number, cls: number, s: number): void {
  run.vx = 0;
  run.vy = 0;
  const x = w.posX[i];
  const y = w.posY[i];
  const dx = x - w.threatX[i];
  const dy = y - w.threatY[i];
  const d = isqrt(dx * dx + dy * dy);
  if (d === 0) return;
  const cover = shelter(w.map, cellOfPos(x, y));
  // In cover and clear of the worst of it: this will do.
  if (cover && w.broken[i] - w.tick < BREAK_TICKS - 60) return;
  for (const [c, n] of TURNS) {
    const ux = Math.trunc((dx * c - dy * n) / d);
    const uy = Math.trunc((dx * n + dy * c) / d);
    const tx = x + Math.trunc((ux * STEP) / 1024);
    const ty = y + Math.trunc((uy * STEP) / 1024);
    if (tx < 0 || ty < 0 || tx >= MAP_SIZE_FX || ty >= MAP_SIZE_FX) continue;
    if (!clearLine(w.map, cls, x, y, tx, ty)) continue;
    run.vx = Math.trunc((ux * s) / 1024);
    run.vy = Math.trunc((uy * s) / 1024);
    return;
  }
}
