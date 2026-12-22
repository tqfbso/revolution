// The fight for the bridge: two rifle companies with their carriers and a tank company against
// the garrison of the old town. You give companies a task and a place; squads, crews and single
// men work out the rest. This is the scene's own small battle, run in one browser only: the full
// game's rules will be written for lockstep in src/sim.
import { GN, WATER, type House, type Town } from './town';
import { cell, field, step, type Ways } from './ways';

export const TICK = 1 / 20;

export type Company = 'A' | 'B' | 'C';
export type Task = 'attack' | 'support' | 'hold' | 'back';
export interface Order {
  task: Task;
  x: number;
  z: number;
  /** once the first company is over, go on to here */
  then?: { x: number; z: number };
}

export interface Man {
  id: number;
  side: 0 | 1;
  squad: Squad;
  x: number;
  z: number;
  px: number;
  pz: number;
  yaw: number;
  speed: number;
  /** 0 fighting, 1 out of it */
  down: number;
  fell: number;
  back: boolean;
  /** 0 steady to 1 flat on his face */
  fear: number;
  low: boolean;
  house: House | null;
  spot: number;
  target: Man | Car | null;
  scan: number;
  wait: number;
  shots: number;
  gap: number;
  rounds: number;
  /** time of his last shot, and of being last seen by the other side */
  fired: number;
  seen: number;
  reload: number;
  tube: number;
  rockets: number;
  mg: boolean;
  team: 0 | 1;
  kit: number;
  seed: number;
  goX: number;
  goZ: number;
  going: boolean;
  cover: number;
}

export interface Squad {
  id: number;
  side: 0 | 1;
  company: Company | 'E';
  men: Man[];
  delay: number;
  turn: number;
  phase: number;
  will: number;
  broken: boolean;
  there: boolean;
  slotX: number;
  slotZ: number;
  contact: number;
  fallback: House[];
}

export interface Car {
  id: number;
  side: 0 | 1;
  company: Company | 'E';
  kind: 'tank' | 'ifv' | 'lorry';
  x: number;
  z: number;
  px: number;
  pz: number;
  yaw: number;
  pyaw: number;
  speed: number;
  turret: number;
  lift: number;
  hp: number;
  dead: number;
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
  kick: number;
  delay: number;
  aimed: number;
}

export const isCar = (t: Man | Car): t is Car => 'hp' in t;

/** What the battle tells the rest of the game about. */
export interface Out {
  shot(
    m: Man,
    x: number,
    y: number,
    z: number,
    tx: number,
    ty: number,
    tz: number,
    trace: boolean,
  ): void;
  strike(x: number, y: number, z: number, wall: boolean, big: number): void;
  gun(c: Car, x: number, y: number, z: number, tx: number, ty: number, tz: number): void;
  rocket(m: Man, x: number, y: number, z: number, tx: number, ty: number, tz: number): void;
  hole(
    h: House,
    x: number,
    y: number,
    z: number,
    nx: number,
    nz: number,
    r: number,
    soot: number,
  ): void;
  blast(x: number, y: number, z: number, r: number): void;
  smoke(x: number, z: number, seconds: number): void;
  shell(x: number, z: number, seconds: number): void;
  knocked(c: Car): void;
  fell(m: Man): void;
  say(who: Company | 'M' | 'H', what: string): void;
}

interface Screen {
  x: number;
  z: number;
  from: number;
  until: number;
}
interface Later {
  at: number;
  run(): void;
}

export const SQUARE = { x: 20, z: -215 };
/** the roundabout where the bridge road meets the town */
export const NORTH = { x: 90, z: -95 };
/** the two ends of the bridge */
export const HEAD = { x: 43, z: -25 };
export const SOUTH = { x: -35, z: 82 };
const LIMIT = 460;

export type Battle = ReturnType<typeof battle>;

export function battle(town: Town, w: Ways, trunks: readonly number[], out: Out, seed = 1) {
  let s0 = seed * 7919 + 13;
  const rnd = () => {
    s0 = (s0 + 0x6d2b79f5) | 0;
    let t = Math.imul(s0 ^ (s0 >>> 15), 1 | s0);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const span = (a: number, b: number) => a + rnd() * (b - a);

  // Only the ground round the fight counts: keeps the way-finding quick.
  const foot = w.foot.slice();
  const tracks = w.tracks.slice();
  for (let k = 0; k < GN * GN; k++) {
    const x = (k % GN) * 2 - 720;
    const z = Math.floor(k / GN) * 2 - 720;
    if (Math.abs(x) > LIMIT || Math.abs(z) > LIMIT) foot[k] = tracks[k] = 0;
  }
  // Courtyards nobody can get into are no place to send anyone.
  for (const cost of [foot, tracks]) {
    const from = field(cost, SOUTH.x, SOUTH.z);
    for (let k = 0; k < GN * GN; k++) if (from[k] === Infinity) cost[k] = 0;
  }
  const trees = new Uint8Array(GN * GN);
  for (let i = 0; i < trunks.length; i += 2) trees[cell(trunks[i], trunks[i + 1])] = 1;

  const men: Man[] = [];
  const cars: Car[] = [];
  const squads: Squad[] = [];
  const screens: Screen[] = [];
  const later: Later[] = [];
  const orders = new Map<Company | 'E', Order>();
  const paths = new Map<string, Float32Array>();
  let now = 0;
  let live = false;
  let over: 'won' | 'lost' | null = null;
  const said = new Map<string, number>();
  const say = (who: Company | 'M' | 'H', what: string, every = 1e9) => {
    const k = who + what;
    if (now - (said.get(k) ?? -1e9) < every) return;
    said.set(k, now);
    out.say(who, what);
  };

  // ---------------------------------------------------------------- raising the companies
  const free = (x: number, z: number, cost = foot): boolean => cost[cell(x, z)] > 0;
  const place = (x: number, z: number, cost = foot): [number, number] => {
    for (let r = 0; r < 30; r += 1)
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * 6.283 + r;
        const px = x + Math.cos(a) * r;
        const pz = z + Math.sin(a) * r;
        if (free(px, pz, cost)) return [px, pz];
      }
    return [x, z];
  };
  const squad = (
    side: 0 | 1,
    company: Company | 'E',
    x: number,
    z: number,
    n: number,
    yaw: number,
    house: House | null = null,
  ): Squad => {
    const q: Squad = {
      id: squads.length,
      side,
      company,
      men: [],
      delay: 0,
      turn: rnd() * 4,
      phase: 0,
      will: 1,
      broken: false,
      there: true,
      slotX: x,
      slotZ: z,
      contact: -99,
      fallback: [],
    };
    for (let i = 0; i < n; i++) {
      const [px, pz] = house
        ? [house.x, house.z]
        : place(
            x + ((i % 2) - 0.5) * 3.4 + span(-0.5, 0.5) + Math.sin(yaw) * -i * 1.9,
            z + Math.cos(yaw) * -i * 1.9 + span(-0.5, 0.5),
          );
      const mg = i === 2;
      const at = i === 5;
      // parts: 1 rifle, 2 machine gun, 3 launcher, 4 pack, 5 launcher on the back, 6 radio, 7 goggles, 8 pouches
      let kit = mg ? 1 << 2 : 1 << 1;
      if (i === 0) kit |= 1 << 6;
      if (at) kit |= 1 << 5;
      else if (i % 3 === 1 || mg) kit |= 1 << 4;
      if (rnd() < 0.4) kit |= 1 << 7;
      if (rnd() < 0.6) kit |= 1 << 8;
      const m: Man = {
        id: men.length,
        side,
        squad: q,
        x: px,
        z: pz,
        px,
        pz,
        yaw: yaw + span(-0.4, 0.4),
        speed: 0,
        down: 0,
        fell: 0,
        back: false,
        fear: 0,
        low: false,
        house,
        spot: i,
        target: null,
        scan: rnd(),
        wait: rnd() * 2,
        shots: 0,
        gap: 0,
        rounds: mg ? 90 : 28,
        fired: -99,
        seen: -99,
        reload: 0,
        tube: 0,
        rockets: at ? (side ? 3 : 2) : 0,
        mg,
        team: i % 2 ? 1 : 0,
        kit,
        seed: rnd(),
        goX: px,
        goZ: pz,
        going: false,
        cover: 0,
      };
      q.men.push(m);
      men.push(m);
    }
    squads.push(q);
    return q;
  };
  const car = (
    side: 0 | 1,
    company: Company | 'E',
    kind: Car['kind'],
    x: number,
    z: number,
    yaw: number,
  ): Car => {
    const [px, pz] = place(x, z, tracks);
    const c: Car = {
      id: cars.length,
      side,
      company,
      kind,
      x: px,
      z: pz,
      px,
      pz,
      yaw,
      pyaw: yaw,
      speed: 0,
      turret: 0,
      lift: 0,
      hp: kind === 'tank' ? 3 : 1.4,
      dead: 0,
      target: null,
      scan: rnd(),
      wait: span(0, 2),
      shots: 0,
      gap: 0,
      fired: -99,
      seen: -99,
      slotX: px,
      slotZ: pz,
      there: true,
      kick: 0,
      delay: 0,
      aimed: 0,
    };
    cars.push(c);
    return c;
  };

  // The approach road, from the bridge southward, as places along it.
  const south = field(tracks, SOUTH.x, SOUTH.z);
  const road: [number, number][] = [];
  {
    const p = { x: -150, z: 440 };
    [p.x, p.z] = place(p.x, p.z, tracks);
    const d = { x: 0, z: 0 };
    for (let i = 0; i < 900 && step(south, p.x, p.z, d); i++) {
      p.x += d.x;
      p.z += d.z;
      if (i % 3 === 0) road.push([p.x, p.z]);
      if (Math.hypot(p.x - SOUTH.x, p.z - SOUTH.z) < 4) break;
    }
    road.reverse();
  }
  const along = (m: number): [number, number, number] => {
    const i = Math.min(road.length - 2, Math.max(0, Math.round(m / 3)));
    const [x, z] = road[i];
    const [ax, az] = road[Math.max(0, i - 2)];
    const [bx, bz] = road[Math.min(road.length - 1, i + 2)];
    return [x, z, Math.atan2(ax - bx, az - bz)];
  };
  for (let i = 0; i < 4; i++) {
    const [x, z, a] = along(14 + i * 17);
    car(0, 'A', 'ifv', x, z, a);
  }
  for (let i = 0; i < 6; i++) {
    const [x, z, a] = along(6 + i * 13);
    const o = i % 2 ? 7 : -7;
    squad(0, 'A', x + Math.cos(a) * o, z - Math.sin(a) * o, 8, a);
  }
  for (let i = 0; i < 5; i++) {
    const [x, z, a] = along(92 + i * 17);
    car(0, 'C', 'tank', x, z, a);
  }
  const west = { x: -165, z: 62 };
  for (let i = 0; i < 4; i++) car(0, 'B', 'ifv', west.x - i * 15, west.z + 26 + i * 6, 2.6);
  for (let i = 0; i < 6; i++) squad(0, 'B', west.x - i * 12, west.z + (i % 2) * 12, 8, 2.7);
  for (let i = 0; i < 3; i++) {
    const [x, z, a] = along(205 + i * 16);
    car(0, 'C', 'lorry', x, z, a);
  }

  // The garrison: the houses that look down the bridge, then the ones round the square.
  const near = town.houses.filter(
    (h) =>
      h.style !== 9 &&
      h.style !== 8 &&
      h.hl > 3.5 &&
      h.floors > 0 &&
      Math.hypot(h.x - 60, h.z + 170) < 300 &&
      h.z < -60,
  );
  const score = (h: House) =>
    Math.min(Math.hypot(h.x - NORTH.x, h.z - NORTH.z), Math.hypot(h.x + 20, h.z + 130) * 1.1) -
    h.floors * 6;
  const front = [...near]
    .sort((a, b) => score(a) - score(b))
    .filter((h) => Math.hypot(h.x - NORTH.x, h.z - NORTH.z) > 34);
  const line: House[] = [];
  for (const h of front)
    if (line.length < 8 && line.every((o) => Math.hypot(o.x - h.x, o.z - h.z) > 21)) line.push(h);
  const deep: House[] = [];
  for (const h of [...near].sort(
    (a, b) =>
      Math.hypot(a.x - SQUARE.x, a.z - SQUARE.z) - Math.hypot(b.x - SQUARE.x, b.z - SQUARE.z),
  ))
    if (
      deep.length < 6 &&
      !line.includes(h) &&
      deep.every((o) => Math.hypot(o.x - h.x, o.z - h.z) > 24)
    )
      deep.push(h);
  line.forEach((h, i) => {
    const q = squad(1, 'E', h.x, h.z, i < 4 ? 7 : 6, 0, h);
    q.fallback = [...deep]
      .sort((a, b) => Math.hypot(a.x - h.x, a.z - h.z) - Math.hypot(b.x - h.x, b.z - h.z))
      .slice(0, 1);
  });
  deep.slice(0, 3).forEach((h) => squad(1, 'E', h.x, h.z, 6, 0, h));
  // Two groups outside, behind what the bank gives them.
  squad(1, 'E', NORTH.x - 34, NORTH.z - 8, 5, -2.5);
  squad(1, 'E', NORTH.x + 26, NORTH.z - 14, 5, -2.5);
  const reserve = [
    car(1, 'E', 'ifv', 10, -330, 0),
    car(1, 'E', 'tank', 34, -352, 0),
    car(1, 'E', 'tank', 96, -330, 0),
  ];

  // ---------------------------------------------------------------- orders
  const path = (kind: 'f' | 't', x: number, z: number): Float32Array => {
    const k = `${kind}${Math.round(x / 4)},${Math.round(z / 4)}`;
    let f = paths.get(k);
    if (!f) {
      if (paths.size > 12) paths.delete(paths.keys().next().value!);
      paths.set(k, (f = field(kind === 'f' ? foot : tracks, x, z)));
    }
    return f;
  };
  const order = (co: Company | 'E', o: Order) => {
    orders.set(co, o);
    const mine = squads.filter((q) => q.company === co && !q.broken && q.men.some((m) => !m.down));
    // Spread them round the place, each squad a share of the front.
    const face = Math.atan2(SQUARE.x - o.x, SQUARE.z - o.z - 0.01);
    const across = [Math.cos(face), -Math.sin(face)];
    mine.forEach((q, i) => {
      if (o.task === 'hold') {
        const lead = q.men.find((m) => !m.down)!;
        q.slotX = lead.x;
        q.slotZ = lead.z;
        q.there = true;
        return;
      }
      const row = Math.floor(i / 3);
      const c = (i % 3) - 1;
      const g = o.task === 'support' ? 17 : 15;
      [q.slotX, q.slotZ] = place(
        o.x + across[0] * c * g - Math.sin(face) * row * 13,
        o.z + across[1] * c * g - Math.cos(face) * row * 13,
      );
      q.there = false;
      q.delay = now + i * (o.task === 'attack' ? 2.2 : 0.8);
      for (const m of q.men) m.going = false;
    });
    const wheels = cars.filter((c) => c.company === co && !c.dead && c.kind !== 'lorry');
    wheels.forEach((c, i) => {
      if (o.task === 'hold') {
        c.there = true;
        c.slotX = c.x;
        c.slotZ = c.z;
        return;
      }
      const k = i - (wheels.length - 1) / 2;
      [c.slotX, c.slotZ] = place(
        o.x + across[0] * k * 12 - Math.sin(face) * 6,
        o.z + across[1] * k * 12 - Math.cos(face) * 6,
        tracks,
      );
      c.there = false;
      c.delay = now + i * 1.2;
    });
  };

  // ---------------------------------------------------------------- seeing and shooting
  const eye = (m: Man, tx: number, tz: number): [number, number, number, number, number] => {
    if (m.house) {
      const h = m.house;
      // The wall that faces him, a window along it, a floor.
      const dx = tx - h.x;
      const dz = tz - h.z;
      const l = dx * h.c + dz * h.s;
      const v = -dx * h.s + dz * h.c;
      const long = Math.abs(v) / h.hw > Math.abs(l) / h.hl;
      const half = long ? h.hl : h.hw;
      const n = Math.max(1, Math.floor((2 * half) / 2.8));
      const at = ((((m.spot * 5 + 2) % n) + 0.5) / n - 0.5) * 2 * half;
      const s = long ? Math.sign(v) || 1 : Math.sign(l) || 1;
      const L = long ? at : s * h.hl;
      const V = long ? s * h.hw : at;
      const f = (m.spot * 3 + 1) % Math.max(1, h.floors);
      return [
        h.x + L * h.c - V * h.s,
        h.base + f * h.floorH + 1.5,
        h.z + L * h.s + V * h.c,
        long ? -s * h.s : s * h.c,
        long ? s * h.c : s * h.s,
      ];
    }
    const y = town.height(m.x, m.z) + (m.low ? 0.35 : 1.15);
    return [m.x, y, m.z, 0, 0];
  };
  /** 0 blocked, else how clear the view is */
  const sight = (
    ax: number,
    az: number,
    bx: number,
    bz: number,
    ha: House | null,
    hb: House | null,
  ): number => {
    const dx = bx - ax;
    const dz = bz - az;
    const l = Math.hypot(dx, dz);
    const n = Math.ceil(l / 1.9);
    for (let i = 1; i < n; i++) {
      const id = town.houseAt(ax + (dx * i) / n, az + (dz * i) / n);
      if (id >= 0 && id !== ha?.id && id !== hb?.id) return 0;
    }
    let clear = 1;
    for (const s of screens) {
      if (now < s.from || now > s.until) continue;
      const t = Math.max(0, Math.min(1, ((s.x - ax) * dx + (s.z - az) * dz) / (l * l || 1)));
      const d = Math.hypot(ax + dx * t - s.x, az + dz * t - s.z);
      if (d < 11) clear *= 0.12;
    }
    return clear;
  };
  const aimOf = (t: Man | Car, fx: number, fz: number): [number, number, number] => {
    if (isCar(t)) return [t.x, town.height(t.x, t.z) + 1.3, t.z];
    const e = eye(t, fx, fz);
    return [e[0], e[1], e[2]];
  };
  const alive = (t: Man | Car | null): t is Man | Car => !!t && (isCar(t) ? !t.dead : !t.down);
  const known = (side: number, t: Man | Car) => (side === 1 ? true : now - t.seen < 9);

  const hurt = (m: Man, fx: number, fz: number) => {
    if (m.down) return;
    m.down = 1;
    m.fell = now;
    m.speed = 0;
    const a = Math.atan2(fx - m.x, fz - m.z);
    m.back = Math.cos(a - m.yaw) > 0;
    m.squad.will -= 0.55 / m.squad.men.length + 0.04;
    for (const o of m.squad.men) o.fear = Math.min(1, o.fear + 0.22);
    out.fell(m);
  };
  const scare = (m: Man, k: number) => {
    m.fear = Math.min(1, m.fear + k * (m.house ? 0.6 : 1));
    m.squad.contact = now;
    m.squad.will -= k * (m.side ? 0.034 : 0.004);
  };
  const smash = (c: Car, k: number) => {
    if (c.dead) return;
    c.hp -= k;
    c.seen = now;
    if (c.hp > 0) return;
    c.dead = now;
    c.speed = 0;
    out.knocked(c);
    if (c.side === 0 && c.company !== 'E') say(c.company, 'lost', 25);
    else if (c.kind === 'tank') say('C', 'kill', 10);
  };
  /** Metal and blast at a point: outdoors by distance, indoors only through a hit on that house. */
  const burst = (x: number, z: number, r: number, k: number, fx: number, fz: number) => {
    for (const m of men) {
      if (m.down || m.house) continue;
      const d = Math.hypot(m.x - x, m.z - z);
      if (d > r * 3) continue;
      if (d < r && rnd() < k * (1 - d / r) * (m.low ? 0.45 : 1) * (1 - m.cover * 0.5))
        hurt(m, fx, fz);
      else scare(m, 0.6 * (1 - d / (r * 3)) + 0.1);
    }
  };
  const breach = (
    h: House,
    x: number,
    y: number,
    z: number,
    nx: number,
    nz: number,
    r: number,
    soot: number,
    k: number,
    fear: number,
    fx: number,
    fz: number,
  ) => {
    out.hole(h, x, y, z, nx, nz, r, soot);
    for (const m of men)
      if (!m.down && m.house === h) {
        const e = eye(m, fx, fz);
        const d = Math.hypot(e[0] - x, e[1] - y, e[2] - z);
        if (rnd() < k * Math.max(0.15, 1 - d / 9)) hurt(m, fx, fz);
        else scare(m, fear);
      }
  };

  const pick = (
    side: 0 | 1,
    x: number,
    z: number,
    h: House | null,
    reach: number,
    car_: boolean,
    tube: boolean,
  ): Man | Car | null => {
    let best: Man | Car | null = null;
    let bs = 1e9;
    for (const c of cars) {
      if (c.side === side || c.dead || c.kind === 'lorry' || !known(side, c)) continue;
      if (!car_ && !tube) continue;
      const d = Math.hypot(c.x - x, c.z - z);
      if (d > reach) continue;
      const s = d * (c.kind === 'tank' ? 0.35 : 0.5) + rnd() * 20;
      if (s < bs && sight(x, z, c.x, c.z, h, null) > 0.4) {
        bs = s;
        best = c;
      }
    }
    if (tube) return best;
    // A few likely men, not all of them: nobody sees the whole field.
    const n = men.length;
    const from = Math.floor(rnd() * n);
    let looked = 0;
    for (let i = 0; i < n && looked < 9; i++) {
      const m = men[(from + i) % n];
      if (m.side === side || m.down || !known(side, m)) continue;
      const d = Math.hypot(m.x - x, m.z - z);
      if (d > reach) continue;
      looked++;
      const s = d * (m.house ? 1 : 0.7) * (now - m.fired < 3 ? 0.7 : 1) + rnd() * 40;
      if (s >= bs) continue;
      if (sight(x, z, m.x, m.z, h, m.house) > (h ? 0.3 : 0.2)) {
        bs = s;
        best = m;
      }
    }
    return best;
  };

  const bullet = (m: Man, t: Man | Car, last: boolean) => {
    const [tx, ty, tz] = aimOf(t, m.x, m.z);
    const [x, y, z, nx, nz] = eye(m, tx, tz);
    const d = Math.hypot(tx - x, tz - z);
    m.fired = now;
    m.seen = now;
    const miss = 0.35 + d * 0.011 * (1 + m.fear);
    const ex = tx + span(-miss, miss);
    const ey = ty + span(-miss, miss) * 0.6;
    const ez = tz + span(-miss, miss);
    out.shot(
      m,
      x + nx * 0.2,
      y,
      z + nz * 0.2,
      ex,
      ey,
      ez,
      m.mg ? m.rounds % 3 === 0 : m.rounds % 4 === 0,
    );
    const wall = !isCar(t) && !!t.house;
    if (rnd() < 0.5)
      out.strike(ex, wall ? ey : town.height(ex, ez) + 0.05, ez, wall || isCar(t), m.mg ? 1.2 : 1);
    if (isCar(t)) return;
    const near_ = m.mg ? 0.05 : 0.028;
    scare(t, near_);
    if (!t.house)
      for (const o of t.squad.men)
        if (o !== t && !o.down && Math.hypot(o.x - t.x, o.z - t.z) < 5) scare(o, near_ * 0.5);
    const open = t.house ? 0.3 : (t.low ? 0.32 : 1) * (1 - t.cover * 0.6);
    if (
      last &&
      rnd() <
        (m.side ? 0.024 : 0.045) *
          open *
          Math.min(2, 90 / (d + 15)) *
          (1 - m.fear * 0.7) *
          (m.mg ? 1.7 : 1)
    )
      hurt(t, m.x, m.z);
  };

  const rocket = (m: Man, t: Car) => {
    const [tx, ty, tz] = aimOf(t, m.x, m.z);
    const [x, y, z, nx, nz] = eye(m, tx, tz);
    const d = Math.hypot(tx - x, tz - z);
    const hit = rnd() < Math.max(0.15, 0.6 - d / 380) * (1 - m.fear * 0.6);
    const ex = tx + (hit ? 0 : span(-5, 5));
    const ez = tz + (hit ? 0 : span(-5, 5));
    m.seen = m.fired = now;
    out.rocket(m, x + nx * 0.4, y + 0.2, z + nz * 0.4, ex, hit ? ty : town.height(ex, ez), ez);
    later.push({
      at: now + d / 140,
      run() {
        out.blast(ex, hit ? ty - 0.4 : town.height(ex, ez), ez, 0.55);
        burst(ex, ez, 3, 0.4, m.x, m.z);
        if (hit) smash(t, t.kind === 'tank' ? span(0.4, 1.3) : span(0.6, 1.5));
      },
    });
    if (t.side === 0 && t.company !== 'E') say(t.company, 'rocket', 22);
  };

  const gun = (c: Car, t: Man | Car) => {
    const [tx, ty, tz] = aimOf(t, c.x, c.z);
    const y = town.height(c.x, c.z) + (c.kind === 'tank' ? 2.1 : 2.2);
    const a = c.yaw + c.turret;
    const L = c.kind === 'tank' ? 6.4 : 3.2;
    const mx = c.x + Math.sin(a) * L;
    const mz = c.z + Math.cos(a) * L;
    const d = Math.hypot(tx - c.x, tz - c.z);
    const big = c.kind === 'tank';
    const spread = big ? 0.5 : 0.35 + d * 0.0035;
    const ex = tx + span(-spread, spread);
    const ey = ty + span(-spread, spread) * 0.7;
    const ez = tz + span(-spread, spread);
    c.fired = c.seen = now;
    c.kick = 1;
    out.gun(c, mx, y, mz, ex, ey, ez);
    const last = c.shots === 0;
    later.push({
      at: now + d / (big ? 900 : 700),
      run() {
        if (isCar(t)) {
          if (rnd() < (big ? 0.7 : 0.6)) {
            out.strike(ex, ey, ez, false, big ? 5 : 2);
            smash(t, big ? span(0.9, 2) : t.kind === 'tank' ? 0.02 : 0.22);
          } else out.blast(ex, town.height(ex, ez), ez, big ? 0.8 : 0.3);
          return;
        }
        if (t.house) {
          const h = t.house;
          const e = eye(t, c.x, c.z);
          if (big) breach(h, ex, ey, ez, e[3], e[4], span(1.25, 1.9), 1, 0.42, 0.75, c.x, c.z);
          else {
            out.strike(ex, ey, ez, true, 2.2);
            if (last) breach(h, ex, ey, ez, e[3], e[4], span(0.45, 0.8), 0.4, 0.13, 0.3, c.x, c.z);
            else scare(t, 0.12);
          }
        } else {
          const gy = town.height(ex, ez);
          if (big) out.blast(ex, gy, ez, 1);
          else out.strike(ex, gy + 0.1, ez, false, 2.4);
          burst(ex, ez, big ? 6 : 2.4, big ? 0.5 : 0.22, c.x, c.z);
        }
      },
    });
  };

  // ---------------------------------------------------------------- moving
  const dir = { x: 0, z: 0 };
  const turn = (a: number, b: number, k: number) => {
    let d = b - a;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    return a + Math.max(-k, Math.min(k, d));
  };
  const coverAt = (x: number, z: number): number => {
    const k = cell(x, z);
    for (const o of [1, -1, GN, -GN]) if (town.house[k + o] >= 0) return 1;
    if (trees[k] || trees[k + 1] || trees[k - 1]) return 0.6;
    if (town.onBridge(x, z) && !town.onBridge(x, z, -2.2)) return 0.85;
    for (const c of cars)
      if (Math.abs(c.x - x) < 5 && Math.abs(c.z - z) < 5 && Math.hypot(c.x - x, c.z - z) < 4.6)
        return 0.7;
    return 0;
  };
  const shelter = (m: Man, r: number) => {
    let best = coverAt(m.x, m.z) - 0.05;
    for (let i = 0; i < 12; i++) {
      const a = rnd() * 6.283;
      const d = 1 + rnd() * r;
      const x = m.x + Math.cos(a) * d;
      const z = m.z + Math.sin(a) * d;
      if (!free(x, z)) continue;
      let taken = false;
      for (const o of m.squad.men)
        if (o !== m && !o.down && Math.hypot(o.goX - x, o.goZ - z) < 1.5) taken = true;
      if (taken) continue;
      const s = coverAt(x, z) - d * 0.03;
      if (s > best) {
        best = s;
        m.goX = x;
        m.goZ = z;
        m.going = true;
      }
    }
  };
  const go = (m: Man, dx: number, dz: number, v: number) => {
    // Keep off each other and out of the way of vehicles.
    let ax = dx * v;
    let az = dz * v;
    for (const o of men) {
      if (o === m || o.down || o.house) continue;
      const ex = m.x - o.x;
      const ez = m.z - o.z;
      if (ex > 1.7 || ex < -1.7 || ez > 1.7 || ez < -1.7) continue;
      const d = Math.hypot(ex, ez) || 0.01;
      if (d < 1.7) {
        ax += (ex / d) * (1.7 - d) * 1.5;
        az += (ez / d) * (1.7 - d) * 1.5;
      }
    }
    for (const c of cars) {
      const ex = m.x - c.x;
      const ez = m.z - c.z;
      if (Math.abs(ex) > 5 || Math.abs(ez) > 5) continue;
      const f = ex * Math.sin(c.yaw) + ez * Math.cos(c.yaw);
      const s = ex * Math.cos(c.yaw) - ez * Math.sin(c.yaw);
      if (Math.abs(f) > 4.4 || Math.abs(s) > 2.4) continue;
      const k = Math.sign(s) || 1;
      ax += Math.cos(c.yaw) * k * 2.6;
      az -= Math.sin(c.yaw) * k * 2.6;
    }
    const nx = m.x + ax * TICK;
    const nz = m.z + az * TICK;
    if (free(nx, nz)) {
      m.x = nx;
      m.z = nz;
    } else if (free(nx, m.z)) m.x = nx;
    else if (free(m.x, nz)) m.z = nz;
    else if (!free(m.x, m.z)) [m.x, m.z] = place(m.x, m.z);
    const l = Math.hypot(ax, az);
    m.speed = Math.min(l, v + 0.3);
    if (l > 0.3) m.yaw = turn(m.yaw, Math.atan2(ax, az), 7 * TICK);
  };

  const manStep = (m: Man) => {
    m.px = m.x;
    m.pz = m.z;
    if (m.down) return;
    const q = m.squad;
    m.fear = Math.max(0, m.fear - TICK * (m.side ? 0.085 : 0.11));
    if (m.reload > 0) m.reload -= TICK;
    if (m.tube > 0) {
      m.tube -= TICK;
      if (m.tube <= 0.9 && m.tube + TICK > 0.9 && alive(m.target) && isCar(m.target))
        rocket(m, m.target);
      return;
    }
    const o = orders.get(q.company);
    const contact = now - q.contact < 6;
    let v = 0;
    dir.x = dir.z = 0;
    // Where to, and how.
    if (!m.house) {
      const pinned = m.fear > 0.72;
      const mine = Math.floor(q.turn / 5.5) % 2 === m.team;
      const bound = !contact || mine || q.broken;
      if (m.going) {
        const dx = m.goX - m.x;
        const dz = m.goZ - m.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.5) m.going = false;
        else {
          dir.x = dx / d;
          dir.z = dz / d;
          v = pinned ? 0.42 : contact ? 3.3 : 1.7;
        }
      } else if (!q.there && now > q.delay && !pinned && bound && (o || q.broken)) {
        const tx = q.slotX + ((m.spot % 4) - 1.5) * 3.2;
        const tz = q.slotZ + (Math.floor(m.spot / 4) - 0.5) * 4;
        const d = Math.hypot(tx - m.x, tz - m.z);
        if (d < 2) {
          v = 0;
        } else {
          const far = d > 34 || q.broken;
          const ok =
            far &&
            step(path('f', q.broken ? q.slotX : o!.x, q.broken ? q.slotZ : o!.z), m.x, m.z, dir);
          if (!ok) {
            dir.x = (tx - m.x) / d;
            dir.z = (tz - m.z) / d;
          }
          // Files on either side of the road, not a crowd in the middle.
          if (ok) {
            const s = (m.spot % 2 ? 1 : -1) * (0.16 + (m.spot % 3) * 0.05);
            const { x, z } = dir;
            dir.x = x - z * s;
            dir.z = z + x * s;
          }
          v = q.broken || contact ? 3.4 : o!.task === 'attack' ? 3.2 : 1.7;
          v *= 0.94 + m.seed * 0.12;
        }
      }
      if (v === 0 && contact && !m.going && rnd() < 0.02 && coverAt(m.x, m.z) < 0.5) shelter(m, 6);
      m.low = m.fear > 0.5 || (v === 0 && contact && m.cover < 0.5 && m.seed > 0.55);
      if (v > 0) {
        if (m.low && !pinned) m.low = false;
        go(m, dir.x, dir.z, v);
      } else {
        m.speed = 0;
        if (free(m.x, m.z)) go(m, 0, 0, 0);
        m.speed = 0;
      }
      m.cover = coverAt(m.x, m.z);
    }
    // Shooting.
    if (!live || now < 5) return;
    m.scan -= TICK;
    if (m.scan <= 0) {
      m.scan = span(0.8, 1.8);
      const reach = m.side ? (m.house ? 270 : 200) : m.mg ? 340 : 280;
      if (m.rockets > 0 && now > m.wait && m.fear < 0.6) {
        const t = pick(m.side, m.x, m.z, m.house, 185, false, true);
        if (t && rnd() < 0.3) {
          m.target = t;
          m.rockets--;
          m.tube = 2.4;
          m.yaw = Math.atan2(t.x - m.x, t.z - m.z);
          return;
        }
      }
      m.target = pick(m.side, m.x, m.z, m.house, reach, false, false);
      if (m.target && m.side === 0) q.contact = Math.max(q.contact, now - 2);
    }
    if (m.speed > 0.5 || m.reload > 0) return;
    const t = m.target;
    if (!alive(t)) return;
    m.yaw = turn(m.yaw, Math.atan2(t.x - m.x, t.z - m.z), 5 * TICK);
    if (m.shots > 0) {
      m.gap -= TICK;
      if (m.gap <= 0) {
        m.shots--;
        m.rounds--;
        m.gap = m.mg ? 0.085 : 0.15;
        bullet(m, t, m.shots === 0);
        if (m.rounds <= 0) {
          m.reload = 2.7;
          m.rounds = m.mg ? 90 : 28;
          m.shots = 0;
        }
      }
    } else if (now > m.wait) {
      // A frightened man fires less, and less well.
      if (rnd() < 1 - m.fear * 1.05)
        m.shots = m.mg ? 5 + Math.floor(rnd() * 6) : 1 + Math.floor(rnd() * 3);
      m.wait = now + span(1.6, 4.4) * (m.mg ? 0.75 : 1) * (1 + m.fear);
    }
  };

  const squadStep = (q: Squad) => {
    q.turn += TICK;
    const up = q.men.filter((m) => !m.down);
    if (!up.length) {
      q.broken = true;
      return;
    }
    const fear = up.reduce((a, m) => a + m.fear, 0) / up.length;
    q.will = Math.min(
      1,
      q.will + (fear < 0.25 ? 0.004 : fear > 0.8 ? -0.011 : 0) * TICK * (q.side ? 1 : 2),
    );
    if (!q.there) {
      let there = 0;
      for (const m of up) if (Math.hypot(m.x - q.slotX, m.z - q.slotZ) < 11) there++;
      if (there > up.length * 0.6) {
        q.there = true;
        for (const m of up) shelter(m, 7);
        if (q.side === 0) {
          const o = orders.get(q.company);
          const all = squads.filter((s) => s.company === q.company && !s.broken);
          if (o && all.filter((s) => s.there).length === Math.ceil(all.length / 2))
            say(q.company as Company, o.task === 'support' ? 'set' : 'there', 30);
        } else if (q.broken) {
          // Gone to ground in the next house, or out of the fight.
          const h = q.fallback[0];
          if (h && q.will > -0.6) {
            for (const m of up) {
              m.house = h;
              m.x = m.px = h.x;
              m.z = m.pz = h.z;
              m.going = false;
            }
            q.broken = false;
            q.will = 0.45;
            q.fallback = [];
          }
        }
      }
    }
    if (q.side === 1 && !q.broken && (q.will < 0.18 || up.length <= 2)) {
      q.broken = true;
      const from = q.men[0].house;
      const h = q.fallback[0];
      const [x, z] = h
        ? place(h.x + (h.x - NORTH.x > 0 ? 1 : -1) * (h.hw + 4), h.z - h.hw - 4)
        : place(30 + span(-30, 30), -440);
      q.slotX = x;
      q.slotZ = z;
      q.there = false;
      q.delay = now;
      for (const m of up) {
        if (from) {
          // Out by the back.
          const s = -Math.sign(-(NORTH.x - from.x) * from.s + (NORTH.z - from.z) * from.c) || 1;
          const l = span(-0.5, 0.5) * from.hl;
          [m.x, m.z] = place(
            from.x + l * from.c - s * (from.hw + 1.6) * from.s,
            from.z + l * from.s + s * (from.hw + 1.6) * from.c,
          );
          m.px = m.x;
          m.pz = m.z;
          m.house = null;
        }
        m.shots = 0;
      }
      const who = (['A', 'B', 'C'] as Company[]).sort((a, b) => near_(a, x, z) - near_(b, x, z))[0];
      if (now > 25) say(who, 'running', 30);
    }
    if (q.side === 0 && fear > 0.62) say(q.company as Company, 'pinned', 40);
  };
  const near_ = (co: Company, x: number, z: number) => {
    let d = 1e9;
    for (const q of squads)
      if (q.company === co)
        for (const m of q.men) if (!m.down) d = Math.min(d, Math.hypot(m.x - x, m.z - z));
    for (const c of cars)
      if (c.company === co && !c.dead) d = Math.min(d, Math.hypot(c.x - x, c.z - z) + 30);
    return d;
  };

  const carStep = (c: Car) => {
    c.px = c.x;
    c.pz = c.z;
    c.pyaw = c.yaw;
    c.kick = Math.max(0, c.kick - TICK * 3);
    if (c.dead) return;
    const o = orders.get(c.company);
    const fighting = alive(c.target) && now - c.aimed < 5;
    let want = 0;
    if (!c.there && o && now > c.delay && c.kind !== 'lorry') {
      const d = Math.hypot(c.slotX - c.x, c.slotZ - c.z);
      let ok = d > 26 && step(path('t', o.x, o.z), c.x, c.z, dir);
      if (!ok) {
        ok = d > 3;
        dir.x = (c.slotX - c.x) / (d || 1);
        dir.z = (c.slotZ - c.z) / (d || 1);
      }
      if (d < 4) c.there = true;
      if (ok) {
        const a = Math.atan2(dir.x, dir.z);
        const off = Math.abs(Math.atan2(Math.sin(a - c.yaw), Math.cos(a - c.yaw)));
        c.yaw = turn(c.yaw, a, (c.kind === 'tank' ? 0.75 : 0.95) * TICK);
        want = (o.task === 'attack' ? 4.2 : 5.2) * (off > 1.1 ? 0.12 : off > 0.5 ? 0.5 : 1);
        // Carriers keep to the pace of their own infantry.
        if (o.task === 'attack' && c.kind === 'ifv') {
          let far = 0;
          let n = 0;
          for (const q of squads)
            if (q.company === c.company)
              for (const m of q.men)
                if (!m.down) {
                  far += Math.hypot(m.x - o.x, m.z - o.z);
                  n++;
                }
          if (n && Math.hypot(c.x - o.x, c.z - o.z) < far / n - 14) want = 0;
        }
        // Stop to shoot, then on again.
        if (fighting && Math.floor((now + c.id * 1.7) / 5) % 3 === 0) want = 0;
        const sx = Math.sin(c.yaw);
        const sz = Math.cos(c.yaw);
        for (const e of cars) {
          if (e === c) continue;
          const ex = e.x - c.x;
          const ez = e.z - c.z;
          const f = ex * sx + ez * sz;
          const s = Math.abs(ex * sz - ez * sx);
          if (f > 0 && f < 11 && s < 3.4) {
            if (e.dead || (e.there && !c.there)) {
              // Round a wreck.
              const k = ex * sz - ez * sx > 0 ? -1 : 1;
              c.yaw += k * 0.5 * TICK;
              want = Math.min(want, 1.6);
            } else want = Math.min(want, Math.max(0, f - 8.5));
          }
        }
        for (const m of men) {
          if (m.down || m.house || m.side !== c.side) continue;
          const ex = m.x - c.x;
          const ez = m.z - c.z;
          if (Math.abs(ex) > 7 || Math.abs(ez) > 7) continue;
          const f = ex * sx + ez * sz;
          if (f > 3 && f < 6.5 && Math.abs(ex * sz - ez * sx) < 1.5) want = Math.min(want, 1.1);
        }
      }
    }
    c.speed += Math.max(-4 * TICK, Math.min(1.5 * TICK, want - c.speed));
    if (c.speed > 0.02) {
      const nx = c.x + Math.sin(c.yaw) * c.speed * TICK;
      const nz = c.z + Math.cos(c.yaw) * c.speed * TICK;
      if (free(nx, nz, tracks)) {
        c.x = nx;
        c.z = nz;
      } else {
        const [ax, az] = place(nx, nz, tracks);
        c.x += (ax - c.x) * 0.06;
        c.z += (az - c.z) * 0.06;
      }
    }
    if (c.kind === 'lorry' || now < 4) return;
    c.scan -= TICK;
    if (c.scan <= 0) {
      c.scan = span(1.2, 2.6);
      if (!alive(c.target) || rnd() < 0.4)
        c.target = pick(c.side, c.x, c.z, null, 420, true, false);
    }
    const t = c.target;
    if (!alive(t)) {
      c.turret = turn(c.turret, 0, 0.35 * TICK);
      return;
    }
    const a = Math.atan2(t.x - c.x, t.z - c.z) - c.yaw;
    c.turret = turn(c.turret, a, (c.kind === 'tank' ? 0.62 : 0.85) * TICK);
    const off = Math.abs(Math.atan2(Math.sin(a - c.turret), Math.cos(a - c.turret)));
    const [, ty] = aimOf(t, c.x, c.z);
    const lift = Math.atan2(ty - town.height(c.x, c.z) - 2.1, Math.hypot(t.x - c.x, t.z - c.z));
    c.lift += Math.max(-0.4 * TICK, Math.min(0.4 * TICK, lift - c.lift));
    if (off < 0.06) c.aimed = now;
    if (c.shots > 0) {
      c.gap -= TICK;
      if (c.gap <= 0) {
        c.shots--;
        c.gap = 0.26;
        gun(c, t);
      }
    } else if (off < 0.03 && now > c.wait && (c.kind !== 'tank' || c.speed < 2.6)) {
      c.shots = c.kind === 'tank' ? 1 : 3 + Math.floor(rnd() * 3);
      c.gap = 0;
      c.wait = now + (c.kind === 'tank' ? span(7, 10) : span(3.4, 6));
    }
  };

  // ---------------------------------------------------------------- mortars
  const rounds = { he: 3, smoke: 3 };
  const mortar = (kind: 'he' | 'smoke', x: number, z: number): boolean => {
    if (rounds[kind] <= 0) return false;
    rounds[kind]--;
    say('M', kind === 'he' ? 'shot' : 'smokeshot', 0);
    const n = kind === 'he' ? 9 : 6;
    for (let i = 0; i < n; i++) {
      const a = rnd() * 6.283;
      const r = Math.sqrt(rnd()) * (kind === 'he' ? 17 : 6);
      const px = x + (kind === 'smoke' ? (i - 2.5) * 8 : Math.cos(a) * r);
      const pz = z + (kind === 'smoke' ? Math.sin(a) * r : Math.sin(a) * r);
      const at = now + 5.5 + i * (kind === 'he' ? span(0.7, 1.3) : 0.45);
      later.push({ at: at - 1.5, run: () => out.shell(px, pz, 1.5) });
      later.push({
        at,
        run() {
          const id = town.houseAt(px, pz);
          if (kind === 'smoke') {
            out.smoke(px, pz, 42);
            screens.push({ x: px + 4, z: pz - 1, from: now + 3, until: now + 48 });
          } else if (id >= 0) {
            const h = town.houses[id];
            breach(
              h,
              px,
              h.base + h.h + h.roof * 0.45,
              pz,
              0,
              0,
              span(1.3, 1.9),
              0.8,
              0.12,
              0.5,
              px,
              pz + 20,
            );
          } else {
            out.blast(px, Math.max(WATER, town.height(px, pz)), pz, 1.15);
            burst(px, pz, 7, 0.5, px, pz + 1);
          }
        },
      });
    }
    return true;
  };

  // ---------------------------------------------------------------- the clock
  let next = 0;
  const count = (side: number) => men.reduce((n, m) => n + (m.side === side && !m.down ? 1 : 0), 0);
  const total = [count(0), count(1)];
  const watch = () => {
    // Someone has to see them first.
    for (const m of men) {
      if (m.side !== 1 || m.down || now - m.seen < 5) continue;
      for (const f of men)
        if (
          f.side === 0 &&
          !f.down &&
          Math.abs(f.x - m.x) < 70 &&
          Math.abs(f.z - m.z) < 70 &&
          Math.hypot(f.x - m.x, f.z - m.z) < (m.house ? 35 : 70) &&
          sight(f.x, f.z, m.x, m.z, null, m.house) > 0.5
        ) {
          m.seen = now;
          break;
        }
    }
    for (const c of cars)
      if (c.side === 1 && !c.dead)
        for (const f of [...men, ...cars])
          if (
            f.side === 0 &&
            alive(f) &&
            Math.hypot(f.x - c.x, f.z - c.z) < 260 &&
            sight(f.x, f.z, c.x, c.z, null, null) > 0.5
          ) {
            c.seen = now;
            if (c.kind === 'tank') say('A', 'tank');
            break;
          }
    // The first across, the reserve, the end of it.
    for (const co of ['A', 'B'] as const) {
      const over_ = men.filter(
        (m) =>
          m.squad.company === co &&
          !m.down &&
          !m.house &&
          m.z < HEAD.z &&
          Math.hypot(m.x - HEAD.x, m.z - HEAD.z) < 60,
      ).length;
      if (over_ > 9) {
        say(co, 'across');
        for (const [c, o] of orders)
          if (o.then && c !== co) order(c, { task: 'attack', ...o.then });
      }
      if (squads.some((q) => q.company === co && now - q.contact < 1) && now > 1)
        say(co, 'contact');
      const lost = squads
        .filter((q) => q.company === co)
        .reduce((n, q) => n + q.men.filter((m) => m.down).length, 0);
      if (lost >= 5) say(co, 'casualties');
    }
    const across = men.filter(
      (m) => m.side === 0 && !m.down && m.z < HEAD.z && !town.onBridge(m.x, m.z),
    ).length;
    if (!orders.has('E') && (across > 14 || now > 110)) {
      order('E', { task: 'attack', x: 62, z: -168 });
      reserve.forEach((c, i) => (c.delay = now + i * 6));
      say('H', 'reserve');
    }
    const hold = men.filter(
      (m) => m.side === 0 && !m.down && Math.hypot(m.x - SQUARE.x, m.z - SQUARE.z) < 62,
    ).length;
    const left = squads.filter(
      (q) =>
        q.side === 1 &&
        !q.broken &&
        q.men.some((m) => !m.down && Math.hypot(m.x - SQUARE.x, m.z - SQUARE.z) < 75),
    ).length;
    const armour = cars.filter(
      (c) => c.side === 1 && !c.dead && Math.hypot(c.x - SQUARE.x, c.z - SQUARE.z) < 110,
    ).length;
    if (!over && ((hold >= 12 && left <= 2 && !armour) || (count(1) < total[1] * 0.3 && !armour))) {
      over = 'won';
      say('H', 'won');
    }
    if (!over && count(0) < total[0] * 0.35) {
      over = 'lost';
      say('H', 'lost');
    }
  };

  return {
    men,
    cars,
    squads,
    screens,
    rounds,
    order,
    mortar,
    orders,
    total,
    count,
    get now() {
      return now;
    },
    get over() {
      return over;
    },
    start() {
      live = true;
      now = 0.01;
    },
    tick() {
      if (!live) return;
      now += TICK;
      for (let i = later.length - 1; i >= 0; i--)
        if (later[i].at <= now) {
          const l = later[i];
          later.splice(i, 1);
          l.run();
        }
      for (const q of squads) squadStep(q);
      for (const m of men) manStep(m);
      for (const c of cars) carStep(c);
      if (now > next) {
        next = now + 0.5;
        watch();
      }
    },
  };
}
