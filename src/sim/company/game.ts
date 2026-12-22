// What a company battle is played for: the places, the supplies that come up the road to the
// companies, the reserve that comes when one is spent, and how it ends. Orders go in by tick, so
// that co-op players can exchange them; the same orders give the same battle.
import { idiv, isqrt } from '../fixed';
import { hashNum } from '../hash';
import { type Company, type Kind, MOST, type Side, type Task, TPS } from './battle';
import { brodna, PLACES } from './brodna';
import { commander } from './commander';
import type { Field } from './field';

const s = (seconds: number) => Math.round(seconds * TPS);
/** time between convoys, and how long a reserve company takes to set out */
const CONVOY = s(70);
const RESERVE = s(35);
/** how long the ground has to be held at the end */
export const HOLD = s(180);
/** men waiting to fill gaps, and when time runs out for the side that has to cross */
const SPARE = 72;
export const LAST = s(45 * 60);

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

export type Game = ReturnType<typeof game>;

export function game(f: Field, seed: number, o: { ai?: Side[] } = {}) {
  const b = brodna(f, seed);
  const holds: Hold[] = PLACES.map((p) => ({
    side: p.key === 'west' ? 0 : 1,
    since: 0,
  }));
  const convoys: Convoy[] = [];
  const next = [s(45), s(45)];
  /** what the brigade still has to send */
  const reserve: Kind[][] = [
    ['mech', 'foot'],
    ['foot', 'mech'],
  ];
  const coming: { side: Side; slot: number; kind: Kind; at: number }[] = [];
  const replaced = new Set<number>();
  const spare = [SPARE, SPARE];
  /** what each side had to begin with and was sent, in men */
  const sent = [0, 0];
  for (const m of b.men) sent[m.side]++;
  let over: 'won' | 'lost' | null = null;
  const minds = (o.ai ?? [1]).map((side) => commander(b, holds, side));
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
      for (const m of b.men)
        if (b.alive(m) && !m.squad.broken && Math.abs(m.x - p.x) < p.r && Math.abs(m.z - p.z) < p.r)
          n[m.side]++;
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
        yaw: r.side ? 0 : 32768,
      });
      sent[r.side] += b.men.length - n;
      // Clear of the road it came by, and ready for orders.
      const [px, pz] = r.side ? [150000, -420000] : [-120000, 470000];
      b.order(co.id, { task: 'support', x: px, z: pz });
      b.say(r.side, co.id, 'fresh');
    }
  };

  const judge = () => {
    if (over) return;
    const weak = ([0, 1] as Side[]).map(
      (side) => !reserve[side].length && !coming.length && count(side) * 100 < sent[side] * 34,
    );
    if (weak[1] || holding(0) >= HOLD) over = 'won';
    else if (weak[0] || holding(1) >= HOLD || b.tick >= LAST) over = 'lost';
    if (over) b.say(0, -1, over);
  };
  /** How long a side has had what it needs, in ticks: five of the seven, the square among them; for
   * the enemy, both ends of the south bank as well. */
  const holding = (side: Side): number => {
    const mine = holds.filter((h) => h.side === side);
    const has = (key: string) => holds[PLACES.findIndex((p) => p.key === key)].side === side;
    const enough = side
      ? mine.length === PLACES.length
      : mine.length >= 5 && has('square') && has('cross');
    if (!enough) return 0;
    const since = mine.map((h) => h.since).sort((a, c) => a - c);
    // Since the last one that was needed was taken.
    return b.tick - since[side ? since.length - 1 : 4];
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
    get over() {
      return over;
    },
    /** An order, carried out at the start of the next tick; before the battle, at once. */
    give(c: Command) {
      if (b.live) wait.push(c);
      else run(c);
    },
    start() {
      for (const m of minds) m.plan();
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
      if (b.tick % s(90) === 0)
        for (const r of b.rounds) {
          r.he = Math.min(4, r.he + 1);
          r.smoke = Math.min(4, r.smoke + 1);
        }
      for (const m of minds) m.step();
    },
    hash() {
      let h = b.hash();
      for (const p of holds) h = hashNum(h, (p.side + 1) * 4194304 + p.since);
      h = hashNum(h, spare[0] * 256 + spare[1]);
      return hashNum(h, next[0] * 65536 + next[1]);
    },
  };
}
