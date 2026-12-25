import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { openField } from '../src/sim/company/field';
import { game } from '../src/sim/front/game';
import {
  COMES,
  mission,
  type Mission,
  nextMission,
  readMission,
  type Result,
  resultOf,
} from '../src/sim/front/missions';
import { type MapKey, MAPS } from '../src/sim/front/places';

const load = (file: string) => {
  const raw = inflateRawSync(readFileSync(`public/models/command/${file}`));
  return openField(
    raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer,
  );
};
const fields: Record<MapKey, ReturnType<typeof load>> = {
  brodna: load('field.bin'),
  strazna: load('strazna.bin'),
};
const start = (map: MapKey, m: Mission, foe: 'easy' | null = null) => {
  const g = game(fields[map], { seed: 3, map, computer: [null, foe], mission: m });
  const run = (seconds: number, until = () => false) => {
    for (let i = 0; i < seconds * 20 && !until(); i++) {
      g.step();
      g.war.events.length = 0;
    }
  };
  return { w: g.war, run };
};
const done: Result = {
  battle: 'leave',
  won: true,
  seconds: 1000,
  lost: 20,
  army: { rifle: 9, tank: 1 },
  supplies: 300,
  people: 200,
  ruins: [4, 40],
};

describe('the campaign', () => {
  it('brings people out by lorry, and those of a lorry that is hit walk back', () => {
    const { w, run } = start('brodna', mission('t'));
    const all = () =>
      w.goal.done +
      w.goal.waiting.reduce((a, b) => a + b, 0) +
      w.live.reduce((n, u) => n + u.people, 0);
    expect(all()).toBe(320);
    const full = () => w.live.find((u) => u.people > 0);
    run(120, () => !!full());
    const lorry = full()!;
    const waiting = w.goal.waiting[lorry.haul];
    // Shot dead from close by.
    const enemies = w.live.filter((u) => u.side === 1 && u.kind !== 'lorry');
    lorry.hp = 1;
    enemies.forEach((u, i) => ([u.x, u.z] = [lorry.x + 30000, lorry.z + i * 1500]));
    run(20, () => lorry.dead > 0);
    expect(lorry.dead).toBeGreaterThan(0);
    expect(w.goal.waiting[lorry.haul]).toBeGreaterThanOrEqual(waiting);
    expect(all()).toBe(320);
    for (const u of enemies) u.gone = true;
    run(200, () => w.goal.done > 0);
    expect(w.goal.done).toBeGreaterThan(0);
    expect(all()).toBe(320);
  });

  it('counts the time the castle is held, and keeps it when the castle is lost', () => {
    const { w, run } = start('strazna', mission('t', { battle: 'castle' }));
    const [i] = w.goal.places;
    expect(MAPS.strazna.places[i].key).toBe('castle');
    run(5);
    expect(w.goal.done).toBe(0);
    expect(w.holds[i].side).toBe(1);
    // Everybody of theirs is gone, bunker and all.
    for (const u of w.live) if (u.side === 1) u.gone = true;
    for (const b of w.buildings) if (b.side === 1 && b.kind === 'bunker') b.dead = 1;
    w.holds[i].side = 0;
    run(10);
    const n = w.goal.done;
    expect(n).toBeGreaterThan(8);
    w.holds[i].side = 1;
    run(10);
    expect(w.goal.done).toBe(n);
    w.holds[i].side = 0;
    w.goal.done = w.goal.need - 3;
    run(5);
    expect(w.over).toBe(0);
    expect(w.goal.won).toBe(true);
  });

  it('hands on who is left, what is in store, and the ruins to the battle on the same ground', () => {
    const two = nextMission('t', [done], 'armour')!;
    expect(two).toMatchObject({ battle: 'castle', supplies: 300, people: 200, ruins: [] });
    const { w } = start('strazna', two);
    const count = (kind: string) =>
      w.live.filter((u) => u.side === 0 && u.kind === kind && !u.dead).length;
    // The survivor and the two who offered; eight of the base, nine who came, ten volunteers.
    expect(count('tank')).toBe(3);
    expect(count('rifle')).toBe(27);
    const plain = start('strazna', { ...two, help: null, supplies: 0 }).w;
    expect(w.store[0].supplies - plain.store[0].supplies).toBe(300);

    const three = nextMission('t', [done, { ...done, battle: 'castle' }], null)!;
    expect(three).toMatchObject({ battle: 'home', risen: true, ruins: [4, 40] });
    const h = start('brodna', three).w;
    expect([h.ground.fallen[4], h.ground.fallen[40]]).toEqual([1, 1]);
    expect(h.buildings[0].x).toBe(MAPS.brodna.bases[1].x);
    const old = h.map.places.findIndex((p) => p.key === 'old');
    expect(h.holds[old].side).toBe(0);
    expect(nextMission('t', [done, done, done], null)).toBeNull();
  });

  it('lets whoever loses go on, with half', () => {
    const { w, run } = start('brodna', mission('t', { army: { rifle: 80, tank: 6 } }));
    w.buildings[0].hp = 0;
    w.buildings[0].dead = 1;
    run(2);
    expect(w.over).toBe(1);
    const r = resultOf(w, 'leave');
    expect(r.won).toBe(false);
    expect(r.army.tank).toBe(3);
    expect((r.army.tank ?? 0) * 4 + (r.army.rifle ?? 0)).toBeLessThanOrEqual(COMES / 2);
    expect(nextMission('t', [r], null)?.battle).toBe('castle');
  });

  it('reads back what it wrote, and nothing else', () => {
    const m = nextMission('abc', [done], 'drones')!;
    expect(readMission(JSON.parse(JSON.stringify(m)))).toEqual(m);
    for (const bad of [
      null,
      { ...m, battle: 'constructor' },
      { ...m, help: 'toString' },
      { ...m, army: { rifle: 1.5 } },
      { ...m, army: { rifle: 200, tank: 100 } },
      { ...m, ruins: [-1] },
      { ...m, supplies: 1e9 },
    ])
      expect(readMission(bad)).toBeNull();
  });
});
