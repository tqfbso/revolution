// The other side's commander. It knows only what its men have seen, thinks every few seconds, and
// gives the same orders a player can: it holds what matters, moves the reserve to where the
// weight is, strikes back when it has the numbers, and goes for the road behind you when the
// bridges are thinly held.
import { idiv, isqrt } from '../fixed';
import { type Battle, type Company, type Side, type Task, TPS } from './battle';
import { PLACES } from './brodna';
import type { Hold } from './game';

const s = (seconds: number) => Math.round(seconds * TPS);
/** what each place is worth: south, west, old bridge, square, bridgehead, junction, station */
const WORTH = [
  [2, 2, 4, 6, 6, 3, 1],
  [3, 2, 5, 6, 6, 3, 2],
];

export function commander(b: Battle, holds: readonly Hold[], side: Side) {
  const jobs = new Map<number, { place: number; task: Task; since: number }>();
  let thought = 0;
  let fired = -s(60);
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

  const send = (c: Company, place: number, task: Task, x?: number, z?: number) => {
    const j = jobs.get(c.id);
    if (j && j.place === place && j.task === task && b.tick - j.since < s(150)) return;
    if (j && b.tick - j.since < s(35)) return;
    jobs.set(c.id, { place, task, since: b.tick });
    const p = PLACES[place];
    b.order(c.id, { task, x: x ?? p.x, z: z ?? p.z });
  };

  const guns = () => {
    if (b.tick - fired < s(55) || b.rounds[side].he < 1) return;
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

  const think = () => {
    const mine = free();
    if (!mine.length) return;
    const at = new Map(mine.map((c) => [c.id, b.middle(c.id)]));
    const might = new Map(mine.map((c) => [c.id, weight(c)]));
    const idle = new Set(mine.map((c) => c.id));
    const danger = PLACES.map((p) => seen(p.x, p.z, 170000));
    // The hurt and the empty go back a place and wait for the lorries.
    for (const c of mine) {
      const j = jobs.get(c.id);
      const tired = c.ammo < 18000 || b.strength(c) < 420;
      if (!tired) continue;
      idle.delete(c.id);
      const m = at.get(c.id)!;
      const r = b.rear[side];
      if (j?.task === 'back') continue;
      if (b.threat(side, m.x, m.z, 200000) >= 200000) continue;
      jobs.set(c.id, { place: -1, task: 'back', since: b.tick });
      b.order(c.id, {
        task: 'back',
        x: m.x + idiv((r.x - m.x) * 45, 100),
        z: m.z + idiv((r.z - m.z) * 45, 100),
      });
    }
    const near = (p: number) =>
      [...idle]
        .map((id) => ({ id, d: dist(at.get(id)!.x, at.get(id)!.z, PLACES[p].x, PLACES[p].z) }))
        .sort((x, y) => x.d - y.d || x.id - y.id);
    const order = PLACES.map((_, i) => i).sort(
      (x, y) => WORTH[side][y] * (10 + danger[y]) - WORTH[side][x] * (10 + danger[x]) || x - y,
    );
    // Hold what matters with enough, the nearest first; take back what is lost if there is weight.
    for (const p of order) {
      const held = holds[p].side === side;
      const worth = WORTH[side][p];
      if (held) {
        if (!danger[p] && worth < 4) continue;
        let want = Math.max(danger[p], worth > 4 ? 25 : 12);
        for (const { id, d } of near(p)) {
          if (want <= 0) break;
          // Not across the whole town for a place that may be gone by then.
          if (d > 620000 && !danger[p]) continue;
          const c = b.companies[id];
          idle.delete(id);
          want -= might.get(id)!;
          if (d < PLACES[p].r + 15000 && jobs.get(id)?.place === p) continue;
          if (d < PLACES[p].r && !jobs.has(id)) {
            jobs.set(id, { place: p, task: 'hold', since: b.tick });
            continue;
          }
          send(c, p, c.kind === 'tank' || danger[p] > 0 ? 'attack' : 'support');
        }
      } else if (worth > 2 || idle.size > 1) {
        const theirs = danger[p] || 14;
        const team: number[] = [];
        let sum = 0;
        for (const { id, d } of near(p)) {
          if (d > 560000 || sum > theirs * 2) break;
          team.push(id);
          sum += might.get(id)!;
        }
        if (sum * 10 < theirs * 13) continue;
        const going = team.some((id) => jobs.get(id)?.place === p);
        if (!going && danger[p] && b.rounds[side].smoke > 1) {
          const m = at.get(team[0])!;
          const { x, z } = PLACES[p];
          b.mortar(side, 'smoke', x + idiv((m.x - x) * 3, 10), z + idiv((m.z - z) * 3, 10));
        }
        for (const id of team) {
          idle.delete(id);
          send(b.companies[id], p, 'attack');
        }
      }
    }
    // Anyone left over backs up the place in most trouble.
    const hot = order.find((p) => holds[p].side === side && danger[p]);
    if (hot !== undefined)
      for (const id of idle) {
        const { x, z } = PLACES[hot];
        const r = b.rear[side];
        send(
          b.companies[id],
          hot,
          'support',
          x + idiv((r.x - x) * 2, 10),
          z + idiv((r.z - z) * 2, 10),
        );
      }
  };

  return {
    /** Before the start: everyone holds where he stands. */
    plan() {},
    step() {
      if (b.tick < s(10) || b.tick < thought) return;
      thought = b.tick + s(4);
      think();
      guns();
    },
  };
}
