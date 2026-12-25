import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { openField } from '../src/sim/company/field';
import { game } from '../src/sim/front/game';
import { type BuildingKind, BUILDINGS, type UnitKind, UNITS } from '../src/sim/front/kinds';
import { MAPS } from '../src/sim/front/places';
import { type Building, type Command, GRIP, type Unit, war } from '../src/sim/front/war';

const raw = inflateRawSync(readFileSync('public/models/command/field.bin'));
const field = openField(
  raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer,
);
const { places: PLACES } = MAPS.brodna;
const M = 1000;

function set(supplies = 6000) {
  const w = war(field, 5, { supplies: [supplies, 0], fuel: [900, 0] });
  const run = (seconds: number, until = () => false) => {
    for (let i = 0; i < seconds * 20 && !until(); i++) {
      w.step();
      w.events.length = 0;
    }
  };
  /** the free spot nearest to a point */
  const spot = (kind: BuildingKind, x0: number, z0: number) => {
    let best: { x: number; z: number } | null = null;
    let d = 1 << 30;
    for (let x = x0 - 80 * M; x < x0 + 80 * M; x += 4 * M)
      for (let z = z0 - 80 * M; z < z0 + 80 * M; z += 4 * M) {
        const e = w.dist(x - x0, z - z0);
        if (e < d && !w.refuse(0, kind, x, z, 0, -1)) [best, d] = [{ x, z }, e];
      }
    if (!best) throw new Error(`nowhere for a ${kind}`);
    return best;
  };
  const build = (kind: BuildingKind, x: number, z: number) => {
    const s = spot(kind, x, z);
    expect(w.run({ k: 'build', side: 0, units: [], kind, ...s, yaw: 0, house: -1 })).toBe(true);
    const b = w.buildings[w.buildings.length - 1];
    run(120, () => w.standing(b));
    expect(w.standing(b), `${kind} is finished`).toBe(true);
    return b;
  };
  return { w, run, spot, build };
}
const HOME = [-196 * M, 236 * M] as const;

describe('the Velna', () => {
  it('comes out the same twice over, also after another war', () => {
    const play = (seed: number) => {
      const g = game(field, { seed, computer: ['normal', 'hard'] });
      for (let i = 0; i < 20 * 150; i++) {
        g.step();
        g.war.events.length = 0;
      }
      return g.war.hash();
    };
    const first = play(3);
    expect(play(4)).not.toBe(first);
    expect(play(3)).toBe(first);
  });

  it('builds a barracks, pays for it, and raises riflemen in it', () => {
    const { w, run, build } = set();
    const had = w.store[0].supplies;
    const b = build('barracks', ...HOME);
    expect(w.store[0].supplies).toBeLessThan(had);
    const n = w.live.length;
    expect(w.run({ k: 'train', side: 0, building: b.id, kind: 'rifle' })).toBe(true);
    run(20);
    expect(w.live.filter((u) => u.side === 0).length).toBeGreaterThanOrEqual(n - 13 + 4);
  });

  it('sets up in a house for half the price', () => {
    const { w, run } = set();
    let house = -1;
    for (let h = 0; h < w.ground.nHouses && house < 0; h++)
      if (!w.refuse(0, 'barracks', 0, 0, 0, h)) house = h;
    expect(house).toBeGreaterThanOrEqual(0);
    const had = w.store[0].supplies;
    w.run({ k: 'build', side: 0, units: [], kind: 'barracks', x: 0, z: 0, yaw: 0, house });
    expect(had - w.store[0].supplies).toBe(BUILDINGS.barracks.supplies / 2);
    run(120, () => w.has(0, 'barracks'));
    expect(w.has(0, 'barracks')).toBe(true);
  });

  it('refuses what is missing, too dear, too far or on a street', () => {
    const { w } = set(100);
    expect(w.refuse(0, 'armour', ...HOME, 0, -1)).toBe('needs:motors');
    expect(w.refuse(0, 'barracks', ...HOME, 0, -1)).toBe('poor');
    const rich = set().w;
    expect(rich.refuse(0, 'barracks', ...HOME, 0, -1)).toBe('ground');
    expect(['far', 'ground']).toContain(rich.refuse(0, 'barracks', 300 * M, 300 * M, 0, -1));
  });

  it('brings soldiers and a carrier to a place together, and takes it', () => {
    const { w, run } = set();
    const l = w.live.filter((u) => u.side === 0 && (u.kind === 'rifle' || u.kind === 'ifv'));
    const [x, z] = [-62 * M, 150 * M];
    w.run({ k: 'go', side: 0, units: l.map((u) => u.id), x, z, rush: false });
    const at = new Map<number, number>();
    run(120, () => {
      for (const u of l)
        if (!at.has(u.id) && w.dist(u.x - x, u.z - z) < 34 * M) at.set(u.id, w.tick);
      return at.size === l.length;
    });
    expect(at.size).toBe(l.length);
    const times = [...at.values()].sort((a, b) => a - b);
    expect((times[times.length - 1] - times[0]) / 20).toBeLessThan(14);
    run(30);
    expect(w.holds[0].side).toBe(0);
  });

  it('lays a floating bridge that vehicles cross', () => {
    const { w, run, build } = set();
    build('barracks', ...HOME);
    build('forward', -200 * M, 130 * M);
    const s = { x: -160 * M, z: 20 * M };
    expect(w.refuse(0, 'pontoon', s.x, s.z, 0, -1)).toBe('');
    const engineers = w.live.filter((u) => u.side === 0 && u.kind === 'engineer').map((u) => u.id);
    const order: Command = {
      k: 'build',
      side: 0,
      units: engineers,
      kind: 'pontoon',
      ...s,
      yaw: 0,
      house: -1,
    };
    expect(w.run(order)).toBe(true);
    const b = w.buildings[w.buildings.length - 1];
    run(240, () => w.standing(b));
    expect(w.standing(b)).toBe(true);
    const car = w.live.find((u) => u.side === 0 && u.kind === 'ifv')!;
    w.run({ k: 'go', side: 0, units: [car.id], x: b.x1, z: b.z1, rush: true });
    let onDeck = false;
    run(120, () => {
      if (w.dist(car.x - b.x, car.z - b.z) < 12 * M) onDeck = true;
      return car.there;
    });
    expect(onDeck).toBe(true);
    expect(w.dist(car.x - b.x1, car.z - b.z1)).toBeLessThan(20 * M);
  });

  it('sends a drone out that finds the enemy and comes home', () => {
    const { w, run, build } = set();
    build('barracks', ...HOME);
    build('drones', ...HOME);
    const post = w.buildings[1];
    expect(post.known).toBe(false);
    w.run({ k: 'fire', side: 0, what: 'eyes', x: post.x, z: post.z });
    expect(w.eyes).toHaveLength(1);
    run(5);
    expect(post.known).toBe(false);
    run(20);
    expect(post.known).toBe(true);
    run(60, () => !w.eyes.length);
    expect(w.eyes).toHaveLength(0);
  });

  it('gives a new player time before the first tank', () => {
    for (const [level, least] of [
      ['easy', 900],
      ['normal', 660],
    ] as const) {
      const g = game(field, { seed: 3, computer: [null, level] });
      expect(g.war.store[0]).toMatchObject({ supplies: 700, fuel: 100 });
      expect(g.war.earns(0)).toEqual({ supplies: 200, fuel: 30 });
      // As if it had saved for one from the start.
      g.war.store[1].supplies = g.war.store[1].fuel = 9000;
      let first = 0;
      for (let i = 0; i < (least + 30) * 20 && !first; i++) {
        g.step();
        g.war.events.length = 0;
        if (g.war.live.some((u) => u.side === 1 && u.kind === 'tank')) first = i / 20;
      }
      if (first) expect(first).toBeGreaterThanOrEqual(least);
    }
  });

  it('trades supplies for income: a lorry and a depot by the place', () => {
    const { w, run, build } = set();
    const men = w.live.filter((u) => u.side === 0 && u.kind === 'rifle').map((u) => u.id);
    const at = PLACES[0];
    w.run({ k: 'go', side: 0, units: men, x: at.x, z: at.z, rush: false });
    run(120, () => w.holds[0].side === 0);
    const before = w.earns(0).supplies;
    const post = w.buildings.find((b) => b.side === 0 && b.kind === 'command')!;
    const buy = () => w.run({ k: 'train', side: 0, building: post.id, kind: 'lorry' });
    expect([buy(), buy(), buy()]).toEqual([true, true, false]);
    run(60, () => w.holds[0].want === 3);
    expect(w.earns(0).supplies).toBe(before + at.supplies);
    build('depot', at.x, at.z);
    expect(w.earns(0).supplies).toBe(before + (at.supplies * 3) / 2);
    run(60);
    expect(w.live.filter((u) => u.side === 0 && u.kind === 'lorry' && !u.dead)).toHaveLength(3);
  });

  it('leaves a place with a bunker to nobody else, and one without only after a while', () => {
    const { w, run, build } = set();
    const at = PLACES[0];
    const go = (side: 0 | 1, x: number, z: number) =>
      w.run({
        k: 'go',
        side,
        units: w.live.filter((u) => u.side === side && u.kind === 'rifle').map((u) => u.id),
        x,
        z,
        rush: true,
      });
    go(0, at.x, at.z);
    run(120, () => w.holds[0].side === 0);
    go(0, -470000, 300000);
    run(100);
    expect(w.holds[0].side).toBe(0);
    build('barracks', w.buildings[0].x, w.buildings[0].z);
    const b = build('bunker', at.x, at.z);
    // Three of theirs, put there by hand and kept alive.
    const foes = w.live.filter((u) => u.side === 1 && u.kind === 'rifle').slice(0, 3);
    const stay = () =>
      foes.forEach((u, i) => {
        u.x = at.x + 1500 * i;
        u.z = at.z + 6000;
        u.hp = 100;
        u.dead = 0;
      });
    const hold = (seconds: number) => {
      for (let i = 0; i < seconds * 20; i++) {
        stay();
        w.step();
        w.events.length = 0;
      }
    };
    // The builders go home: only the bunker is left.
    const builders = w.live.filter((u) => u.side === 0 && u.kind === 'engineer').map((u) => u.id);
    w.run({ k: 'go', side: 0, units: builders, x: HOME[0], z: HOME[1], rush: true });
    hold(60);
    expect(w.holds[0].side).toBe(0);
    w.run({ k: 'scrap', side: 0, building: b.id });
    hold(10);
    expect(w.holds[0].side).toBe(0);
    hold(8);
    expect(w.holds[0].side).toBe(1);
  });

  it('attacks from two sides at once, after gathering out of reach', () => {
    const g = game(field, { seed: 2, computer: [null, 'hard'], host: 40 });
    const w = g.war;
    // The other side holds the works, and the computer has something to go for.
    w.holds[2].side = 0;
    const mind = g.minds[0];
    let two = 0;
    for (let i = 0; i < 20 * 200 && !two; i++) {
      g.step();
      w.events.length = 0;
      const a = mind.state.attacks[0];
      if (a?.stage === 'muster') two = a.columns.length;
    }
    expect(two).toBe(2);
  });

  /** Two crowds put where they are wanted, with everybody else out of the way. */
  const stage = (theirs: UnitKind[], ours: UnitKind[], gap: number) => {
    const w = game(field, { seed: 5, computer: [null, null], host: 40 }).war;
    const take = (side: 0 | 1, kinds: UnitKind[]) => {
      const free = w.live.filter((u) => u.side === side);
      return kinds.map(
        (k) =>
          free.splice(
            free.findIndex((u) => u.kind === k),
            1,
          )[0],
      );
    };
    const [them, us] = [take(1, theirs), take(0, ours)];
    for (const u of w.live) if (!them.includes(u) && !us.includes(u)) [u.dead, u.gone] = [1, true];
    const put = (l: Unit[], z: number) =>
      l.forEach((u, i) => {
        u.x = u.slotX = FIELD[0] + (i - l.length / 2) * 3 * M;
        u.z = u.slotZ = FIELD[1] + z;
      });
    put(them, 0);
    put(us, gap);
    return { w, them, us };
  };
  /** A meadow: open ground 28 m wide and 90 m long, without a house, a wall or a slope. */
  const FIELD = (() => {
    const { ground: g } = war(field, 1);
    for (let x = -600 * M; x < 600 * M; x += 10 * M)
      next: for (let z = -600 * M; z < 500 * M; z += 10 * M) {
        for (let i = -14; i <= 14; i += 2)
          for (let j = -8; j <= 84; j += 2) {
            const k = g.cellOf(x + i * M, z + j * M);
            const flat = Math.abs(g.height[k] - g.height[g.cellOf(x, z)]) < 200;
            if (!g.foot[k] || !g.tracks[k] || g.house[k] >= 0 || g.cover[k] > 30 || !flat)
              continue next;
          }
        return [x, z] as const;
      }
    throw new Error('no meadow');
  })();

  it('makes a hit on the rear of a tank count for more than one on its front', () => {
    const harm = (yaw: number) => {
      const { w, them, us } = stage(['tank'], ['rocket', 'rocket', 'rocket'], 60 * M);
      const tank = them[0];
      let sum = 0;
      let hits = 0;
      for (let i = 0; i < 20 * 150; i++) {
        tank.yaw = yaw;
        tank.wait = w.tick + 100;
        tank.hp = 380;
        for (const u of us) [u.hp, u.fear] = [100, 0];
        w.step();
        w.events.length = 0;
        if (tank.hp < 380) [sum, hits] = [sum + 380 - tank.hp, hits + 1];
      }
      expect(hits).toBeGreaterThan(8);
      return sum / hits;
    };
    // Yaw 0 looks toward the rocket teams.
    expect(harm(32768)).toBeGreaterThan(harm(0) * 2);
  });

  it('lets a man who is alone against many fall back, and one told to run go on', () => {
    const many = Array<UnitKind>(10).fill('rifle');
    const least = (rush: boolean) => {
      const { w, them, us } = stage(many, ['rifle'], 70 * M);
      const u = us[0];
      if (rush) w.run({ k: 'go', side: 0, units: [u.id], x: FIELD[0], z: FIELD[1], rush: true });
      const from = u.z;
      let far = 0;
      for (let i = 0; i < 20 * 25; i++) {
        u.hp = 90;
        for (const e of them) [e.hp, e.fear] = [100, 0];
        w.step();
        w.events.length = 0;
        far = Math.max(far, u.z - from);
      }
      return far;
    };
    expect(least(false)).toBeGreaterThan(8 * M);
    expect(least(true)).toBeLessThan(4 * M);
  });

  it('throws grenades up close', () => {
    const { w, them } = stage(['gunner', 'gunner'], ['rifle', 'rifle', 'rifle'], 22 * M);
    let thrown = 0;
    for (let i = 0; i < 20 * 30; i++) {
      for (const u of w.live) [u.hp, u.fear] = [100, 0];
      w.step();
      thrown += w.events.filter((e) => e.t === 'grenade').length;
      w.events.length = 0;
    }
    expect(thrown).toBeGreaterThan(1);
    expect(them.length).toBe(2);
  });

  it('is won when the last command post falls', () => {
    const { w, run } = set();
    w.run({ k: 'scrap', side: 1, building: 1 });
    run(2);
    expect(w.over).toBe(null);
    w.buildings[1].hp = 1;
    w.buildings[1].dead = w.tick;
    run(2);
    expect(w.over).toBe(0);
  });

  it('is won by holding most of the town, unless a place is taken back', () => {
    const w = war(field, 5, { grip: [40, 40] });
    const said: string[] = [];
    const run = (seconds: number) => {
      for (let i = 0; i < seconds * 20; i++) {
        w.step();
        for (const e of w.events) if (e.t === 'say') said.push(`${e.side}:${e.key}`);
        w.events.length = 0;
      }
    };
    const hold = (n: number) =>
      w.holds.forEach((h, i) => {
        h.side = i < n ? 0 : 1;
      });
    hold(7);
    // Not in the first minutes.
    run(60);
    expect(w.grip.held).toEqual([0, 0]);
    run((GRIP.from - w.tick) / 20 + 1);
    const before = w.live.length;
    run(20);
    expect(w.grip.on).toEqual([true, false]);
    expect(said).toContain('1:gripped');
    // The other side has had its reserves, and only that side.
    expect(w.called).toEqual([false, true]);
    expect(w.live.length).toBeGreaterThan(before + 15);
    hold(6);
    run(10);
    expect(w.grip.on[0]).toBe(false);
    expect(w.grip.held[0]).toBeLessThan(18);
    hold(7);
    run(45);
    expect(w.over).toBe(0);
    expect(w.grip.won).toBe(true);
    expect(said).toContain('0:held');
  });

  it('brings a great army over the river without a jam', () => {
    const w = game(field, { seed: 5, computer: [null, null], host: 200 }).war;
    w.prepare();
    const l = w.live.filter((u) => u.side === 0 && u.kind !== 'engineer');
    for (const u of w.live) if (u.side === 1) [u.dead, u.gone] = [1, true];
    const to = PLACES.find((p) => p.key === 'old')!;
    w.run({ k: 'go', side: 0, units: l.map((u) => u.id), x: to.x, z: to.z, rush: false });
    for (let i = 0; i < 270 * 20; i++) w.step();
    const here = l.filter((u) => w.dist(u.x - to.x, u.z - to.z) < 80000);
    expect(l.length).toBeGreaterThan(200);
    expect(here.length).toBeGreaterThan(l.length * 0.97);
    expect(here.filter((u) => !u.foot).length).toBeGreaterThan(18);
  });

  it('flies drones into tanks, unless a jammer stands by them', () => {
    const hunt = (jammer: boolean) => {
      const w = game(field, { seed: 2, computer: [null, null], host: 60 }).war;
      const pick = (side: number, kind: string, n: number) =>
        w.live.filter((u) => u.side === side && u.kind === kind).slice(0, n);
      const pilots = pick(0, 'rocket', 4);
      const tanks = pick(1, 'tank', 2);
      for (const u of w.live)
        if (!pilots.includes(u) && !tanks.includes(u)) [u.dead, u.gone] = [1, true];
      pilots.forEach((u, i) => {
        u.kind = 'pilot';
        [u.x, u.z] = [u.slotX, u.slotZ] = [-150 * M + i * 3 * M, 300 * M];
      });
      tanks.forEach((u, i) => ([u.x, u.z] = [u.slotX, u.slotZ] = [-60 * M + i * 8 * M, 150 * M]));
      const b = w.buildings.find((o) => o.side === 1)!;
      if (jammer) [b.kind, b.x, b.z] = ['jammer', -60 * M, 160 * M];
      let sent = 0;
      for (let i = 0; i < 120 * 20; i++) {
        for (const u of tanks) u.seen = w.tick;
        w.step();
        sent += w.events.filter((e) => e.t === 'launch').length;
        w.events.length = 0;
      }
      return { sent, struck: w.struck[1], dead: tanks.filter((u) => u.dead).length };
    };
    const open = hunt(false);
    expect(open.sent).toBeGreaterThan(6);
    expect(open.dead).toBeGreaterThan(0);
    // It is not known to be there, so they keep trying.
    const shut = hunt(true);
    expect(shut.sent).toBeGreaterThan(0);
    expect(shut.struck).toBe(0);
  });

  it('shells what others see with a howitzer, not what is close, and gives itself away', () => {
    const shell = (away: number, seen: boolean, seed = 3) => {
      const w = game(field, { seed, computer: [null, null], host: 60 }).war;
      const gun = w.live.find((u) => u.side === 0 && u.kind === 'tank')!;
      const men = w.live.filter((u) => u.side === 1 && u.kind === 'rifle').slice(0, 12);
      for (const u of w.live) if (u !== gun && !men.includes(u)) [u.dead, u.gone] = [1, true];
      gun.kind = 'howitzer';
      [gun.x, gun.z] = [gun.slotX, gun.slotZ] = [-196 * M, 300 * M];
      men.forEach((u, i) => {
        u.x = u.slotX = (-150 + (i % 6) * 3) * M;
        u.z = u.slotZ = (300 - away + Math.floor(i / 6) * 3) * M;
      });
      let rounds = 0;
      let shown = 0;
      for (let i = 0; i < 90 * 20; i++) {
        if (seen) for (const u of men) u.seen = w.tick;
        w.step();
        rounds += w.events.filter((e) => e.t === 'howl').length;
        if (w.inView[1].includes(gun)) shown++;
        w.events.length = 0;
      }
      return { rounds, shown, down: men.filter((u) => u.dead).length };
    };
    const far = shell(350, true);
    expect(far.rounds).toBeGreaterThan(8);
    expect(far.rounds).toBeLessThan(20);
    // Men who are shelled run for a house, so one salvo may get few of them.
    expect(far.down + shell(350, true, 4).down).toBeGreaterThan(3);
    expect(far.shown).toBeGreaterThan(600);
    expect(shell(350, false).rounds).toBe(0);
    expect(shell(90, true).rounds).toBe(0);
  });

  it('keeps howitzers behind the others they are sent with', () => {
    const w = game(field, { seed: 3, computer: [null, null], host: 40 }).war;
    const [gun, tank] = w.live.filter((u) => u.side === 0 && u.kind === 'tank');
    gun.kind = 'howitzer';
    const to = { x: -160 * M, z: -240 * M };
    w.run({ k: 'go', side: 0, units: [gun.id, tank.id], ...to, rush: false });
    for (let i = 0; i < 150 * 20 && !(gun.there && tank.there); i++) {
      w.step();
      w.events.length = 0;
    }
    const left = (u: typeof gun) => Math.hypot(u.x - to.x, u.z - to.z) / M;
    expect(left(tank)).toBeLessThan(40);
    expect(left(gun)).toBeGreaterThan(80);
    expect(left(gun)).toBeLessThan(160);
  });

  it('keeps drone pilots far from what the others attack, and they strike from there', () => {
    for (const alone of [false, true]) {
      const w = game(field, { seed: 3, computer: [null, null], host: 40 }).war;
      const ours = w.live.filter((u) => u.side === 0 && u.foot).slice(0, 14);
      const pilots = ours.slice(0, 4);
      for (const u of w.live) if (!ours.includes(u)) [u.dead, u.gone] = [1, true];
      for (const u of pilots) u.kind = 'pilot';
      const b = w.buildings.find((q) => q.side === 1)!;
      const units = (alone ? pilots : ours).map((u) => u.id);
      w.run({ k: 'hit', side: 0, units, unit: -1, building: b.id });
      const left = (u: Unit) => Math.hypot(u.x - b.x, u.z - b.z) / M;
      const hp = b.hp;
      let least = 1e9;
      let sent = 0;
      for (let i = 0; i < 420 * 20 && sent < 4; i++) {
        w.step();
        sent += w.events.filter((e) => e.t === 'launch').length;
        w.events.length = 0;
        least = Math.min(least, ...pilots.map(left));
      }
      expect(sent).toBeGreaterThan(3);
      expect(least).toBeGreaterThan(300);
      for (let i = 0; i < 40 * 20; i++) w.step();
      expect(b.hp).toBeLessThan(hp);
      if (!alone) expect(Math.min(...ours.slice(4).map(left))).toBeLessThan(250);
    }
  });

  it('stops drone pilots short of soldiers they meet, and moves them back from any who come', () => {
    const w = game(field, { seed: 3, computer: [null, null], host: 40 }).war;
    const [pilot] = w.live.filter((u) => u.side === 0 && u.foot);
    const [foe] = w.live.filter((u) => u.side === 1 && u.kind === 'rifle');
    for (const u of w.live) if (u !== pilot && u !== foe) [u.dead, u.gone] = [1, true];
    pilot.kind = 'pilot';
    const from = { x: pilot.x, z: pilot.z };
    // Seen all the time, and harmless.
    const far = () => Math.hypot(foe.x - pilot.x, foe.z - pilot.z) / M;
    const on = (n: number) => {
      let least = 1e9;
      for (let i = 0; i < n * 20; i++) {
        foe.seen = w.tick;
        foe.wait = 1e9;
        w.step();
        w.events.length = 0;
        least = Math.min(least, far());
      }
      return least;
    };
    [foe.x, foe.z] = [foe.slotX, foe.slotZ] = [from.x, from.z - 330 * M];
    w.run({ k: 'go', side: 0, units: [pilot.id], x: foe.x, z: foe.z, rush: false });
    expect(on(90)).toBeGreaterThan(225);
    w.run({ k: 'stop', side: 0, units: [pilot.id] });
    [foe.x, foe.z] = [foe.slotX, foe.slotZ] = [pilot.x, pilot.z - 90 * M];
    on(40);
    expect(far()).toBeGreaterThan(110);
  });

  it('trains as many as there is money for', () => {
    const w = game(field, { seed: 3, computer: [null, null], host: 600 }).war;
    const b = w.buildings.find((q) => q.side === 0)!;
    w.store[0].supplies = 100000;
    const n = b.queue.length;
    for (let i = 0; i < 60; i++)
      expect(w.run({ k: 'train', side: 0, building: b.id, kind: 'engineer' })).toBe(true);
    expect(b.queue.length).toBe(n + 60);
    w.store[0].supplies = 0;
    expect(w.run({ k: 'train', side: 0, building: b.id, kind: 'engineer' })).toBe(false);
  });

  it('eases vehicles out of one another, also when they stand on the same spot', () => {
    const w = game(field, { seed: 3, computer: [null, null], host: 60 }).war;
    const list = w.live.filter((u) => u.side === 0 && u.kind === 'ifv').slice(0, 3);
    for (const u of w.live) if (!list.includes(u)) [u.dead, u.gone] = [1, true];
    list.forEach((u, i) => {
      [u.x, u.z] = [u.slotX, u.slotZ] = [(-100 + (i >> 1) * 2) * M, 238 * M];
      u.yaw = 0;
    });
    for (let i = 0; i < 200; i++) w.step();
    for (const a of list)
      for (const b of list)
        if (a !== b) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(3200);
    // And then they stand still.
    const at = list.map((u) => [u.x, u.z]);
    for (let i = 0; i < 60; i++) w.step();
    expect(list.map((u) => [u.x, u.z])).toEqual(at);
  });
  it('blows vehicles up on mines, stops them there, and lets a mine-clearing tank open the way', () => {
    /** A belt on the way north from the base of the south, laid by the other side. */
    const drive = (what: string[], side: 0 | 1 = 1) => {
      const w = game(field, { seed: 3, computer: [null, null], host: 60 }).war;
      const list = w.live
        .filter(
          (u) => u.side === 0 && (u.kind === 'tank' || u.kind === 'ifv' || u.kind === 'rifle'),
        )
        .slice(0, what.length);
      for (const u of w.live) if (!list.includes(u)) [u.dead, u.gone] = [1, true];
      list.forEach((u, i) => {
        const o = UNITS[what[i] as UnitKind];
        Object.assign(u, { kind: what[i], foot: o.foot, hp: o.hp });
        [u.x, u.z] = [u.slotX, u.slotZ] = [
          (-100 + (i % 3) * 8) * M,
          (238 + Math.floor(i / 3) * 9) * M,
        ];
      });
      const belt: Building[] = [];
      for (let x = -140; x <= -40; x += 6) {
        const b: Building = {
          ...w.buildings[0],
          ...{ id: w.buildings.length, side, kind: 'mines', x: x * M, z: 200 * M, yaw: 0 },
          ...{ hp: 400, full: 400, known: false, queue: [], dead: 0 },
          done: BUILDINGS.mines.time,
          need: BUILDINGS.mines.time,
        };
        w.buildings.push(b);
        belt.push(b);
      }
      const run = (seconds: number) => {
        for (let i = 0; i < seconds * 20; i++) {
          w.step();
          w.events.length = 0;
        }
      };
      const ids = list.map((u) => u.id);
      w.run({ k: 'go', side: 0, units: ids, x: -92 * M, z: 160 * M, rush: false });
      return { w, run, list, belt };
    };
    const over = (u: Unit) => u.z < 190 * M;

    const tanks = drive(['tank', 'tank']);
    tanks.run(60);
    const [a, b] = tanks.list;
    expect(a.hp + b.hp).toBeLessThan(2 * UNITS.tank.hp - 100);
    expect(a.dead || b.dead).toBeFalsy();
    expect([a, b].some(over)).toBe(false);
    expect(tanks.belt.some((q) => q.known)).toBe(true);
    // By themselves: beside a tank that sets one off they would be hurt.
    const men = drive(['rifle', 'rifle']);
    men.run(60);
    expect(men.list.every((u) => over(u) && u.hp === 100)).toBe(true);

    const helped = drive(['plough', 'tank', 'tank']);
    helped.run(90);
    expect(helped.list.every((u) => u.hp === UNITS[u.kind].hp)).toBe(true);
    expect(helped.list.slice(1).every(over)).toBe(true);
    expect(helped.belt.some((q) => q.dead)).toBe(true);

    const own = drive(['tank', 'tank'], 0);
    own.run(60);
    expect(own.list.every((u) => over(u) && u.hp === UNITS.tank.hp)).toBe(true);

    const dig = drive(['engineer', 'engineer']);
    const clear = () => {
      const units = dig.list.map((u) => u.id);
      return dig.w.run({ k: 'hit', side: 0, units, unit: -1, building: dig.belt[8].id });
    };
    // Nobody is sent to mines that nobody knows of.
    expect(clear()).toBe(false);
    dig.belt[8].known = true;
    expect(clear()).toBe(true);
    dig.run(40);
    expect(dig.belt[8].dead).toBeGreaterThan(0);
  });

  it('shoots drones down with an anti-air gun, those that only look too', () => {
    const hunt = (guard: 'flak' | 'lorry') => {
      const w = game(field, { seed: 2, computer: [null, null], host: 60 }).war;
      const pick = (side: number, kind: string, n: number) =>
        w.live.filter((u) => u.side === side && u.kind === kind).slice(0, n);
      const pilots = pick(0, 'rocket', 4);
      const [tank] = pick(1, 'tank', 1);
      const [gun] = pick(1, 'ifv', 1);
      for (const u of w.live) if (![...pilots, tank, gun].includes(u)) [u.dead, u.gone] = [1, true];
      pilots.forEach((u, i) => {
        u.kind = 'pilot';
        [u.x, u.z] = [u.slotX, u.slotZ] = [-150 * M + i * 3 * M, 300 * M];
      });
      gun.kind = guard;
      [tank.x, tank.z] = [tank.slotX, tank.slotZ] = [-60 * M, 150 * M];
      [gun.x, gun.z] = [gun.slotX, gun.slotZ] = [-50 * M, 145 * M];
      w.eyes.push({
        side: 0,
        ...{ x0: -60 * M, z0: 420 * M, x1: -60 * M, z1: 150 * M, x: -60 * M, z: 420 * M },
        ...{ y: 25 * M, from: w.tick, go: 108, done: false },
      });
      let looked = 0;
      let sent = 0;
      for (let i = 0; i < 90 * 20; i++) {
        tank.seen = w.tick;
        w.step();
        if (w.eyes.length) looked++;
        sent += w.events.filter((e) => e.t === 'launch').length;
        w.events.length = 0;
      }
      return { sent, struck: w.struck[1], looked };
    };
    const open = hunt('lorry');
    expect(open.struck).toBeGreaterThan(3);
    const kept = hunt('flak');
    expect(kept.sent).toBeGreaterThan(4);
    expect(kept.struck).toBeLessThan(open.struck / 3);
    expect(kept.looked).toBeLessThan(open.looked / 3);
  });

  it('trains drone pilots only with a drone post', () => {
    const { w, build } = set();
    const b = build('barracks', ...HOME);
    const ask = { k: 'train', side: 0, building: b.id, kind: 'pilot' } as const;
    expect(w.run(ask)).toBe(false);
    build('drones', ...HOME);
    expect(w.run(ask)).toBe(true);
  });
});
