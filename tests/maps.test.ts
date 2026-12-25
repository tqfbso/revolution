import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { SCENES } from '../src/front/maps';
import { report } from '../src/front/words';
import { cellOf, openField } from '../src/sim/company/field';
import { type MapKey, MAPS } from '../src/sim/front/places';
import { type Unit, war } from '../src/sim/front/war';

const load = (key: MapKey) => {
  const raw = inflateRawSync(readFileSync(`public/models/command/${SCENES[key].field}`));
  return openField(
    raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer,
  );
};
const M = 1000;

describe('the maps', () => {
  for (const key of Object.keys(MAPS) as MapKey[])
    it(`${key}: everybody can get everywhere, and neither side has much the shorter way`, () => {
      const map = MAPS[key];
      const { ground: g } = war(load(key), 1, { map });
      const [a, b] = map.bases;
      const ways = map.places.map((p) =>
        [false, true].map((wheels) => {
          g.place(p.x, p.z, wheels ? g.tracks : g.foot);
          expect(Math.hypot(g.at.x - p.x, g.at.z - p.z), p.key).toBeLessThan(8 * M);
          const r = g.road(wheels, p.x, p.z);
          while (!r.now) g.work(1 << 24);
          const l = [a, b].map((o) => g.along(r, o.x, o.z));
          g.drop(r);
          expect(Math.min(...l), p.key).toBeGreaterThan(0);
          return l;
        }),
      );
      // The road the last reserves come up, 300 m behind each base, is open ground too.
      for (const [to, from] of [
        [a, b],
        [b, a],
      ]) {
        const k = (300 * M) / Math.hypot(to.x - from.x, to.z - from.z);
        const [x, z] = [to.x + (to.x - from.x) * k, to.z + (to.z - from.z) * k].map((v) =>
          Math.round(Math.max(-704 * M, Math.min(704 * M, v))),
        );
        g.place(x, z, g.tracks);
        expect(Math.hypot(g.at.x - x, g.at.z - z), 'reserves').toBeLessThan(40 * M);
      }
      // As many places nearer to the one as to the other, give or take; about as far is neither's.
      const near = (i: number) => ways.filter(([foot]) => foot[i] * 20 < foot[1 - i] * 19).length;
      expect(Math.abs(near(0) - near(1))).toBeLessThanOrEqual(3);
    });

  it('Strazna: woods hide a man, open snow does not, and the castle sees far', () => {
    const map = MAPS.strazna;
    const field = load('strazna');
    const w = war(field, 1, { map });
    const g = w.ground;
    const run = (seconds: number) => {
      for (let i = 0; i < seconds * 20; i++) {
        w.step();
        w.events.length = 0;
      }
    };
    const soldiers = (side: number) => w.live.filter((u) => u.side === side && u.kind === 'rifle');
    const put = (u: Unit, x: number, z: number) => {
      [u.x, u.z, u.seen] = [x, z, -100000];
    };
    /** a point round the castle at a distance, in woods or in the open */
    const find = (wood: number, from: { x: number; z: number }, near: number, far: number) => {
      for (let r = near; r < far; r += 4)
        for (let i = 0; i < 64; i++) {
          const x = from.x + Math.round(Math.cos(i / 10.2) * r) * M;
          const z = from.z + Math.round(Math.sin(i / 10.2) * r) * M;
          const deep = [-14, -7, 0, 7, 14].every((dx) =>
            [-14, -7, 0, 7, 14].every(
              (dz) =>
                g.wood![cellOf(x + dx * M, z + dz * M)] === wood &&
                g.foot[cellOf(x + dx * M, z + dz * M)] > 0,
            ),
          );
          if (deep) return { x, z };
        }
      throw new Error('no such place');
    };
    const castle = map.places.findIndex((p) => p.sees);
    const at = map.places[castle];
    const [one, two] = soldiers(1);
    const open = find(0, at, 180, 300);
    const trees = find(1, at, 180, 330);
    // Nobody holds the castle: at such a range nobody sees them.
    put(one, open.x, open.z);
    put(two, trees.x, trees.z);
    run(2);
    expect(one.seen).toBeLessThan(0);
    w.holds[castle].side = 0;
    put(one, open.x, open.z);
    put(two, trees.x, trees.z);
    run(2);
    expect(one.seen).toBeGreaterThan(0);
    expect(two.seen).toBeLessThan(0);
    // Out of the castle's reach a man in the trees is found only from close by.
    w.holds[castle].side = -1;
    const watcher = soldiers(0)[0];
    for (const [d, seen] of [
      [130, false],
      [20, true],
    ] as const) {
      put(two, trees.x, trees.z);
      put(watcher, trees.x + d * M, trees.z);
      run(1);
      expect(two.seen > 0, `${d} m`).toBe(seen);
    }
  });

  it('says nothing on the radio about a river where there is none', () => {
    const wet = /river|bridge|bank|crossing|crossroads|square|station/i;
    for (const p of MAPS.strazna.places)
      for (const what of ['took', 'gone', 'losing'])
        for (let i = 0; i < 3; i++) expect(report(`${what}:${p.key}`)!.text).not.toMatch(wet);
    // Four men of the enemy near the command post: a warning, but not that they are over a river.
    const w = war(load('strazna'), 3, { map: MAPS.strazna });
    const men = w.live.filter((u) => u.side === 1 && u.kind === 'rifle').slice(0, 5);
    const post = w.buildings.find((b) => b.side === 0 && b.kind === 'command')!;
    const said: string[] = [];
    for (let i = 0; i < 400; i++) {
      men.forEach((u, k) => {
        [u.x, u.z] = [post.x + (45 + k * 2) * M, post.z];
      });
      w.step();
      for (const e of w.events) if (e.t === 'say' && e.side === 0) said.push(e.key);
      w.events.length = 0;
    }
    expect(said).toContain('close');
    expect(said).not.toContain('crossing');
    expect(report('close')!.text).not.toMatch(wet);
  });

  it('gives the Rebels their own voices, and never one of the Army', () => {
    const own = /^(reb|four|five|crew|howl):/;
    const all = Object.values(MAPS).flatMap((m) => m.places.map((p) => p.key));
    for (const key of all)
      for (const what of ['took', 'gone', 'losing'])
        expect(report(`${what}:${key}`, 'rebel')!.key, `${what}:${key}`).toMatch(own);
    // With no recording of their own the words are only read.
    for (const key of ['lostheld', 'crossing', 'rocket:tank', 'flanked', 'launch', 'shot', 'grip'])
      expect(report(key, 'rebel')!.key, key).toMatch(/^$|^(reb|four|five|crew|howl):/);
  });
});
