import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { TPS } from '../src/sim/company/battle';
import { cellOf, cellX, cellZ, N, openField } from '../src/sim/company/field';
import { game } from '../src/sim/company/game';
import { dir, downhill, nearest, startWay, workOn } from '../src/sim/company/ways';

const raw = inflateRawSync(readFileSync('public/models/command/field.bin'));
const field = openField(
  raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer,
);
const M = 1000;

function play(seed: number, seconds: number, ai: (0 | 1)[] = [1]) {
  const g = game(field, seed, { ai });
  if (!ai.includes(0)) {
    g.give({ k: 'order', side: 0, co: 1, task: 'attack', x: -62 * M, z: 150 * M });
    g.give({ k: 'order', side: 0, co: 0, task: 'attack', x: 96 * M, z: -92 * M });
  }
  g.start();
  const said: string[] = [];
  for (let i = 0; i < seconds * TPS && !g.over; i++) {
    g.step();
    for (const e of g.battle.events) if (e.t === 'say') said.push(`${e.side}:${e.key}`);
    g.battle.events.length = 0;
  }
  return { g, said };
}

describe('ways across the town', () => {
  it('leads over a bridge and never through a house or the river', () => {
    const [x, z] = [20 * M, -215 * M];
    const from = nearest(field.foot, -150 * M, 300 * M);
    const w = startWay(field.foot, x, z, [from]);
    // In pieces as in a battle, which has to come to the same as all at once.
    while (!w.done) workOn(w, 5000);
    let [px, pz] = [cellX(from), cellZ(from)];
    let n = 0;
    let shut = 0;
    while (downhill(w, px, pz) && n++ < 4000) {
      px += Math.trunc((dir.x * 1000) / 1024);
      pz += Math.trunc((dir.z * 1000) / 1024);
      if (!field.foot[cellOf(px, pz)]) shut++;
    }
    expect(Math.hypot(px - x, pz - z)).toBeLessThan(6 * M);
    // A metre's step may clip a corner; nothing more.
    expect(shut * 50).toBeLessThan(n);
  });
  it('knows its cells', () => {
    for (const k of [0, N + 1, N * N - 1]) expect(cellOf(cellX(k), cellZ(k))).toBe(k);
  });
});

describe('the company battle', () => {
  it('is the same battle from the same seed and orders', { timeout: 60000 }, () => {
    const a = play(3, 150);
    // A different battle in between must leave nothing behind.
    play(4, 20);
    expect(play(3, 150).g.hash()).toBe(a.g.hash());
    // Moves whenever the rules do: change it with them, and say so in the pull request.
    expect(a.g.hash()).toBe(2873581124);
  });

  it('keeps whole numbers only', { timeout: 60000 }, () => {
    const { g } = play(5, 60);
    const whole = (o: object) =>
      Object.entries(o).filter(([, v]) => typeof v === 'number' && !Number.isInteger(v));
    for (const o of [...g.battle.men, ...g.battle.cars, ...g.battle.squads, ...g.battle.companies])
      expect(whole(o)).toEqual([]);
  });

  it('is fought by both sides: places change hands, lorries come', { timeout: 120000 }, () => {
    const { g, said } = play(1, 480, [0, 1]);
    expect(said).toContain('0:took:south');
    expect(said).toContain('0:supplied');
    expect(said).toContain('1:supplied');
    expect(g.count(0)).toBeLessThan(g.sent[0]);
    expect(g.count(1)).toBeLessThan(g.sent[1]);
  });

  it('a vehicle half shot to pieces backs out of it, and is mended', { timeout: 60000 }, () => {
    const g = game(field, 1, { ai: [] });
    g.start();
    const c = g.battle.cars.find((o) => o.co === 2)!;
    g.give({ k: 'order', side: 0, co: 2, task: 'hold', x: 0, z: 0 });
    c.hurt = true;
    c.hp = 170;
    c.back = 10 * TPS;
    const [x, z] = [c.x, c.z];
    let slow = 0;
    for (let i = 0; i < 9 * TPS; i++) {
      g.step();
      slow = Math.min(slow, c.speed);
    }
    expect(slow).toBeLessThan(-1000);
    expect(Math.hypot(c.x - x, c.z - z)).toBeGreaterThan(8 * M);
    for (let i = 0; i < 40 * TPS; i++) g.step();
    expect(c.hurt).toBe(false);
  });

  it('a lost convoy leaves its company without', { timeout: 60000 }, () => {
    const g = game(field, 1, { ai: [] });
    g.start();
    const co = g.battle.companies[1];
    co.ammo = 0;
    while (!g.convoys.some((v) => v.to === 1)) g.step();
    for (const c of g.battle.cars) if (c.kind === 'lorry' && c.side === 0) c.dead = 1;
    for (let i = 0; i < 40 * TPS; i++) g.step();
    expect(co.ammo).toBe(0);
  });

  it('a company told to go somewhere else is on its way within a second and a half', () => {
    const g = game(field, 2, { ai: [1] });
    const go = (x: number, z: number) =>
      g.give({ k: 'order', side: 0, co: 1, task: 'attack', x: x * M, z: z * M });
    go(-62, 150);
    g.start();
    for (let i = 0; i < 90 * TPS; i++) g.step();
    const men = g.battle.men.filter((m) => m.co === 1 && g.battle.alive(m) && !m.squad.broken);
    expect(men.length).toBeGreaterThan(10);
    const from = men.map((m) => [m.x, m.z]);
    const c = g.battle.middle(1);
    go(c.x / M - 70, c.z / M + 60);
    for (let i = 0; i < 1.5 * TPS; i++) g.step();
    const off = men.filter((m, i) => Math.hypot(m.x - from[i][0], m.z - from[i][1]) > 2 * M);
    expect(off.length).toBeGreaterThan(men.length / 2);
  });

  it(
    'carriers waiting on the bridge for their men do not hold up the tanks',
    {
      timeout: 60000,
    },
    () => {
      const g = game(field, 1, { ai: [] });
      g.start();
      const { battle: b } = g;
      g.give({ k: 'order', side: 0, co: 0, task: 'attack', x: 96 * M, z: -92 * M });
      g.give({ k: 'order', side: 0, co: 2, task: 'support', x: 96 * M, z: -92 * M });
      g.step();
      // Nobody shoots: this is about the road.
      for (const o of [...b.men, ...b.cars]) if (o.side === 1) o.gone = true;
      // Their infantry never sets out, so they stand where they are: two by two on the bridge.
      for (const q of b.squads) if (q.co === 0) q.delay = 1e9;
      b.cars
        .filter((c) => c.co === 0)
        .forEach((c, i) => {
          c.x = (12 + (i >> 1) * 7) * M;
          c.z = (25 - (i >> 1) * 8 + (i % 2) * 4) * M;
        });
      for (let i = 0; i < 230 * TPS; i++) g.step();
      const tanks = b.cars.filter((c) => c.co === 2);
      expect(tanks.length).toBe(6);
      for (const c of tanks) expect(Math.hypot(c.x - 96 * M, c.z + 92 * M)).toBeLessThan(60 * M);
    },
  );

  it('burnt-out vehicles do not close the bridge', { timeout: 60000 }, () => {
    const g = game(field, 1, { ai: [] });
    g.start();
    const { battle: b } = g;
    g.give({ k: 'order', side: 0, co: 2, task: 'support', x: 96 * M, z: -92 * M });
    g.step();
    // Four across the middle of the bridge, and nobody left to shoot.
    const wrecks = b.cars.filter((c) => c.side === 1 && c.kind === 'ifv').slice(0, 4);
    for (const o of [...b.men, ...b.cars])
      if (o.side === 1 && !wrecks.includes(o as never)) o.gone = true;
    wrecks.forEach((c, i) => {
      c.dead = 1;
      c.x = (-19 + i * 3.5) * M;
      c.z = (52 + i * 2) * M;
    });
    for (let i = 0; i < 135 * TPS; i++) g.step();
    // All six are over by now; going round one by one took them half a minute longer.
    expect(b.cars.filter((c) => c.co === 2 && c.z < 30 * M).length).toBe(6);
  });

  it('a damaged tank still goes where it is told', () => {
    const { g } = play(3, 1);
    const { battle: b } = g;
    const c = b.cars.find((o) => o.co === 2)!;
    c.hp = 90;
    c.hurt = true;
    const [x, z] = [c.x, c.z];
    g.give({ k: 'order', side: 0, co: 2, task: 'support', x: -62 * M, z: 150 * M });
    for (let i = 0; i < 20 * TPS; i++) g.step();
    expect(Math.hypot(c.x - x, c.z - z)).toBeGreaterThan(30 * M);
  });

  it('men who meet in the open stop and fight', { timeout: 60000 }, () => {
    const g = game(field, 1, { ai: [] });
    g.start();
    const { battle: b } = g;
    // Two squads on the same road, each on its way past the other; the rest are not there.
    g.give({ k: 'order', side: 0, co: 0, task: 'attack', x: -62 * M, z: 150 * M });
    g.give({ k: 'order', side: 1, co: 6, task: 'attack', x: -110 * M, z: 400 * M });
    g.step();
    const pair = [0, 1].map((side) => b.squads.find((q) => q.co === (side ? 6 : 0))!);
    for (const o of b.men) if (!pair.includes(o.squad)) o.gone = true;
    for (const c of b.cars) c.gone = true;
    for (const o of b.companies) [o.men, o.cars] = [8, 0];
    pair.forEach((q, i) =>
      q.men.forEach((m, k) => {
        m.house = m.into = -1;
        m.going = false;
        m.x = (-125 + (k % 4) * 2) * M;
        m.z = (i ? 300 : 360) * M + (k >> 2) * 2 * M;
      }),
    );
    let shots = 0;
    for (let i = 0; i < 25 * TPS; i++) {
      g.step();
      shots += b.events.filter((e) => e.t === 'shot').length;
      b.events.length = 0;
    }
    expect(shots).toBeGreaterThan(60);
    // They have not walked through each other.
    const at = pair.map((q) => {
      const up = q.men.filter((m) => !m.down);
      return up.reduce((a, m) => a + m.z, 0) / (up.length || 1);
    });
    expect(at[0]).toBeGreaterThan(at[1]);
  });

  it('gives the enemy a plan from the seed, and not always the same one', () => {
    for (const role of ['attack', 'defend'] as const) {
      const of = (seed: number) => game(field, seed, { role }).plan;
      const drawn = Array.from({ length: 24 }, (_, i) => of(i + 1));
      expect(new Set(drawn).size).toBeGreaterThan(3);
      expect(of(7)).toBe(drawn[6]);
    }
  });

  it(
    'the player who defends has the town, and wins when nobody is left to attack it',
    { timeout: 60000 },
    () => {
      const g = game(field, 1, { role: 'defend', level: 'easy', length: 'short' });
      expect(g.holds.filter((h) => h.side === 0).length).toBeGreaterThan(5);
      // Ours stand north of the river, theirs come from the south.
      expect(g.battle.middle(0).z).toBeLessThan(0);
      expect(g.battle.middle(6).z).toBeGreaterThan(0);
      expect(g.battle.rear[0].z).toBeLessThan(g.battle.rear[1].z);
      g.start();
      for (const c of g.battle.companies) if (c.side) c.order.task = 'hold';
      for (const o of [...g.battle.men, ...g.battle.cars]) o.gone = o.side === 1;
      for (const q of g.battle.companies) if (q.side) q.gone = true;
      g.reserve[1].length = 0;
      for (let i = 0; i < 60 * TPS && !g.over; i++) g.step();
      expect(g.over).toBe('won');
    },
  );

  it('sends a reserve company when one is spent, and no more than there are', () => {
    const g = game(field, 1, { ai: [] });
    g.start();
    for (const m of g.battle.men) if (m.co === 0) m.down = true;
    for (const c of g.battle.cars) if (c.co === 0) c.dead = 1;
    for (let i = 0; i < 45 * TPS; i++) g.step();
    const fresh = g.battle.companies.filter((c) => c.side === 0 && c.slot === 0);
    expect(fresh.map((c) => c.gone)).toEqual([true, false]);
    expect(g.reserve[0].length).toBe(1);
  });
});
