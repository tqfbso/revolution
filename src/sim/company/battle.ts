// The company battle: six companies a side on a real town. The players give companies a task and a
// place; squads, crews and single men work out the rest. Whole numbers only, and nothing here
// knows about the screen, because co-op players will exchange orders, not positions: lengths are
// mm, angles 1/65536 of a turn, times ticks, chances out of 10000, and fear, will and ammunition
// run to 1000 or more.
import { hashNum, FNV_OFFSET } from '../hash';
import { iatan2, icos, idiv, isin, isqrt, TRIG_ONE } from '../fixed';
import { nextInt, seedRng } from '../rng';
import { CELL, cellOf, cellX, cellZ, type Field, H, HALF, HOUSE_WORDS, N } from './field';
import { dir, downhill, nearest, startWay, type Way, workOn } from './ways';

/** ticks in a second */
export const TPS = 20;
const s = (seconds: number) => Math.round(seconds * TPS);
const NEVER = -100000;

export type Side = 0 | 1;
export type Task = 'attack' | 'support' | 'hold' | 'back';
export type Kind = 'mech' | 'foot' | 'tank' | 'scout' | 'supply';
export type CarKind = 'tank' | 'ifv' | 'lorry';

export interface Order {
  task: Task;
  x: number;
  z: number;
}

export interface Company {
  id: number;
  side: Side;
  kind: Kind;
  /** its place among its side's six, which its name goes by */
  slot: number;
  order: Order;
  /** what it carries: MOST when full */
  ammo: number;
  /** men and vehicles it came with */
  men: number;
  cars: number;
  /** ticks: last under fire or firing, and told to move */
  contact: number;
  told: number;
  /** pulled out of the battle: strength gone */
  spent: boolean;
  gone: boolean;
  foot: Way | null;
  tracks: Way | null;
  /** which way it is turned, toward the enemy */
  face: number;
}

export interface Man {
  id: number;
  side: Side;
  co: number;
  squad: Squad;
  x: number;
  z: number;
  yaw: number;
  /** mm a second */
  speed: number;
  down: boolean;
  fell: number;
  onBack: boolean;
  gone: boolean;
  fear: number;
  low: boolean;
  /** the house he is in, and the one he is on his way into */
  house: number;
  into: number;
  spot: number;
  target: Man | Car | null;
  scan: number;
  wait: number;
  shots: number;
  gap: number;
  rounds: number;
  fired: number;
  seen: number;
  reload: number;
  tube: number;
  rockets: number;
  mg: boolean;
  /** 0 to 999, his own for life: how he differs from the next man */
  luck: number;
  goX: number;
  goZ: number;
  going: boolean;
  cover: number;
}

export interface Squad {
  id: number;
  side: Side;
  co: number;
  men: Man[];
  full: number;
  delay: number;
  will: number;
  broken: boolean;
  there: boolean;
  slotX: number;
  slotZ: number;
  contact: number;
  /** the tick one of them last saw an enemy close by in the open: they stop and fight him */
  close: number;
  /** ticks it has waited for the tanks since the last order */
  waited: number;
  /** a house it is about to clear, and since when men have been at the wall */
  storm: number;
  wall: number;
}

export interface Car {
  id: number;
  side: Side;
  co: number;
  kind: CarKind;
  x: number;
  z: number;
  yaw: number;
  speed: number;
  /** against the hull */
  turret: number;
  hp: number;
  dead: number;
  gone: boolean;
  target: Man | Car | null;
  scan: number;
  wait: number;
  shots: number;
  gap: number;
  fired: number;
  seen: number;
  slotX: number;
  slotZ: number;
  there: boolean;
  delay: number;
  aimed: number;
  /** backing out of a fight it is losing, until this tick */
  back: number;
  /** too badly hit to go forward until somebody has seen to it */
  hurt: boolean;
  /** ticks it has wanted to go on and could not */
  held: number;
}

export const isCar = (t: Man | Car): t is Car => 'hp' in t;

/** What happened, for the eyes and ears. Never read back by the rules. */
export type Event =
  | { t: 'shot'; m: Man; at: P3; to: P3; trace: boolean }
  | { t: 'strike'; at: P3; wall: boolean; big: number }
  | { t: 'gun'; c: Car; at: P3; to: P3 }
  | { t: 'rocket'; m: Man; at: P3; to: P3 }
  | { t: 'hole'; house: number; at: P3; n: [number, number]; r: number; soot: number }
  | { t: 'blast'; at: P3; r: number }
  | { t: 'smoke'; x: number; z: number; ticks: number }
  | { t: 'shell'; x: number; z: number; ticks: number }
  | { t: 'knocked'; c: Car }
  | { t: 'say'; side: Side; co: number; key: string };
type P3 = [number, number, number];

export interface Screen {
  x: number;
  z: number;
  from: number;
  until: number;
}
type Later =
  | { at: number; k: 'gun'; c: Car; t: Man | Car; x: number; y: number; z: number; last: boolean }
  | { at: number; k: 'rocket'; m: Man; t: Car; x: number; y: number; z: number; hit: boolean }
  | { at: number; k: 'shell'; x: number; z: number; ticks: number }
  | { at: number; k: 'fall'; x: number; z: number; smoke: boolean; side: Side };

export const MOST = 100000;
/** what a burst, a cannon burst and a tank round take out of a company's ammunition */
const COST = { rifle: 16, mg: 34, ifv: 90, tank: 420 };
const HP = { tank: 300, ifv: 140, lorry: 60 };
const DEG = 182;
const B = 8000;
const BN = idiv(2 * HALF, B);

export interface Start {
  side: Side;
  slot: number;
  kind: Kind;
  x: number;
  z: number;
  /** angle it is turned to */
  yaw: number;
  task?: Task;
}

export type Battle = ReturnType<typeof battle>;

export function battle(f: Field, starts: readonly Start[], seed: number) {
  const rng = new Uint32Array(1);
  seedRng(rng, seed);
  const roll = (n: number) => nextInt(rng, n);
  const chance = (p: number) => nextInt(rng, 10000) < p;
  const span = (a: number, b: number) => a + nextInt(rng, b - a + 1);

  const { foot, tracks, houses } = f;
  // Lorries keep to the roads. Tanks and carriers like them too, but take to the grass for a
  // shorter way; next to a wall the ground stays as dear as it was.
  const open = tracks.map((k) => (k === 22 ? 12 : k));
  const nHouses = houses.length / HOUSE_WORDS;
  const companies: Company[] = [];
  const men: Man[] = [];
  const cars: Car[] = [];
  const squads: Squad[] = [];
  const screens: Screen[] = [];
  const later: Later[] = [];
  const events: Event[] = [];
  /** ways being worked out, oldest first, and arrays to use again */
  const jobs: Way[] = [];
  const spare: Way[] = [];
  let tick = 0;
  let live = false;
  const said = new Map<string, number>();
  const say = (side: Side, co: number, key: string, every = 1 << 30) => {
    const k = `${side}${co}${key}`;
    if (tick - (said.get(k) ?? -(1 << 30)) < every) return;
    said.set(k, tick);
    events.push({ t: 'say', side, co, key });
  };

  // ---------------------------------------------------------------- the ground
  const height = (x: number, z: number) => f.height[cellOf(x, z)] * 10;
  const free = (x: number, z: number, cost = foot) => cost[cellOf(x, z)] > 0;
  /** the point itself if it can be stood on, else the nearest that can */
  const at = { x: 0, z: 0 };
  const place = (x: number, z: number, cost = foot) => {
    const lim = HALF - CELL;
    x = x < -lim ? -lim : x > lim ? lim : x;
    z = z < -lim ? -lim : z > lim ? lim : z;
    if (!free(x, z, cost)) {
      const k = nearest(cost, x, z);
      x = cellX(k);
      z = cellZ(k);
    }
    at.x = x;
    at.z = z;
  };
  const hw = (h: number, w: number) => houses[h * HOUSE_WORDS + w];
  const dist = (dx: number, dz: number) => isqrt(dx * dx + dz * dz);
  /** b - a, the short way round */
  const swing = (a: number, b: number) => ((b - a + 32768) & 65535) - 32768;
  const turnTo = (a: number, b: number, k: number) => {
    const d = swing(a, b);
    return (a + (d < -k ? -k : d > k ? k : d)) & 65535;
  };
  /** the angle whose forward is (sin, cos) */
  const angle = (dx: number, dz: number) => iatan2(dx, dz);

  // ---------------------------------------------------------------- who is near whom
  const heads = new Int32Array(BN * BN).fill(-1);
  const links: number[] = [];
  const bucket = (v: number) => {
    const b = Math.floor((v + HALF) / B);
    return b < 0 ? 0 : b >= BN ? BN - 1 : b;
  };
  const sortMen = () => {
    heads.fill(-1);
    for (let i = men.length - 1; i >= 0; i--) {
      const m = men[i];
      if (m.down || m.gone) continue;
      const k = bucket(m.z) * BN + bucket(m.x);
      links[i] = heads[k];
      heads[k] = i;
    }
  };
  /** Calls for each living man within a square of the point, in a fixed order. */
  const around = (x: number, z: number, r: number, call: (m: Man) => void) => {
    const i0 = bucket(x - r);
    const i1 = bucket(x + r);
    const j0 = bucket(z - r);
    const j1 = bucket(z + r);
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++)
        for (let k = heads[j * BN + i]; k >= 0; k = links[k]) {
          const m = men[k];
          if (!m.down && !m.gone) call(m);
        }
  };

  // ---------------------------------------------------------------- raising companies
  const raiseMan = (q: Squad, i: number, x: number, z: number, yaw: number, scout: boolean) => {
    place(x, z);
    const m: Man = {
      id: men.length,
      side: q.side,
      co: q.co,
      squad: q,
      x: at.x,
      z: at.z,
      yaw: (yaw + span(-20 * DEG, 20 * DEG)) & 65535,
      speed: 0,
      down: false,
      fell: 0,
      onBack: false,
      gone: false,
      fear: 0,
      low: false,
      house: -1,
      into: -1,
      spot: i,
      target: null,
      scan: tick + roll(TPS),
      wait: tick + roll(2 * TPS),
      shots: 0,
      gap: 0,
      rounds: i === 2 ? 90 : 28,
      fired: NEVER,
      seen: NEVER,
      reload: 0,
      tube: 0,
      rockets: i === 5 || (scout && i % 2 === 1) ? 3 : 0,
      mg: i === 2,
      luck: roll(1000),
      goX: 0,
      goZ: 0,
      going: false,
      cover: 0,
    };
    q.men.push(m);
    men.push(m);
  };
  const raiseSquad = (co: Company, n: number, x: number, z: number, yaw: number) => {
    const q: Squad = {
      id: squads.length,
      side: co.side,
      co: co.id,
      men: [],
      full: n,
      delay: tick,
      will: 1000,
      broken: false,
      there: true,
      slotX: x,
      slotZ: z,
      contact: NEVER,
      close: NEVER,
      waited: 0,
      storm: -1,
      wall: 0,
    };
    squads.push(q);
    for (let i = 0; i < n; i++)
      raiseMan(
        q,
        i,
        x + ((i % 2) * 2 - 1) * 1700 + span(-500, 500) - idiv(isin(yaw) * i * 1900, TRIG_ONE),
        z + span(-500, 500) - idiv(icos(yaw) * i * 1900, TRIG_ONE),
        yaw,
        co.kind === 'scout',
      );
  };
  const raiseCar = (co: Company, kind: CarKind, x: number, z: number, yaw: number): Car => {
    place(x, z, tracks);
    const c: Car = {
      id: cars.length,
      side: co.side,
      co: co.id,
      kind,
      x: at.x,
      z: at.z,
      yaw,
      speed: 0,
      turret: 0,
      hp: HP[kind],
      dead: 0,
      gone: false,
      target: null,
      scan: tick + roll(TPS),
      wait: tick + roll(2 * TPS),
      shots: 0,
      gap: 0,
      fired: NEVER,
      seen: NEVER,
      slotX: at.x,
      slotZ: at.z,
      there: true,
      delay: tick,
      aimed: NEVER,
      back: NEVER,
      hurt: false,
      held: 0,
    };
    cars.push(c);
    return c;
  };
  const MAKE: Record<Kind, { squads: number; men: number; cars: number; car: CarKind }> = {
    mech: { squads: 6, men: 8, cars: 4, car: 'ifv' },
    foot: { squads: 6, men: 8, cars: 0, car: 'ifv' },
    tank: { squads: 0, men: 0, cars: 6, car: 'tank' },
    scout: { squads: 4, men: 5, cars: 3, car: 'ifv' },
    supply: { squads: 0, men: 0, cars: 3, car: 'lorry' },
  };
  const raise = (o: Start): Company => {
    const make = MAKE[o.kind];
    const co: Company = {
      id: companies.length,
      side: o.side,
      kind: o.kind,
      slot: o.slot,
      order: { task: o.task ?? 'hold', x: o.x, z: o.z },
      ammo: MOST,
      men: make.squads * make.men,
      cars: make.cars,
      contact: NEVER,
      told: tick,
      spent: false,
      gone: false,
      foot: null,
      tracks: null,
      face: o.yaw,
    };
    companies.push(co);
    const [sn, cs] = [isin(o.yaw), icos(o.yaw)];
    const spot = (across: number, back: number): [number, number] => [
      o.x + idiv(cs * across - sn * back, TRIG_ONE),
      o.z + idiv(-sn * across - cs * back, TRIG_ONE),
    ];
    for (let i = 0; i < make.squads; i++) {
      const [x, z] = spot(((i % 3) - 1) * 16000, idiv(i, 3) * 20000);
      raiseSquad(co, make.men, x, z, o.yaw);
    }
    for (let i = 0; i < make.cars; i++) {
      const [x, z] = spot((i * 2 - make.cars + 1) * 6500, make.squads ? 12000 : 0);
      raiseCar(co, make.car, x, z, o.yaw);
    }
    if ((o.task ?? 'hold') === 'hold')
      for (const q of squads) if (q.co === co.id) for (const m of q.men) m.cover = 0;
    return co;
  };

  /** Fitters come up with the lorries. */
  const mend = (co: number, k: number) => {
    for (const c of cars)
      if (c.co === co && !c.dead && !c.gone)
        c.hp = Math.min(HP[c.kind], c.hp + idiv(HP[c.kind] * k, 100));
  };
  /** Fresh men for a company, from the back of a lorry, into the squads that need them most. */
  const fill = (co: number, n: number, x: number, z: number): number => {
    let sent = 0;
    for (; sent < n; sent++) {
      let q: Squad | null = null;
      let gap = 0;
      for (const o of squads) {
        if (o.co !== co || o.broken) continue;
        const short = o.full - o.men.filter(alive).length;
        if (short > gap && short < o.full) [q, gap] = [o, short];
      }
      if (!q) break;
      const old = q.men.findIndex((m) => !alive(m));
      raiseMan(
        q,
        old < 0 ? 0 : q.men[old].spot,
        x + span(-3000, 3000),
        z + span(-3000, 3000),
        0,
        false,
      );
      // The new man takes the place of the one who fell, who stays where he lies.
      const m = q.men.pop()!;
      if (old >= 0) q.men[old] = m;
      else q.men.push(m);
      q.there = false;
      const w = companies[co].foot;
      if (w) needWay(w, m.x, m.z);
    }
    return sent;
  };

  // ---------------------------------------------------------------- orders
  const dropWay = (w: Way | null) => {
    if (!w) return;
    const i = jobs.indexOf(w);
    if (i >= 0) jobs.splice(i, 1);
    spare.push(w);
  };
  const newWay = (cost: Uint8Array, x: number, z: number, need: number[]): Way => {
    const w = startWay(cost, x, z, need, spare.pop());
    // The latest first: those men are waiting for it.
    jobs.unshift(w);
    return w;
  };
  const alive = (t: Man | Car | null): t is Man | Car =>
    !!t && !t.gone && (isCar(t) ? !t.dead : !t.down);
  const mineOf = (co: number) =>
    squads.filter((q) => q.co === co && q.men.some((m) => !m.down && !m.gone));
  const carsOf = (co: number) => cars.filter((c) => c.co === co && !c.dead && !c.gone);

  /** The middle of what is left of a company. */
  const middle = (co: number): { x: number; z: number; n: number } => {
    let x = 0;
    let z = 0;
    let n = 0;
    for (const m of men)
      if (m.co === co && !m.down && !m.gone) [x, z, n] = [x + m.x, z + m.z, n + 1];
    if (!n)
      for (const c of cars)
        if (c.co === co && !c.dead && !c.gone) [x, z, n] = [x + c.x, z + c.z, n + 1];
    return n ? { x: idiv(x, n), z: idiv(z, n), n } : { x: 0, z: 0, n: 0 };
  };
  const known = (side: Side, t: Man | Car) => tick - t.seen < s(9) && t.side !== side;
  /** The way a company should look from a place: to the enemy it knows of, else the way it goes. */
  const front = (side: Side, x: number, z: number, else_: number): number => {
    let ex = 0;
    let ez = 0;
    let n = 0;
    for (const m of men)
      if (alive(m) && known(side, m) && Math.abs(m.x - x) < 400000 && Math.abs(m.z - z) < 400000)
        [ex, ez, n] = [ex + m.x, ez + m.z, n + 1];
    if (!n) return else_;
    const dx = idiv(ex, n) - x;
    const dz = idiv(ez, n) - z;
    return Math.abs(dx) + Math.abs(dz) < 15000 ? else_ : angle(dx, dz);
  };

  /** Gets a man out of the house he is in, on the side that is nearer to a point. */
  const leave = (m: Man, x: number, z: number) => {
    const h = m.house;
    m.into = -1;
    if (h < 0) return;
    const [hx, hz, c, sn] = [hw(h, H.x), hw(h, H.z), hw(h, H.c), hw(h, H.s)];
    const v = idiv(-(x - hx) * sn + (z - hz) * c, TRIG_ONE);
    const side = v < 0 ? -1 : 1;
    const l = idiv(hw(h, H.hl) * (roll(1001) - 500), 1000);
    const w = side * (hw(h, H.hw) + 1700);
    place(hx + idiv(l * c - w * sn, TRIG_ONE), hz + idiv(l * sn + w * c, TRIG_ONE));
    m.house = -1;
    m.x = at.x;
    m.z = at.z;
    m.shots = 0;
  };

  const order = (id: number, o: Order): boolean => {
    const co = companies[id];
    if (!co || co.gone || co.spent) return false;
    const from = middle(id);
    if (!from.n) return false;
    // A fresh word from the company gets men off the ground, but not twice in a breath.
    const stir = tick - co.told > s(8);
    co.told = tick;
    // Men who ran can be got hold of again once nobody is shooting at them.
    if (stir)
      for (const q of mineOf(id))
        if (q.broken && tick - q.contact > s(2)) {
          q.broken = false;
          q.will = Math.max(q.will, 420);
        }
    const mine = mineOf(id).filter((q) => !q.broken);
    const wheels = carsOf(id);
    if (o.task === 'hold') {
      co.order = { task: 'hold', x: from.x, z: from.z };
      for (const q of mine) {
        const lead = q.men.find((m) => alive(m))!;
        q.slotX = lead.x;
        q.slotZ = lead.z;
        q.there = true;
        q.storm = -1;
        settle(q);
      }
      for (const c of wheels) {
        c.there = true;
        c.slotX = c.x;
        c.slotZ = c.z;
      }
      return true;
    }
    const lim = HALF - 6000;
    const x = Math.max(-lim, Math.min(lim, Math.round(o.x)));
    const z = Math.max(-lim, Math.min(lim, Math.round(o.z)));
    co.order = { task: o.task, x, z };
    const going = angle(x - from.x, z - from.z);
    co.face = o.task === 'back' ? (going + 32768) & 65535 : front(co.side, x, z, going);
    const [sn, cs] = [isin(co.face), icos(co.face)];
    const spot = (across: number, back: number, cost: Uint8Array) =>
      place(
        x + idiv(cs * across - sn * back, TRIG_ONE),
        z + idiv(-sn * across - cs * back, TRIG_ONE),
        cost,
      );
    const gap = o.task === 'support' ? 18000 : 16000;
    mine.forEach((q, i) => {
      spot(((i % 3) - 1) * gap, idiv(i, 3) * 14000, foot);
      q.slotX = at.x;
      q.slotZ = at.z;
      q.there = false;
      q.storm = -1;
      q.waited = 0;
      q.delay = tick + i * 2;
      for (const m of q.men) {
        // Up and off, even those who were flat on the ground.
        if (stir) m.fear = Math.min(idiv(m.fear * 6, 10), 480);
        m.going = false;
        m.into = -1;
      }
    });
    wheels.forEach((c, i) => {
      // Not where another company has parked: the next free place behind it.
      for (let n = 0; n < 4; n++) {
        spot((i * 2 - wheels.length + 1) * 6500, (mine.length ? 8000 : 0) + n * 9000, tracks);
        const [px, pz] = [at.x, at.z];
        const full = cars.some(
          (e) =>
            e.co !== id &&
            e.kind !== 'lorry' &&
            alive(e) &&
            Math.abs(e.slotX - px) + Math.abs(e.slotZ - pz) < 9000,
        );
        if (!full) break;
      }
      c.slotX = at.x;
      c.slotZ = at.z;
      c.held = 0;
      // Told to go, a damaged one goes, and does not back off again at the next scratch.
      c.hurt = false;
      c.back = NEVER;
      c.there = false;
      c.delay = tick + i * 14;
    });
    dropWay(co.foot);
    dropWay(co.tracks);
    co.foot = co.tracks = null;
    if (mine.length)
      co.foot = newWay(
        foot,
        x,
        z,
        mine.flatMap((q) => q.men.filter(alive).map((m) => cellOf(m.x, m.z))),
      );
    if (wheels.length)
      co.tracks = newWay(
        co.kind === 'supply' ? tracks : open,
        x,
        z,
        wheels.map((c) => cellOf(c.x, c.z)),
      );
    return true;
  };

  /** A squad that has arrived takes a house by its place, or gets down where it is. */
  const settle = (q: Squad) => {
    const co = companies[q.co];
    const up = q.men.filter(alive);
    if (!up.length || up.every((m) => m.house >= 0)) return;
    let best = -1;
    let bs = 26000;
    const taken = new Set<number>();
    for (const o of squads)
      if (o !== q) for (const m of o.men) if (alive(m)) taken.add(m.house >= 0 ? m.house : m.into);
    for (const h of housesBy(q.slotX, q.slotZ, 26000)) {
      if (taken.has(h) || hw(h, H.hl) < 3500 || hw(h, H.style) > 7) continue;
      const dx = hw(h, H.x) - q.slotX;
      const dz = hw(h, H.z) - q.slotZ;
      // The nearest, but rather one with an upper floor, and not behind the place given.
      const ahead = idiv(dx * isin(co.face) + dz * icos(co.face), TRIG_ONE);
      const d = dist(dx, dz) - hw(h, H.hw) - hw(h, H.floors) * 2500 + (ahead < -6000 ? 9000 : 0);
      if (d < bs) {
        bs = d;
        best = h;
      }
    }
    for (const m of up) {
      if (m.house >= 0 && m.house !== best) continue;
      if (best >= 0) goIn(m, best);
      else shelter(m, 7000);
    }
  };
  const goIn = (m: Man, h: number) => {
    // To the nearest bit of ground against its wall.
    const [hx, hz, c, sn, hl, w] = [
      hw(h, H.x),
      hw(h, H.z),
      hw(h, H.c),
      hw(h, H.s),
      hw(h, H.hl),
      hw(h, H.hw),
    ];
    const l = idiv((m.x - hx) * c + (m.z - hz) * sn, TRIG_ONE);
    const v = idiv(-(m.x - hx) * sn + (m.z - hz) * c, TRIG_ONE);
    const L = Math.max(-hl + 1000, Math.min(hl - 1000, l));
    const V = (v < 0 ? -1 : 1) * (w + 900);
    place(hx + idiv(L * c - V * sn, TRIG_ONE), hz + idiv(L * sn + V * c, TRIG_ONE));
    m.goX = at.x;
    m.goZ = at.z;
    m.going = true;
    m.into = h;
  };

  // Houses by 32 m square, so nobody asks all four thousand.
  const HB = 32000;
  const HN = idiv(2 * HALF, HB) + 1;
  const homes: number[][] = Array.from({ length: HN * HN }, () => []);
  for (let h = 0; h < nHouses; h++) {
    const i = Math.floor((hw(h, H.x) + HALF) / HB);
    const j = Math.floor((hw(h, H.z) + HALF) / HB);
    if (i >= 0 && j >= 0 && i < HN && j < HN) homes[j * HN + i].push(h);
  }
  const housesBy = (x: number, z: number, r: number): number[] => {
    const out: number[] = [];
    const i0 = Math.max(0, Math.floor((x - r + HALF) / HB));
    const i1 = Math.min(HN - 1, Math.floor((x + r + HALF) / HB));
    const j0 = Math.max(0, Math.floor((z - r + HALF) / HB));
    const j1 = Math.min(HN - 1, Math.floor((z + r + HALF) / HB));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) out.push(...homes[j * HN + i]);
    return out;
  };

  // ---------------------------------------------------------------- seeing
  /** Where a man looks from: x, y, z and the way his wall faces (nx, nz in 1/16384). */
  const E = new Int32Array(5);
  const eye = (m: Man, tx: number, tz: number) => {
    const h = m.house;
    if (h < 0) {
      E[0] = m.x;
      E[1] = height(m.x, m.z) + (m.low ? 350 : 1150);
      E[2] = m.z;
      E[3] = E[4] = 0;
      return;
    }
    // The wall that faces him, a window along it, a floor.
    const [hx, hz, c, sn, hl, w] = [
      hw(h, H.x),
      hw(h, H.z),
      hw(h, H.c),
      hw(h, H.s),
      hw(h, H.hl),
      hw(h, H.hw),
    ];
    const dx = tx - hx;
    const dz = tz - hz;
    const l = idiv(dx * c + dz * sn, TRIG_ONE);
    const v = idiv(-dx * sn + dz * c, TRIG_ONE);
    const long = Math.abs(v) * hl > Math.abs(l) * w;
    const half = long ? hl : w;
    const n = Math.max(1, idiv(2 * half, 2800));
    const along = idiv((2 * ((m.spot * 5 + 2) % n) + 1 - n) * half, n);
    const sg = (long ? v : l) < 0 ? -1 : 1;
    const L = long ? along : sg * hl;
    const V = long ? sg * w : along;
    E[0] = hx + idiv(L * c - V * sn, TRIG_ONE);
    E[1] =
      hw(h, H.base) + ((m.spot * 3 + 1) % Math.max(1, hw(h, H.floors))) * hw(h, H.floorH) + 1500;
    E[2] = hz + idiv(L * sn + V * c, TRIG_ONE);
    E[3] = long ? -sg * sn : sg * c;
    E[4] = long ? sg * c : sg * sn;
  };
  const aim = (t: Man | Car, fx: number, fz: number): P3 => {
    if (isCar(t)) return [t.x, height(t.x, t.z) + 1300, t.z];
    eye(t, fx, fz);
    return [E[0], E[1], E[2]];
  };
  /** How clear the view is, 0 to 100, between two points and the houses they stand in. */
  const sight = (a: P3, b: P3, ha: number, hb: number): number => {
    const dx = b[0] - a[0];
    const dz = b[2] - a[2];
    const dy = b[1] - a[1];
    const l = dist(dx, dz);
    const n = idiv(l, 1900) + 1;
    for (let i = 1; i < n; i++) {
      const k = cellOf(a[0] + idiv(dx * i, n), a[2] + idiv(dz * i, n));
      const id = f.house[k];
      if (id >= 0 && id !== ha && id !== hb) return 0;
      if (f.height[k] * 10 > a[1] + idiv(dy * i, n) + 300) return 0;
    }
    let clear = 100;
    for (const q of screens) {
      if (tick < q.from || tick > q.until) continue;
      const u = l ? idiv(((q.x - a[0]) * dx + (q.z - a[2]) * dz) * 1, l) : 0;
      const t = u < 0 ? 0 : u > l ? l : u;
      const ex = a[0] + (l ? idiv(dx * t, l) : 0) - q.x;
      const ez = a[2] + (l ? idiv(dz * t, l) : 0) - q.z;
      if (ex * ex + ez * ez < 11000 * 11000) clear = idiv(clear * 12, 100);
    }
    return clear;
  };

  /** One man in ten or so each tick asks whether anyone sees him. */
  const lookOut = () => {
    for (const q of squads) {
      if ((q.id + tick) % 10) continue;
      for (const m of q.men) {
        if (!alive(m) || tick - m.seen < s(4)) continue;
        // Moving in the open gives him away; lying in a house he is only seen from close by.
        const r =
          m.house >= 0 ? 42000 : m.speed > 600 ? 230000 : m.cover > 50 || m.low ? 85000 : 140000;
        if (spotted(m, r)) m.seen = tick;
      }
    }
    for (const c of cars) {
      if ((c.id + tick) % 10 || !alive(c) || tick - c.seen < s(4)) continue;
      if (spotted(c, Math.abs(c.speed) > 600 ? 380000 : 240000)) c.seen = tick;
    }
  };
  const spotted = (t: Man | Car, r: number): boolean => {
    const h = isCar(t) ? -1 : t.house;
    for (const q of squads) {
      if (q.side === t.side) continue;
      const lead = q.men.find(alive);
      if (!lead) continue;
      const dx = lead.x - t.x;
      const dz = lead.z - t.z;
      if (dx * dx + dz * dz > r * r) continue;
      const a = aim(lead, t.x, t.z);
      if (sight(a, aim(t, lead.x, lead.z), lead.house, h) > 50) return true;
    }
    for (const c of cars) {
      if (c.side === t.side || !alive(c) || c.kind === 'lorry') continue;
      const dx = c.x - t.x;
      const dz = c.z - t.z;
      if (dx * dx + dz * dz > r * r) continue;
      if (sight([c.x, height(c.x, c.z) + 2200, c.z], aim(t, c.x, c.z), -1, h) > 50) return true;
    }
    return false;
  };

  // ---------------------------------------------------------------- what fire does
  const touch = (q: Squad) => {
    q.contact = tick;
    companies[q.co].contact = tick;
  };
  const hurt = (m: Man, fx: number, fz: number) => {
    if (m.down) return;
    m.down = true;
    m.fell = tick;
    m.speed = 0;
    m.onBack = icos(swing(m.yaw, angle(fx - m.x, fz - m.z)) & 65535) > 0;
    m.squad.will -= idiv(440, m.squad.full) + 30;
    for (const o of m.squad.men) o.fear = Math.min(1000, o.fear + 200);
    touch(m.squad);
  };
  const scare = (m: Man, k: number) => {
    m.fear = Math.min(1000, m.fear + (m.house >= 0 ? idiv(k * 6, 10) : k));
    touch(m.squad);
    m.squad.will -= idiv(k * 11 + roll(1000), 1000);
  };
  const smash = (c: Car, k: number) => {
    if (c.dead) return;
    c.hp -= k;
    c.seen = tick;
    companies[c.co].contact = tick;
    if (c.hp > 0) {
      // Half gone: smoke, and backwards out of it while it still can.
      if (c.hurt || c.kind === 'lorry' || c.hp * 100 > HP[c.kind] * 55) return;
      if (tick - companies[c.co].told < s(30)) return;
      c.hurt = true;
      c.back = tick + s(26);
      c.there = true;
      const a = (c.yaw + c.turret) & 65535;
      const x = c.x + idiv(isin(a) * 11000, TRIG_ONE);
      const z = c.z + idiv(icos(a) * 11000, TRIG_ONE);
      events.push({ t: 'smoke', x, z, ticks: s(18) });
      screens.push({ x, z, from: tick + s(1), until: tick + s(22) });
      needWay(rear[c.side].tracks, c.x, c.z);
      say(c.side, c.co, 'hit', s(60));
      return;
    }
    c.dead = tick;
    c.speed = 0;
    events.push({ t: 'knocked', c });
    say(c.side, c.co, 'lost', s(25));
  };
  /** Metal and blast at a point, on men in the open. */
  const burst = (x: number, z: number, r: number, k: number, fx: number, fz: number) => {
    around(x, z, r * 3, (m) => {
      if (m.house >= 0) return;
      const d = dist(m.x - x, m.z - z);
      if (d > r * 3) return;
      let p = d < r ? idiv(k * (r - d), r) : 0;
      if (m.low || m.squad.broken) p = idiv(p * 45, 100);
      p = idiv(p * (200 - m.cover), 200);
      if (p && chance(p)) hurt(m, fx, fz);
      else scare(m, idiv(600 * (r * 3 - d), r * 3) + 100);
    });
  };
  const breach = (
    h: number,
    p: P3,
    n: [number, number],
    r: number,
    soot: number,
    k: number,
    fear: number,
    fx: number,
    fz: number,
  ) => {
    events.push({ t: 'hole', house: h, at: p, n, r, soot });
    for (const m of men) {
      if (m.house !== h || !alive(m)) continue;
      const e = aim(m, fx, fz);
      const dx = e[0] - p[0];
      const dy = e[1] - p[1];
      const dz = e[2] - p[2];
      const d = isqrt(dx * dx + dy * dy + dz * dz);
      if (chance(idiv(k * Math.max(15, 100 - idiv(d, 90)), 100))) hurt(m, fx, fz);
      else scare(m, fear);
    }
  };

  // ---------------------------------------------------------------- shooting
  const likely: { m: Man; v: number }[] = [];
  const pick = (
    side: Side,
    from: P3,
    h: number,
    reach: number,
    atCars: boolean,
    atMen: boolean,
  ): Man | Car | null => {
    let best: Man | Car | null = null;
    let bs = 1 << 30;
    const [x, , z] = from;
    if (atCars)
      for (const c of cars) {
        if (c.side === side || !alive(c) || !known(side, c)) continue;
        const d = dist(c.x - x, c.z - z);
        if (d > reach) continue;
        const v = idiv(d * (c.kind === 'tank' ? 35 : 50), 100) + roll(20000);
        if (v < bs && sight(from, aim(c, x, z), h, -1) > 40) {
          bs = v;
          best = c;
        }
      }
    if (!atMen) return best;
    // One man of each squad, the nearest, and of those the few who matter most: nobody sees the
    // whole field, but nobody overlooks the man across the street either.
    likely.length = 0;
    for (const q of squads) {
      if (q.side === side) continue;
      let m: Man | null = null;
      let d = reach;
      for (const e of q.men) {
        if (!alive(e) || !known(side, e)) continue;
        const l = dist(e.x - x, e.z - z);
        if (l < d) [m, d] = [e, l];
      }
      if (!m) continue;
      let v = idiv(d * (m.house >= 0 ? 10 : 7) * (700 + roll(900)), 10000);
      if (tick - m.fired < s(3)) v = idiv(v * 7, 10);
      // Men who run are let go while there are others who shoot.
      if (q.broken) v = v * 3 + 60000;
      let i = likely.length;
      while (i > 0 && likely[i - 1].v > v) i--;
      likely.splice(i, 0, { m, v });
    }
    for (let i = 0; i < likely.length && i < 5; i++) {
      const { m, v } = likely[i];
      if (v >= bs) break;
      if (sight(from, aim(m, x, z), h, m.house) > (h >= 0 ? 30 : 20)) return m;
    }
    return best;
  };

  const use = (co: number, k: number) => {
    const c = companies[co];
    c.ammo = c.ammo > k ? c.ammo - k : 0;
    if (c.ammo < idiv(MOST, 4)) say(c.side, co, 'low', s(180));
  };
  /** How much longer a company short of ammunition waits between bursts, in tenths. */
  const thrift = (co: number) => {
    const a = companies[co].ammo;
    return a <= 0 ? 70 : a < idiv(MOST, 5) ? 22 : 10;
  };

  const bullet = (m: Man, t: Man | Car, last: boolean) => {
    const to = aim(t, m.x, m.z);
    eye(m, to[0], to[2]);
    const from: P3 = [E[0] + idiv(E[3] * 200, TRIG_ONE), E[1], E[2] + idiv(E[4] * 200, TRIG_ONE)];
    const d = dist(to[0] - from[0], to[2] - from[2]);
    m.fired = m.seen = tick;
    const miss = 350 + idiv(d * 11 * (1000 + m.fear), 1000000);
    const e: P3 = [
      to[0] + span(-miss, miss),
      to[1] + idiv(span(-miss, miss) * 6, 10),
      to[2] + span(-miss, miss),
    ];
    events.push({ t: 'shot', m, at: from, to: e, trace: m.rounds % (m.mg ? 3 : 4) === 0 });
    const inside = !isCar(t) && t.house >= 0;
    if (chance(5000))
      events.push({
        t: 'strike',
        at: [e[0], inside ? e[1] : height(e[0], e[2]) + 50, e[2]],
        wall: inside || isCar(t),
        big: m.mg ? 1200 : 1000,
      });
    if (last) use(m.co, m.mg ? COST.mg : COST.rifle);
    if (isCar(t)) return;
    const near = m.mg ? 50 : 28;
    scare(t, near);
    if (t.house < 0)
      for (const o of t.squad.men)
        if (o !== t && alive(o) && Math.abs(o.x - t.x) + Math.abs(o.z - t.z) < 6500)
          scare(o, idiv(near, 2));
    if (!last) return;
    // In ten-thousandths: about one burst in forty-five finds a man in the open at 75 m.
    let p = 220;
    p = idiv(
      p * (inside ? 30 : idiv((t.low ? 32 : 100) * (100 - idiv(t.cover * 6, 10)), 100)),
      100,
    );
    p = idiv(p * Math.min(200, idiv(9000000, d + 15000)), 100);
    p = idiv(p * (1000 - idiv(m.fear * 7, 10)), 1000);
    if (m.mg) p = idiv(p * 17, 10);
    // He runs from wall to wall, not down the street.
    if (t.squad.broken) p = idiv(p * 4, 10);
    else if (t.speed > 2600) p = idiv(p * 6, 10);
    if (chance(p)) hurt(t, m.x, m.z);
  };

  const rocket = (m: Man, t: Car) => {
    const to = aim(t, m.x, m.z);
    eye(m, to[0], to[2]);
    const from: P3 = [
      E[0] + idiv(E[3] * 400, TRIG_ONE),
      E[1] + 200,
      E[2] + idiv(E[4] * 400, TRIG_ONE),
    ];
    const d = dist(to[0] - from[0], to[2] - from[2]);
    const p = Math.max(1500, 6000 - idiv(d, 38));
    const hit = chance(idiv(p * (1000 - idiv(m.fear * 6, 10)), 1000));
    const x = to[0] + (hit ? 0 : span(-5000, 5000));
    const z = to[2] + (hit ? 0 : span(-5000, 5000));
    const y = hit ? to[1] : height(x, z);
    m.seen = m.fired = tick;
    events.push({ t: 'rocket', m, at: from, to: [x, y, z] });
    later.push({ at: tick + 1 + idiv(d, 7000), k: 'rocket', m, t, x, y, z, hit });
    if (t.kind !== 'lorry') say(t.side, t.co, 'rocket', s(22));
  };

  const gun = (c: Car, t: Man | Car) => {
    const to = aim(t, c.x, c.z);
    const big = c.kind === 'tank';
    const a = (c.yaw + c.turret) & 65535;
    const L = big ? 6400 : 3200;
    const from: P3 = [
      c.x + idiv(isin(a) * L, TRIG_ONE),
      height(c.x, c.z) + 2100,
      c.z + idiv(icos(a) * L, TRIG_ONE),
    ];
    const d = dist(to[0] - c.x, to[2] - c.z);
    const sp = big ? 500 : 350 + idiv(d * 35, 10000);
    const e: P3 = [
      to[0] + span(-sp, sp),
      to[1] + idiv(span(-sp, sp) * 7, 10),
      to[2] + span(-sp, sp),
    ];
    c.fired = c.seen = tick;
    events.push({ t: 'gun', c, at: from, to: e });
    use(c.co, big ? COST.tank : idiv(COST.ifv, 4));
    later.push({
      at: tick + 1 + idiv(d, big ? 45000 : 35000),
      k: 'gun',
      c,
      t,
      x: e[0],
      y: e[1],
      z: e[2],
      last: c.shots === 0,
    });
  };

  const land = (l: Later) => {
    if (l.k === 'shell') {
      events.push({ t: 'shell', x: l.x, z: l.z, ticks: l.ticks });
      return;
    }
    if (l.k === 'rocket') {
      const { x, y, z, m, t } = l;
      events.push({ t: 'blast', at: [x, l.hit ? y - 400 : height(x, z), z], r: 550 });
      burst(x, z, 3000, 4000, m.x, m.z);
      if (l.hit) smash(t, t.kind === 'tank' ? span(50, 130) : span(60, 150));
      return;
    }
    if (l.k === 'fall') {
      const { x, z } = l;
      if (l.smoke) {
        events.push({ t: 'smoke', x, z, ticks: s(42) });
        screens.push({ x: x + 4000, z: z - 1000, from: tick + s(3), until: tick + s(48) });
        return;
      }
      const h = f.house[cellOf(x, z)];
      if (h >= 0) {
        const y = hw(h, H.base) + hw(h, H.h) + idiv(hw(h, H.roof) * 45, 100);
        breach(h, [x, y, z], [0, 0], span(1300, 1900), 800, 1200, 500, x, z + 20000);
      } else {
        events.push({ t: 'blast', at: [x, Math.max(-800, height(x, z)), z], r: 1150 });
        burst(x, z, 7000, 4000, x, z + 1000);
        for (const c of cars)
          if (alive(c) && dist(c.x - x, c.z - z) < 4000) smash(c, c.kind === 'tank' ? 15 : 60);
      }
      return;
    }
    const { c, t, x, y, z } = l;
    const big = c.kind === 'tank';
    if (isCar(t)) {
      const d = dist(c.x - x, c.z - z);
      let p = big ? Math.max(2600, 7600 - idiv(d, 90)) : Math.max(2000, 6400 - idiv(d, 80));
      if (Math.abs(t.speed) > 1500) p = idiv(p * 7, 10);
      if (chance(p)) {
        events.push({ t: 'strike', at: [x, y, z], wall: false, big: big ? 5000 : 2000 });
        smash(t, big ? span(75, 160) : t.kind === 'tank' ? 1 : 15);
        if (t.dead && t.kind === 'tank') say(c.side, c.co, 'kill', s(45));
      } else events.push({ t: 'blast', at: [x, height(x, z), z], r: big ? 800 : 300 });
      return;
    }
    if (t.house >= 0) {
      const h = t.house;
      eye(t, c.x, c.z);
      const n: [number, number] = [E[3], E[4]];
      if (big) breach(h, [x, y, z], n, span(1250, 1900), 1000, 3600, 700, c.x, c.z);
      else {
        events.push({ t: 'strike', at: [x, y, z], wall: true, big: 2200 });
        if (l.last) breach(h, [x, y, z], n, span(450, 800), 400, 1100, 280, c.x, c.z);
        else scare(t, 110);
      }
      return;
    }
    const gy = height(x, z);
    if (big) events.push({ t: 'blast', at: [x, gy, z], r: 1000 });
    else events.push({ t: 'strike', at: [x, gy + 100, z], wall: false, big: 2400 });
    burst(x, z, big ? 6000 : 2400, big ? 3300 : 1300, c.x, c.z);
  };

  // ---------------------------------------------------------------- moving
  const coverAt = (x: number, z: number): number => {
    const c = f.cover[cellOf(x, z)];
    if (c > 69) return c;
    for (const o of cars)
      if (Math.abs(o.x - x) < 4600 && Math.abs(o.z - z) < 4600 && !o.gone) return 70;
    return c;
  };
  const shelter = (m: Man, r: number) => {
    let best = coverAt(m.x, m.z) - 5;
    for (let i = 0; i < 12; i++) {
      const a = roll(65536);
      const d = 1000 + roll(r);
      const x = m.x + idiv(isin(a) * d, TRIG_ONE);
      const z = m.z + idiv(icos(a) * d, TRIG_ONE);
      if (!free(x, z)) continue;
      let taken = false;
      for (const o of m.squad.men)
        if (o !== m && alive(o) && o.going && Math.abs(o.goX - x) + Math.abs(o.goZ - z) < 2000)
          taken = true;
      if (taken) continue;
      const v = coverAt(x, z) - idiv(d * 3, 1000);
      if (v > best) {
        best = v;
        m.goX = x;
        m.goZ = z;
        m.going = true;
      }
    }
  };
  let ax = 0;
  let az = 0;
  const go = (m: Man, dx: number, dz: number, v: number) => {
    // Keep off each other and out of the way of vehicles. Speeds are mm a second.
    ax = idiv(dx * v, 1024);
    az = idiv(dz * v, 1024);
    around(m.x, m.z, 1700, (o) => {
      if (o === m || o.house >= 0) return;
      const ex = m.x - o.x;
      const ez = m.z - o.z;
      if (ex > 1700 || ex < -1700 || ez > 1700 || ez < -1700) return;
      const d = dist(ex, ez);
      if (d >= 1700) return;
      if (!d) {
        ax += (m.id & 1 ? 1 : -1) * 900;
        return;
      }
      ax += idiv(ex * (1700 - d) * 3, 2 * d);
      az += idiv(ez * (1700 - d) * 3, 2 * d);
    });
    for (const c of cars) {
      const ex = m.x - c.x;
      const ez = m.z - c.z;
      if (ex > 5000 || ex < -5000 || ez > 5000 || ez < -5000 || c.gone) continue;
      const [sn, cs] = [isin(c.yaw), icos(c.yaw)];
      const along = idiv(ex * sn + ez * cs, TRIG_ONE);
      const off = idiv(ex * cs - ez * sn, TRIG_ONE);
      if (Math.abs(along) > 4400 || Math.abs(off) > 2400) continue;
      const k = off < 0 ? -1 : 1;
      ax += idiv(cs * k * 2600, TRIG_ONE);
      az -= idiv(sn * k * 2600, TRIG_ONE);
    }
    const nx = m.x + idiv(ax, TPS);
    const nz = m.z + idiv(az, TPS);
    if (free(nx, nz)) {
      m.x = nx;
      m.z = nz;
    } else if (free(nx, m.z)) m.x = nx;
    else if (free(m.x, nz)) m.z = nz;
    else if (!free(m.x, m.z)) {
      place(m.x, m.z);
      m.x = at.x;
      m.z = at.z;
    }
    const l = dist(ax, az);
    m.speed = Math.min(l, v + 300);
    if (l > 300) m.yaw = turnTo(m.yaw, angle(ax, az), 20 * DEG);
  };

  /** He has seen an enemy: the squad knows, and stops if it is close and nobody is behind a wall. */
  const meet = (q: Squad, m: Man, t: Man) => {
    const d = dist(t.x - m.x, t.z - m.z);
    if (d < 110000) q.contact = Math.max(q.contact, tick - s(2));
    if (d < 70000 && t.house < 0) q.close = tick;
  };
  /** Men sent to the same place as tanks do not get there long before them. */
  const waits = (q: Squad): boolean => {
    const w = pace[q.co];
    if (!w || q.waited > s(75)) return false;
    const o = companies[q.co].order;
    const lead = q.men.find(alive)!;
    return dist(lead.x - o.x, lead.z - o.z) < w - 20000;
  };

  const manStep = (m: Man) => {
    if (!alive(m)) return;
    const q = m.squad;
    const co = companies[q.co];
    m.fear = Math.max(0, m.fear - 5);
    if (m.reload > 0) m.reload--;
    if (m.tube > 0) {
      m.tube--;
      if (m.tube === 18 && alive(m.target) && isCar(m.target)) rocket(m, m.target);
      return;
    }
    const contact = tick - q.contact < s(6);
    if (m.house < 0) {
      let v = 0;
      dir.x = dir.z = 0;
      const pinned = m.fear > 720 && !q.broken;
      const mine = (idiv(tick, 110) + q.id) % 2 === m.spot % 2;
      // Told to go, all go at once; after that one half moves while the other shoots.
      const dash = tick - co.told < s(16);
      // Whoever meets an enemy in the open stops and fights, unless he is told to get out.
      const met = tick - q.close < s(5) && co.order.task !== 'back';
      const bound =
        q.broken || (!met && !waits(q) && (!contact || mine || dash || co.order.task !== 'attack'));
      if (m.going) {
        const dx = m.goX - m.x;
        const dz = m.goZ - m.z;
        const d = dist(dx, dz);
        if (d < 600) {
          m.going = false;
          if (m.into >= 0) {
            if (q.storm < 0) {
              m.house = m.into;
              m.into = -1;
              m.x = hw(m.house, H.x);
              m.z = hw(m.house, H.z);
              m.speed = 0;
              m.low = false;
              return;
            }
          }
        } else {
          // Across a street straight, but round a corner by feel.
          dir.x = idiv(dx * 1024, d);
          dir.z = idiv(dz * 1024, d);
          v = pinned ? 420 : contact || q.storm >= 0 ? 3800 : 1700;
        }
      } else if (!q.there && tick > q.delay && !pinned && bound) {
        const tx = q.slotX + ((m.spot % 4) * 2 - 3) * 1600;
        const tz = q.slotZ + (idiv(m.spot, 4) * 2 - 1) * 2000;
        const dx = tx - m.x;
        const dz = tz - m.z;
        const d = dist(dx, dz);
        if (d >= 2000) {
          const way = q.broken || co.spent ? rear[q.side].foot : co.foot;
          const far = d > 34000 || q.broken;
          const ok = far && !!way?.done && downhill(way, m.x, m.z);
          if (ok) {
            // Files on either side of the road, not a crowd in the middle.
            const o = (m.spot % 2 ? 1 : -1) * (164 + (m.spot % 3) * 51);
            const { x, z } = dir;
            dir.x = x - idiv(z * o, 1024);
            dir.z = z + idiv(x * o, 1024);
          } else if (far && way && !way.done) {
            // Still working out the way: off in the right direction meanwhile.
            dir.x = idiv(dx * 1024, d);
            dir.z = idiv(dz * 1024, d);
          } else {
            if (far && way?.done) needWay(way, m.x, m.z);
            dir.x = idiv(dx * 1024, d);
            dir.z = idiv(dz * 1024, d);
          }
          if (dir.x || dir.z) {
            v = dash ? 4500 : q.broken || contact ? 3800 : co.order.task === 'attack' ? 3000 : 2400;
            v = idiv(v * (940 + idiv(m.luck * 12, 100)), 1000);
          }
        }
      }
      if (v === 0 && contact && !m.going && roll(50) === 0 && m.cover < 50) shelter(m, 6000);
      m.low = m.fear > 500 || (v === 0 && contact && m.cover < 50 && m.luck > 550);
      if (v > 0) {
        if (m.low && !pinned) m.low = false;
        go(m, dir.x, dir.z, v);
      } else {
        if (!((tick + m.id) & 3)) go(m, 0, 0, 0);
        m.speed = 0;
      }
      if (!((tick + m.id) & 3)) m.cover = coverAt(m.x, m.z);
    }
    // Shooting.
    if (tick < s(3)) return;
    if (tick >= m.scan) {
      m.scan = tick + span(16, 36);
      if (m.speed > 1000 && m.rockets < 1) {
        // On the move he looks for those who are near.
        m.target = null;
        if (!q.broken && !co.spent) {
          eye(m, m.x, m.z);
          const t = pick(m.side, [E[0], E[1], E[2]], -1, 110000, false, true);
          if (t && !isCar(t) && !t.squad.broken) meet(q, m, t);
        }
      } else {
        eye(
          m,
          m.target ? m.target.x : m.x + isin(co.face),
          m.target ? m.target.z : m.z + icos(co.face),
        );
        const from: P3 = [E[0], E[1], E[2]];
        if (m.rockets > 0 && tick > m.wait && m.fear < 600 && chance(3500)) {
          const t = pick(m.side, from, m.house, 185000, true, false);
          if (t) {
            m.target = t;
            m.rockets--;
            m.tube = s(2.4);
            m.yaw = angle(t.x - m.x, t.z - m.z);
            m.speed = 0;
            return;
          }
        }
        m.target = pick(m.side, from, m.house, m.mg ? 330000 : 270000, false, true);
        if (m.target && !q.broken) {
          q.contact = Math.max(q.contact, tick - s(2));
          if (!isCar(m.target) && !m.target.squad.broken) meet(q, m, m.target);
        }
      }
    }
    if (m.speed > 500 || m.reload > 0) return;
    const t = m.target;
    if (!alive(t)) return;
    m.yaw = turnTo(m.yaw, angle(t.x - m.x, t.z - m.z), 14 * DEG);
    if (m.shots > 0) {
      if (--m.gap <= 0) {
        m.shots--;
        m.rounds--;
        m.gap = m.mg ? 2 : 3;
        bullet(m, t, m.shots === 0);
        if (m.rounds <= 0) {
          m.reload = s(2.7);
          m.rounds = m.mg ? 90 : 28;
          m.shots = 0;
        }
      }
    } else if (tick > m.wait) {
      // A frightened man fires less, and less well.
      if (chance(10000 - idiv(m.fear * 105, 10))) m.shots = m.mg ? 5 + roll(6) : 1 + roll(3);
      const w = idiv(span(32, 88) * (m.mg ? 75 : 100) * (1000 + m.fear), 100000);
      m.wait = tick + idiv(w * thrift(q.co), 10);
    }
  };
  /** A man has wandered off the part of a way that was worked out: work out more of it. */
  const needWay = (w: Way, x: number, z: number) => {
    const k = nearest(w.cost, x, z, 4);
    if (!w.left || w.need.includes(k)) return;
    w.need.push(k);
    w.done = false;
    if (!jobs.includes(w)) jobs.push(w);
  };

  // ---------------------------------------------------------------- squads
  const rally = (q: Squad) => {
    q.broken = true;
    q.there = false;
    q.storm = -1;
    q.delay = tick;
    const r = rear[q.side];
    q.slotX = r.x;
    q.slotZ = r.z;
    for (const m of q.men) {
      if (!alive(m)) continue;
      leave(m, r.x, r.z);
      m.going = false;
      m.shots = 0;
      needWay(r.foot, m.x, m.z);
    }
    say(q.side, q.co, 'broken', s(40));
    say(q.side ? 0 : 1, -1, `ran:${q.co}`, s(30));
  };
  /** Nearest enemy a squad knows of, in mm. */
  const threat = (side: Side, x: number, z: number, r: number): number => {
    let d = r;
    for (const o of squads) {
      if (o.side === side || o.broken) continue;
      const m = o.men.find(alive);
      if (m && known(side, m)) d = Math.min(d, dist(m.x - x, m.z - z));
    }
    for (const c of cars)
      if (c.side !== side && alive(c) && known(side, c)) d = Math.min(d, dist(c.x - x, c.z - z));
    return d;
  };
  const squadStep = (q: Squad) => {
    const up = q.men.filter(alive);
    if (!up.length) return;
    const co = companies[q.co];
    let fear = 0;
    for (const m of up) fear += m.fear;
    fear = idiv(fear, up.length);
    const lead = up[0];
    if (co.spent) {
      if (q.there) return;
      if (dist(lead.x - rear[q.side].x, lead.z - rear[q.side].z) < 25000)
        for (const m of up) m.gone = true;
      return;
    }
    if (fear < 250) q.will = Math.min(1000, q.will + 3);
    else if (fear > 800) q.will -= 5;
    if (q.broken) {
      // Runs until it is clear of them, gets its breath back, then goes to where it was sent.
      q.will = Math.max(q.will, -200);
      const near = threat(q.side, lead.x, lead.z, 260000);
      // Found again: on, further back.
      if (q.there && near < 80000 && tick - q.contact < s(3)) q.there = false;
      const unseen = up.every((m) => tick - m.seen > s(6));
      if (!q.there && tick - q.contact > s(5) && near > (unseen ? 90000 : 190000)) {
        q.there = true;
        for (const m of up) shelter(m, 9000);
      }
      if (q.there && q.will > 480 && tick - q.contact > s(8)) {
        q.broken = false;
        q.there = co.order.task === 'hold';
        if (!q.there && co.foot) {
          q.slotX = co.order.x;
          q.slotZ = co.order.z;
          for (const m of up) needWay(co.foot, m.x, m.z);
        } else settle(q);
      }
      return;
    }
    if (q.will < 180 || (up.length <= 2 && q.full > 3 && q.will < 500)) {
      rally(q);
      return;
    }
    if (!q.there && waits(q)) q.waited += 5;
    if (!q.there && tick > q.delay && q.storm < 0)
      for (const m of up) if (m.house >= 0) leave(m, q.slotX, q.slotZ);
    if (!q.there) {
      let there = 0;
      for (const m of up) if (dist(m.x - q.slotX, m.z - q.slotZ) < 11000) there++;
      if (there * 10 > up.length * 6) {
        q.there = true;
        settle(q);
        const all = squads.filter((o) => o.co === q.co && !o.broken && o.men.some(alive));
        if (all.filter((o) => o.there).length === idiv(all.length + 1, 2))
          say(q.side, q.co, co.order.task === 'support' ? 'set' : 'there', s(30));
      }
    }
    if (fear > 620) say(q.side, q.co, 'pinned', s(40));
    storm(q, up, fear, lead);
  };

  /** Clearing a house: up to the wall, grenades through the windows, then in. */
  const storm = (q: Squad, up: Man[], fear: number, lead: Man) => {
    const co = companies[q.co];
    if (q.storm < 0) {
      if (co.order.task !== 'attack' || fear > 450 || up.length < 4 || lead.house >= 0) return;
      let best = -1;
      let bd = 42000;
      for (const o of squads) {
        if (o.side === q.side) continue;
        const e = o.men.find((m) => alive(m) && m.house >= 0 && known(q.side, m));
        if (!e) continue;
        const d = dist(e.x - lead.x, e.z - lead.z);
        if (d < bd && squads.filter((x) => x !== q && x.storm === e.house).length < 2) {
          bd = d;
          best = e.house;
        }
      }
      if (best < 0) return;
      q.storm = best;
      q.wall = 0;
      for (const m of up) goIn(m, best);
      return;
    }
    const inside = men.filter((m) => m.house === q.storm && m.side !== q.side && alive(m));
    if (!inside.length) {
      // Theirs now.
      const h = q.storm;
      q.storm = -1;
      for (const m of up) if (m.house < 0) goIn(m, h);
      if (dist(hw(h, H.x) - co.order.x, hw(h, H.z) - co.order.z) < 45000) {
        q.slotX = hw(h, H.x);
        q.slotZ = hw(h, H.z);
        q.there = true;
      } else q.delay = tick + s(12);
      say(q.side, q.co, 'cleared', s(45));
      return;
    }
    if (fear > 760) {
      q.storm = -1;
      for (const m of up) {
        m.into = -1;
        m.going = false;
      }
      return;
    }
    const at_ = up.filter((m) => m.into === q.storm && !m.going);
    if (at_.length < 2) {
      if (!up.some((m) => m.going)) for (const m of up) goIn(m, q.storm);
      return;
    }
    // Every two seconds somebody gets one through a window, and somebody inside answers.
    q.wall += 5;
    if (q.wall < s(2)) return;
    q.wall = 0;
    const m = at_[roll(at_.length)];
    const h = q.storm;
    const e = inside[roll(inside.length)];
    eye(e, m.x, m.z);
    const p: P3 = [E[0], E[1], E[2]];
    breach(h, p, [E[3], E[4]], 500, 200, 2600, 420, m.x, m.z);
    for (const a of at_) if (chance(idiv(1100 * Math.min(4, inside.length), 4))) hurt(a, h, 0);
    touch(q);
  };

  // ---------------------------------------------------------------- vehicles
  /** headings a driver tries, off the way he wants to go: straight on, then more and more */
  const TRY = [0, 14, -14, 28, -28, 45, -45, 65, -65, 90, -90].map((k) => k * DEG);
  const steered: [number, number] = [0, 0];
  /**
   * How far off his way a driver turns to get past what is in it, and how fast he can go. Behind
   * one that is moving his way he follows; round anything that stands he goes, on whichever side is
   * open. Held up for long he squeezes by, and in the end nothing holds him: no jam is for ever.
   */
  const steer = (c: Car, a: number): [number, number] => {
    steered[0] = 0;
    steered[1] = 1 << 20;
    // Keep to the right, so that two columns pass each other.
    const right = -7 * DEG;
    if (c.held > s(9)) return steered;
    const wide = c.held > s(4) ? 2700 : 3500;
    const near: Car[] = [];
    for (const e of cars) {
      if (e === c || e.gone) continue;
      const ex = e.x - c.x;
      const ez = e.z - c.z;
      if (ex > 15000 || ex < -15000 || ez > 15000 || ez < -15000) continue;
      near.push(e);
    }
    let best = 0;
    let bs = -(1 << 30);
    let follow = 1 << 20;
    for (const k of TRY) {
      const h = (a + right + k) & 65535;
      const [sn, cs] = [isin(h), icos(h)];
      let clear = 13000;
      for (let l = 2000; l <= 12000; l += 2000)
        if (!free(c.x + idiv(sn * l, TRIG_ONE), c.z + idiv(cs * l, TRIG_ONE), tracks)) {
          clear = l - 2000;
          break;
        }
      let slow = 1 << 20;
      for (const e of near) {
        const ex = e.x - c.x;
        const ez = e.z - c.z;
        const ahead = idiv(ex * sn + ez * cs, TRIG_ONE);
        const side = Math.abs(idiv(ex * cs - ez * sn, TRIG_ONE));
        if (ahead <= 0 || side > wide) continue;
        const gap = Math.max(0, ahead - 7500);
        const along = Math.abs(swing(h, e.yaw)) < 50 * DEG;
        if (along && e.speed > 1200) slow = Math.min(slow, e.speed + gap - 1500);
        else if (e.dead && c.kind !== 'lorry') clear = Math.min(clear, gap + 2500);
        else clear = Math.min(clear, gap);
      }
      const score = clear - idiv(Math.abs(k), DEG) * 70 - (slow < 2500 ? 1500 : 0);
      if (score > bs) {
        bs = score;
        best = k + right;
        follow = Math.min(slow, clear >= 12000 ? 1 << 20 : clear < 700 ? 0 : 900 + idiv(clear, 2));
      }
    }
    steered[0] = best;
    steered[1] = Math.max(0, follow);
    return steered;
  };
  /** A burnt-out vehicle in the way is shoved aside, or it would close a bridge for good. */
  const shove = (c: Car) => {
    const [sn, cs] = [isin(c.yaw), icos(c.yaw)];
    for (const e of cars) {
      if (!e.dead || e.gone || e === c) continue;
      const ex = e.x - c.x;
      const ez = e.z - c.z;
      if (ex > 8000 || ex < -8000 || ez > 8000 || ez < -8000) continue;
      const ahead = idiv(ex * sn + ez * cs, TRIG_ONE);
      const side = idiv(ex * cs - ez * sn, TRIG_ONE);
      if (ahead < -1000 || ahead > 6800 || Math.abs(side) > 3300) continue;
      // Off to the side it already leans to; if a rail or a wall is there, to the other.
      const k = side < 0 ? -1 : 1;
      for (const w of [k * 70, k * -70]) {
        const nx = e.x + idiv(cs * w + sn * 20, TRIG_ONE);
        const nz = e.z + idiv(-sn * w + cs * 20, TRIG_ONE);
        if (!free(nx, nz, tracks)) continue;
        e.x = nx;
        e.z = nz;
        break;
      }
      c.speed = Math.min(c.speed, 1500);
    }
  };
  const carStep = (c: Car) => {
    if (!alive(c)) return;
    const co = companies[c.co];
    const lorry = c.kind === 'lorry';
    const fighting = alive(c.target) && tick - c.aimed < s(5);
    let want = 0;
    if (c.back > tick) {
      const way = rear[c.side].tracks;
      if (way.done && downhill(way, c.x, c.z)) {
        c.yaw = turnTo(c.yaw, angle(-dir.x, -dir.z), 420);
        want = -3600;
        const [sn, cs] = [isin(c.yaw), icos(c.yaw)];
        for (const e of cars) {
          if (e === c || e.gone) continue;
          const ex = e.x - c.x;
          const ez = e.z - c.z;
          const behind = -idiv(ex * sn + ez * cs, TRIG_ONE);
          if (behind <= 0 || behind > 9000) continue;
          const side = idiv(ex * cs - ez * sn, TRIG_ONE);
          if (Math.abs(side) > 3400) continue;
          c.yaw = (c.yaw + (side >= 0 ? 1 : -1) * 420) & 65535;
          want = -1500;
        }
      } else needWay(way, c.x, c.z);
      c.slotX = c.x;
      c.slotZ = c.z;
    } else if (c.hurt) {
      // The crew sees to it where nobody shoots at them, then it goes back to its company.
      if (tick % 20 === c.id % 20 && tick - c.seen > s(8)) c.hp += 3;
      if (c.hp * 100 > HP[c.kind] * 62) {
        c.hurt = false;
        c.there = false;
        c.slotX = co.order.x;
        c.slotZ = co.order.z;
        c.delay = tick;
        place(c.slotX, c.slotZ, tracks);
        c.slotX = at.x;
        c.slotZ = at.z;
      }
    }
    if (!c.there && tick > c.delay) {
      const dx = c.slotX - c.x;
      const dz = c.slotZ - c.z;
      const d = dist(dx, dz);
      const way = co.spent ? rear[c.side].tracks : co.tracks;
      // Along the way until the place is nearer than the point the way leads to.
      const o = co.order;
      const far = d > 26000 + (co.spent ? 0 : dist(c.slotX - o.x, c.slotZ - o.z));
      let ok = far && !!way?.done && downhill(way, c.x, c.z);
      if (!ok && !(far && way && !way.done)) {
        if (far && way) needWay(way, c.x, c.z);
        ok = d > 3000;
        dir.x = idiv(dx * 1024, d || 1);
        dir.z = idiv(dz * 1024, d || 1);
      }
      if (d < 4500) {
        c.there = true;
        if (co.spent) c.gone = true;
      }
      if (ok) {
        const attack = co.order.task === 'attack' && !co.spent;
        const a = angle(dir.x, dir.z);
        const was = c.yaw;
        const rate = c.kind === 'tank' ? 390 : 500;
        want = attack ? 4600 : 6200;
        if (lorry) want = 8000;
        if (attack && c.kind === 'ifv') {
          // Carriers keep to the pace of their own infantry.
          const m = middleOf[c.co];
          const { x, z } = co.order;
          if (m && m.n > 6 && dist(c.x - x, c.z - z) < dist(m.x - x, m.z - z) - 14000) want = 0;
        }
        // Stop to shoot, then on again.
        if (fighting && !co.spent && idiv(tick + c.id * 34, 100) % 3 === 0) want = 0;
        if (want > 0) {
          const [turn, most] = steer(c, a);
          const to = (a + turn) & 65535;
          c.yaw = turnTo(was, to, rate);
          const off = Math.abs(swing(c.yaw, to));
          if (off > 63 * DEG) want = idiv(want * 12, 100);
          else if (off > 28 * DEG) want = idiv(want, 2);
          want = Math.min(want, most);
          // Counts up while it is held, and down again slowly, so that it gets clear of the place.
          if (c.held > s(9)) c.held = c.held > s(10) ? c.held - 1 : 0;
          else if (c.speed >= 700) c.held = Math.max(0, c.held - 2);
          else if (++c.held > s(9)) c.held = s(15);
          // Near enough, when others have the place itself.
          if (c.held > s(3) && d < (c.held > s(6) ? 40000 : 16000)) c.there = true;
        }
        const [sn, cs] = [isin(c.yaw), icos(c.yaw)];
        around(c.x + idiv(sn * 4500, TRIG_ONE), c.z + idiv(cs * 4500, TRIG_ONE), 3000, (m) => {
          if (m.house >= 0 || m.side !== c.side) return;
          const ex = m.x - c.x;
          const ez = m.z - c.z;
          const ahead = idiv(ex * sn + ez * cs, TRIG_ONE);
          const side = idiv(ex * cs - ez * sn, TRIG_ONE);
          if (ahead > 3000 && ahead < 6500 && Math.abs(side) < 1500) want = Math.min(want, 1300);
        });
      }
    }
    const up = want - c.speed;
    c.speed += up > 75 ? 75 : up < -200 ? -200 : up;
    if (!lorry && c.speed > 200) shove(c);
    if (Math.abs(c.speed) > 20) {
      const step = idiv(c.speed, TPS);
      // Wedged for long: along the way itself, whichever way the hull points.
      const wedged = c.held > s(9) && step > 0 && !c.there;
      const nx = c.x + (wedged ? idiv(dir.x * step, 1024) : idiv(isin(c.yaw) * step, TRIG_ONE));
      const nz = c.z + (wedged ? idiv(dir.z * step, 1024) : idiv(icos(c.yaw) * step, TRIG_ONE));
      if (free(nx, nz, tracks)) {
        c.x = nx;
        c.z = nz;
      } else {
        place(nx, nz, tracks);
        const k = wedged ? 30 : 6;
        c.x += idiv((at.x - c.x) * k, 100);
        c.z += idiv((at.z - c.z) * k, 100);
        // Up against something: that is not getting on.
        if (!wedged) c.speed = Math.min(c.speed, 500);
      }
    }
    if (lorry || tick < s(3)) return;
    if (tick >= c.scan) {
      c.scan = tick + span(24, 52);
      if (!alive(c.target) || !known(c.side, c.target) || chance(4000))
        c.target = pick(c.side, [c.x, height(c.x, c.z) + 2200, c.z], -1, 420000, true, true);
    }
    const t = c.target;
    if (!alive(t)) {
      c.turret = turnTo(c.turret, 0, 180);
      return;
    }
    const a = (angle(t.x - c.x, t.z - c.z) - c.yaw) & 65535;
    c.turret = turnTo(c.turret, a, c.kind === 'tank' ? 323 : 443);
    const off = Math.abs(swing(c.turret, a));
    if (off < 600) c.aimed = tick;
    if (c.shots > 0) {
      if (--c.gap <= 0) {
        c.shots--;
        c.gap = 5;
        gun(c, t);
      }
    } else if (off < 320 && tick > c.wait && (c.kind !== 'tank' || Math.abs(c.speed) < 2600)) {
      c.shots = c.kind === 'tank' ? 1 : 3 + roll(3);
      c.gap = 0;
      const w = c.kind === 'tank' ? span(140, 200) : span(68, 120);
      c.wait = tick + idiv(w * thrift(c.co), 10);
    }
  };

  // ---------------------------------------------------------------- mortars, off the map
  const rounds = [
    { he: 4, smoke: 4 },
    { he: 4, smoke: 4 },
  ];
  const mortar = (side: Side, kind: 'he' | 'smoke', x: number, z: number): boolean => {
    if (rounds[side][kind] <= 0) return false;
    rounds[side][kind]--;
    say(side, -1, kind === 'he' ? 'shot' : 'smokeshot', 0);
    const n = kind === 'he' ? 9 : 6;
    for (let i = 0; i < n; i++) {
      const a = roll(65536);
      const r = isqrt(roll(1000001)) * (kind === 'he' ? 17 : 6);
      const px = x + (kind === 'smoke' ? (i * 2 - 5) * 4000 : idiv(isin(a) * r, TRIG_ONE));
      const pz = z + idiv(icos(a) * r, TRIG_ONE);
      const when = tick + s(5.5) + (kind === 'he' ? i * span(14, 26) : i * 9);
      later.push({ at: when - 30, k: 'shell', x: px, z: pz, ticks: 30 });
      later.push({ at: when, k: 'fall', x: px, z: pz, smoke: kind === 'smoke', side });
    }
    return true;
  };

  // ---------------------------------------------------------------- the start and the clock
  /** Where each side comes from, and the ways back there. */
  const rear: { x: number; z: number; foot: Way; tracks: Way }[] = [];
  const base = (x: number, z: number) => {
    const w = { x, z, foot: startWay(foot, x, z, []), tracks: startWay(tracks, x, z, []) };
    workOn(w.foot, N * N);
    workOn(w.tracks, N * N);
    rear.push(w);
  };
  /** the middle of each company, worked out once a second */
  const middleOf: { x: number; z: number; n: number }[] = [];
  /** how far the tanks a company goes with still have to go, or 0 */
  const pace: number[] = [];
  const pacing = (co: Company): number => {
    if (co.order.task !== 'attack' || (co.kind !== 'mech' && co.kind !== 'foot')) return 0;
    const me = middleOf[co.id];
    let best = 0;
    for (const o of companies) {
      if (o.side !== co.side || o.kind !== 'tank' || o.spent || o.gone) continue;
      if (o.order.task !== 'attack' || !me?.n) continue;
      if (dist(o.order.x - co.order.x, o.order.z - co.order.z) > 80000) continue;
      let sum = 0;
      let n = 0;
      for (const c of cars) {
        if (c.co !== o.id || !alive(c) || c.hurt || c.there) continue;
        if (dist(c.x - me.x, c.z - me.z) > 260000) continue;
        sum += dist(c.x - co.order.x, c.z - co.order.z);
        n++;
      }
      if (n > 1) best = Math.max(best, idiv(sum, n));
    }
    return best;
  };
  for (const o of starts) raise(o);

  const strength = (co: Company): number => {
    let n = 0;
    for (const m of men) if (m.co === co.id && alive(m)) n++;
    for (const c of cars) if (c.co === co.id && alive(c)) n += 6;
    return idiv(n * 1000, co.men + co.cars * 6 || 1);
  };
  const review = () => {
    for (const co of companies) {
      if (co.gone) continue;
      middleOf[co.id] = middle(co.id);
      const left = strength(co);
      if (left === 0) {
        co.gone = true;
        dropWay(co.foot);
        dropWay(co.tracks);
        co.foot = co.tracks = null;
        continue;
      }
      if (!co.spent && left < 220) {
        // Not enough left to do anything with: what there is goes back.
        co.spent = true;
        say(co.side, co.id, 'spent');
        const r = rear[co.side];
        for (const q of squads) if (q.co === co.id && q.men.some(alive)) rally(q);
        for (const c of carsOf(co.id)) {
          c.there = false;
          c.slotX = r.x;
          c.slotZ = r.z;
          needWay(r.tracks, c.x, c.z);
        }
      }
      pace[co.id] = co.spent ? 0 : pacing(co);
      if (co.kind !== 'supply' && tick - co.contact < s(2)) say(co.side, co.id, 'contact', s(240));
    }
  };

  const self = {
    field: f,
    companies,
    men,
    cars,
    squads,
    screens,
    rounds,
    events,
    rear,
    order,
    mortar,
    raise,
    fill,
    mend,
    base,
    middle,
    strength,
    say,
    alive,
    known,
    threat,
    sight,
    aim,
    height,
    startWay: newWay,
    dropWay,
    roll,
    get tick() {
      return tick;
    },
    get live() {
      return live;
    },
    /** Works out every way at once: for the plan, while nothing moves. */
    ready() {
      for (const w of jobs) while (!w.done) workOn(w, N * N);
      jobs.length = 0;
      review();
    },
    start() {
      live = true;
    },
    step() {
      if (!live) return;
      tick++;
      let work = 30000;
      while (work > 0 && jobs.length) {
        work -= workOn(jobs[0], work) || 1;
        if (jobs[0].done) jobs.shift();
      }
      sortMen();
      for (let i = 0; i < later.length;) {
        if (later[i].at <= tick) land(later.splice(i, 1)[0]);
        else i++;
      }
      for (let i = screens.length - 1; i >= 0; i--)
        if (screens[i].until < tick) screens.splice(i, 1);
      if (tick % 20 === 0) review();
      for (const q of squads) if ((q.id + tick) % 5 === 0) squadStep(q);
      for (const m of men) manStep(m);
      for (const c of cars) carStep(c);
      lookOut();
    },
    hash(): number {
      let h = hashNum(FNV_OFFSET, tick);
      h = hashNum(h, rng[0]);
      for (const m of men) {
        h = hashNum(h, m.x);
        h = hashNum(h, m.z);
        h = hashNum(h, m.yaw * 4 + (m.down ? 2 : 0) + (m.gone ? 1 : 0));
        h = hashNum(h, m.fear * 8192 + m.house + 1);
      }
      for (const c of cars) {
        h = hashNum(h, c.x);
        h = hashNum(h, c.z);
        h = hashNum(h, c.hp * 65536 + c.yaw);
        h = hashNum(h, c.back * 2 + (c.hurt ? 1 : 0));
        h = hashNum(h, c.held);
      }
      for (const q of squads) h = hashNum(h, q.will);
      for (const c of companies) h = hashNum(h, c.ammo);
      return h;
    },
  };
  return self;
}
