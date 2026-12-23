// What a company battle is played for: the places, the supplies that come up the road to the
// companies, the reserve that comes when one is spent, and how it ends. Orders go in by tick, so
// that co-op players can exchange them; the same orders give the same battle.
import { idiv, isqrt } from '../fixed';
import { hashNum } from '../hash';
import { type Company, type Kind, MOST, type Side, type Task, TPS } from './battle';
import { brodna, PLACES } from './brodna';
import { commander, type Skill } from './commander';
import type { Field } from './field';
import { NORTH, SOUTH } from './plans';

const s = (seconds: number) => Math.round(seconds * TPS);
/** time between convoys, and how long a reserve company takes to set out */
const CONVOY = s(70);
const RESERVE = s(35);
/** men waiting to fill gaps */
const SPARE = 72;

/** What the player chooses before the battle. */
export interface Choice {
  /** does the player take the town, or hold it? */
  role: 'attack' | 'defend';
  level: 'easy' | 'normal' | 'hard';
  length: 'short' | 'long';
}
export const USUAL: Choice = { role: 'attack', level: 'normal', length: 'long' };
/** How many of the seven places win it, the square and the bridgehead always among them, how long
 * they have to be held, and when time runs out for the side that has to cross. Before `early` the
 * defenders holding all seven means only that nobody has got there yet. */
const LENGTH = {
  short: { need: 3, hold: s(90), last: s(20 * 60), early: s(7 * 60) },
  long: { need: 5, hold: s(180), last: s(45 * 60), early: s(12 * 60) },
};
/** The enemy is better led and has more behind him, but his men shoot no straighter. `shells` is
 * the time to one more mortar mission. When he attacks he has a company and a third of his spare men
 * less: computer against computer, whoever attacks wins more often than not. */
const LEVEL: Record<Choice['level'], Skill & { spare: number; reserve: number; shells: number }> = {
  easy: {
    think: s(9),
    guns: s(100),
    odds: 130,
    again: false,
    spare: 30,
    reserve: 1,
    shells: s(180),
  },
  normal: {
    think: s(4),
    guns: s(55),
    odds: 100,
    again: true,
    spare: 72,
    reserve: 2,
    shells: s(90),
  },
  hard: { think: s(3), guns: s(40), odds: 90, again: true, spare: 110, reserve: 3, shells: s(60) },
};

export type Command =
  | { k: 'order'; side: Side; co: number; task: Task; x: number; z: number }
  | { k: 'fire'; side: Side; kind: 'he' | 'smoke'; x: number; z: number };

interface Convoy {
  /** its own company number, and the one it is for */
  co: number;
  to: number;
  done: boolean;
  left: number;
  checked: number;
}
export interface Hold {
  /** -1 nobody's */
  side: -1 | Side;
  since: number;
}

const near = (m: { x: number; z: number }, p: { x: number; z: number; r: number }) =>
  Math.abs(m.x - p.x) < p.r && Math.abs(m.z - p.z) < p.r;

export type Game = ReturnType<typeof game>;

export function game(
  f: Field,
  seed: number,
  /** `plan` names the enemy's plan instead of drawing it */
  o: { ai?: Side[]; plan?: string } & Partial<Choice> = {},
) {
  const choice: Choice = {
    role: o.role ?? USUAL.role,
    level: o.level ?? USUAL.level,
    length: o.length ?? USUAL.length,
  };
  const rules = LENGTH[choice.length];
  const level = LEVEL[choice.level];
  const south: Side = choice.role === 'attack' ? 0 : 1;
  const plans = (side: Side) => (side === south ? SOUTH : NORTH);
  const drawn = ([0, 1] as Side[]).map((side) => {
    const all = plans(side);
    return (
      (side === 1 && all.find((p) => p.key === o.plan)) || all[hashNum(seed, side) % all.length]
    );
  });
  const b = brodna(f, seed, south, south ? null : drawn[1]);
  // Whoever stands in a place at the start has it; the rest of the town is the north's.
  const holds: Hold[] = PLACES.map((p) => ({
    side:
      p.key === 'west' && !b.men.some((m) => m.side !== south && near(m, p))
        ? south
        : ((1 - south) as Side),
    since: 0,
  }));
  const convoys: Convoy[] = [];
  const next = [s(45), s(45)];
  /** what the brigade still has to send */
  const reserve: Kind[][] = [
    ['mech', 'foot'],
    (['foot', 'mech', 'foot'] as Kind[]).slice(0, level.reserve - south),
  ];
  const coming: { side: Side; slot: number; kind: Kind; at: number }[] = [];
  const replaced = new Set<number>();
  const spare = [SPARE, south ? idiv(level.spare * 2, 3) : level.spare];
  /** what each side had to begin with and was sent, in men */
  const sent = [0, 0];
  for (const m of b.men) sent[m.side]++;
  let over: 'won' | 'lost' | null = null;
  const minds = (o.ai ?? [1]).map((side) =>
    commander(b, holds, side, plans(side), drawn[side], side ? level : LEVEL.normal, seed + side),
  );
  const wait: Command[] = [];

  const dist = (ax: number, az: number, bx: number, bz: number) =>
    isqrt((ax - bx) * (ax - bx) + (az - bz) * (az - bz));
  const count = (side: Side) => {
    let n = 0;
    for (const m of b.men) if (m.side === side && b.alive(m)) n++;
    return n;
  };

  const places = () => {
    PLACES.forEach((p, i) => {
      const n = [0, 0];
      for (const m of b.men) if (b.alive(m) && !m.squad.broken && near(m, p)) n[m.side]++;
      for (const c of b.cars)
        if (b.alive(c) && c.kind !== 'lorry' && dist(c.x, c.z, p.x, p.z) < p.r) n[c.side] += 3;
      const h = holds[i];
      for (const side of [0, 1] as Side[])
        if (h.side !== side && n[side] >= 5 && n[1 - side] < 3) {
          h.side = side;
          h.since = b.tick;
          b.say(side, -1, `took:${p.key}`, s(20));
          b.say((1 - side) as Side, -1, `gone:${p.key}`, s(20));
        }
    });
  };

  // ---------------------------------------------------------------- supplies
  /** How badly a company wants a convoy: ammunition first, then men. */
  const need = (c: Company): number => {
    if (c.kind === 'supply' || c.gone || c.spent) return 0;
    const men = c.men && spare[c.side] ? 1000 - idiv(b.middle(c.id).n * 1000, c.men) : 0;
    return idiv((MOST - c.ammo) * 1000, MOST) * 2 + (c.men ? men : 0);
  };
  const setOut = (side: Side) => {
    let to = -1;
    let most = 260;
    for (const c of b.companies) {
      if (c.side !== side || convoys.some((v) => !v.done && v.to === c.id)) continue;
      const n = need(c);
      if (n > most) [to, most] = [c.id, n];
    }
    if (to < 0) return false;
    const r = b.rear[side];
    const co = b.raise({ side, slot: 9, kind: 'supply', x: r.x, z: r.z, yaw: 0 });
    const m = b.middle(to);
    b.order(co.id, { task: 'support', x: m.x, z: m.z });
    convoys.push({ co: co.id, to, done: false, left: 3, checked: b.tick });
    b.say(side, to, 'convoy', s(60));
    return true;
  };
  const drive = (v: Convoy) => {
    const mine = b.cars.filter((c) => c.co === v.co);
    const left = mine.filter((c) => b.alive(c));
    const side = b.companies[v.co].side;
    if (left.length < v.left) {
      v.left = left.length;
      b.say(side, -1, 'convoyhit', s(30));
      next[side] = Math.max(next[side], b.tick + CONVOY);
    }
    if (!left.length) {
      v.done = true;
      return;
    }
    const to = b.companies[v.to];
    const home = b.rear[side];
    if (v.done) {
      for (const c of left) if (dist(c.x, c.z, home.x, home.z) < 22000) c.gone = true;
      return;
    }
    const lead = left[0];
    const m = b.middle(v.to);
    const back = () => {
      v.done = true;
      b.order(v.co, { task: 'back', x: home.x, z: home.z });
    };
    if (to.gone || to.spent || !m.n) return back();
    const d = dist(lead.x, lead.z, m.x, m.z);
    // Up to the company, or as near as it is fit for lorries to go.
    const hot = b.threat(side, lead.x, lead.z, 130000) < 120000;
    if (d < 45000 || (d < 130000 && hot) || left.every((c) => c.there)) {
      if (d > 170000) {
        // The company has moved on: follow it.
        b.order(v.co, { task: 'support', x: m.x, z: m.z });
        return;
      }
      for (const c of left) {
        to.ammo = Math.min(MOST, to.ammo + 34000);
        b.mend(v.to, 20);
        spare[side] -= b.fill(v.to, Math.min(6, spare[side]), c.x, c.z);
      }
      b.say(side, v.to, 'supplied', s(30));
      return back();
    }
    if (b.tick - v.checked > s(12)) {
      v.checked = b.tick;
      const q = b.companies[v.co].order;
      if (dist(q.x, q.z, m.x, m.z) > 70000) b.order(v.co, { task: 'support', x: m.x, z: m.z });
    }
  };

  // ---------------------------------------------------------------- the reserve
  const call = () => {
    for (const c of b.companies) {
      if (c.kind === 'supply' || !(c.gone || c.spent) || replaced.has(c.id)) continue;
      replaced.add(c.id);
      const kind = reserve[c.side].shift();
      if (!kind) continue;
      coming.push({ side: c.side, slot: c.slot, kind, at: b.tick + RESERVE });
    }
    for (let i = coming.length - 1; i >= 0; i--) {
      const r = coming[i];
      if (b.tick < r.at) continue;
      coming.splice(i, 1);
      const { x, z } = b.rear[r.side];
      const n = b.men.length;
      const co = b.raise({
        side: r.side,
        slot: r.slot,
        kind: r.kind,
        x,
        z,
        yaw: r.side === south ? 32768 : 0,
      });
      sent[r.side] += b.men.length - n;
      // Clear of the road it came by, and ready for orders.
      const [px, pz] = r.side === south ? [-120000, 470000] : [150000, -420000];
      b.order(co.id, { task: 'support', x: px, z: pz });
      b.say(r.side, co.id, 'fresh');
    }
  };

  const judge = () => {
    if (over) return;
    const weak = ([0, 1] as Side[]).map(
      (side) => !reserve[side].length && !coming.length && count(side) * 100 < sent[side] * 34,
    );
    // When time is up the town is still with those who had it.
    if (weak[1] || holding(0) >= rules.hold) over = 'won';
    else if (weak[0] || holding(1) >= rules.hold) over = 'lost';
    else if (b.tick >= rules.last) over = south ? 'won' : 'lost';
    if (over) b.say(0, -1, south ? (over === 'won' ? 'stood' : 'fell') : over);
  };
  /** How long a side has had what it needs, in ticks: for those who attack so many of the seven,
   * the square and the bridgehead among them; for those who defend, all of them. */
  const holding = (side: Side): number => {
    const mine = holds.filter((h) => h.side === side);
    // A player who defends has to last until the time is up.
    if (side !== south && !side) return 0;
    const need = side === south ? rules.need : PLACES.length;
    const must = holds.filter((_, i) => PLACES[i].key === 'square' || PLACES[i].key === 'cross');
    if (mine.length < need || must.some((h) => h.side !== side)) return 0;
    const since = mine.map((h) => h.since).sort((a, c) => a - c);
    // Since the last one that was needed was taken.
    const from = Math.max(since[need - 1], ...must.map((h) => h.since));
    return Math.max(0, b.tick - (side === south ? from : Math.max(from, rules.early)));
  };

  const run = (c: Command) => {
    if (c.k === 'order') {
      if (b.companies[c.co]?.side === c.side) b.order(c.co, { task: c.task, x: c.x, z: c.z });
    } else b.mortar(c.side, c.kind, c.x, c.z);
  };

  return {
    battle: b,
    holds,
    convoys,
    reserve,
    spare,
    coming,
    sent,
    count,
    holding,
    choice,
    rules,
    south,
    /** what the enemy set out to do */
    plan: drawn[1].key,
    get over() {
      return over;
    },
    /** An order, carried out at the start of the next tick; before the battle, at once. */
    give(c: Command) {
      if (b.live) wait.push(c);
      else run(c);
    },
    start() {
      b.ready();
      b.start();
    },
    step() {
      for (const c of wait.splice(0)) run(c);
      b.step();
      if (b.tick % 20 === 7) places();
      if (b.tick % 20 === 13) {
        for (const v of convoys) drive(v);
        call();
        judge();
      }
      for (const side of [0, 1] as Side[])
        if (b.tick >= next[side]) next[side] = b.tick + (setOut(side) ? CONVOY : s(10));
      // One more mission for the mortars every minute and a half, as long as the road is open.
      b.rounds.forEach((r, side) => {
        if (b.tick % (side ? level.shells : s(90))) return;
        r.he = Math.min(4, r.he + 1);
        r.smoke = Math.min(4, r.smoke + 1);
      });
      for (const m of minds) m.step();
    },
    hash() {
      let h = b.hash();
      for (const p of holds) h = hashNum(h, (p.side + 1) * 4194304 + p.since);
      h = hashNum(h, spare[0] * 256 + spare[1]);
      for (const m of minds) h = hashNum(h, m.hash());
      return hashNum(h, next[0] * 65536 + next[1]);
    },
  };
}
