// How far this browser has come in the campaign. Written when a battle is over and never during one:
// a battle that is under way is kept elsewhere, with its mission in its setup.
import type { Level } from '../../sim/front/commander';
import {
  BATTLES,
  mission,
  type Mission,
  nextMission,
  ORDER,
  readArmy,
  readRuins,
  type Result,
} from '../../sim/front/missions';

const KEY = 'velna.campaign';
const VERSION = 1;
export interface Campaign {
  id: string;
  level: Level;
  /** the battles fought, in their order */
  done: Result[];
}

const whole = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;
function result(v: unknown, i: number): Result | null {
  const o = (v ?? {}) as Partial<Result>;
  const [army, ruins] = [readArmy(o.army), readRuins(o.ruins)];
  if (o.battle !== ORDER[i] || typeof o.won !== 'boolean' || !army || !ruins) return null;
  const { seconds, lost, supplies, people } = o;
  if (![seconds, lost, supplies, people].every(whole)) return null;
  return { ...(o as Result), army, ruins };
}
/** The campaign as it was left, or null if there is none that can be read. */
export function readCampaign(text: string | null): Campaign | null {
  try {
    const o = JSON.parse(text ?? 'null') as (Campaign & { v: number }) | null;
    if (!o || o.v !== VERSION || typeof o.id !== 'string' || o.id.length > 30) return null;
    if (!['easy', 'normal', 'hard'].includes(o.level) || !Array.isArray(o.done)) return null;
    if (o.done.length > ORDER.length) return null;
    const done: Result[] = [];
    for (const [i, v] of o.done.entries()) {
      const r = result(v, i);
      // What came before it still counts.
      if (!r) break;
      done.push(r);
    }
    return { id: o.id, level: o.level, done };
  } catch {
    return null;
  }
}
/** The campaign with one more battle done; null if that battle is not the next one of this campaign. */
export function withResult(c: Campaign | null, run: string, r: Result): Campaign | null {
  return c && run === `${c.id}/${c.done.length}` && r.battle === ORDER[c.done.length]
    ? { ...c, done: [...c.done, r] }
    : null;
}

export function saved(): Campaign | null {
  try {
    return readCampaign(localStorage.getItem(KEY));
  } catch {
    return null;
  }
}
/** False if this browser keeps nothing. */
export function save(c: Campaign): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify({ v: VERSION, ...c }));
    return true;
  } catch {
    return false;
  }
}
export const fresh = (level: Level): Campaign => ({
  id: Math.random().toString(36).slice(2, 12),
  level,
  done: [],
});
/** A battle is over: it counts once, whoever reports it and however often. */
export function finish(run: string, r: Result) {
  const c = withResult(saved(), run, r);
  if (c) save(c);
}
/** Back to before that battle, if it was the last one, to fight it again. */
export function undo(run: string) {
  const c = saved();
  if (c && run === `${c.id}/${c.done.length - 1}`) save({ ...c, done: c.done.slice(0, -1) });
}

/** For pictures and tests: `?mission=castle`, as it might come after battles that went well. */
export function sample(battle: string | null): Mission | null {
  if (!battle || !Object.hasOwn(BATTLES, battle)) return null;
  const i = ORDER.indexOf(battle as Mission['battle']);
  if (!i) return mission('sample/0');
  const r = { won: true, seconds: 1080, lost: 31, supplies: 340, people: 180, ruins: [] };
  const army = { rifle: 14, gunner: 3, rocket: 3, ifv: 2, tank: 1 };
  return nextMission(
    'sample',
    ORDER.slice(0, i).map((b) => ({ ...r, battle: b, army })),
    null,
  );
}
