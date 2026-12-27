// The battles this browser keeps, to go on with another evening. The one being played is written
// down every half minute into IndexedDB, and once more into localStorage as the page goes away,
// because that is finished before the page is. Campaign progress is not here (src/front/campaign).
import type { Saved } from '../sim/front/game';
import { readArmies } from '../sim/front/armies';
import { BATTLES, readMission } from '../sim/front/missions';
import type { Row } from './past';

/** seconds between two savings, and before a battle is worth keeping */
export const EVERY = 30;
export const WORTH = 60;
/** battles kept; the oldest goes first */
const MOST = 4;

/** One battle, and how the page was. */
export interface Kept {
  war: Saved;
  /** what the battle has done to the town */
  past: Row[];
  view: [x: number, z: number, dist: number, yaw: number];
  groups: [n: number, units: number[]][];
  guide: { i: number; did: string[] };
  /** which of the two armies he led, in a battle for two */
  by?: 0 | 1;
}
/** What the first sheet says about it, with the battle as text. */
export interface Match {
  id: string;
  /** when it was saved last */
  at: number;
  build: string;
  map: string;
  level: string;
  /** seconds played */
  played: number;
  /** which armies fought in it, if they were not both the regular one */
  armies?: string[];
  /** played with friends */
  friends: boolean;
  /** a battle for two */
  duo?: boolean;
  /** a battle of the campaign: whose, and which */
  run?: string;
  battle?: string;
  data: string;
}

const plain = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
/** A saved battle that a friend's browser has sent; throws on anything that is not one. The war in
 * it is checked further when it is read (src/sim/front/keep.ts). */
export function received(text: string, map: string): Kept {
  const o: unknown = JSON.parse(text);
  if (!plain(o) || !plain(o.war) || !plain(o.war.setup)) throw new Error('not a battle');
  const { war, past, view } = o;
  const { seed, computer } = war.setup as Record<string, unknown>;
  const levels = [null, 'easy', 'normal', 'hard'];
  if ((war.setup as Record<string, unknown>).map !== map) throw new Error('another map');
  if (!Number.isSafeInteger(seed) || !Array.isArray(computer) || computer.length !== 2)
    throw new Error('not a setup');
  if (!computer.every((l) => levels.includes(l as string | null))) throw new Error('not a level');
  const { mission, armies } = war.setup as Record<string, unknown>;
  if (armies !== undefined && !readArmies(armies)) throw new Error('not armies');
  const { duo } = war.setup as Record<string, unknown>;
  if (duo !== undefined && (duo !== true || map !== 'brodna' || armies || mission))
    throw new Error('not a battle for two');
  if (mission !== undefined) {
    const m = readMission(mission);
    if (!m || BATTLES[m.battle].map !== map) throw new Error('not a mission');
    (war.setup as Record<string, unknown>).mission = m;
  }
  if (!Array.isArray(past) || past.length > 50000) throw new Error('not a past');
  if (!Array.isArray(view) || view.length !== 4 || !view.every(Number.isFinite))
    throw new Error('not a view');
  // What he has selected and been told is his own.
  return { war, past, view, groups: [], guide: { i: 0, did: [] } } as unknown as Kept;
}

const LAST = 'velna.last';
const TABLE = 'matches';
let opened: Promise<IDBDatabase> | null = null;
const db = () =>
  (opened ??= new Promise<IDBDatabase>((done, fail) => {
    const r = indexedDB.open('velna', 1);
    r.onupgradeneeded = () => r.result.createObjectStore(TABLE, { keyPath: 'id' });
    r.onsuccess = () => done(r.result);
    r.onerror = r.onblocked = () => fail(r.error ?? new Error('blocked'));
  }));
const ask = async <T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>) => {
  const s = (await db()).transaction(TABLE, mode).objectStore(TABLE);
  return new Promise<T>((done, fail) => {
    const r = f(s);
    r.onsuccess = () => done(r.result);
    r.onerror = () => fail(r.error);
  });
};

const isMatch = (v: unknown): v is Match => {
  const m = v as Match | null;
  return (
    typeof m === 'object' &&
    !!m &&
    [m.id, m.build, m.map, m.level, m.data].every((x) => typeof x === 'string') &&
    Number.isFinite(m.at) &&
    Number.isFinite(m.played)
  );
};
const last = (): Match | null => {
  try {
    const m: unknown = JSON.parse(localStorage.getItem(LAST) ?? 'null');
    return isMatch(m) ? m : null;
  } catch {
    return null;
  }
};

/** Everything kept, the latest first. */
export async function matches(): Promise<Match[]> {
  let all: Match[] = [];
  try {
    // A browser that never answers must not hold up the first sheet.
    const late = new Promise<Match[]>((done) => setTimeout(done, 2500, []));
    all = (await Promise.race([ask('readonly', (s) => s.getAll()), late])).filter(isMatch);
  } catch {
    // Without it there is still the one of localStorage.
  }
  const l = last();
  const same = l && all.find((m) => m.id === l.id);
  if (l && (!same || same.at < l.at)) {
    all = [l, ...all.filter((m) => m !== same)];
    // There is room for one of them there: the next battle would take its place.
    void ask('readwrite', (s) => s.put(l)).catch(() => 0);
  }
  return all.sort((a, b) => b.at - a.at);
}

/** Keeps a battle; says whether it is really kept. */
export async function keep(m: Match): Promise<boolean> {
  try {
    await ask('readwrite', (s) => s.put(m));
    for (const old of (await matches()).slice(MOST)) await forget(old.id);
    return true;
  } catch {
    return keepNow(m);
  }
}
/** The same before the page is gone. */
export function keepNow(m: Match): boolean {
  try {
    // The one there may be of another battle: that is in the database already.
    localStorage.setItem(LAST, JSON.stringify(m));
    return true;
  } catch {
    return false;
  }
}

/** The battle is over, or not wanted any more. */
export async function forget(id: string) {
  if (last()?.id === id) localStorage.removeItem(LAST);
  try {
    await ask('readwrite', (s) => s.delete(id));
  } catch {
    // It was never there, then.
  }
}
/** Asks the browser not to clear it away when it needs room. */
export const stay = () => void navigator.storage?.persist?.().catch(() => false);
