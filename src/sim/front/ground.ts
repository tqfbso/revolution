// The ground as it changes in a battle: houses fall, buildings and walls go up, bridges are laid.
// Also the ways over it, which are worked out a little every tick and shared by everyone bound for
// the same place.
import { icos, idiv, isin, isqrt, TRIG_ONE } from '../fixed';
import { CELL, cellOf, cellX, cellZ, type Field, H, HALF, HOUSE_WORDS, N } from '../company/field';
import { nearest, startWay, type Way, workOn } from '../company/ways';
import { change, changes } from './keep';
import { type BuildingKind, BUILDINGS, laid } from './kinds';

/** In `house`, numbers from here on are buildings of the armies. */
export const OWN = 20000;
/** the height of a pontoon's deck, in cm */
const DECK = -20;

/** A place many are bound for, and the way there. While a new way is worked out, after the ground
 * has changed, the old one still serves. */
export interface Road {
  tracks: boolean;
  x: number;
  z: number;
  now: Way | null;
  next: Way | null;
  /** kept for the whole battle and worked out to the edge of the map */
  whole: boolean;
  /** the ground has changed since: cells of those to come by it, and it is to be begun again */
  stale: number[] | null;
}

export type Ground = ReturnType<typeof openGround>;

/** `from`: a point everybody can come to. */
export function openGround(f: Field, from: { x: number; z: number }) {
  const n = N * N;
  const foot = f.foot.slice();
  // Vehicles like roads, but take to the grass for a shorter way.
  const wheels = (k: number) => (f.tracks[k] === 22 ? 12 : f.tracks[k]);
  const tracks = f.tracks.map((_, k) => wheels(k));
  const cover = f.cover.slice();
  const height = f.height.slice();
  const house = f.house.slice();
  const wood = f.wood?.slice() ?? null;
  const { houses } = f;
  const nHouses = houses.length / HOUSE_WORDS;
  const hw = (h: number, w: number) => houses[h * HOUSE_WORDS + w];

  const style = (h: number) => hw(h, H.style);
  /** floor space of a house in m2, all floors together */
  const space = (h: number) =>
    idiv(hw(h, H.hl) * hw(h, H.hw) * 4, 1000000) * Math.max(1, hw(h, H.floors));
  const full = new Int32Array(nHouses);
  for (let h = 0; h < nHouses; h++) full[h] = Math.min(4200, 260 + space(h) * 3);
  const hp = full.slice();
  const fallen = new Uint8Array(nHouses);

  // ---------------------------------------------------------------- points and cells
  const at = { x: 0, z: 0 };
  const free = (x: number, z: number, cost: Uint8Array) => cost[cellOf(x, z)] > 0;
  /** Cells that can be come to at all, on foot and on wheels: not a yard walled in all round. */
  const reach = [new Uint8Array(n), new Uint8Array(n)];
  // Found again after every change, some cells a tick, and only then put to use.
  const fresh = [new Uint8Array(n), new Uint8Array(n)];
  const stack = new Int32Array(n);
  let top = 0;
  /** 0 on foot, 1 on wheels, 2 nothing to do */
  let pass = 2;
  const put = (k: number) => {
    if (fresh[pass][k] || !(pass ? tracks : foot)[k]) return;
    fresh[pass][k] = 1;
    stack[top++] = k;
  };
  const refill = () => {
    fresh[pass].fill(0);
    top = 0;
    put(nearest(pass ? tracks : foot, from.x, from.z));
  };
  const flood = () => {
    pass = 0;
    refill();
  };
  const spill = (cells: number) => {
    while (pass < 2 && cells > 0) {
      const cost = pass ? tracks : foot;
      const to = fresh[pass];
      while (top && cells-- > 0) {
        const k = stack[--top];
        const i = k % N;
        if (i > 0 && !to[k - 1] && cost[k - 1]) put(k - 1);
        if (i < N - 1 && !to[k + 1] && cost[k + 1]) put(k + 1);
        if (k >= N && !to[k - N] && cost[k - N]) put(k - N);
        if (k < n - N && !to[k + N] && cost[k + N]) put(k + N);
      }
      if (top) return;
      if (++pass === 2) {
        reach[0].set(fresh[0]);
        reach[1].set(fresh[1]);
      } else refill();
    }
  };
  flood();
  spill(1 << 30);
  /** Sets `at` to the point itself if it can be stood on, else to the nearest that can. */
  const place = (x: number, z: number, cost: Uint8Array) => {
    const lim = HALF - CELL;
    x = x < -lim ? -lim : x > lim ? lim : x;
    z = z < -lim ? -lim : z > lim ? lim : z;
    const ok = cost === tracks ? reach[1] : reach[0];
    if (!ok[cellOf(x, z)]) {
      const k = nearest(ok, x, z, 60);
      x = cellX(k);
      z = cellZ(k);
    }
    at.x = x;
    at.z = z;
  };
  /** Whether one can go straight from one point to another. */
  const clearLine = (x0: number, z0: number, x1: number, z1: number, cost: Uint8Array): boolean => {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const n = idiv(isqrt(dx * dx + dz * dz), 900) + 1;
    for (let i = 1; i <= n; i++)
      if (!free(x0 + idiv(dx * i, n), z0 + idiv(dz * i, n), cost)) return false;
    return true;
  };
  /** Calls for each cell whose middle is in a turned rectangle, in a fixed order. */
  const inBox = (
    x: number,
    z: number,
    yaw: number,
    hwide: number,
    hdeep: number,
    call: (k: number) => void,
  ) => {
    const [sn, cs] = [isin(yaw), icos(yaw)];
    const r = isqrt(hwide * hwide + hdeep * hdeep);
    const i0 = Math.max(0, Math.floor((x - r + HALF) / CELL));
    const i1 = Math.min(N - 1, Math.floor((x + r + HALF) / CELL));
    const j0 = Math.max(0, Math.floor((z - r + HALF) / CELL));
    const j1 = Math.min(N - 1, Math.floor((z + r + HALF) / CELL));
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const k = j * N + i;
        const dx = cellX(k) - x;
        const dz = cellZ(k) - z;
        const ahead = idiv(dx * sn + dz * cs, TRIG_ONE);
        const across = idiv(dx * cs - dz * sn, TRIG_ONE);
        if (Math.abs(ahead) <= hdeep && Math.abs(across) <= hwide) call(k);
      }
  };
  const water = (k: number) => !foot[k] && f.house[k] < 0 && f.height[k] < -30;

  // Which cells each house stands on.
  const under: number[][] = Array.from({ length: nHouses }, () => []);
  for (let k = 0; k < n; k++) if (f.house[k] >= 0) under[f.house[k]].push(k);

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
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) for (const h of homes[j * HN + i]) if (!fallen[h]) out.push(h);
    return out;
  };

  // ---------------------------------------------------------------- ways
  const roads: Road[] = [];
  const jobs: Road[] = [];
  const spare: Way[] = [];
  /** a cell no way ever reaches, in the river if there is one: looking for it takes in the map */
  const shut = (deep: boolean) =>
    foot.findIndex((c, k) => !c && f.house[k] < 0 && (!deep || f.height[k] < -30));
  const river = shut(true);
  const never = river < 0 ? Math.max(0, shut(false)) : river;
  const begin = (r: Road, need: number[]) => {
    const w = startWay(r.tracks ? tracks : foot, r.x, r.z, need, spare.pop());
    if (r.whole) w.need = [never];
    r.next = w;
  };
  const queue = (r: Road, first: boolean) => {
    const i = jobs.indexOf(r);
    if (i >= 0) jobs.splice(i, 1);
    if (first) jobs.unshift(r);
    else jobs.push(r);
  };
  /** A way to a place, for those at the given cells or, with none, from everywhere. */
  const road = (wheels: boolean, x: number, z: number, need?: number[]): Road => {
    const r: Road = { tracks: wheels, x, z, now: null, next: null, whole: !need, stale: null };
    begin(r, need ?? []);
    // The latest order first: those people are waiting for it.
    queue(r, !!need);
    roads.push(r);
    return r;
  };
  const drop = (r: Road | null) => {
    if (!r) return;
    let i = jobs.indexOf(r);
    if (i >= 0) jobs.splice(i, 1);
    i = roads.indexOf(r);
    if (i >= 0) roads.splice(i, 1);
    if (r.now) spare.push(r.now);
    if (r.next) spare.push(r.next);
    r.now = r.next = null;
    if (spare.length > 12) spare.length = 12;
  };
  /** The way as far as it is known: the finished one, or none yet. */
  const known = (r: Road | null): Way | null => r?.now ?? null;
  const work = (cells: number) => {
    spill(cells);
    while (cells > 0 && jobs.length) {
      const r = jobs[0];
      if (r.stale) {
        // Only now, so that a new building does not hold up a tick by starting on all of them.
        if (r.next) spare.push(r.next);
        begin(r, r.stale);
        r.stale = null;
      }
      const w = r.next ?? r.now!;
      cells -= workOn(w, cells) || 1;
      if (!w.done) continue;
      jobs.shift();
      if (r.next) {
        if (r.now) spare.push(r.now);
        r.now = r.next;
        r.next = null;
      }
    }
  };
  /** Somebody has strayed off the part of a way that was worked out: work out more of it. */
  const more = (r: Road, x: number, z: number) => {
    const w = r.now;
    if (!w || !w.left || r.stale) return;
    const k = nearest(w.cost, x, z, 4);
    if (w.need.includes(k)) return;
    w.need.push(k);
    w.done = false;
    if (!jobs.includes(r)) jobs.push(r);
  };
  /** The ground has changed so that ways must be found again. */
  const changed = () => {
    flood();
    for (const r of roads) {
      r.stale = r.now?.need ?? r.next?.need ?? [];
      queue(r, false);
    }
  };
  /** Cells people come to by one way, as distance along it in mm, roughly; -1 when not known. */
  const along = (r: Road, x: number, z: number): number => {
    const w = r.now;
    if (!w) return -1;
    const d = w.d[nearest(w.cost, x, z, 4)];
    return d > 0x3ffffff ? -1 : d * (r.tracks ? 230 : 180);
  };

  // ---------------------------------------------------------------- building and falling
  /** What stood on the cells of a building before it. */
  const kept = new Map<number, number[]>();
  const spot = (kind: BuildingKind, x: number, z: number, yaw: number): boolean => {
    const b = BUILDINGS[kind];
    const work_ = laid(kind);
    let ok = true;
    let lo = 1 << 20;
    let hi = -(1 << 20);
    inBox(x, z, yaw, b.hw + (work_ ? 0 : 900), b.hl + (work_ ? 500 : 900), (k) => {
      // Not on a street, on water or on what stands already.
      if (!foot[k] || house[k] >= 0 || (tracks[k] === 6 && !work_) || height[k] !== f.height[k])
        ok = false;
      lo = Math.min(lo, height[k]);
      hi = Math.max(hi, height[k]);
    });
    // Room to drive between one building and the next.
    if (kept.size && !work_)
      inBox(x, z, yaw, b.hw + 4500, b.hl + 4500, (k) => {
        if (taken.has(k)) ok = false;
      });
    else if (kept.size)
      inBox(x, z, yaw, b.hw, b.hl + 500, (k) => {
        if (taken.has(k)) ok = false;
      });
    if (Math.abs(x) + b.hl > HALF - 6000 || Math.abs(z) + b.hl > HALF - 6000) return false;
    return ok && lo < 1 << 20 && hi - lo < (work_ ? 400 : 240);
  };
  const taken = new Set<number>();
  /** Puts a building's shape on the ground. */
  const stand = (id: number, kind: BuildingKind, x: number, z: number, yaw: number) => {
    const b = BUILDINGS[kind];
    const was: number[] = [];
    inBox(x, z, yaw, b.hw, Math.max(b.hl, 1100), (k) => {
      was.push(k, foot[k], tracks[k], cover[k]);
      taken.add(k);
      if (wood) wood[k] = 0;
      if (kind === 'mines') return;
      if (kind === 'wire') foot[k] = 90;
      else if (kind === 'sandbags') tracks[k] = Math.max(tracks[k], 60);
      else if (!b.solid) {
        tracks[k] = reach[1][k] = 0;
        cover[k] = 90;
      } else {
        foot[k] = tracks[k] = 0;
        reach[0][k] = reach[1][k] = 0;
        house[k] = OWN + id;
      }
    });
    // The lee of it is cover.
    if (kind !== 'wire' && kind !== 'mines')
      inBox(x, z, yaw, b.hw + 2000, b.hl + 2000, (k) => {
        if (taken.has(k) && kind !== 'sandbags') return;
        if (!was.includes(k)) was.push(k, foot[k], tracks[k], cover[k]);
        cover[k] = Math.max(cover[k], kind === 'sandbags' ? 88 : 75);
      });
    kept.set(id, was);
    if (!laid(kind)) changed();
  };
  /** Takes it off again; what is left is no more than rough ground. */
  const clear = (id: number, solid: boolean) => {
    const was = kept.get(id);
    if (!was) return;
    kept.delete(id);
    for (let i = 0; i < was.length; i += 4) {
      const k = was[i];
      foot[k] = was[i + 1];
      tracks[k] = was[i + 2];
      cover[k] = solid ? 80 : was[i + 3];
      if (house[k] === OWN + id) house[k] = -1;
      taken.delete(k);
    }
    if (solid) flood();
  };
  /** A house comes down: a heap that can be climbed over, and is good cover. */
  const fell = (h: number) => {
    fallen[h] = 1;
    hp[h] = 0;
    for (const k of under[h]) {
      if (house[k] !== h) continue;
      house[k] = -1;
      foot[k] = 26;
      tracks[k] = 70;
      cover[k] = 92;
      reach[0][k] = reach[1][k] = 1;
    }
  };

  // ---------------------------------------------------------------- bridges
  /** The shortest crossing from a bank near a point: both ends on land, and the way it runs. */
  const crossing = (
    x: number,
    z: number,
  ): { x0: number; z0: number; x1: number; z1: number; yaw: number } | null => {
    let best: ReturnType<typeof crossing> = null;
    let bl = 170000;
    for (let a = 0; a < 65536; a += 1024) {
      const [sn, cs] = [isin(a), icos(a)];
      let from = -1;
      for (let d = -90000; d < 200000; d += 1000) {
        const px = x + idiv(sn * d, TRIG_ONE);
        const pz = z + idiv(cs * d, TRIG_ONE);
        if (Math.abs(px) > HALF - 8000 || Math.abs(pz) > HALF - 8000) break;
        const k = cellOf(px, pz);
        if (water(k)) {
          if (from < 0 && d > -90000) from = d;
          continue;
        }
        if (from < 0) continue;
        const long = d - from;
        // Of the stretch of water the point is in or next to, the shortest way over.
        if (long > 20000 && long < bl && from < 16000 && d > -16000 && foot[k]) {
          const p = (o: number): [number, number] => [
            x + idiv(sn * o, TRIG_ONE),
            z + idiv(cs * o, TRIG_ONE),
          ];
          // Up each bank to where a vehicle can stand.
          const up = (o: number, by: number): [number, number] | null => {
            for (let i = 0; i < 14; i++) {
              const q = p(o + by * i);
              const c = cellOf(q[0], q[1]);
              if (reach[1][c] && reach[0][c]) return q;
            }
            return null;
          };
          const q0 = up(from - 3000, -1000);
          const q1 = up(d + 2000, 1000);
          if (q0 && q1) {
            bl = long;
            best = { x0: q0[0], z0: q0[1], x1: q1[0], z1: q1[1], yaw: a };
          }
        }
        from = -1;
        if (d > 16000) break;
      }
    }
    return best;
  };
  const lay = (id: number, x: number, z: number, yaw: number, half: number) => {
    const was: number[] = [];
    inBox(x, z, yaw, 3600, half, (k) => {
      if (foot[k] && tracks[k]) return;
      was.push(k, foot[k], tracks[k]);
      // A landing on the bank keeps the height of the ground.
      if (water(k)) height[k] = DECK;
      foot[k] = 10;
      tracks[k] = 8;
    });
    decks.set(id, was);
    changed();
  };
  const decks = new Map<number, number[]>();
  const sink = (id: number) => {
    const was = decks.get(id) ?? [];
    for (let i = 0; i < was.length; i += 3) {
      const k = was[i];
      foot[k] = was[i + 1];
      tracks[k] = was[i + 2];
      height[k] = f.height[k];
    }
    decks.delete(id);
    changed();
  };

  // ---------------------------------------------------------------- saved and read back
  const rows = [
    [foot, (k: number) => f.foot[k]],
    [tracks, wheels],
    [cover, (k: number) => f.cover[k]],
    [height, (k: number) => f.height[k]],
    [house, (k: number) => f.house[k]],
    ...(wood ? [[wood, (k: number) => f.wood![k]] as const] : []),
    [hp, (k: number) => full[k]],
    [fallen, () => 0],
  ] as const;
  /** `exact`: with every way as far as it is worked out, for tests; else they are found again. */
  const keep = (exact: boolean) => ({
    rows: rows.map(([row, was]) => changes(row, was)),
    kept,
    taken,
    decks,
    roads,
    jobs,
    exact: exact ? { reach, fresh, stack: stack.slice(0, top), pass } : null,
  });
  /** What is written in the place of a way or of the road that has it. */
  const swap = (o: object, exact: boolean): object => {
    if ('ring' in o) return { ...o, cost: (o as Way).cost === foot ? 0 : 1 };
    if (exact || !('stale' in o)) return o;
    const r = o as Road;
    return { ...r, now: null, next: null, stale: r.stale ?? r.now?.need ?? r.next?.need ?? [] };
  };
  const put_ = (o: ReturnType<typeof keep>) => {
    if (o.rows.length !== rows.length) throw new Error('another map');
    rows.forEach(([row, was], i) => change(row, was, o.rows[i]));
    for (const [to, by] of [
      [kept, o.kept],
      [decks, o.decks],
    ]) {
      to.clear();
      for (const [k, v] of by) to.set(k, v);
    }
    taken.clear();
    for (const k of o.taken) taken.add(k);
    roads.length = jobs.length = 0;
    roads.push(...o.roads);
    if (o.exact) {
      jobs.push(...o.jobs);
      for (const r of roads)
        for (const w of [r.now, r.next])
          if (w) w.cost = (w.cost as unknown as number) ? tracks : foot;
      for (const i of [0, 1]) {
        reach[i].set(o.exact.reach[i]);
        fresh[i].set(o.exact.fresh[i]);
      }
      stack.set(o.exact.stack);
      ({ pass } = o.exact);
      top = o.exact.stack.length;
      return;
    }
    // All of them now, before anybody takes a step.
    jobs.push(...roads);
    flood();
    work(1 << 30);
    while (jobs.length) work(1 << 30);
  };

  return {
    keep,
    swap,
    put: put_,
    foot,
    tracks,
    cover,
    height,
    house,
    wood,
    nHouses,
    hw,
    style,
    space,
    hp,
    full,
    fallen,
    housesBy,
    at,
    free,
    clearLine,
    place,
    inBox,
    water,
    /** whether there is anything to lay a bridge over */
    wet: river >= 0,
    road,
    drop,
    known,
    work,
    more,
    along,
    spot,
    stand,
    clear,
    fell,
    crossing,
    lay,
    sink,
    /** the height of the ground, in mm */
    cellOf,
    up: (x: number, z: number) => height[cellOf(x, z)] * 10,
  };
}
