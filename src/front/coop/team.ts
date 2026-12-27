// Friends on one side. Nothing of the battle is sent, only the orders: every browser works out the
// same war from them. The host's war is the clock. He says which orders went in on which tick; a
// guest plays exactly those ticks with exactly those orders. A guest's own orders go to the host
// first and come back like everybody else's. The host keeps every order of the battle, so somebody
// who comes late, or lost the line, is sent what they miss and plays it through. A battle that is
// gone on with has no orders from before: its saved text goes to everybody first.
import type { Level } from '../../sim/front/commander';
import type { Armies } from '../../sim/front/armies';
import type { Mission } from '../../sim/front/missions';
import type { MapKey } from '../../sim/front/places';
import type { Seat as Half } from '../../sim/front/war';
import type { Order } from '../play';
import type { Link } from './link';
import { type Entry, type Look, type Msg, pack, pieces, PLAYERS, type Seat } from './wire';

/** ticks between two comparisons of the war */
const CHECK = 100;
/** orders a guest may give in a second */
const MOST = 40;
/** ms without a word after which a line is taken for dead */
const HOST_SILENT = 10000;
/** A guest's page can stand still for long while it loads. */
const GUEST_SILENT = 90000;
/** ticks a guest keeps in hand, so that a late message does not stop the picture */
const HAND = 2;
/** From here on a guest does not watch what it missed, only works it out. */
const FAR = 100;

export interface World {
  readonly tick: number;
  hash(): number;
}
export type Line = 'open' | 'lost' | 'alone';

/** What the page sees of it, the same for host and guest. */
export interface Team {
  readonly host: boolean;
  readonly you: number;
  readonly seats: readonly Seat[];
  readonly line: Line;
  /** the tick at which this war was found to differ from the host's, or -1 */
  readonly odd: number;
  /** how often it was compared and found the same */
  readonly same: number;
  /** by seat */
  readonly looks: readonly (Look | null)[];
  /** An order of the player at this screen. */
  give(o: Order): void;
  /** The orders of the tick about to be played. */
  take(tick: number): Order[];
  /** That tick has been played. */
  ran(w: World): void;
  /** Ticks that may be played now, and how fast, 1 being the pace of the clock. */
  pace(tick: number): { most: number; rate: number; far: boolean };
  look(l: Look): void;
  mark(x: number, z: number): void;
  /** To be called a few times a second. */
  tend(now: number): void;
  /** Something of the above has changed. */
  onChange: () => void;
  onMark: (x: number, z: number, seat: number) => void;
}
/** Which of the two armies somebody leads, in a battle for two: from the third on they share. */
export const half = (seat: number) => (seat % 2) as Half;
export const called = (seats: readonly Seat[], i: number) => seats[i]?.name || `Player ${i + 1}`;

interface Guest {
  link: Link | null;
  id: string;
  name: string;
  heard: number;
  second: number;
  orders: number;
}

export type Host = ReturnType<typeof hosting>;
export function hosting(o: {
  build: string;
  match: string;
  seed: number;
  map: MapKey;
  armies?: Armies;
  mission?: Mission | null;
  duo?: boolean;
  name: string;
}) {
  const guests: Guest[] = [];
  const log: Entry[] = [];
  const looks: (Look | null)[] = [];
  let waiting: Order[] = [];
  /** the battle that is gone on with, in pieces */
  let saved: string[] = [];
  /** entries of the log everybody has been sent */
  let sent = 0;
  let live = false;
  let level: Level = 'easy';
  let name = o.name;
  let mission = o.mission ?? null;
  let duo = !!o.duo;
  /** whether anybody leads the second army, as the war was told last */
  let led: boolean | null = null;
  let tick = 0;
  let now = 0;
  const seats = (): Seat[] => [
    { name, here: true },
    ...guests.map((g) => ({ name: g.name, here: !!g.link })),
  ];
  const all = (m: Msg, but: Guest | null = null) => {
    for (const g of guests) if (g !== but) g.link?.send(m);
  };
  const tell = () => {
    guests.forEach((g, i) =>
      g.link?.send({
        t: 'room',
        match: o.match,
        seed: o.seed,
        map: o.map,
        level,
        live,
        ...(o.armies && { armies: o.armies }),
        ...(mission && { mission }),
        ...(duo && { duo }),
        you: i + 1,
        seats: seats(),
        saved: saved.length,
      }),
    );
    self.onChange();
  };
  /** Where nobody leads the second army, the computer does. */
  const lead = () => {
    const on = guests.some((g, i) => !!g.link && half(i + 1) === 1);
    if (!live || !duo || on === led) return;
    led = on;
    waiting.push({ k: 'man', by: 1, on });
  };
  const hand = (link: Link) => saved.forEach((s, i) => link.send({ t: 'saved', i, s }));
  const lose = (g: Guest) => {
    g.link = null;
    const i = guests.indexOf(g);
    if (i < 0) return;
    looks[i + 1] = null;
    // Before the start nobody's place is kept.
    if (!live) guests.splice(i, 1);
    lead();
    tell();
  };
  const heard = (g: Guest, m: Msg) => {
    g.heard = now;
    const seat = guests.indexOf(g) + 1;
    if (m.t === 'give') {
      if (now - g.second > 1000) [g.second, g.orders] = [now, 0];
      // Whose army it is goes by where he sits, whatever he says.
      const q = { ...m.o, by: half(seat) } as Order;
      if (!duo) delete q.by;
      if (live && ++g.orders <= MOST) waiting.push(q);
    } else if (m.t === 'look') {
      looks[seat] = { x: m.x, z: m.z, units: m.units };
      all({ ...m, seat }, g);
    } else if (m.t === 'mark') {
      all({ ...m, seat }, g);
      self.onMark(m.x, m.z, seat);
    }
  };
  const self = {
    host: true,
    you: 0,
    line: 'open' as Line,
    odd: -1,
    same: 0,
    looks,
    get seats() {
      return seats();
    },
    get live() {
      return live;
    },
    get name() {
      return name;
    },
    set name(v: string) {
      name = v;
      tell();
    },
    set level(l: Level) {
      if (live || l === level) return;
      level = l;
      tell();
    },
    set duo(on: boolean) {
      if (live || on === duo) return;
      duo = on;
      tell();
    },
    /** The battle of the campaign, with whoever the host has picked to come along. */
    set mission(m: Mission | null) {
      if (live) return;
      mission = m;
      tell();
    },
    /** The battle begins, or goes on from `text`, as it was at tick `at`. */
    start(text = '', at = 0) {
      saved = pieces(text);
      live = true;
      tick = told = at;
      led = null;
      lead();
      tell();
      for (const g of guests) if (g.link) hand(g.link);
    },
    /** Somebody has opened the invitation. */
    admit(link: Link) {
      link.onMessage = (m) => {
        if (m.t !== 'hello') return;
        const no = (why: 'build' | 'full') => link.send({ t: 'no', why });
        if (m.build !== o.build) return no('build');
        // Whoever comes back gets the old place, else any place somebody has left.
        let g = guests.find((q) => q.id === m.id) ?? guests.find((q) => !q.link);
        if (!g) {
          if (guests.length >= PLAYERS - 1) return no('full');
          guests.push((g = { link, id: m.id, name: '', heard: now, second: 0, orders: 0 }));
        }
        const old = g.link;
        const me = g;
        Object.assign(g, { link, id: m.id, name: m.name, heard: now });
        if (old && old !== link) {
          old.onMessage = old.onClose = () => {};
          old.close();
        }
        link.onMessage = (n) => heard(me, n);
        link.onClose = () => {
          if (me.link === link) lose(me);
        };
        lead();
        tell();
        if (!live) return;
        const from = m.match === o.match ? m.from : 0;
        if (!from) hand(link);
        // The rest of the log goes to everybody with the next message.
        const missed = log.slice(0, sent).filter((e) => e[0] >= from);
        for (const p of pack(missed, told)) link.send(p);
      };
    },
    give(q: Order) {
      waiting.push(q);
    },
    take(at: number): Order[] {
      const l = waiting;
      waiting = [];
      for (const q of l) log.push([at, q]);
      return l;
    },
    ran(w: World) {
      tick = w.tick;
      if (tick % CHECK === 0) self.flush(w.hash());
    },
    /** Sends what has been played since the last time. */
    flush(hash?: number) {
      if (tick === told && hash === undefined) return;
      for (const m of pack(log.slice(sent), tick, hash)) all(m);
      sent = log.length;
      told = tick;
    },
    pace: () => ({ most: Infinity, rate: 1, far: false }),
    look(l: Look) {
      all({ t: 'look', seat: 0, ...l });
    },
    mark(x: number, z: number) {
      all({ t: 'mark', seat: 0, x, z });
    },
    tend(t: number) {
      // If this page stood still itself, what the others sent has not been read yet.
      const stalled = t - now > 5000;
      now = t;
      for (const g of guests.slice()) {
        if (stalled) g.heard = t;
        else if (g.link && t - g.heard > GUEST_SILENT) {
          const { link } = g;
          lose(g);
          link.close();
        }
      }
      all({ t: 'alive' });
    },
    onChange: () => {},
    onMark: (() => {}) as (x: number, z: number, seat: number) => void,
  };
  /** the tick everybody has been told of */
  let told = 0;
  return self satisfies Team;
}

export interface Joined {
  match: string;
  seed: number;
  map: MapKey;
  level: Level;
  live: boolean;
  armies?: Armies;
  mission?: Mission;
  duo?: boolean;
  /** the battle that is gone on with, or '' for a new one */
  saved: string;
}

export type Guesting = ReturnType<typeof guesting>;
export function guesting(o: {
  build: string;
  id: string;
  name: string;
  dial: () => Promise<Link>;
  /** ms between two attempts */
  again?: number;
}) {
  let link: Link | null = null;
  let dialling = false;
  let next = 0;
  let heard = 0;
  let now = 0;
  let room: Joined | null = null;
  let parts: string[] = [];
  let seats: Seat[] = [];
  let you = 0;
  /** every order of the ticks before this one is here */
  let known = 0;
  /** pieces of the saved battle there are */
  let wanted = 0;
  let orders: Entry[] = [];
  let read = 0;
  let mine: Order[] = [];
  const hashes = new Map<number, number>();
  const looks: (Look | null)[] = [];
  let line: Line = 'lost';
  let odd = -1;
  let same = 0;
  let refused: 'build' | 'full' | '' = '';
  let begun = false;

  const lost = () => {
    const l = link;
    link = null;
    if (l) {
      l.onClose = l.onMessage = () => {};
      l.close();
    }
    if (line === 'alone') return;
    line = 'lost';
    looks.length = 0;
    next = now + (o.again ?? 2500);
    self.onChange();
  };
  const take = (m: Msg) => {
    heard = now;
    if (m.t === 'no') {
      refused = m.why;
      lost();
    } else if (m.t === 'room') {
      refused = '';
      line = 'open';
      // The host has begun another battle.
      if (begun && room && m.match !== room.match) return self.onOther();
      const { match, seed, map, level, live, armies, mission, duo, saved } = m;
      if (match !== room?.match) {
        // What there is of another battle must not get into this one.
        [parts, orders, read, known] = [[], [], 0, 0];
        hashes.clear();
      }
      wanted = saved;
      room = { match, seed, map, level, live, armies, mission, duo, saved: parts.join('') };
      ({ seats, you } = m);
      self.onChange();
    } else if (m.t === 'saved') {
      parts[m.i] = m.s;
      if (room && self.ready) room.saved = parts.join('');
      self.onChange();
    } else if (m.t === 'f') {
      // After a line was lost, what comes twice is left out.
      for (const e of m.l) if (e[0] >= known) orders.push(e);
      known = Math.max(known, m.to);
      if (m.hash !== undefined) hashes.set(m.to, m.hash);
    } else if (m.t === 'look') looks[m.seat] = { x: m.x, z: m.z, units: m.units };
    else if (m.t === 'mark') self.onMark(m.x, m.z, m.seat);
  };
  const dial = async () => {
    dialling = true;
    try {
      const l = await o.dial();
      if (line === 'alone') return l.close();
      link = l;
      heard = now;
      l.onMessage = take;
      l.onClose = lost;
      l.send({
        t: 'hello',
        build: o.build,
        id: o.id,
        name: o.name,
        match: room?.match ?? '',
        from: self.ready ? known : 0,
      });
    } catch {
      next = now + (o.again ?? 2500);
    } finally {
      dialling = false;
    }
  };
  const self = {
    host: false,
    looks,
    get you() {
      return you;
    },
    get seats() {
      return line === 'alone' ? seats.map((s, i) => ({ ...s, here: i === you })) : seats;
    },
    get line() {
      return line;
    },
    get odd() {
      return odd;
    },
    get same() {
      return same;
    },
    get room() {
      return room;
    },
    /** The battle is under way, and all that is needed to begin it is here. */
    get ready() {
      if (!room?.live) return false;
      for (let i = 0; i < wanted; i++) if (parts[i] === undefined) return false;
      return true;
    },
    /** why the host would not have us */
    get refused() {
      return refused;
    },
    /** The war has been set up from `room`. */
    begin() {
      begun = true;
    },
    /** Leaves the others and plays on. */
    alone() {
      line = 'alone';
      // The computer takes over from those he leaves.
      if (room?.duo)
        for (const by of [0, 1] as Half[]) mine.push({ k: 'man', by, on: by === half(you) });
      lost();
      self.onChange();
    },
    give(q: Order) {
      if (line === 'alone') mine.push(q);
      else link?.send({ t: 'give', o: q });
    },
    take(tick: number): Order[] {
      const l: Order[] = [];
      while (read < orders.length && orders[read][0] <= tick) l.push(orders[read++][1]);
      if (read > 500) {
        orders = orders.slice(read);
        read = 0;
      }
      if (line === 'alone' && mine.length) {
        l.push(...mine);
        mine = [];
      }
      return l;
    },
    ran(w: World) {
      const h = hashes.get(w.tick);
      if (h === undefined) return;
      hashes.delete(w.tick);
      if (h === w.hash()) same++;
      if (h === w.hash() || odd >= 0) return;
      odd = w.tick;
      self.onChange();
    },
    pace(tick: number) {
      const n = known - tick;
      if (n > FAR) return { most: n, rate: 1, far: true };
      if (line === 'alone' && n <= 0) return { most: Infinity, rate: 1, far: false };
      const over = n - HAND;
      return { most: n, rate: over > 12 ? 3 : over > 1 ? 1 + over * 0.06 : 1, far: false };
    },
    look(l: Look) {
      link?.send({ t: 'look', seat: 0, ...l });
    },
    mark(x: number, z: number) {
      link?.send({ t: 'mark', seat: 0, x, z });
    },
    tend(t: number) {
      const stalled = t - now > 5000;
      now = t;
      if (stalled) heard = t;
      if (line === 'alone') return;
      if (link) {
        if (t - heard > HOST_SILENT) return lost();
        link.send({ t: 'alive' });
      } else if (!dialling && t >= next) void dial();
    },
    onChange: () => {},
    onMark: (() => {}) as (x: number, z: number, seat: number) => void,
    /** The host has begun another battle than the one played here. */
    onOther: () => {},
  };
  return self satisfies Team;
}
