import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { build } from '../src/command/build';
import { apart, unlike } from '../src/command/fronts';
import { type Look, looks, topOf } from '../src/command/looks';
import { Shell } from '../src/command/shell';
import { plots } from '../src/command/plots';
import { layStreet } from '../src/command/street';
import { HOUSE, type House, openTown, TOWNHOUSE, type TownFile } from '../src/command/town';
import { cell, ways } from '../src/command/ways';

const file = JSON.parse(readFileSync('public/models/command/town.json', 'utf8')) as TownFile;
const drawn = (h: House, k: Look) => {
  const o = new Shell(h);
  build(o, h, k, true);
  return o;
};

describe('what the houses of a town look like', () => {
  const town = openTown(file);
  const all = looks(town);

  it('gives the same town every time', () => {
    expect(looks(openTown(file))).toEqual(all);
  });

  it('has many sorts of house, and none that takes over', () => {
    const count = new Map<string, number>();
    for (const [i, k] of all.entries())
      if (Math.hypot(town.houses[i].x, town.houses[i].z) < 700 && k.make !== 'hut')
        count.set(k.make, (count.get(k.make) ?? 0) + 1);
    const n = [...count.values()].reduce((a, b) => a + b, 0);
    expect(count.size).toBeGreaterThan(25);
    expect(Math.max(...count.values()) / n).toBeLessThan(0.35);
  });

  it('gives next to no house the look of its neighbour', () => {
    const homes = town.houses.filter((h) => h.style === HOUSE || h.style === TOWNHOUSE);
    let [pairs, paint, face] = [0, 0, 0];
    homes.forEach((a, i) => {
      for (const b of homes.slice(i + 1)) {
        if (Math.hypot(a.x - b.x, a.z - b.z) > 25) continue;
        const [k, o] = [all[a.id], all[b.id]];
        pairs++;
        if (apart(k.paint, o.paint) < 0.12) paint++;
        if (unlike(k.face, o.face) < 0.25) face++;
      }
    });
    expect(pairs).toBeGreaterThan(500);
    expect(paint / pairs).toBeLessThan(0.02);
    expect(face / pairs).toBeLessThan(0.1);
  });

  it('sets fences, sheds and trees off the streets and out of the houses', () => {
    const w = ways(town);
    const walls = layStreet(town, w).walls;
    const p = plots(town, w, walls);
    expect(p.things.length).toBeGreaterThan(5000);
    expect(p).toEqual(plots(town, w, walls));
    const bad = [...p.things, ...p.trees.map(([, x, z]) => ({ x, z }))].filter(
      ({ x, z }) => w.road[cell(x, z)] || town.house[cell(x, z)] >= 0,
    );
    expect(bad).toEqual([]);
  });

  it('is never lower than the rules think, so nobody shoots from the air', () => {
    town.houses.forEach((h, i) => {
      expect(all[i].h + all[i].roof).toBeGreaterThan(h.floors * h.floorH - 0.6);
    });
  });

  it('draws each with sound corners, inside its height and near its ground', () => {
    town.houses.forEach((h, i) => {
      const o = drawn(h, all[i]);
      expect(o.idx.length).toBeLessThan(4000 * 3);
      const r = Math.hypot(h.hl, h.hw) + 4;
      let bad = 0;
      for (let k = 0; k < o.pos.length; k += 3) {
        const [x, y, z] = [o.pos[k] - h.x, o.pos[k + 1] - h.base, o.pos[k + 2] - h.z];
        if (!(Math.hypot(x, z) < r && y > -3 && y < topOf(all[i]) + 1)) bad++;
        const n = Math.hypot(o.nor[k], o.nor[k + 1], o.nor[k + 2]);
        if (!(Math.abs(n - 1) < 0.01)) bad++;
      }
      expect(bad, `${all[i].make} ${i}`).toBe(0);
    });
  });

  it('works for a town with no squares, rails or bridges, and heeds its landmarks', () => {
    const bare = openTown({
      ...file,
      bridges: [],
      spans: [],
      rails: [],
      squares: [],
      landmarks: [
        [300, 'keep'],
        [301, 'round'],
      ],
    });
    const k = looks(bare);
    expect([k[300].make, k[301].make]).toEqual(['keep', 'round']);
    for (const i of [300, 301]) expect(drawn(bare.houses[i], k[i]).idx.length).toBeGreaterThan(100);
  });
});
