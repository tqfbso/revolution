import { readdirSync, readFileSync } from 'node:fs';
import { gunzipSync, inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { openField } from '../src/sim/company/field';
import type { Army } from '../src/sim/front/armies';
import { type Game, game, goesOn, type Saved, type Setup } from '../src/sim/front/game';
import { SAVED } from '../src/sim/front/keep';
import { mission } from '../src/sim/front/missions';

const ground = (file: string) => {
  const raw = inflateRawSync(readFileSync(`public/models/command/${file}`));
  return openField(
    raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer,
  );
};
const fields = { brodna: ground('field.bin'), strazna: ground('strazna.bin') };
const play = (g: Game, ticks: number) => {
  for (let i = 0; i < ticks; i++) {
    g.step();
    g.war.events.length = 0;
  }
};
const exact = (g: Game) => JSON.stringify(g.save(true).text);
const through = (s: Saved): Saved => JSON.parse(JSON.stringify(s));
/** battles written down by this version and the ones before it */
const old = readdirSync('tests/saves')
  .filter((n) => n.endsWith(`-${SAVED}.json.gz`))
  .map(
    (n) =>
      [n, JSON.parse(gunzipSync(readFileSync(`tests/saves/${n}`)).toString()) as Saved] as const,
  );

describe('a saved battle', () => {
  // Fails when something the rules go by was left out of a `keep`.
  it.each([
    ['brodna', 3, 80, undefined, undefined, undefined],
    ['strazna', 5, 0, undefined, undefined, undefined],
    ['brodna', 7, 0, mission('saved'), undefined, undefined],
    ['brodna', 4, 60, undefined, ['rebel', 'regular'], undefined],
    ['brodna', 6, 0, undefined, undefined, true],
  ] as const)(
    'goes on to the bit when all of it is kept (%s)',
    (map, seed, host, mission, a_, duo) => {
      const armies = a_ && ([...a_] as [Army, Army]);
      const setup: Setup = { seed, map, computer: ['hard', 'hard'], host, mission, armies, duo };
      const a = game(fields[map], setup);
      // At odd moments, so that what is only half done is in it.
      for (const at of [1503, 1207]) {
        play(a, at);
        a.give({ k: 'fire', side: 0, what: 'he', x: 0, z: 0 });
        const b = game(fields[map], setup, a.save(true));
        play(a, 250);
        play(b, 250);
        expect(b.war.hash(), `after tick ${a.war.tick}`).toBe(a.war.hash());
        expect(exact(b) === exact(a), `all of it after tick ${a.war.tick}`).toBe(true);
      }
    },
  );

  it.each(old)('of an earlier build goes on, and the same for everybody (%s)', (_, s) => {
    const f = fields[s.setup.map!];
    const [a, b] = [0, 1].map(() => game(f, s.setup, through(s)));
    expect(a.war.live.length).toBeGreaterThan(40);
    expect(a.war.tick).toBeGreaterThan(10000);
    // Whose it is of two was not written down yet: there was one.
    expect([...a.war.live, ...a.war.buildings].every((o) => o.by === 0)).toBe(true);
    play(a, 400);
    play(b, 400);
    expect(b.war.hash()).toBe(a.war.hash());
    // Nothing in it has become anything but a whole number.
    expect(() => a.save()).not.toThrow();
  });

  it('is turned down when it is not what this version can play', () => {
    const [, s] = old[0];
    const f = fields[s.setup.map!];
    const other = fields[s.setup.map === 'brodna' ? 'strazna' : 'brodna'];
    expect(goesOn(other, through(s))).toBe(false);
    expect(goesOn(f, { ...through(s), v: SAVED + 1 })).toBe(false);
    const spoil = (by: (t: Saved['text']) => void) => {
      const c = through(s);
      by(c.text);
      return goesOn(f, c);
    };
    expect(spoil((t) => void (t.o.length = 5))).toBe(false);
    expect(spoil((t) => void (t.s[0][0] = '__proto__'))).toBe(false);
    const words = (v: string) => (t: Saved['text']) => {
      for (const l of t.o) for (let i = 1; i < l.length; i++) if (l[i] === 'rifle') l[i] = v;
    };
    expect(spoil(words('<img src=x>'))).toBe(false);
    expect(spoil(words('halberd'))).toBe(false);
  });

  // A field more is fine if it may start as it does for somebody new. If one goes, or comes to mean
  // something else, a battle saved before can not go on: raise SAVED in src/sim/front/keep.ts and
  // write new ones down with tools/front/save.ts. Then bring this list up to date.
  it('has the fields it had', () => {
    const g = game(fields.brodna, { seed: 1, computer: ['hard', 'hard'] });
    const names = (o: object) => Object.keys(o).join(' ');
    expect({
      war: names(g.war.keep()),
      ground: names(g.war.ground.keep(false)),
      mind: names(g.minds[0].keep()),
      unit: names(g.war.units[0]),
      building: names(g.war.buildings[0]),
      hold: names(g.war.holds[0]),
    }).toMatchInlineSnapshot(`
      {
        "building": "id side by kind house x z yaw done need hp full dead known queue rally target wait shots gap fired aim hit x1 z1",
        "ground": "rows kept taken decks roads jobs exact",
        "hold": "side since supplies fuel lorries want next taking",
        "mind": "rng memory parties waves next beaten calm stage put_by opened probed garrison lost held looked scouts hurt ops",
        "unit": "id side by kind foot x z yaw speed hp dead onBack gone task group slotX slotZ there delay told fix house into work goX goZ going fear low cover contact target scan wait shots gap rounds fired seen reload tube luck turret aimed back smoked held close mine halt shy threw sky load fuel haul home people army make way under bare fixed wreck sly",
        "war": "ground rng units live buildings later screens eyes darts launched struck store tally holds inN inSide setUp tick over grip goal called groups said heads links wide chain inView found sown fleet fallen paceOf wrecks placeRoads storeRoads strays bound",
      }
    `);
  });
});
