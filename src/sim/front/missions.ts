// The campaign as the rules know it: three battles, what each of them is about, and what one hands
// on to the next. A Mission is plain data, so it can be saved, and sent to friends; everything a
// battle of the campaign has that a single one has not is worked out from it here.
import type { Level } from './commander';
import { type UnitKind, UNITS } from './kinds';
import { type BattleMap, type MapKey, MAPS } from './places';
import type { Goal, Options, Reserves, Side, War } from './war';
import { idiv } from '../fixed';

export type BattleKey = 'leave' | 'castle' | 'home';
/** Somebody who offers to come along: one of them may be picked before a battle. */
export type Help = 'engineers' | 'armour' | 'drones' | 'guns';

export interface Mission {
  /** which campaign and battle this is, so that none is counted twice */
  run: string;
  battle: BattleKey;
  /** who came through the last battle, by kind */
  army: Reserves;
  /** left over from it */
  supplies: number;
  /** brought out of Brodna in the first battle */
  people: number;
  /** the country heard the call from the castle */
  risen: boolean;
  /** houses of this map that are down already, by their numbers */
  ruins: number[];
  help: Help | null;
}

interface Battle {
  map: MapKey;
  /** the two sides start from each other's base */
  swap?: boolean;
  goal?: Goal;
  /** what the goal takes on each level: people, or seconds */
  need?: Record<Level, number>;
  helps: Help[];
}
export const BATTLES: Record<BattleKey, Battle> = {
  leave: {
    map: 'brodna',
    goal: {
      k: 'people',
      from: ['square', 'old', 'cross'],
      each: [160, 80, 80],
      load: 10,
      need: 160,
      seconds: 1080,
    },
    need: { easy: 120, normal: 160, hard: 200 },
    helps: ['engineers', 'guns', 'armour'],
  },
  castle: {
    map: 'strazna',
    goal: { k: 'stay', place: 'castle', seconds: 300 },
    need: { easy: 300, normal: 360, hard: 420 },
    helps: ['armour', 'drones', 'engineers'],
  },
  home: { map: 'brodna', swap: true, helps: ['armour', 'guns', 'drones'] },
};
/** What a battle is about, on a level. */
export const goalOf = (b: BattleKey, level: Level): Goal | undefined => {
  const { goal, need } = BATTLES[b];
  if (!goal || !need) return goal;
  return goal.k === 'people' ? { ...goal, need: need[level] } : { ...goal, seconds: need[level] };
};
export const ORDER = Object.keys(BATTLES) as BattleKey[];

export const HELPS: Record<Help, { units: Reserves; supplies: number; fuel: number }> = {
  engineers: { units: { engineer: 6 }, supplies: 600, fuel: 0 },
  armour: { units: { tank: 2 }, supplies: 0, fuel: 100 },
  drones: { units: { pilot: 6 }, supplies: 0, fuel: 60 },
  guns: { units: { howitzer: 1, gunner: 6 }, supplies: 0, fuel: 60 },
};
/** The most of the last army that comes along, in `room`, and the most of the last store. */
export const COMES = 60;
export const KEEPS = 800;
/** so many people brought out are one volunteer in the winter, and one fighter in the town after */
export const VOLUNTEER = 20;

const EMPTY: Omit<Mission, 'run'> = {
  battle: 'leave',
  army: {},
  supplies: 0,
  people: 0,
  risen: false,
  ruins: [],
  help: null,
};
export const mission = (run: string, o: Partial<Mission> = {}): Mission => ({
  ...EMPTY,
  run,
  ...o,
});

const add = (...l: Reserves[]): Reserves => {
  const out: Reserves = {};
  for (const o of l)
    for (const k of Object.keys(UNITS) as UnitKind[]) if (o[k]) out[k] = (out[k] ?? 0) + o[k];
  return out;
};
export const volunteers = (people: number) => idiv(people, VOLUNTEER);

export const mapOf = (b: BattleKey): BattleMap => {
  const { map, swap } = BATTLES[b];
  const m = MAPS[map];
  return swap ? { ...m, bases: [m.bases[1], m.bases[0]] } : m;
};

/** by level: how strong the other side is where it waits for us */
const WATCH: Record<Level, [castle: Reserves, home: Reserves]> = {
  easy: [
    { rifle: 6, gunner: 1 },
    { rifle: 3, gunner: 1 },
  ],
  normal: [
    { rifle: 10, gunner: 3, rocket: 2 },
    { rifle: 6, gunner: 2, rocket: 1 },
  ],
  hard: [
    { rifle: 14, gunner: 4, rocket: 4 },
    { rifle: 8, gunner: 3, rocket: 2 },
  ],
};
/** what it brings against the town on the first day, besides what everybody starts with */
const WAVE: Record<Level, Reserves> = {
  easy: {},
  normal: { rifle: 18, gunner: 4, rocket: 2, ifv: 1 },
  hard: { rifle: 24, gunner: 6, rocket: 4, ifv: 2 },
};

/** What the war is begun with. */
export function optionsOf(m: Mission, level: Level): Partial<Options> {
  const help = m.help ? HELPS[m.help] : { units: {}, supplies: 0, fuel: 0 };
  const some = volunteers(m.people);
  const [castle, home] = WATCH[level];
  const all = {
    map: mapOf(m.battle),
    goal: goalOf(m.battle, level),
    ruins: m.ruins,
    gift: { supplies: m.supplies + help.supplies, fuel: help.fuel },
  };
  const ours = (place: string, men: Reserves, bunker = false) => ({
    place,
    side: 0 as Side,
    men,
    bunker,
  });
  const theirs = (place: string, men: Reserves, bunker = true) => ({
    place,
    side: 1 as Side,
    men,
    bunker,
  });
  if (m.battle === 'leave')
    return {
      ...all,
      bring: [add(m.army, help.units), WAVE[level]],
      held: [
        ours('square', { rifle: 6, gunner: 2, rocket: 2 }, true),
        ours('old', { rifle: 4 }),
        ours('cross', { rifle: 4 }, true),
        ours('south', { rifle: 2 }),
      ],
    };
  if (m.battle === 'castle')
    return {
      ...all,
      bring: [add(m.army, help.units, { rifle: some }), {}],
      held: [theirs('castle', castle), theirs('market', home, false)],
    };
  return {
    ...all,
    // It has been fought over all winter.
    shelled: { places: ['cross', 'square', 'south', 'west'], reach: 110000, share: 30 },
    bring: [add(m.army, help.units), {}],
    held: [
      theirs('south', home),
      theirs('estate', home, false),
      // The town rises where it is oldest, if it has heard the call.
      m.risen
        ? ours('old', { rifle: 4 + some, rocket: 2 + idiv(some, 4) })
        : theirs('old', home, false),
      ...(m.risen ? [ours('west', { rifle: 6, rocket: 2 })] : [theirs('west', home)]),
      theirs('cross', home),
    ],
  };
}

export interface Result {
  battle: BattleKey;
  won: boolean;
  seconds: number;
  lost: number;
  /** who can come along, and what is left in store */
  army: Reserves;
  supplies: number;
  people: number;
  ruins: number[];
}
/** The best come first, when not everybody can. */
const FIRST: UnitKind[] = [
  'tank',
  'howitzer',
  'ifv',
  'flak',
  'plough',
  'rocket',
  'gunner',
  'pilot',
  'engineer',
  'rifle',
];
/** What a battle that is over hands on. Whoever loses gets away with half. */
export function resultOf(w: War, battle: BattleKey): Result {
  const won = w.over === 0;
  const army: Reserves = {};
  let room = won ? COMES : idiv(COMES, 2);
  for (const kind of FIRST) {
    let n = w.live.filter((u) => u.side === 0 && u.kind === kind && !u.dead && !u.gone).length;
    if (!won) n = idiv(n + 1, 2);
    // Four engineers wait at every base as it is.
    if (kind === 'engineer') n = Math.min(4, n);
    n = Math.min(n, idiv(room, UNITS[kind].room));
    if (n > 0) army[kind] = n;
    room -= n * UNITS[kind].room;
  }
  const ruins: number[] = [];
  w.ground.fallen.forEach((down, h) => {
    if (down) ruins.push(h);
  });
  return {
    battle,
    won,
    seconds: idiv(w.tick, 20),
    lost: w.tally[0].lost,
    army,
    supplies: Math.max(0, Math.min(won ? KEEPS : idiv(KEEPS, 2), w.store[0].supplies)),
    people: w.goal.k === 'people' ? w.goal.done : 0,
    ruins,
  };
}

/** The battle after those that have been fought, or null when it was the last. */
export function nextMission(
  run: string,
  done: readonly Result[],
  help: Help | null,
): Mission | null {
  const battle = ORDER[done.length];
  if (!battle) return null;
  const last = done.at(-1);
  const { map } = BATTLES[battle];
  const ruins = done.filter((r) => BATTLES[r.battle].map === map).at(-1)?.ruins ?? [];
  return mission(`${run}/${done.length}`, {
    battle,
    army: last?.army ?? {},
    supplies: last?.supplies ?? 0,
    people: done.find((r) => r.battle === 'leave')?.people ?? 0,
    risen: done.some((r) => r.battle === 'castle' && r.won),
    ruins,
    help,
  });
}

const whole = (v: unknown, most: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= most;
const has = <T extends object>(o: T, k: unknown): k is keyof T & string =>
  typeof k === 'string' && Object.hasOwn(o, k);
export function readArmy(v: unknown): Reserves | null {
  if (typeof v !== 'object' || v === null) return null;
  const out: Reserves = {};
  let room = 0;
  // In the order of the kinds, not of what was sent: that order decides who stands where.
  for (const k of Object.keys(UNITS) as UnitKind[]) {
    const n = (v as Record<string, unknown>)[k];
    if (n === undefined) continue;
    if (!whole(n, 200)) return null;
    if (n) out[k] = n;
    room += n * UNITS[k].room;
  }
  return room <= 200 ? out : null;
}
export const readRuins = (v: unknown): number[] | null =>
  Array.isArray(v) && v.length < 6000 && v.every((h) => whole(h, 9999))
    ? [...new Set(v as number[])].sort((a, b) => a - b)
    : null;
/** What came from a store or another browser, or null if it is not a mission. */
export function readMission(v: unknown): Mission | null {
  if (typeof v !== 'object' || v === null) return null;
  const { run, battle, army, supplies, people, risen, ruins, help } = v as Record<string, unknown>;
  const [a, r] = [readArmy(army), readRuins(ruins)];
  if (typeof run !== 'string' || run.length > 40 || !has(BATTLES, battle) || !a || !r) return null;
  if (!whole(supplies, 5000) || !whole(people, 1000) || typeof risen !== 'boolean') return null;
  if (help !== null && !has(HELPS, help)) return null;
  return { run, battle, army: a, supplies, people, risen, ruins: r, help };
}
