import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import type { Link } from '../src/front/coop/link';
import { guesting, hosting, type Team } from '../src/front/coop/team';
import { type Entry, type Msg, order, pack, parse } from '../src/front/coop/wire';
import type { Order } from '../src/front/play';
import { openField } from '../src/sim/company/field';
import { game } from '../src/sim/front/game';

const raw = inflateRawSync(readFileSync('public/models/command/field.bin'));
const field = openField(
  raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer,
);
const later = () => new Promise<void>((done) => setTimeout(done));

/** A line between two ends in one process; what is sent goes through JSON as over the network. */
function wire(): [Link, Link] {
  let open = true;
  const make = (): Link => ({
    send: () => {},
    close: () => {},
    onMessage: () => {},
    onClose: () => {},
  });
  const ends: [Link, Link] = [make(), make()];
  ends.forEach((e, i) => {
    e.send = (m) => {
      const text = JSON.stringify(m);
      expect(text.length).toBeLessThan(16000);
      const v = open ? parse(JSON.parse(text)) : null;
      if (v) ends[1 - i].onMessage(v);
    };
    e.close = () => {
      if (!open) return;
      open = false;
      ends[1 - i].onClose();
    };
  });
  return ends;
}

/** One browser: a war, driven the way the page does it. */
function screen(t: Team, seed: number) {
  const g = game(field, { seed, computer: [null, 'easy'] });
  return {
    g,
    play(ticks: number) {
      const n = Math.min(ticks, t.pace(g.war.tick).most);
      for (let i = 0; i < n; i++) {
        for (const o of t.take(g.war.tick)) g.give({ ...o, side: 0 });
        g.step();
        g.war.events.length = 0;
        t.ran(g.war);
      }
    },
  };
}
const go = (x: number, z: number, units = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]): Order =>
  ({ k: 'go', units, x, z, rush: false }) as Order;

describe('playing with friends', () => {
  const party = async () => {
    const host = hosting({ build: 'b', match: 'm', seed: 7, map: 'brodna', name: 'Ana' });
    let cut = () => {};
    const join = async (id: string, build = 'b') => {
      const g = guesting({
        build,
        id,
        name: id,
        again: 0,
        dial: async () => {
          const [a, b] = wire();
          cut = () => {
            a.onClose();
            a.close();
          };
          host.admit(a);
          return b;
        },
      });
      g.tend(1);
      await later();
      return g;
    };
    return { host, join, cut: () => cut() };
  };

  it('gives the same war to a host, a guest, one who lost the line and one who comes late', async () => {
    const { host, join, cut } = await party();
    const bo = await join('Bo');
    expect(host.seats.map((s) => s.name)).toEqual(['Ana', 'Bo']);
    host.level = 'normal';
    host.level = 'easy';
    host.start();
    expect(bo.room).toMatchObject({ seed: 7, level: 'easy', live: true });
    const [a, b] = [screen(host, 7), screen(bo, 7)];
    const round = (n: number) => {
      a.play(n);
      host.flush();
      b.play(1e9);
    };
    host.give(go(-120000, 150000));
    round(30);
    // Both build and train; the guest's order is carried out by both.
    bo.give({ k: 'train', building: 0, kind: 'engineer' } as Order);
    round(200);
    expect(b.g.war.tick).toBe(a.g.war.tick);
    expect(b.g.war.hash()).toBe(a.g.war.hash());
    const queued = a.g.war.store[0].supplies;

    cut();
    expect(bo.line).toBe('lost');
    expect(host.seats[1].here).toBe(false);
    host.give(go(-60000, 120000, [4, 5, 6]));
    round(150);
    expect(b.g.war.tick).toBeLessThan(a.g.war.tick);
    bo.tend(3);
    await later();
    expect(bo.line).toBe('open');
    bo.give(go(-100000, 200000, [7, 8]));
    round(150);
    expect(b.g.war.hash()).toBe(a.g.war.hash());

    const cy = await join('Cy');
    expect(cy.you).toBe(2);
    const c = screen(cy, 7);
    round(120);
    c.play(1e9);
    expect(c.g.war.tick).toBe(a.g.war.tick);
    expect(c.g.war.hash()).toBe(a.g.war.hash());
    expect([bo.odd, cy.odd]).toEqual([-1, -1]);
    expect(queued).toBeGreaterThan(0);

    // The orders did count: without them it is another war.
    const none = screen(hosting({ build: 'b', match: 'n', seed: 7, map: 'brodna', name: '' }), 7);
    none.play(a.g.war.tick);
    expect(none.g.war.hash()).not.toBe(a.g.war.hash());
  });

  it('notices a war that has gone its own way', async () => {
    const { host, join } = await party();
    const bo = await join('Bo');
    host.start();
    const [a, b] = [screen(host, 7), screen(bo, 7)];
    b.g.war.units[0].x += 1;
    a.play(100);
    b.play(1e9);
    expect(bo.odd).toBe(100);
  });

  it('lets a guest play on alone when the host is gone', async () => {
    const { host, join, cut } = await party();
    const bo = await join('Bo');
    host.start();
    const [a, b] = [screen(host, 7), screen(bo, 7)];
    a.play(50);
    host.flush();
    cut();
    b.play(1e9);
    expect(bo.pace(b.g.war.tick).most).toBe(0);
    bo.alone();
    bo.give(go(-120000, 150000));
    b.play(40);
    expect(b.g.war.tick).toBe(90);
    expect(b.g.war.units[0].speed).toBeGreaterThan(0);
  });

  it('turns away another version and a fifth player', async () => {
    const { host, join } = await party();
    expect((await join('Old', 'a')).refused).toBe('build');
    for (const n of ['Bo', 'Cy', 'Di']) await join(n);
    expect((await join('Ed')).refused).toBe('full');
    expect(host.seats.length).toBe(4);
  });

  it('reads no order the rules can not', () => {
    const o = { k: 'train', building: 3, kind: 'rifle' };
    expect(order(o)).toEqual(o);
    expect(order({ ...o, side: 1 })).toEqual(o);
    for (const bad of [
      null,
      { ...o, kind: 'toString' },
      { ...o, building: 0.5 },
      { k: 'go', units: [1], x: 1e9, z: 0, rush: false },
      { k: 'build', units: [], kind: 'command', x: 0, z: 0, yaw: 0, house: -1 },
      { k: 'win' },
    ])
      expect(order(bad)).toBeNull();
    expect(parse({ t: 'f', to: 5, l: [[1, { k: 'win' }]] })).toBeNull();
  });

  it('cuts a long record into pieces that never vouch for half a tick', () => {
    const units = Array.from({ length: 300 }, (_, i) => 1000 + i);
    const l: Entry[] = Array.from({ length: 40 }, (_, i) => [i >> 2, go(i, i, units)]);
    const parts = pack(l, 99) as Extract<Msg, { t: 'f' }>[];
    expect(parts.length).toBeGreaterThan(3);
    expect(parts.flatMap((p) => p.l)).toEqual(l);
    parts.forEach((p, i) => {
      const rest = parts.slice(i + 1).flatMap((q) => q.l);
      for (const e of rest) expect(e[0]).toBeGreaterThanOrEqual(p.to);
    });
  });
});
