// How the computer attacks: it picks what to go for, looks at the ground round it, brings one or
// two columns up to it out of sight, softens it up, and goes in from both sides at once. While the
// player looks one way, a few may make a noise somewhere else. Whoever is beaten walks home to
// fight again. The rest of what the computer does is in commander.ts.
import { iatan2, icos, idiv, isin, TRIG_ONE } from '../fixed';
import type { Road } from './ground';
import { refill } from './keep';
import { type Building, type Command, type Side, TPS, type Unit, type War } from './war';

const DEG = 182;

/** What commander.ts lets this know and do. */
export interface Mind {
  w: War;
  side: Side;
  home: { x: number; z: number };
  /** 0: everyone straight at it; 1: now and then from two sides; 2: whenever it can */
  tricks: 0 | 1 | 2;
  roll(n: number): number;
  go(l: Unit[], x: number, z: number, rush?: boolean): void;
  order(c: Command): void;
  sum(l: Unit[]): number;
  living(ids: number[]): Unit[];
  middle(l: Unit[]): { x: number; z: number };
  threat(x: number, z: number, r: number): number;
  /** where the army waits */
  post(): { x: number; z: number };
}

export interface Aim {
  x: number;
  z: number;
  b: Building | null;
  /** the place it is, or -1 */
  place: number;
}
interface Column {
  ids: number[];
  /** where it gets ready */
  x: number;
  z: number;
  /** when it goes in */
  at: number;
  gone: boolean;
}
export interface Attack {
  aim: Aim;
  /** what it was worth when it set out */
  sent: number;
  stage: 'survey' | 'muster' | 'strike';
  since: number;
  /** the way to the aim, to measure others by */
  road: Road | null;
  spots: { x: number; z: number; to: number }[];
  cols: Column[];
  /** a few who make a noise somewhere else */
  noise: { ids: number[]; x: number; z: number; done: boolean } | null;
}
export type Result = 'won' | 'beaten' | 'tired' | 'gone';

/** how far from the aim a column gets ready */
const RINGS = [125000, 170000];

export function attacks(m: Mind) {
  const { w, side } = m;
  const { ground: g, dist } = w;
  const list: Attack[] = [];
  /** from its own base to everywhere, to tell how long a way round is */
  let base: Road | null = null;
  const away = (x: number, z: number) => {
    if (!base) {
      g.place(m.home.x, m.home.z, g.tracks);
      base = g.road(true, g.at.x, g.at.z);
    }
    return g.along(base, x, z);
  };
  const all = (a: Attack) => a.cols.flatMap((c) => c.ids);
  const armed = (u: Unit) => u.hp > 0;

  const begin = (aim: Aim, l: Unit[]) => {
    const a: Attack = {
      aim,
      sent: m.sum(l),
      stage: 'survey',
      since: w.tick,
      road: null,
      spots: [],
      cols: [{ ids: l.map((u) => u.id), x: aim.x, z: aim.z, at: 0, gone: false }],
      noise: null,
    };
    list.push(a);
    away(aim.x, aim.z);
    if (!m.tricks || l.length < 8) return strike(a, true);
    // The ground all round it, to find from where to come.
    g.place(aim.x, aim.z, g.tracks);
    const [ax, az] = [g.at.x, g.at.z];
    for (const r of RINGS)
      for (let i = 0; i < 16; i++) {
        const to = i * 4096;
        const x = aim.x + idiv(isin(to) * r, TRIG_ONE);
        const z = aim.z + idiv(icos(to) * r, TRIG_ONE);
        g.place(x, z, g.tracks);
        if (dist(g.at.x - x, g.at.z - z) < 30000) a.spots.push({ x: g.at.x, z: g.at.z, to });
      }
    a.road = g.road(
      true,
      ax,
      az,
      a.spots.map((s) => g.cellOf(s.x, s.z)),
    );
  };

  /** Chooses from where to come, once the ways are known. */
  const survey = (a: Attack) => {
    const l = m.living(all(a));
    const from = m.middle(l);
    const straight = away(a.aim.x, a.aim.z);
    const ways = a.spots.flatMap((s) => {
      const on = g.along(a.road!, s.x, s.z);
      const way = away(s.x, s.z);
      // Not one that leads through the aim itself, or from which it is a long way in.
      if (on < 0 || way < 0 || on > 420000 || way > straight + idiv(on, 3)) return [];
      return [{ ...s, on, v: way + m.threat(s.x, s.z, 70000) * 2500 + m.roll(40000) }];
    });
    ways.sort((p, q) => p.v - q.v || p.to - q.to);
    const first = ways[0];
    if (!first) return strike(a, true);
    const main = a.cols[0];
    [main.x, main.z] = [first.x, first.z];
    const apart = (p: number, q: number) => Math.abs(((q - p + 32768) & 65535) - 32768);
    const second = ways.find((s) => apart(s.to, first.to) > 50 * DEG && s.v < first.v + 260000);
    const foot = l.filter((u) => u.foot);
    if (second && foot.length >= 10 && (m.tricks > 1 || m.roll(3))) {
      // Light and quick ones go round: those who are nearest to that side already.
      const quick = l
        .filter((u) => u.foot || u.kind === 'ifv')
        .map((u) => ({ u, d: dist(u.x - second.x, u.z - second.z) }))
        .sort((p, q) => p.d - q.d || p.u.id - q.u.id)
        .map((o) => o.u);
      const part = quick.slice(0, idiv(quick.length * 2, 5));
      const round = new Set(part.map((u) => u.id));
      main.ids = l.filter((u) => !round.has(u.id)).map((u) => u.id);
      a.cols.push({ ids: [...round], x: second.x, z: second.z, at: 0, gone: false });
    } else main.ids = l.map((u) => u.id);
    for (const c of a.cols) m.go(m.living(c.ids), c.x, c.z);
    // Noise somewhere else: at another of the player's places, by a few riflemen.
    if (m.tricks && foot.length >= 18 && m.roll(2)) {
      const others = w.holds
        .map((h, i) => ({ h, i }))
        .filter(({ h, i }) => h.side >= 0 && h.side !== side && i !== a.aim.place);
      if (others.length) {
        const p = placeOf(others[m.roll(others.length)].i);
        const few = m
          .living(main.ids)
          .filter((u) => u.kind === 'rifle')
          .slice(0, 5);
        if (few.length === 5 && dist(p.x - a.aim.x, p.z - a.aim.z) > 200000) {
          a.noise = { ids: few.map((u) => u.id), x: p.x, z: p.z, done: false };
          const gone = new Set(a.noise.ids);
          main.ids = main.ids.filter((i) => !gone.has(i));
          const d = dist(p.x - from.x, p.z - from.z) || 1;
          const k = Math.max(0, d - 120000);
          m.go(few, from.x + idiv((p.x - from.x) * k, d), from.z + idiv((p.z - from.z) * k, d));
        }
      }
    }
    a.stage = 'muster';
    a.since = w.tick;
  };
  let placeOf: (i: number) => { x: number; z: number } = () => m.home;

  const muster = (a: Attack) => {
    let ready = 0;
    let early = false;
    for (const c of a.cols) {
      const l = m.living(c.ids);
      const there = l.filter((u) => dist(u.x - c.x, u.z - c.z) < 48000).length;
      if (there * 10 >= l.length * 7) ready++;
      // They have been met on the way: no use in waiting any longer.
      if (l.filter((u) => w.tick - u.contact < TPS * 4).length * 3 > l.length) early = true;
      for (const u of l)
        if (u.task === 'idle' && w.tick - u.told > TPS * 15 && w.tick - u.contact > TPS * 6)
          if (dist(u.x - c.x, u.z - c.z) > 48000) m.go([u], c.x, c.z);
    }
    const waited = w.tick - a.since;
    if (ready < a.cols.length && !(ready && early) && waited < TPS * 170) return;
    if (waited < TPS * 6) return;
    // Those with the longest way in go first, so that all arrive together.
    const far = a.cols.map((c) => Math.max(0, g.along(a.road!, c.x, c.z)));
    const most = Math.max(...far);
    a.cols.forEach((c, i) => {
      c.at = w.tick + TPS * 7 + idiv((most - far[i]) * TPS, 3400);
    });
    if (a.noise) {
      m.go(m.living(a.noise.ids), a.noise.x, a.noise.z);
      a.noise.done = true;
      for (const c of a.cols) c.at += TPS * 12;
    }
    soften(a);
    strike(a, false);
  };
  /** Shells on whoever is known to be there, and smoke before the guns that look down the way. */
  const soften = (a: Attack) => {
    const { x, z } = a.aim;
    if (!m.tricks) return;
    if (w.ready(side, 'eyes', x, z)) m.order({ k: 'fire', side, what: 'eyes', x, z });
    let best: { x: number; z: number } | null = null;
    let bv = 25;
    for (const e of w.inView[side]) {
      if (e.dead || dist(e.x - x, e.z - z) > 90000) continue;
      const v = m.threat(e.x, e.z, 18000);
      if (v > bv) [best, bv] = [e, v];
    }
    let gun: Building | null = null;
    for (const b of w.found[side])
      if ((b.kind === 'bunker' || b.kind === 'gunpit') && !b.dead && dist(b.x - x, b.z - z) < 80000)
        gun ??= b;
    const at = best ?? gun;
    if (at) m.order({ k: 'fire', side, what: 'he', x: at.x, z: at.z });
    if (gun) {
      const c = a.cols[0];
      const d = dist(c.x - gun.x, c.z - gun.z) || 1;
      const k = Math.min(30000, idiv(d, 2));
      m.order({
        k: 'fire',
        side,
        what: 'smoke',
        x: gun.x + idiv((c.x - gun.x) * k, d),
        z: gun.z + idiv((c.z - gun.z) * k, d),
      });
    }
  };
  const send = (a: Attack, l: Unit[]) => {
    const { b, x, z } = a.aim;
    if (b && !b.dead)
      m.order({ k: 'hit', side, units: l.map((u) => u.id), unit: -1, building: b.id });
    else m.go(l, x, z);
  };
  const strike = (a: Attack, now: boolean) => {
    g.drop(a.road);
    a.road = null;
    a.stage = 'strike';
    a.since = w.tick;
    if (now)
      for (const c of a.cols) {
        c.gone = true;
        send(a, m.living(c.ids));
      }
  };

  const end = (a: Attack) => {
    g.drop(a.road);
    a.road = null;
    const i = list.indexOf(a);
    if (i >= 0) list.splice(i, 1);
  };

  return {
    keep: () => ({ list, base }),
    put(o: { list: Attack[]; base: Road | null }) {
      refill(list, o.list);
      ({ base } = o);
    },
    list,
    begin,
    end,
    set places(f: (i: number) => { x: number; z: number }) {
      placeOf = f;
    },
    /** Everyone who is on an attack. */
    ids: () => list.flatMap((a) => [...all(a), ...(a.noise?.ids ?? [])]),
    /** More for one that has begun. */
    join(a: Attack, l: Unit[]) {
      a.cols[0].ids.push(...l.map((u) => u.id));
      a.sent += m.sum(l);
      if (a.stage === 'muster') m.go(l, a.cols[0].x, a.cols[0].z);
      else if (a.stage === 'strike') send(a, l);
    },
    /** Lets some go, because they are hurt or wanted elsewhere. */
    release(ids: ReadonlySet<number>) {
      for (const a of list) {
        for (const c of a.cols) c.ids = c.ids.filter((i) => !ids.has(i));
        if (a.noise) a.noise.ids = a.noise.ids.filter((i) => !ids.has(i));
      }
    },
    /** One look at one attack; says how it ended, or null while it goes on. */
    step(a: Attack): Result | null {
      for (const c of a.cols) c.ids = m.living(c.ids).map((u) => u.id);
      if (a.noise) a.noise.ids = m.living(a.noise.ids).map((u) => u.id);
      const l = m.living(all(a)).filter(armed);
      if (!l.length) return 'gone';
      if (a.stage === 'survey') {
        if (g.known(a.road) && away(a.aim.x, a.aim.z) >= 0) survey(a);
        else if (w.tick - a.since > TPS * 20) strike(a, true);
        return null;
      }
      if (a.aim.b?.dead) return 'won';
      if (a.aim.place >= 0 && w.holds[a.aim.place].side === side) return 'won';
      const have = m.sum(l);
      if (a.stage === 'muster') {
        muster(a);
        return null;
      }
      for (const c of a.cols)
        if (!c.gone && w.tick >= c.at) {
          c.gone = true;
          send(a, m.living(c.ids));
        }
      const p = m.middle(l);
      const against = m.threat(p.x, p.z, 110000);
      if (have * 100 < against * 55 || (have * 3 < a.sent && against > have)) return 'beaten';
      if (!a.aim.b && a.aim.place < 0 && dist(p.x - a.aim.x, p.z - a.aim.z) < 25000) return 'won';
      if (w.tick - a.since > TPS * 210) return 'tired';
      // Anyone who has stopped on the way is sent on.
      const lazy = a.cols
        .filter((c) => c.gone)
        .flatMap((c) => m.living(c.ids))
        .filter(
          (u) =>
            u.task === 'idle' &&
            w.tick - u.told > TPS * 12 &&
            dist(u.x - a.aim.x, u.z - a.aim.z) > (a.aim.place >= 0 ? 30000 : 45000) &&
            w.tick - u.contact > TPS * 4,
        );
      if (lazy.length) m.go(lazy, a.aim.x, a.aim.z);
      return null;
    },
    /** The angle from which the middle of an attack looks at its aim. */
    from: (a: Attack) => {
      const p = m.middle(m.living(all(a)));
      return iatan2(a.aim.x - p.x, a.aim.z - p.z);
    },
    all: (a: Attack) => m.living(all(a)),
  };
}
