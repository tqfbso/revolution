import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { openField } from '../src/sim/company/field';
import { ARMIES } from '../src/sim/front/armies';
import { parse } from '../src/front/coop/wire';
import { game } from '../src/sim/front/game';
import { laid, type UnitKind } from '../src/sim/front/kinds';
import { SALVAGE, type Side, type Unit, type War } from '../src/sim/front/war';

const raw = inflateRawSync(readFileSync('public/models/command/field.bin'));
const field = openField(
  raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer,
);
const M = 1000;

/** Rebels at the south base against the regular army, with nobody there but who is asked for. */
function set(seed = 3) {
  const w = game(field, {
    seed,
    armies: ['rebel', 'regular'],
    computer: [null, null],
    host: 60,
  }).war;
  for (const u of w.live) [u.dead, u.gone] = [1, true];
  const spare = [w.live.filter((u) => u.side === 0), w.live.filter((u) => u.side === 1)];
  const said: string[] = [];
  /** Takes one of those who were there and makes somebody else of him. */
  const put = (side: Side, kind: UnitKind, x: number, z: number, n = 1): Unit[] =>
    Array.from({ length: n }, (_, i) => {
      const u = spare[side].pop()!;
      const o = ARMIES[u.army].units[kind];
      Object.assign(u, { kind, foot: o.foot, hp: o.hp, dead: 0, gone: false });
      const { ground: g } = w;
      g.place((x + (i % 5) * 3) * M, (z + Math.floor(i / 5) * 3) * M, o.foot ? g.foot : g.tracks);
      [u.x, u.z] = [u.slotX, u.slotZ] = [g.at.x, g.at.z];
      // After the first loss the dead are no longer among them.
      if (!w.live.includes(u)) w.live.push(u);
      return u;
    });
  const run = (seconds: number, until = () => false) => {
    for (let i = 0; i < seconds * 20 && !until(); i++) {
      w.step();
      for (const e of w.events) if (e.t === 'say') said.push(`${e.side}:${e.key}`);
      w.events.length = 0;
    }
  };
  return { w, put, run, said };
}
const ids = (l: Unit[]) => l.map((u) => u.id);
const go = (w: War, l: Unit[], x: number, z: number) =>
  w.run({ k: 'go', side: l[0].side, units: ids(l), x: x * M, z: z * M, rush: false });
/** A tunnel on the free ground nearest to a point. */
const dig = (w: War, x0: number, z0: number) => {
  w.store[0].supplies = 5000;
  let best = { x: 0, z: 0 };
  let d = 1 << 30;
  for (let x = x0 - 60; x < x0 + 60; x += 4)
    for (let z = z0 - 60; z < z0 + 60; z += 4) {
      const e = w.dist((x - x0) * M, (z - z0) * M);
      if (e < d && !w.refuse(0, 'forward', x * M, z * M, 0, -1))
        [best, d] = [{ x: x * M, z: z * M }, e];
    }
  expect(d).toBeLessThan(1 << 30);
  w.run({ k: 'build', side: 0, units: [], kind: 'forward', ...best, yaw: 0, house: -1 });
  const b = w.buildings[w.buildings.length - 1];
  [b.done, b.hp] = [b.need, b.full];
  return b;
};
/** The south end of open ground that runs so far to the north, in metres. */
const meadow = (w: War, long: number) => {
  const { ground: g } = w;
  for (let x = -560; x < 500; x += 10)
    for (let z = -500; z < 600; z += 10) {
      const free = (dx: number) =>
        g.clearLine((x + dx) * M, z * M, (x + dx) * M, (z - long) * M, g.tracks);
      if (free(-4) && free(4) && g.cover[g.cellOf(x * M, z * M)] < 40) return { x, z };
    }
  throw new Error('no open ground');
};
const barracks = (w: War) => {
  w.buildings.push({ ...w.buildings[0], id: w.buildings.length, kind: 'barracks', queue: [] });
};

describe('the armies', () => {
  it('have everything they can build and train in their tables', () => {
    for (const a of Object.values(ARMIES)) {
      for (const k of a.builds) {
        const o = a.buildings[k];
        if (o.needs) expect(a.builds).toContain(o.needs);
        // The cards of a building fit in its fan.
        expect(o.trains.length).toBeLessThanOrEqual(7);
        for (const u of o.trains) {
          const { needs } = a.units[u];
          if (needs) expect(a.builds).toContain(needs);
        }
        // Another size would need another model and another place on the ground.
        const r = ARMIES.regular.buildings[k];
        expect([o.hw, o.hl, o.solid]).toEqual([r.hw, r.hl, r.solid]);
      }
      expect(a.builds.filter((k) => !laid(k)).length).toBeGreaterThan(5);
    }
  });
});

describe('a room for friends', () => {
  it('says which armies fight, and takes no others', () => {
    const room = { t: 'room', match: 'm', seed: 7, map: 'brodna', level: 'easy', live: false };
    const with_ = (armies?: unknown) =>
      parse({ ...room, armies, you: 0, seats: [{ name: 'A', here: true }], saved: 0 });
    expect(with_()).not.toHaveProperty('armies');
    expect(with_(['rebel', 'regular'])).toMatchObject({ armies: ['rebel', 'regular'] });
    for (const bad of [['rebel'], ['rebel', 'robot'], 'rebel', null]) expect(with_(bad)).toBeNull();
  });
});

describe('the Rebels', () => {
  it('can not build what only the regular army has, but dig a tunnel far from their base', () => {
    const { w } = set();
    barracks(w);
    w.store[0] = { supplies: 5000, fuel: 5000 };
    expect(w.refuse(0, 'jammer', -196 * M, 280 * M, 0, -1)).toBe('never');
    const b = dig(w, 100, -200);
    expect(w.dist(b.x - 100 * M, b.z + 200 * M)).toBeLessThan(60 * M);
    const { x, z } = w.map.bases[1];
    expect(w.refuse(0, 'forward', x + 60 * M, z, 0, -1)).toBe('post');
    expect(w.refuse(0, 'bunker', b.x + 200 * M, b.z, 0, -1)).toBe('far');
  });

  it('go under the river by themselves, out of sight, and by road once a mouth is gone', () => {
    const cross = (lost: boolean) => {
      const { w, put, run } = set();
      barracks(w);
      const b = dig(w, 0, -200);
      const l = put(0, 'rifle', -190, 262, 8);
      go(w, l, 20, -215);
      if (lost) {
        run(2);
        w.run({ k: 'scrap', side: 0, building: b.id });
      }
      let below = 0;
      let seen = false;
      run(300, () => {
        for (const u of l) {
          if (u.under) below++;
          if (u.under && !w.alive(u)) seen = true;
        }
        return l.every((u) => u.there && !u.under);
      });
      expect(l.every((u) => w.dist(u.x - 20 * M, u.z + 215 * M) < 40 * M)).toBe(true);
      return { below, seen, at: w.tick / 20 };
    };
    const under = cross(false);
    expect(under.below).toBeGreaterThan(8 * 60);
    // Nobody can shoot at them down there.
    expect(under.seen).toBe(true);
    const over = cross(true);
    expect(over.below).toBe(0);
    expect(over.at).toBeGreaterThan(under.at * 1.2);
  });

  it('take what is left in a wreck once, and get it going again for themselves', () => {
    const { w, put, run, said } = set();
    const [tank] = put(1, 'tank', -190, 330);
    run(1);
    tank.hp = 1;
    const [shot] = put(0, 'rocket', -190, 300);
    w.run({ k: 'hit', side: 0, units: [shot.id], unit: tank.id, building: -1 });
    run(90, () => !!tank.dead);
    expect(tank.dead).toBeGreaterThan(0);
    put(0, 'rifle', -200, 315, 3);
    const had = { ...w.store[0] };
    run(40, () => tank.bare);
    expect(tank.bare).toBe(true);
    expect(w.store[0].fuel - had.fuel).toBeGreaterThanOrEqual(50);
    put(0, 'engineer', -196, 300, 2);
    run(60, () => tank.gone);
    expect(said).toContain('0:taken:tank');
    const mine = w.live.find((u) => u.kind === 'tank' && u.side === 0)!;
    expect(mine).toMatchObject({ army: 'regular', make: 1 });
    expect(mine.hp).toBe(Math.floor((ARMIES.regular.units.tank.hp * SALVAGE.hp) / 100));
    expect(w.mends(mine)).toBe(false);
  });

  it('burn a tank that comes too close with petrol bombs', () => {
    const { w, put, run } = set();
    const [tank] = put(1, 'tank', -190, 330);
    tank.speed = 0;
    put(0, 'rifle', -200, 312, 8);
    let burnt = 0;
    for (let i = 0; i < 60 * 20; i++) {
      w.step();
      burnt += w.events.filter((e) => e.t === 'blaze').length;
      w.events.length = 0;
    }
    run(0);
    expect(burnt).toBeGreaterThan(2);
    expect(tank.hp).toBeLessThan(330);
  });

  it('send a crawler that goes up beside a tank, and that rifles stop', () => {
    const drive = (guards: number) => {
      const { w, put, run } = set();
      const o = meadow(w, 110);
      const [tank] = put(1, 'tank', o.x, o.z - 100);
      // Looks the other way.
      tank.scan = 1 << 28;
      if (guards) put(1, 'rifle', o.x - 6, o.z - 90, guards);
      const [c] = put(0, 'crawler', o.x, o.z);
      w.run({ k: 'hit', side: 0, units: [c.id], unit: tank.id, building: -1 });
      run(60, () => !!c.dead);
      expect(c.dead).toBeGreaterThan(0);
      return tank.hp;
    };
    expect(drive(0)).toBeLessThan(200);
    expect(drive(10)).toBe(ARMIES.regular.units.tank.hp);
  });

  it('are seen only from close by while they hold still', () => {
    const { w, put, run } = set();
    const o = meadow(w, 150);
    const men = put(0, 'rifle', o.x, o.z, 4);
    // Asleep, so that nothing but their hiding decides.
    for (const u of men) u.scan = u.wait = 1 << 28;
    const eye = put(1, 'engineer', o.x, o.z - 120)[0];
    eye.scan = 1 << 28;
    run(12);
    expect(men.every((u) => u.seen < 0)).toBe(true);
    [eye.x, eye.z] = [eye.slotX, eye.slotZ] = [o.x * M, (o.z - 30) * M];
    run(12);
    expect(men.some((u) => u.seen > 0)).toBe(true);
  });
});
