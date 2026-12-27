// A battle for two: each has a base, an army and a side of the river, and there is one goal at a
// time for both. The enemy is no commander here. He holds the places they have to take, and sends
// one weak wave after the other their way. Where one of the two is missing the computer leads that
// army. Runs once a tick before the war does; whatever it remembers is in `keep`.
import { icos, idiv, isin, TRIG_ONE } from '../fixed';
import { nextInt, seedRng } from '../rng';
import { HALF } from '../company/field';
import type { Level } from './commander';
import { refill } from './keep';
import type { BuildingKind, UnitKind } from './kinds';
import { PAIR } from './places';
import type { Options, Reserves, Seat, Unit, War } from './war';

const TPS = 20;
const s = (seconds: number) => seconds * TPS;

export type StageKey = 'banks' | 'bridge' | 'hold' | 'wings' | 'square' | 'station' | 'post';
export interface Stage {
  key: StageKey;
  /** where each of the two has to go, by the names of places; the last goal is their base */
  at: readonly [string, string];
  /** both have to have soldiers there */
  together?: boolean;
  /** seconds for which it all has to be theirs */
  seconds: number;
  /** what each of them gets for it */
  prize: { men: Reserves; supplies: number; fuel: number };
}
/** Some seconds are asked for even where taking a place is all there is to do. */
const BRIEF = 2;
export const STAGES: readonly Stage[] = [
  {
    key: 'banks',
    at: ['south', 'riverside'],
    seconds: BRIEF,
    prize: { men: { rifle: 6 }, supplies: 400, fuel: 100 },
  },
  {
    key: 'bridge',
    at: ['cross', 'cross'],
    together: true,
    seconds: BRIEF,
    prize: { men: { ifv: 2 }, supplies: 500, fuel: 150 },
  },
  {
    key: 'hold',
    at: ['cross', 'cross'],
    seconds: 120,
    prize: { men: { tank: 1, rifle: 6 }, supplies: 600, fuel: 200 },
  },
  {
    key: 'wings',
    at: ['old', 'junction'],
    seconds: BRIEF,
    prize: { men: { ifv: 1, rifle: 6 }, supplies: 600, fuel: 200 },
  },
  {
    key: 'square',
    at: ['square', 'square'],
    together: true,
    seconds: BRIEF,
    prize: { men: { tank: 2 }, supplies: 800, fuel: 300 },
  },
  {
    key: 'station',
    at: ['station', 'station'],
    together: true,
    seconds: 60,
    prize: { men: { tank: 2, rifle: 6 }, supplies: 800, fuel: 300 },
  },
  { key: 'post', at: ['', ''], seconds: 0, prize: { men: {}, supplies: 0, fuel: 0 } },
];
/** how many of an army make it present at a place, and how far from it they still count */
export const PRESENT = { men: 3, more: 20000 } as const;
/** ticks between a goal reached and the next one */
const REST = s(7);

interface Foe {
  /** men in the first wave, and how many more, in tenths of a man, in each that follows */
  men: number;
  more: number;
  most: number;
  /** ticks from one wave to the next, and how many of the enemy there may be on the move */
  gap: number;
  room: number;
  /** the wave from which carriers come along, and tanks; every how many-th has some */
  cars: number;
  tanks: number;
  each: number;
  /** in a hundred: how many of those named below hold a place */
  guard: number;
}
const FOES: Record<Level, Foe> = {
  easy: {
    men: 7,
    more: 10,
    most: 22,
    gap: s(55),
    room: 60,
    cars: 6,
    tanks: 10,
    each: 3,
    guard: 100,
  },
  normal: {
    men: 10,
    more: 16,
    most: 34,
    gap: s(48),
    room: 95,
    cars: 4,
    tanks: 8,
    each: 2,
    guard: 140,
  },
  hard: {
    men: 14,
    more: 22,
    most: 50,
    gap: s(42),
    room: 140,
    cars: 3,
    tanks: 6,
    each: 2,
    guard: 190,
  },
};
/** who holds what when it begins */
const GUARDS: { place: string; men: Reserves; bunker: boolean }[] = [
  { place: 'south', men: { rifle: 5 }, bunker: false },
  { place: 'riverside', men: { rifle: 5 }, bunker: false },
  { place: 'cross', men: { rifle: 9, gunner: 3 }, bunker: true },
  { place: 'old', men: { rifle: 9, gunner: 3 }, bunker: false },
  { place: 'junction', men: { rifle: 9, gunner: 3 }, bunker: false },
  { place: 'square', men: { rifle: 12, gunner: 3, rocket: 3 }, bunker: true },
  { place: 'station', men: { rifle: 12, gunner: 6, rocket: 3, ifv: 1 }, bunker: true },
];
/** how often the computer, in a missing player's place, looks up; and how large it lets that army
 * grow: the battle is the other one's to win */
export const ALLY = { each: s(4), room: 80, least: 8, waits: s(20) };

/** What the war is set up with. */
export function optionsOf(level: Level): Options {
  const more = (men: Reserves): Reserves =>
    Object.fromEntries(
      Object.entries(men).map(([k, n]) => [k, idiv(n * FOES[level].guard + 50, 100)]),
    );
  return {
    map: PAIR.map,
    supplies: [2000, 0],
    fuel: [400, 0],
    income: [200, 0],
    bring: [{ rifle: 6, gunner: 3, rocket: 3, ifv: 1 }, more({ rifle: 6, gunner: 3, rocket: 3 })],
    held: GUARDS.map((g) => ({ ...g, side: 1 as const, men: more(g.men) })),
    pair: {
      base: PAIR.base,
      built: [
        ['barracks', 'motors'],
        ['barracks', 'motors', 'armour', 'bunker', 'bunker'],
      ],
      time: 50,
      load: 300,
    },
  };
}

export type Duo = ReturnType<typeof duo>;

export function duo(w: War, level: Level, seed: number) {
  const rng = new Uint32Array(1);
  seedRng(rng, seed * 11 + 5);
  const roll = (n: number) => nextInt(rng, n);
  const { places: PLACES, bases: BASES } = w.map;
  const HOMES = [BASES[0], PAIR.base];
  const foe = FOES[level];
  const index = (key: string) => PLACES.findIndex((p) => p.key === key);

  const state = {
    /** which goal it is about, since when, and for how many seconds it has all been theirs */
    stage: 0,
    since: 0,
    done: 0,
    /** the tick at which the next goal begins, 0 while one is on */
    rest: 0,
    /** the next wave, and how many there have been */
    next: s(20),
    waves: 0,
  };
  /** who of the two is there; the first always is */
  const man = [true, false];
  /** how many of each army are at the goal */
  const near = [0, 0];

  const foePost = () => w.buildings.find((b) => b.side === 1 && b.kind === 'command' && !b.dead);
  /** Where one of the two has to be now. */
  const target = (by: Seat): { x: number; z: number; r: number } => {
    const p = PLACES[index(STAGES[state.stage].at[by])];
    if (p) return p;
    const b = foePost() ?? BASES[1];
    return { x: b.x, z: b.z, r: 60000 };
  };
  const fights = (u: Unit) => u.kind !== 'lorry' && u.kind !== 'engineer';

  // ---------------------------------------------------------------- the enemy
  /** Ways into the town, out of which more of them come. */
  const GATES = [
    BASES[1],
    ...['station', 'junction', 'square', 'old'].map((k) => PLACES[index(k)]),
    { x: -300000, z: -600000 },
    { x: 260000, z: -600000 },
    { x: 560000, z: -330000 },
  ];
  /** The nearest of them to a goal that nobody of the two can see. */
  const gate = (x: number, z: number) => {
    let best = GATES[0];
    let bd = 1 << 30;
    for (const g of GATES) {
      const d = w.dist(g.x - x, g.z - z);
      if (d < 230000 || d >= bd) continue;
      if (w.live.some((u) => !u.side && !u.dead && w.dist(u.x - g.x, u.z - g.z) < 220000)) continue;
      if (w.buildings.some((b) => !b.side && !b.dead && w.dist(b.x - g.x, b.z - g.z) < 180000))
        continue;
      [best, bd] = [g, d];
    }
    return best;
  };
  const wave = (by: Seat, men: Reserves) => {
    const t = target(by);
    const from = state.stage === STAGES.length - 1 ? BASES[1] : gate(t.x, t.z);
    const [x, z] = [t.x + (roll(3) - 1) * 14000, t.z + (roll(3) - 1) * 14000];
    // Those on the move are told from those who stand guard by this.
    w.reinforce(1, men, from.x, from.z, x, z, 1, 'go');
  };
  const attack = () => {
    const { stage } = state;
    if (w.tick < state.next) return;
    // Where the two have to hold on, more of them come, and sooner.
    const { key } = STAGES[stage];
    const pressed = key === 'hold' || key === 'station';
    state.next = w.tick + (pressed ? idiv(foe.gap * 3, 5) : foe.gap);
    let out = 0;
    for (const u of w.live) if (u.side && u.by && !u.dead) out += w.specOf(u).room;
    const size = foe.men + idiv(foe.more * state.waves, 10);
    const n = Math.min(foe.most, pressed ? idiv(size * 3, 2) : size, foe.room - out);
    if (n < 4) return;
    state.waves++;
    const k = state.waves;
    const men: Reserves = {
      rifle: n - 2 * idiv(n, 6),
      gunner: idiv(n, 6),
      rocket: idiv(n, 6),
    };
    if (k >= foe.cars && k % foe.each === 0) men.ifv = 1 + (k > foe.cars * 3 ? 1 : 0);
    if (k >= foe.tanks && k % foe.each === 1) men.tank = 1 + (k > foe.tanks * 2 ? 1 : 0);
    wave((k & 1) as Seat, men);
  };
  /** Those who got where they were sent and found nobody go where they are wanted now. */
  const rouse = () => {
    const l = w.live.filter(
      (u) => u.side && u.by && !u.dead && u.task === 'idle' && w.tick - u.contact > s(12),
    );
    for (const by of [0, 1] as Seat[]) {
      const t = target(by);
      const units = l
        .filter((u) => u.id % 2 === by && w.dist(u.x - t.x, u.z - t.z) > t.r)
        .map((u) => u.id);
      if (units.length) w.run({ k: 'go', side: 1, by: 1, units, x: t.x, z: t.z, rush: false });
    }
  };

  // ---------------------------------------------------------------- the computer in his place
  const purse = (by: Seat) => w.purse(0, by);
  const BUILDS: [kind: BuildingKind, n: number, from: number][] = [
    ['barracks', 2, s(20)],
    ['armour', 1, s(200)],
  ];
  const raise = (by: Seat) => {
    const l = w.buildings.filter((b) => !b.side && b.by === by && !b.dead);
    if (l.some((b) => b.done < b.need)) return;
    for (const [kind, n, from] of BUILDS) {
      if (w.tick < from || l.filter((b) => b.kind === kind).length >= n) continue;
      if (!w.afford(0, w.price(0, kind, false), by)) return;
      const o = HOMES[by];
      for (let i = 0; i < 60; i++) {
        const a = roll(65536);
        const r = 36000 + i * 1000;
        const [x, z] = [o.x + idiv(isin(a) * r, TRIG_ONE), o.z + idiv(icos(a) * r, TRIG_ONE)];
        if (l.some((b) => w.dist(b.x - x, b.z - z) < 30000)) continue;
        if (Math.abs(x) > HALF - 20000 || Math.abs(z) > HALF - 20000) continue;
        if (w.refuse(0, kind, x, z, o.yaw, -1, by)) continue;
        w.run({ k: 'build', side: 0, by, units: [], kind, x, z, yaw: o.yaw, house: -1 });
        return;
      }
    }
  };
  /** what an army is made of, in the order it falls behind */
  const MIX: [UnitKind, number][] = [
    ['tank', 5],
    ['ifv', 10],
    ['rocket', 14],
    ['gunner', 14],
    ['rifle', 57],
  ];
  const train = (by: Seat) => {
    if (w.used(0, by) >= ALLY.room) return;
    const mine = w.live.filter((u) => !u.side && u.by === by && !u.dead && fights(u));
    for (const b of w.buildings) {
      if (b.side || b.by !== by || !w.standing(b) || b.queue.length > 0) continue;
      for (const [kind, share] of MIX) {
        if (!w.planOf(b).trains.includes(kind) || b.kind === 'command') continue;
        const o = w.kit[0].units[kind];
        const have = mine.filter((u) => u.kind === kind).length;
        if (kind !== 'rifle' && have * 100 > mine.length * share) continue;
        if (purse(by).supplies < o.supplies || purse(by).fuel < o.fuel) continue;
        w.run({ k: 'train', side: 0, by, building: b.id, kind });
        break;
      }
    }
  };
  const march = (by: Seat) => {
    if (state.rest) return;
    const t = target(by);
    const stage = STAGES[state.stage];
    // Where they are to go together, he lets the other one come along first.
    if (stage.together && w.tick - state.since < ALLY.waits) return;
    const l = w.live.filter(
      (u) =>
        !u.side &&
        u.by === by &&
        !u.dead &&
        fights(u) &&
        u.task === 'idle' &&
        w.tick - u.contact > s(6) &&
        w.dist(u.x - t.x, u.z - t.z) > t.r,
    );
    if (l.length < ALLY.least && w.tick - state.since < s(60)) return;
    if (!l.length) return;
    const units = l.map((u) => u.id);
    const b = stage.key === 'post' ? foePost() : null;
    // Those in sight of the post go for it; the others come nearer first.
    if (b?.known) w.run({ k: 'hit', side: 0, by, units, unit: -1, building: b.id });
    else w.run({ k: 'go', side: 0, by, units, x: t.x, z: t.z, rush: false });
  };

  // ---------------------------------------------------------------- the goals
  /** Behind a base, and before it. */
  const rear = (by: Seat, l: number): [number, number] => {
    const o = HOMES[by];
    return [o.x + idiv(isin(o.yaw) * l, TRIG_ONE), o.z + idiv(icos(o.yaw) * l, TRIG_ONE)];
  };
  const judge = () => {
    const stage = STAGES[state.stage];
    near[0] = near[1] = 0;
    for (const by of [0, 1] as Seat[]) {
      const t = target(by);
      for (const u of w.live)
        if (!u.side && u.by === by && !u.dead && fights(u))
          if (w.dist(u.x - t.x, u.z - t.z) < t.r + PRESENT.more) near[by] += u.foot ? 1 : 3;
    }
    if (state.rest) {
      if (w.tick < state.rest) return;
      state.rest = 0;
      state.stage++;
      state.since = w.tick;
      state.done = 0;
      // They have seen it coming: more of them where it goes on.
      state.next = Math.min(state.next, w.tick + s(12));
      // All they have left, for the last of it.
      if (STAGES[state.stage].key === 'post')
        for (const by of [0, 1] as Seat[])
          wave(by, { tank: 1, ifv: 1, rifle: foe.men * 2, gunner: 3, rocket: 3 });
      w.say(0, `goal:${STAGES[state.stage].key}`, target(0).x, target(0).z, 0, 0);
      w.say(0, `goal:${STAGES[state.stage].key}`, target(1).x, target(1).z, 0, 1);
      return;
    }
    // The last one ends with the war itself.
    if (stage.key === 'post') return;
    const held = stage.at.every((k) => w.holds[index(k)].side === 0);
    const all = !stage.together || (near[0] >= PRESENT.men && near[1] >= PRESENT.men);
    if (!held || !all) return;
    if (++state.done < stage.seconds) return;
    state.rest = w.tick + REST;
    w.grant(stage.prize.supplies, stage.prize.fuel);
    for (const by of [0, 1] as Seat[]) {
      const [x, z] = rear(by, -70000);
      const [px, pz] = rear(by, 45000);
      w.reinforce(0, stage.prize.men, x, z, px, pz, by, 'go');
    }
    w.say(0, `reached:${stage.key}`, target(0).x, target(0).z, 0);
  };

  const keep = () => ({ rng: rng[0], state, man, near });
  return {
    keep,
    put(o: ReturnType<typeof keep>) {
      rng[0] = o.rng;
      Object.assign(state, o.state);
      refill(man, o.man);
      refill(near, o.near);
    },
    man,
    near,
    state,
    /** the goal of the moment, and whether each part of it is theirs */
    get goal() {
      const stage = STAGES[state.stage];
      return {
        ...stage,
        n: state.stage,
        done: state.done,
        /** it is reached, and the next one follows */
        over: state.rest > 0,
        held: stage.at.map((k) => index(k) >= 0 && w.holds[index(k)].side === 0),
      };
    },
    target,
    home: (by: Seat) => HOMES[by],
    step() {
      if (w.over !== null) return;
      const t = w.tick;
      if (t % 20 === 9) judge();
      if (t % 20 === 4) attack();
      if (t % 200 === 14) rouse();
      for (const by of [0, 1] as Seat[])
        if (!man[by]) {
          if (t % 20 === 1 + by) train(by);
          if (t % ALLY.each === 7 + by * 6) march(by);
          if (t % 100 === 33 + by) raise(by);
        }
    },
  };
}
