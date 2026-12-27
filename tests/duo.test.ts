import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { report } from '../src/front/words';
import { openField } from '../src/sim/company/field';
import { STAGES } from '../src/sim/front/duo';
import { type Game, game } from '../src/sim/front/game';
import type { Seat } from '../src/sim/front/war';

const raw = inflateRawSync(readFileSync('public/models/command/field.bin'));
const field = openField(
  raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer,
);
const fresh = (seed = 1) =>
  game(field, { seed, map: 'brodna', computer: [null, 'easy'], duo: true });
const said: string[] = [];
const play = (g: Game, ticks: number, until: () => boolean = () => false) => {
  for (let i = 0; i < ticks && g.war.over === null && !until(); i++) {
    g.step();
    for (const e of g.war.events) if (e.t === 'say' && !e.side) said.push(`${e.by} ${e.key}`);
    g.war.events.length = 0;
  }
};
const own = (g: Game, by: Seat) => g.war.live.filter((u) => !u.side && u.by === by && !u.dead);
const barracks = (g: Game, by: Seat) =>
  g.war.buildings.find((b) => !b.side && b.by === by && b.kind === 'barracks')!;

describe('a battle for two', () => {
  it('gives each a base, an army and a purse of his own', () => {
    const g = fresh();
    const w = g.war;
    for (const by of [0, 1] as Seat[]) {
      const kinds = w.buildings.filter((b) => !b.side && b.by === by).map((b) => b.kind);
      expect(kinds.sort()).toEqual(['barracks', 'command', 'motors']);
      expect(own(g, by).length).toBeGreaterThan(10);
    }
    expect(own(g, 0).length).toBe(own(g, 1).length);
    g.give({ k: 'man', side: 0, by: 1, on: true });
    const [a, b] = [w.purse(0, 0).supplies, w.purse(0, 1).supplies];
    // One can not train in the other's barracks, nor with his money.
    g.give({ k: 'train', side: 0, by: 1, building: barracks(g, 0).id, kind: 'rifle' });
    play(g, 2);
    expect(barracks(g, 0).queue.length).toBe(0);
    g.give({ k: 'train', side: 0, by: 1, building: barracks(g, 1).id, kind: 'rifle' });
    play(g, 2);
    expect(barracks(g, 1).queue.length).toBe(1);
    expect(w.purse(0, 1).supplies).toBeLessThan(b);
    expect(w.purse(0, 0).supplies).toBeGreaterThanOrEqual(a);
    const n = own(g, 1).length;
    play(g, 400);
    expect(own(g, 1).length).toBeGreaterThan(n);
    expect(own(g, 0).length).toBe(n);
  });

  it('waits for both where they are to go together', () => {
    const g = fresh();
    const two = g.two!;
    g.give({ k: 'man', side: 0, by: 1, on: true });
    play(g, 1);
    two.state.stage = 1;
    const cross = g.war.map.places.findIndex((p) => p.key === 'cross');
    const at = g.war.map.places[cross];
    for (const u of g.war.live) if (u.side) u.gone = true;
    g.war.holds[cross].side = 0;
    const put = (by: Seat) =>
      own(g, by)
        .filter((u) => u.kind === 'rifle')
        .slice(0, 4)
        .forEach((u, i) => {
          u.x = at.x + i * 1500;
          u.z = at.z;
        });
    put(0);
    play(g, 200);
    expect(two.near[0]).toBeGreaterThan(2);
    expect(two.goal.over).toBe(false);
    said.length = 0;
    put(1);
    const men = own(g, 0).length;
    const { supplies } = g.war.purse(0, 0);
    play(g, 200, () => two.goal.over);
    expect(two.goal.over).toBe(true);
    expect(said).toContain('-1 reached:bridge');
    expect(own(g, 0).length).toBeGreaterThan(men);
    expect(g.war.purse(0, 0).supplies).toBeGreaterThanOrEqual(supplies + 500);
    play(g, 400, () => !two.goal.over);
    expect(two.goal.key).toBe('hold');
    expect(said).toContain('0 goal:hold');
    expect(said).toContain('1 goal:hold');
  });

  it('can be won, one goal after the other, and comes out the same twice', () => {
    const [a, b] = [fresh(2), fresh(2)];
    // The computer leads both.
    for (const g of [a, b]) g.give({ k: 'man', side: 0, by: 0, on: false });
    const seen: string[] = [];
    play(a, 20 * 60 * 40, () => {
      if (seen.at(-1) !== a.two!.goal.key) seen.push(a.two!.goal.key);
      return false;
    });
    expect(a.war.over).toBe(0);
    expect(seen).toEqual(STAGES.map((s) => s.key));
    play(b, a.war.tick);
    expect(b.war.hash()).toBe(a.war.hash());
  }, 120000);

  it('has words for every goal', () => {
    for (const { key } of STAGES) {
      expect(report(`goal:${key}`)?.text).not.toMatch(/undefined/);
      expect(report(`reached:${key}`)?.text).toBeTruthy();
    }
  });
});
