// The other side's commander. It knows only what its men have seen, thinks every few seconds, and
// gives the same orders a player can: it holds what matters, moves the reserve to where the
// weight is, strikes back when it has the numbers, and goes for the road behind you when the
// bridges are thinly held.
import { idiv, isqrt } from '../fixed';
import { type Battle, type Company, type Side, type Task, TPS } from './battle';
import { PLACES } from './brodna';
import { nextInt, seedRng } from '../rng';
import type { Hold } from './game';
import type { Plan } from './plans';

const s = (seconds: number) => Math.round(seconds * TPS);

/** How good he is: ticks between two thoughts and two missions, the odds he wants in hundredths of
 * the plan's, and whether he takes up another plan when the first has run its course. */
export interface Skill {
  think: number;
  guns: number;
  odds: number;
  again: boolean;
}

export function commander(
  b: Battle,
  holds: readonly Hold[],
  side: Side,
  plans: readonly Plan[],
  first: Plan,
  skill: Skill,
  seed: number,
) {
  // His own dice, so that what he makes up his mind to do does not change how a bullet flies.
  const dice = new Uint32Array(1);
  seedRng(dice, seed ^ 0x5bd1);
  let plan = first;
  let taken = 0;
  let moved = 0;
  /** companies about a move of the plan, and until when nobody calls them away */
  const about = new Map<number, number>();
  const jobs = new Map<number, { place: number; task: Task; since: number }>();
  let thought = 0;
  let fired = -s(60);
  let smoked = -s(60);
  const dist = (ax: number, az: number, bx: number, bz: number) =>
    isqrt((ax - bx) * (ax - bx) + (az - bz) * (az - bz));
  const weight = (c: Company) => {
    let n = 0;
    for (const m of b.men) if (m.co === c.id && b.alive(m) && !m.squad.broken) n++;
    for (const v of b.cars)
      if (v.co === c.id && b.alive(v)) n += v.kind === 'tank' ? 14 : v.kind === 'ifv' ? 6 : 0;
    return n;
  };
  /** What it believes stands near a place: whatever was seen there in the last minute. */
  const seen = (x: number, z: number, r: number) => {
    let n = 0;
    for (const m of b.men)
      if (m.side !== side && b.alive(m) && b.tick - m.seen < s(60) && dist(m.x, m.z, x, z) < r) n++;
    for (const c of b.cars)
      if (
        c.side !== side &&
        b.alive(c) &&
        c.kind !== 'lorry' &&
        b.tick - c.seen < s(60) &&
        dist(c.x, c.z, x, z) < r
      )
        n += c.kind === 'tank' ? 14 : 6;
    // Where there are some there are more.
    return idiv(n * 13, 10);
  };
  const free = () =>
    b.companies.filter((c) => c.side === side && c.kind !== 'supply' && !c.gone && !c.spent);

  /** An order, unless it has the same one or has only just had another. */
  const send = (c: Company, place: number, task: Task, x?: number, z?: number): boolean => {
    const j = jobs.get(c.id);
    if (j && j.place === place && j.task === task && b.tick - j.since < s(150)) return true;
    if (j && j.task !== 'hold' && b.tick - j.since < s(35)) return false;
    jobs.set(c.id, { place, task, since: b.tick });
    const p = PLACES[place];
    b.order(c.id, { task, x: x ?? p.x, z: z ?? p.z });
    return true;
  };

  const guns = () => {
    if (b.tick - fired < skill.guns || b.rounds[side].he < 1) return;
    let best = 5;
    let bx = 0;
    let bz = 0;
    for (const q of b.squads) {
      if (q.side === side) continue;
      const m = q.men.find((o) => b.alive(o) && b.tick - o.seen < s(8));
      if (!m || m.speed > 900) continue;
      let n = 0;
      for (const o of b.men) {
        if (!b.alive(o) || dist(o.x, o.z, m.x, m.z) > 24000) continue;
        if (o.side === side) n -= 9;
        else if (b.tick - o.seen < s(10)) n += o.house >= 0 ? 0 : 1;
      }
      if (n > best) [best, bx, bz] = [n, m.x, m.z];
    }
    if (best > 5) {
      fired = b.tick;
      b.mortar(side, 'he', bx, bz);
    }
  };

  /** Who is where, worked out once a thought. */
  let mine: Company[] = [];
  const at = new Map<number, { x: number; z: number }>();
  const might = new Map<number, number>();
  const far = (id: number, p: number) =>
    dist(at.get(id)!.x, at.get(id)!.z, PLACES[p].x, PLACES[p].z);
  const by = (ids: number[], p: number) =>
    ids.map((id) => ({ id, d: far(id, p) })).sort((x, y) => x.d - y.d || x.id - y.id);
  /** a point some way from a place toward the rear, in hundredths */
  const behind = (p: number, k: number) => {
    const { x, z } = PLACES[p];
    const r = b.rear[side];
    return { x: x + idiv((r.x - x) * k, 100), z: z + idiv((r.z - z) * k, 100) };
  };
  const pull = (c: Company, k: number) => {
    const m = at.get(c.id)!;
    const r = b.rear[side];
    jobs.set(c.id, { place: -1, task: 'back', since: b.tick });
    const [x, z] = [m.x + idiv((r.x - m.x) * k, 100), m.z + idiv((r.z - m.z) * k, 100)];
    b.order(c.id, { task: 'back', x, z });
  };

  const think = () => {
    mine = free();
    if (!mine.length) return;
    at.clear();
    might.clear();
    for (const c of mine) {
      at.set(c.id, b.middle(c.id));
      might.set(c.id, weight(c));
    }
    const danger = PLACES.map((p) => seen(p.x, p.z, 150000));
    const worth = plan.worth;
    const pool = new Set<number>();

    for (const c of mine) {
      const j = jobs.get(c.id);
      const m = at.get(c.id)!;
      // The hurt and the empty go back and wait for the lorries.
      if (c.ammo < 18000 || b.strength(c) < 420) {
        if (j?.task !== 'back' && b.threat(side, m.x, m.z, 200000) < 200000) pull(c, 45);
        continue;
      }
      if ((about.get(c.id) ?? 0) > b.tick) continue;
      pool.add(c.id);
    }

    // Everyone already standing at a place that is held looks after it.
    const guard: number[][] = PLACES.map(() => []);
    PLACES.forEach((p, i) => {
      if (holds[i].side !== side) return;
      for (const { id, d } of by([...pool], i)) {
        if (d > p.r + 25000) break;
        guard[i].push(id);
        pool.delete(id);
        if (!jobs.has(id)) jobs.set(id, { place: i, task: 'hold', since: b.tick });
      }
      const have = guard[i].reduce((n, id) => n + might.get(id)!, 0);
      if (worth[i] < 4 && danger[i] > have * 2) {
        // An outpost has done its work when it has seen them come.
        for (const id of guard[i]) pull(b.companies[id], 40);
        guard[i].length = 0;
      } else if (!danger[i] && guard[i].length > 1)
        // Nobody near: one is enough, the others can be used.
        for (const id of guard[i].splice(1)) pool.add(id);
      else if (!danger[i] && worth[i] < 4) for (const id of guard[i].splice(0)) pool.add(id);
    });
    const order = PLACES.map((_, i) => i).sort(
      (x, y) => worth[y] * (10 + danger[y]) - worth[x] * (10 + danger[x]) || x - y,
    );
    const on = (p: number) => mine.filter((c) => jobs.get(c.id)?.place === p).map((c) => c.id);

    // What matters and is threatened gets help. Men in houses are worth more than men who come.
    for (const p of order) {
      if (holds[p].side !== side || worth[p] < 3) continue;
      const need = danger[p] ? idiv(danger[p] * 9, 10) : worth[p] > 4 ? 25 : 0;
      let have = 0;
      for (const id of new Set([...guard[p], ...on(p)])) have += might.get(id)!;
      for (const { id, d } of by([...pool], p)) {
        if (have >= need || d > 650000) break;
        if (jobs.get(id)?.place === p) continue;
        const c = b.companies[id];
        const to = c.kind === 'tank' ? behind(p, 9) : PLACES[p];
        if (!send(c, p, 'support', to.x, to.z)) continue;
        have += might.get(id)!;
        pool.delete(id);
      }
    }

    // Take back what is lost, one place at a time, when there is the weight for it.
    const going = PLACES.findIndex(
      (_, p) => holds[p].side !== side && on(p).some((id) => jobs.get(id)!.task === 'attack'),
    );
    let best = -1;
    let bv = 0;
    let team: number[] = [];
    if (going < 0)
      PLACES.forEach((_, p) => {
        if (holds[p].side === side) return;
        const theirs = Math.max(danger[p], 12);
        const us: number[] = [];
        let sum = 0;
        // Quiet garrisons next door lend a hand.
        const lend = guard.flatMap((g, i) => (danger[i] ? [] : g));
        for (const { id, d } of by([...pool, ...lend], p)) {
          if (d > 480000 || sum > theirs * 2) break;
          us.push(id);
          sum += might.get(id)!;
        }
        const v = idiv(sum * 10 * worth[p], theirs);
        // Wanted: 1.4 to 1, or 2 to 1 for what matters less, by the plan and the man.
        const odds = idiv((worth[p] > 3 ? 14 : 20) * plan.odds * skill.odds, 1000);
        if (sum * 100 < theirs * odds || v <= bv) return;
        best = p;
        bv = v;
        team = us;
      });
    if (best >= 0) {
      const { x, z } = PLACES[best];
      if (danger[best] && b.rounds[side].smoke > 0 && b.tick - smoked > s(75)) {
        smoked = b.tick;
        const m = at.get(team[0])!;
        b.mortar(side, 'smoke', x + idiv((m.x - x) * 3, 10), z + idiv((m.z - z) * 3, 10));
      }
      for (const id of team) {
        send(b.companies[id], best, 'attack');
        pool.delete(id);
      }
    } else if (going >= 0) {
      // Call it off when it is no use any more.
      const us = on(going);
      const sum = us.reduce((n, id) => n + might.get(id)!, 0);
      if (sum * 10 < danger[going] * 7)
        for (const id of us) if (b.tick - jobs.get(id)!.since > s(35)) pull(b.companies[id], 30);
      for (const id of us) pool.delete(id);
    }

    // Anyone left over stands behind the place in most trouble.
    const hot = order.find((p) => holds[p].side === side && danger[p]);
    if (hot !== undefined)
      for (const id of pool) {
        const { x, z } = behind(hot, 18);
        if (dist(at.get(id)!.x, at.get(id)!.z, x, z) > 70000)
          send(b.companies[id], hot, 'support', x, z);
      }
  };

  /** The moves of the plan, each when its time comes. */
  const carry = () => {
    while (moved < plan.moves.length && b.tick - taken >= s(plan.moves[moved].at)) {
      const { slots, task, x, z } = plan.moves[moved++];
      for (const c of free()) {
        // Not those who have had enough already.
        if (!slots.includes(c.slot) || c.ammo < 18000 || b.strength(c) < 420) continue;
        jobs.set(c.id, { place: -1, task, since: b.tick });
        about.set(c.id, b.tick + s(140));
        b.order(c.id, { task, x: x * 1000, z: z * 1000 });
      }
    }
    // Six to nine minutes on it is stale: another, and never the same twice running.
    if (!skill.again || moved < plan.moves.length || b.tick < taken + fresh) return;
    const others = plans.filter((p) => p !== plan);
    plan = others[nextInt(dice, others.length)];
    taken = b.tick;
    moved = 0;
    fresh = s(360 + nextInt(dice, 180));
  };
  let fresh = s(360 + nextInt(dice, 180));

  return {
    first,
    hash: () => (plans.indexOf(plan) * 64 + moved) * 65536 + (dice[0] & 65535),
    step() {
      carry();
      if (b.tick < s(10) || b.tick < thought) return;
      thought = b.tick + skill.think;
      think();
      guns();
    },
  };
}
