// The computer as a player. It gives the same orders a person gives, pays the same prices and knows
// only what its people have seen. What makes it easier or harder is how much it earns, how often
// it looks up, and how much it gathers before it comes.
import { iatan2, icos, idiv, isin, TRIG_ONE } from '../fixed';
import { H, HALF } from '../company/field';
import { nextInt, seedRng } from '../rng';
import { type BuildingKind, BUILDINGS, laid, type UnitKind, UNITS } from './kinds';
import {
  type Building,
  type Command,
  isBuilding,
  type Side,
  TPS,
  type Unit,
  type War,
} from './war';

export type Level = 'easy' | 'normal' | 'hard';
interface Nerve {
  /** seconds between looks at the whole */
  look: number;
  /** what the first attack and each after it must be worth, in points of `worth` */
  first: number;
  more: number;
  most: number;
  /** no attack on the player's own ground before this, in seconds */
  peace: number;
  /** no tank before this, in seconds, and how much longer it waits for a foe with no answer to one */
  tanks: number;
  mercy: number;
  /** how many tanks it keeps at most, and seconds of rest after an attack */
  tanksMost: number;
  rest: number;
  /** sends small parties to take places from the other side */
  raids: boolean;
  /** extra lorries for each ten places it holds */
  lorries: number;
  /** buildings going up at once, how many places it goes for at once */
  sites: number;
  reach: number;
  /** uses its mortars and drones; armies queue two deep */
  guns: boolean;
  deep: number;
  /** tanks more for each so many minutes of the battle */
  grows: number;
  /** no drone pilots before this, in minutes; 0 for never */
  pilots: number;
  /** no howitzer before this, in minutes, 0 for never, and how many it keeps */
  howitzers: number;
  howitzersMost: number;
  /** no mines before this, in minutes, 0 for never, and how many lengths it lays */
  mines: number;
  minesMost: number;
  /** the greatest army it raises, in `room` */
  room: number;
}
export const LEVELS: Record<Level, Nerve> = {
  easy: {
    look: 5,
    first: 90,
    more: 20,
    most: 240,
    peace: 600,
    tanks: 1200,
    mercy: 600,
    tanksMost: 1,
    rest: 150,
    raids: false,
    lorries: 0,
    sites: 1,
    reach: 1,
    guns: false,
    deep: 1,
    grows: 60,
    pilots: 0,
    howitzers: 0,
    howitzersMost: 0,
    mines: 0,
    minesMost: 0,
    room: 42,
  },
  normal: {
    look: 3,
    first: 320,
    more: 150,
    most: 2400,
    peace: 300,
    tanks: 660,
    mercy: 180,
    tanksMost: 3,
    rest: 45,
    raids: true,
    lorries: 5,
    sites: 1,
    reach: 2,
    guns: true,
    deep: 2,
    grows: 5,
    pilots: 12,
    howitzers: 16,
    howitzersMost: 2,
    mines: 9,
    minesMost: 9,
    room: 170,
  },
  hard: {
    look: 2,
    first: 380,
    more: 220,
    most: 4500,
    peace: 180,
    tanks: 480,
    mercy: 0,
    tanksMost: 4,
    rest: 0,
    raids: true,
    lorries: 12,
    sites: 2,
    reach: 3,
    guns: true,
    deep: 2,
    grows: 3,
    pilots: 8,
    howitzers: 11,
    howitzersMost: 3,
    mines: 6,
    minesMost: 18,
    room: 420,
  },
};
/** What it earns against a person's 100. */
export const EARNS: Record<Level, number> = { easy: 35, normal: 65, hard: 100 };

/** What it puts up, in this order, and how many of each in the end. */
const PLAN: BuildingKind[] = [
  'barracks',
  'motors',
  'depot',
  'bunker',
  'armour',
  'mortars',
  'barracks',
  'gunpit',
  'drones',
  'armour',
  'motors',
  'barracks',
  'barracks',
  'armour',
];

interface Party {
  ids: number[];
  /** the place it is after, or -1 for the main force */
  place: number;
  x: number;
  z: number;
  /** when it set out */
  since: number;
}

export function commander(w: War, side: Side, level: Level, seed: number) {
  const nerve = LEVELS[level];
  const rng = new Uint32Array(1);
  seedRng(rng, seed);
  const roll = (n: number) => nextInt(rng, n);
  const foe: Side = side ? 0 : 1;
  const { ground: g, dist } = w;
  const { places: PLACES, bases: BASES } = w.map;
  const home = BASES[side];
  const far = BASES[foe];
  const out: Command[] = [];
  /** seen some time ago: where, and what it was worth */
  const memory = new Map<number, { x: number; z: number; worth: number; at: number }>();
  const parties: Party[] = [];
  /** the main force, and what it is about */
  let force: number[] = [];
  let aimAt: { x: number; z: number; b: Building | null; since: number } | null = null;
  let waves = 0;
  let next = TPS * 2 + roll(TPS);
  let sent = 0;
  /** attacks that came to nothing */
  let beaten = 0;
  /** no new attack before this */
  let calm = 0;
  let stage = 0;

  const go = (l: Unit[], x: number, z: number, rush = false) => {
    if (l.length) out.push({ k: 'go', side, units: l.map((u) => u.id), x, z, rush });
  };
  const worth = (u: Unit) => idiv(UNITS[u.kind].worth * u.hp, UNITS[u.kind].hp);
  const sum = (l: Unit[]) => l.reduce((n, u) => n + worth(u), 0);
  const fighter = (u: Unit) =>
    u.kind !== 'lorry' && u.kind !== 'engineer' && u.kind !== 'howitzer' && u.kind !== 'plough';
  const living = (ids: number[]) =>
    ids.map((i) => w.units[i]).filter((u) => !u.dead && !u.gone && u.side === side);
  const middle = (l: Unit[]) => ({
    x: idiv(
      l.reduce((n, u) => n + u.x, 0),
      l.length || 1,
    ),
    z: idiv(
      l.reduce((n, u) => n + u.z, 0),
      l.length || 1,
    ),
  });
  /** What the other side is known to have about a point. */
  const threat = (x: number, z: number, r: number) => {
    let n = 0;
    for (const m of memory.values()) if (dist(m.x - x, m.z - z) < r) n += m.worth;
    for (const b of w.found[side])
      if (
        (b.kind === 'bunker' || b.kind === 'gunpit') &&
        w.standing(b) &&
        dist(b.x - x, b.z - z) < r
      )
        n += 60;
    return n;
  };
  /** Where the army stands when it is not on its way anywhere: ahead of the base. */
  const post = () => {
    const f = w.buildings.filter((b) => b.side === side && b.kind === 'forward' && w.standing(b));
    const from = f.length ? f[f.length - 1] : home;
    const d = dist(far.x - from.x, far.z - from.z) || 1;
    const l = f.length ? 20000 : 62000;
    return { x: from.x + idiv((far.x - from.x) * l, d), z: from.z + idiv((far.z - from.z) * l, d) };
  };

  // ---------------------------------------------------------------- the base
  const tryBuild = (kind: BuildingKind, cx: number, cz: number, reach: number): boolean => {
    const o = BUILDINGS[kind];
    // In a house if there is one about: half the price, half the time.
    if (o.inside.length && w.afford(side, w.price(kind, true))) {
      let best = -1;
      let bd = reach;
      for (const h of g.housesBy(cx, cz, reach)) {
        if (!w.suits(kind, h)) continue;
        const x = g.hw(h, H.x);
        const z = g.hw(h, H.z);
        const d = dist(x - cx, z - cz);
        if (d < bd && w.refuse(side, kind, x, z, 0, h) === '') [best, bd] = [h, d];
      }
      if (best >= 0) {
        const [x, z] = [g.hw(best, H.x), g.hw(best, H.z)];
        out.push({ k: 'build', side, units: [], kind, x, z, yaw: 0, house: best });
        return true;
      }
    }
    if (!w.afford(side, w.price(kind, false))) return false;
    const base = roll(65536);
    for (let r = 14000; r < reach; r += 7000)
      for (let i = 0; i < 12; i++) {
        const a = (base + idiv(i * 65536, 12)) & 65535;
        const x = cx + idiv(isin(a) * r, TRIG_ONE);
        const z = cz + idiv(icos(a) * r, TRIG_ONE);
        if (Math.abs(x) > HALF - 12000 || Math.abs(z) > HALF - 12000) continue;
        const yaw = (home.yaw + (i % 2) * 16384) & 65535;
        if (w.refuse(side, kind, x, z, yaw, -1)) continue;
        out.push({ k: 'build', side, units: [], kind, x, z, yaw, house: -1 });
        return true;
      }
    return false;
  };
  const wants = (): { kind: BuildingKind; x: number; z: number; reach: number } | null => {
    const mine = w.buildings.filter((b) => b.side === side && !b.dead);
    const n = (k: BuildingKind) => mine.filter((b) => b.kind === k).length;
    const count = new Map<BuildingKind, number>();
    const minutes = idiv(w.tick, 60 * TPS);
    // Their drones have struck: a jammer at home, then one by those who wait ahead of the base.
    if (nerve.guns && w.struck[side] > 1 + 4 * n('jammer') && n('jammer') < 3) {
      const p = n('jammer') === 1 ? post() : home;
      return { kind: 'jammer', x: p.x, z: p.z, reach: 60000 };
    }
    for (const [i, kind] of PLAN.entries()) {
      const c = (count.get(kind) ?? 0) + 1;
      count.set(kind, c);
      if (n(kind) >= c) continue;
      if (kind === 'mortars' && !nerve.guns) continue;
      if (kind === 'drones' && !nerve.guns) continue;
      // The later things only once there is an army to speak of.
      if (i > 4 && minutes < i - 1) break;
      const o = BUILDINGS[kind];
      if (o.needs && !w.has(side, o.needs)) return null;
      if (kind === 'bunker' || kind === 'gunpit') {
        const p = post();
        return { kind, x: idiv(p.x + home.x, 2), z: idiv(p.z + home.z, 2), reach: 60000 };
      }
      return { kind, x: home.x, z: home.z, reach: 118000 };
    }
    return null;
  };
  /** A post and a store by the furthest place it holds, so that it need not walk from home. */
  const outwards = () => {
    const mine = w.buildings.filter((b) => b.side === side && !b.dead);
    if (!w.has(side, 'motors') && !w.has(side, 'armour')) return null;
    if (mine.filter((b) => b.kind === 'forward').length >= 2) return null;
    let best = -1;
    let bd = 1 << 30;
    PLACES.forEach((p, i) => {
      if (w.holds[i].side !== side || w.tick - w.holds[i].since < TPS * 40) return;
      if (mine.some((b) => b.kind === 'forward' && dist(b.x - p.x, b.z - p.z) < 90000)) return;
      const d = dist(p.x - far.x, p.z - far.z);
      if (d < bd && threat(p.x, p.z, 90000) < 30 && w.mayBuild(side, p.x, p.z)) [best, bd] = [i, d];
    });
    return best < 0 ? null : { kind: 'forward' as const, ...spotOf(best), reach: 45000 };
  };
  /** A bridge of its own once the bridges of the town have cost it an attack: a few looks a time. */
  const across = () => {
    if (!g.wet || !nerve.guns || !beaten || !w.afford(side, w.price('pontoon', false)))
      return false;
    const mine = w.buildings.filter((b) => b.side === side && !b.dead);
    if (mine.filter((b) => b.kind === 'pontoon').length >= Math.min(2, beaten)) return false;
    const from = mine.filter((b) => BUILDINGS[b.kind].zone > 0 && w.standing(b));
    for (let i = 0; i < 5 && from.length; i++) {
      const b = from[roll(from.length)];
      const a = roll(65536);
      const r = 50000 + roll(170000);
      const x = b.x + idiv(isin(a) * r, TRIG_ONE);
      const z = b.z + idiv(icos(a) * r, TRIG_ONE);
      if (Math.abs(x) > HALF - 40000 || Math.abs(z) > HALF - 40000) continue;
      // Not a long way round, not by a bridge there is, and not where they are waiting.
      const way = dist(x - home.x, z - home.z) + dist(x - far.x, z - far.z);
      if (way > idiv(dist(far.x - home.x, far.z - home.z) * 13, 10)) continue;
      if (threat(x, z, 110000) > 20 || w.refuse(side, 'pontoon', x, z, 0, -1)) continue;
      out.push({ k: 'build', side, units: [], kind: 'pontoon', x, z, yaw: 0, house: -1 });
      return true;
    }
    return false;
  };
  /** A belt of mines, three lengths, across a street that leads from the other side to its own. */
  const sow = (): boolean => {
    if (!nerve.mines || w.tick < nerve.mines * 60 * TPS) return false;
    const cost = 3 * BUILDINGS.mines.supplies;
    if (w.store[side].supplies < cost + 100 || !w.has(side, 'barracks')) return false;
    const mine = w.buildings.filter((b) => b.side === side && !b.dead && b.kind === 'mines');
    if (mine.length + 3 > nerve.minesMost) return false;
    // Ahead of where the army waits, or of a place it holds.
    const held = PLACES.filter((_, i) => w.holds[i].side === side);
    const from = held.length && roll(2) ? held[roll(held.length)] : post();
    const d = dist(far.x - from.x, far.z - from.z) || 1;
    const to = iatan2(far.x - from.x, far.z - from.z);
    for (let i = 0; i < 8; i++) {
      const l = 15000 + roll(45000);
      const x = from.x + idiv((far.x - from.x) * l, d) + roll(50000) - 25000;
      const z = from.z + idiv((far.z - from.z) * l, d) + roll(50000) - 25000;
      if (Math.abs(x) > HALF - 20000 || Math.abs(z) > HALF - 20000) continue;
      if (g.tracks[g.cellOf(x, z)] !== 6 || threat(x, z, 120000) > 0) continue;
      if (mine.some((b) => dist(b.x - x, b.z - z) < 30000)) continue;
      const [sn, cs] = [isin(to), icos(to)];
      const row = [-6000, 0, 6000].map((k) => ({
        x: x + idiv(cs * k, TRIG_ONE),
        z: z - idiv(sn * k, TRIG_ONE),
      }));
      if (row.some((p) => w.refuse(side, 'mines', p.x, p.z, to, -1))) continue;
      for (const p of row)
        out.push({ k: 'build', side, units: [], kind: 'mines', ...p, yaw: to, house: -1 });
      return true;
    }
    return false;
  };
  /** Mines that lie in its way: a mine-clearing tank goes for them, or two engineers. Without
   * either, those who wait before them for long run for it. */
  const clear = () => {
    const known = w.sown[side].filter((b) => b.known && !b.dead);
    if (!known.length) return;
    const mine = w.live.filter((u) => u.side === side && !u.dead);
    const near = (u: Unit) => {
      let best: Building | null = null;
      let bd = 400000;
      for (const b of known) {
        const d = dist(b.x - u.x, b.z - u.z);
        if (d < bd) [best, bd] = [b, d];
      }
      return best;
    };
    const send = (l: Unit[]) => {
      const b = l.length ? near(l[0]) : null;
      if (b) out.push({ k: 'hit', side, units: l.map((u) => u.id), unit: -1, building: b.id });
    };
    const ploughs = mine.filter((u) => u.kind === 'plough');
    for (const u of ploughs) if (u.task === 'idle') send([u]);
    if (
      !ploughs.length &&
      !mine.some((u) => u.kind === 'engineer' && known.some((b) => b.id === u.work))
    )
      send(mine.filter((u) => u.kind === 'engineer' && u.work < 0).slice(0, 2));
    if (!aimAt || ploughs.length) return;
    const stuck = living(force).filter(
      (u) => !u.foot && u.task === 'idle' && known.some((b) => dist(b.x - u.x, b.z - u.z) < 24000),
    );
    go(stuck, aimAt.x, aimAt.z, true);
  };
  const spotOf = (i: number) => ({ x: PLACES[i].x, z: PLACES[i].z });

  /** Whether the other side has something that stops a tank. */
  const answered = () =>
    w.buildings.some(
      (b) => b.side === foe && w.standing(b) && (b.kind === 'gunpit' || b.kind === 'armour'),
    ) || w.live.filter((u) => u.side === foe && u.kind === 'rocket' && !u.dead).length > 1;
  /** Tanks wait until a person has had the time to be ready for them. */
  const mayTank = () => {
    const t = idiv(w.tick, TPS);
    return t >= nerve.tanks + (answered() ? 0 : nerve.mercy);
  };
  const most = () => nerve.tanksMost + idiv(w.tick, nerve.grows * 60 * TPS);
  /** What it is putting by for the next building. */
  let put_by = { supplies: 0, fuel: 0 };
  const raise = () => {
    const armour = () =>
      n('tank') +
      w.buildings
        .filter((b) => b.side === side && !b.dead)
        .reduce((k, b) => k + b.queue.filter((q) => q.kind === 'tank').length, 0);
    const mine = w.live.filter((u) => u.side === side);
    const n = (k: UnitKind) => mine.filter((u) => u.kind === k).length;
    const eng = n('engineer');
    const tanks = [...memory.values()].filter((m) => m.worth > 60).length;
    const st = w.store[side];
    if (w.used(side) > nerve.room) return;
    // An army that can hold what it has can wait for its next building.
    const strong =
      sum(mine.filter(fighter)) >= 90 + 45 * idiv(w.tick, 60 * TPS) ||
      sum(mine.filter(fighter)) > 500;
    // Fuel in store and no tank for it: the next money is for that.
    const able = sum(mine.filter(fighter)) >= 170 + 14 * idiv(w.tick, 60 * TPS);
    const tank =
      able && mayTank() && w.has(side, 'armour') && st.fuel >= UNITS.tank.fuel && armour() < most();
    if (tank) put_by = { supplies: Math.max(put_by.supplies, UNITS.tank.supplies), fuel: 0 };
    const minutes = idiv(w.tick, 60 * TPS);
    const saving = stage < 3 && !w.has(side, 'barracks');
    for (const b of w.buildings) {
      if (b.side !== side || !w.standing(b) || b.queue.length >= nerve.deep) continue;
      const make = (kind: UnitKind) => {
        const o = UNITS[kind];
        const left = {
          supplies: o.supplies + ((strong || tank) && kind !== 'tank' ? put_by.supplies : 0),
          fuel: o.fuel ? o.fuel + (strong ? put_by.fuel : 0) : 0,
        };
        if (w.afford(side, left)) out.push({ k: 'train', side, building: b.id, kind });
      };
      if (b.kind === 'command') {
        if (eng < 6) make('engineer');
        else if (
          strong &&
          w.lorryRoom(side) > 0 &&
          w.fleet[side] * 10 < w.holds.filter((h) => h.side === side).length * nerve.lorries
        )
          make('lorry');
      } else if (saving) continue;
      else if (b.kind === 'barracks') {
        const foot = n('rifle') + n('gunner') + n('rocket') + n('pilot') + 1;
        const pilots = nerve.pilots && minutes >= nerve.pilots;
        if (pilots && tanks && w.has(side, 'drones') && n('pilot') * 100 < foot * 8) make('pilot');
        else if (n('rocket') * 100 < foot * (tanks ? 26 : 12)) make('rocket');
        else if (n('gunner') * 100 < foot * 20) make('gunner');
        // With armour to be had, do not spend it all on foot.
        else if (foot < 16 || st.supplies > 260) make('rifle');
      } else if (b.kind === 'motors') {
        // Guns against drones once some have struck, and one with every later army.
        const guns = Math.min(3, idiv(w.struck[side] + 2, 4) + (minutes >= nerve.pilots ? 1 : 0));
        if (nerve.guns && n('ifv') && n('flak') < guns) make('flak');
        else if (n('ifv') + n('flak') < 3 + n('tank') + Math.min(3, idiv(w.struck[side], 4)))
          make('ifv');
      } else if (b.kind === 'armour') {
        const late = nerve.howitzers && minutes >= nerve.howitzers;
        const mines = w.sown[side].some((q) => q.known && !q.dead);
        if (mines && n('tank') && !n('plough')) make('plough');
        else if (late && strong && n('tank') && n('howitzer') < nerve.howitzersMost)
          make('howitzer');
        else if (mayTank() && armour() < most()) make('tank');
      }
    }
  };

  // ---------------------------------------------------------------- places
  /** Small parties go and take what is free, or lightly held. */
  const expand = () => {
    for (let i = parties.length - 1; i >= 0; i--) {
      const p = parties[i];
      p.ids = living(p.ids).map((u) => u.id);
      const hold = w.holds[p.place];
      if (!p.ids.length) parties.splice(i, 1);
      else if (hold.side === side && w.tick - hold.since > TPS * 5) {
        // Two stay, in the houses about; the others are free again.
        const l = living(p.ids);
        const h = nearHouse(p.x, p.z);
        const stay = l.filter((u) => u.foot).slice(0, 2);
        for (const u of stay) garrison.add(u.id);
        if (h >= 0 && stay.length)
          out.push({ k: 'house', side, units: stay.map((u) => u.id), house: h });
        parties.splice(i, 1);
      } else if (w.tick - p.since > TPS * 150) {
        parties.splice(i, 1);
      }
    }
    if (parties.length >= nerve.reach) return;
    const free = idle().filter((u) => u.foot);
    if (free.length < 4) return;
    let best = -1;
    let bv = 1 << 30;
    PLACES.forEach((p, i) => {
      const h = w.holds[i];
      if (h.side === side || parties.some((q) => q.place === i)) return;
      const d = dist(p.x - home.x, p.z - home.z);
      if (!nerve.raids && (h.side === foe || d > dist(p.x - far.x, p.z - far.z))) return;
      // Not the other side's doorstep: that is for the main force.
      if (dist(p.x - far.x, p.z - far.z) < 170000) return;
      const t = threat(p.x, p.z, 80000);
      if (t > 70) return;
      const v =
        d +
        (h.side === foe ? 60000 : 0) +
        t * 1500 -
        p.fuel * 1200 -
        (p.sees ? 90000 : 0) +
        roll(30000);
      if (v < bv) [best, bv] = [i, v];
    });
    if (best < 0) return;
    const p = spotOf(best);
    const near = free
      .map((u) => ({ u, d: dist(u.x - p.x, u.z - p.z) }))
      .sort((a, b) => a.d - b.d || a.u.id - b.u.id)
      .slice(0, 5)
      .map((o) => o.u);
    parties.push({ ids: near.map((u) => u.id), place: best, ...p, since: w.tick });
    go(near, p.x, p.z);
  };
  const garrison = new Set<number>();
  const nearHouse = (x: number, z: number): number => {
    let best = -1;
    let bd = 42000;
    for (const h of g.housesBy(x, z, 42000)) {
      if (g.space(h) < 60 || w.inSide[h] >= 0 || w.setUp[h] >= 0) continue;
      const d = dist(g.hw(h, H.x) - x, g.hw(h, H.z) - z);
      if (d < bd) [best, bd] = [h, d];
    }
    return best;
  };
  /** Fighters nobody has a use for just now. */
  const idle = () => {
    const taken = new Set<number>(force);
    for (const p of parties) for (const i of p.ids) taken.add(i);
    return w.live.filter(
      (u) => u.side === side && fighter(u) && !taken.has(u.id) && !garrison.has(u.id),
    );
  };

  // ---------------------------------------------------------------- the main force
  /** What to go for next: the nearest thing of theirs to where the force stands. */
  const choose = (from: { x: number; z: number }) => {
    let best: { x: number; z: number; b: Building | null } | null = null;
    let bv = 1 << 30;
    const put = (x: number, z: number, b: Building | null, v: number) => {
      v += dist(x - from.x, z - from.z) + roll(50000);
      if (v < bv) [best, bv] = [{ x, z, b }, v];
    };
    const late = w.tick > nerve.peace * TPS;
    PLACES.forEach((p, i) => {
      if (w.holds[i].side !== foe) return;
      if (!late && dist(p.x - far.x, p.z - far.z) < 170000) return;
      put(p.x, p.z, null, threat(p.x, p.z, 70000) * 250 - (p.sees ? 90000 : 0));
    });
    // It has the town and an army: now the heart of them, and nothing else.
    if (winning()) {
      const b = w.found[side].find((q) => q.kind === 'command');
      return b ? { x: b.x, z: b.z, b } : { x: far.x, z: far.z, b: null };
    }
    if (late) {
      for (const b of w.found[side])
        if (!laid(b.kind) && b.kind !== 'pontoon')
          put(b.x, b.z, b, b.kind === 'command' ? 40000 : 60000);
      if (waves > 1 || !best) put(far.x, far.z, null, 90000);
    }
    return best as { x: number; z: number; b: Building | null } | null;
  };
  const winning = () =>
    w.tick > nerve.peace * TPS * 2 &&
    w.holds.filter((h) => h.side === side).length >= 6 &&
    sum(w.live.filter((u) => u.side === side && fighter(u))) > 420;
  let last = false;
  const attack = (busy: boolean) => {
    // Those who have gathered meanwhile go after the others: an attack that has begun is fed.
    if (aimAt && (nerve.guns || winning())) {
      const more = idle();
      if (sum(more) > (busy ? 260 : 130)) {
        force.push(...more.map((u) => u.id));
        go(more, aimAt.x, aimAt.z);
        sent += sum(more);
      }
      if (winning() !== last) {
        last = !last;
        if (last) aimAt.since = -(1 << 20);
      }
    }
    const l = living(force);
    force = l.map((u) => u.id);
    const free = idle();
    if (aimAt) {
      const have = sum(l);
      if (!l.length) {
        aimAt = null;
        calm = w.tick + TPS * nerve.rest;
        return;
      }
      const m = middle(l);
      const against = threat(m.x, m.z, 110000);
      if (have * 100 < against * 55 || (have * 3 < sent && against > have)) {
        // Beaten: back to where the others gather.
        beaten++;
        const p = post();
        go(l, p.x, p.z, true);
        force = [];
        aimAt = null;
        calm = w.tick + TPS * nerve.rest;
        next = Math.max(next, w.tick + TPS * 6);
        return;
      }
      const done = aimAt.b
        ? !!aimAt.b.dead
        : PLACES.some((p, i) => p.x === aimAt!.x && p.z === aimAt!.z && w.holds[i].side === side) ||
          dist(m.x - aimAt.x, m.z - aimAt.z) < 25000;
      if (!done && w.tick - aimAt.since < TPS * 210) {
        // Anyone who has stopped on the way is sent on.
        const lazy = l.filter(
          (u) =>
            u.task === 'idle' &&
            w.tick - u.told > TPS * 12 &&
            dist(u.x - aimAt!.x, u.z - aimAt!.z) > 45000 &&
            w.tick - u.contact > TPS * 4,
        );
        if (lazy.length) go(lazy, aimAt.x, aimAt.z);
        return;
      }
      // On to the next thing, with whoever has come up since.
      const to = choose(m);
      if (!to) {
        aimAt = null;
        return;
      }
      const near = free.filter((u) => dist(u.x - m.x, u.z - m.z) < 130000);
      force.push(...near.map((u) => u.id));
      set(to);
      return;
    }
    // While somebody is at the door, only with plenty to spare.
    if (w.tick < calm) return;
    const ready = free;
    const want = Math.min(nerve.most, nerve.first + waves * nerve.more);
    const full = w.used(side) * 100 > nerve.room * 86;
    if (busy && sum(ready) < want * 2) return;
    if (sum(ready) < want && !(full && sum(ready) > 150)) return;
    const to = choose(middle(ready));
    if (!to) return;
    force = ready.map((u) => u.id);
    sent = sum(ready);
    waves++;
    set(to);
  };
  const set = (to: { x: number; z: number; b: Building | null }) => {
    aimAt = { ...to, since: w.tick };
    const l = living(force);
    if (to.b) out.push({ k: 'hit', side, units: force, unit: -1, building: to.b.id });
    else go(l, to.x, to.z);
    sent = Math.max(sent, sum(l));
  };
  /** Somebody is at the door: everyone who has nothing better to do, and the force if it is bad. */
  const defend = (): boolean => {
    let at: { x: number; z: number } | null = null;
    let worst = 0;
    const put = (x: number, z: number, r: number) => {
      let n = 0;
      for (const e of w.inView[side]) if (!e.dead && dist(e.x - x, e.z - z) < r) n += worth(e);
      if (n > worst) [at, worst] = [{ x, z }, n];
    };
    for (const b of w.buildings)
      if (b.side === side && !b.dead && !laid(b.kind)) put(b.x, b.z, 95000);
    PLACES.forEach((p, i) => {
      if (w.holds[i].side === side) put(p.x, p.z, 70000);
    });
    if (!at || worst < 8) return false;
    const { x, z } = at as { x: number; z: number };
    // Toward the nearest of them.
    let e0: Unit | null = null;
    let bd = 1 << 30;
    for (const e of w.inView[side]) {
      const d = dist(e.x - x, e.z - z);
      if (!e.dead && d < bd) [e0, bd] = [e, d];
    }
    if (!e0) return false;
    const l = idle()
      .filter((u) => dist(u.x - x, u.z - z) < 330000)
      .filter((u) => u.task === 'idle' || w.tick - u.told > TPS * 15)
      .filter((u) => dist(u.x - e0!.x, u.z - e0!.z) > 60000);
    go(l, e0.x, e0.z);
    if (aimAt && worst > 200 && dist(x - home.x, z - home.z) < 150000) {
      const f = living(force);
      const m = middle(f);
      if (dist(m.x - x, m.z - z) < 380000) {
        go(f, e0.x, e0.z);
        force = [];
        aimAt = null;
      }
    }
    return true;
  };
  const guns = () => {
    if (!nerve.guns) return;
    // Where most of them are together, and none of ours.
    let best: Unit | Building | null = null;
    let bv = 45;
    for (const e of w.inView[side]) {
      if (e.dead || e.speed > 2000) continue;
      let n = 0;
      for (const o of w.inView[side])
        if (!o.dead && dist(o.x - e.x, o.z - e.z) < 17000) n += o.foot ? worth(o) : 6;
      if (n > bv) [best, bv] = [e, n];
    }
    if (!best)
      for (const b of w.found[side])
        if (!b.dead && !laid(b.kind) && w.ready(side, 'he', b.x, b.z)) {
          if (!best || (isBuilding(best) && BUILDINGS[b.kind].hp < BUILDINGS[best.kind].hp))
            best = b;
        }
    if (!best) return;
    const { x, z } = best;
    if (w.live.some((u) => u.side === side && dist(u.x - x, u.z - z) < 32000)) return;
    if (w.store[side].fuel > 120 || !w.has(side, 'armour'))
      out.push({ k: 'fire', side, what: 'he', x, z });
    if (aimAt && w.store[side].fuel > 200)
      out.push({ k: 'fire', side, what: 'eyes', x: aimAt.x, z: aimAt.z });
  };

  /** Its howitzers stay well behind the attack, or ahead of the base when there is none. They pick
   * what to shell by themselves. */
  const battery = () => {
    const l = w.live.filter((u) => u.side === side && u.kind === 'howitzer' && !u.dead);
    if (!l.length) return;
    let p = post();
    if (aimAt) {
      const d = dist(home.x - aimAt.x, home.z - aimAt.z) || 1;
      const k = Math.min(d, 400000);
      const x = aimAt.x + idiv((home.x - aimAt.x) * k, d);
      const z = aimAt.z + idiv((home.z - aimAt.z) * k, d);
      if (threat(x, z, 180000) < 40) p = { x, z };
    }
    go(
      l.filter((u) => dist(u.x - p.x, u.z - p.z) > 90000 && w.tick - u.told > TPS * 40),
      p.x,
      p.z,
    );
  };

  return {
    /** What it orders this tick. */
    think(): Command[] {
      out.length = 0;
      if (w.tick < next || w.over !== null) return out;
      next = w.tick + nerve.look * TPS;
      stage++;
      for (const u of w.inView[side])
        memory.set(u.id, { x: u.x, z: u.z, worth: worth(u), at: w.tick });
      for (const [id, m] of memory)
        if (w.tick - m.at > TPS * 45 || w.units[id].dead) memory.delete(id);
      for (const id of garrison) if (w.units[id].dead) garrison.delete(id);

      const all = w.buildings.filter((b) => b.side === side && !b.dead && b.done < b.need);
      const sites = all.filter((b) => b.kind !== 'mines');
      if (sites.length < nerve.sites && !across()) {
        const a = stage % 3 === 0 ? (outwards() ?? wants()) : wants();
        put_by = { supplies: 0, fuel: 0 };
        if (a && !tryBuild(a.kind, a.x, a.z, a.reach)) put_by = w.price(a.kind, false);
      }
      // A site nobody is at.
      for (const b of all)
        if (!w.live.some((u) => u.side === side && u.work === b.id)) {
          const e = w.live.filter((u) => u.side === side && u.kind === 'engineer' && u.work < 0);
          if (e.length)
            out.push({ k: 'work', side, units: e.slice(0, 3).map((u) => u.id), building: b.id });
        }
      raise();
      const busy = defend();
      if (!busy || stage % 4 === 0) expand();
      attack(busy);
      if (stage % 2 === 0) guns();
      if (stage % 5 === 0) battery();
      if (stage % 4 === 2) clear();
      if (stage % 9 === 4 && !busy) sow();
      // New ones gather ahead of the base.
      if (stage % 4 === 1 && !busy) {
        const p = post();
        go(
          idle().filter((u) => u.task === 'idle' && dist(u.x - p.x, u.z - p.z) > 55000),
          p.x,
          p.z,
        );
      }
      return out;
    },
    get state() {
      return { force: force.length, aimAt, waves, parties: parties.length };
    },
  };
}
