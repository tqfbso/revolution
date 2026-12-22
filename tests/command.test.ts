import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { battle, HEAD, SQUARE, type Out } from '../src/command/battle';
import { LINES } from '../src/command/radio';
import { layStreet } from '../src/command/street';
import { openTown, type TownFile } from '../src/command/town';
import { ways } from '../src/command/ways';

const town = openTown(
  JSON.parse(readFileSync('public/models/command/town.json', 'utf8')) as TownFile,
);

function play(seed: number, until: number) {
  const said: string[] = [];
  const quiet = () => {};
  const out: Out = {
    shot: quiet,
    strike: quiet,
    gun: quiet,
    rocket: quiet,
    hole: quiet,
    blast: quiet,
    smoke: quiet,
    shell: quiet,
    knocked: quiet,
    fell: quiet,
    say: (who, key) => said.push(`${who}:${key}`),
  };
  const w = ways(town);
  const b = battle(town, w, layStreet(town, w).cover, out, seed);
  b.order('A', { task: 'attack', x: SQUARE.x, z: SQUARE.z });
  b.order('B', { task: 'support', x: -112, z: 40 });
  b.order('C', { task: 'support', x: -62, z: 78, then: { x: 50, z: -120 } });
  b.start();
  b.mortar('smoke', HEAD.x + 8, HEAD.z - 30);
  while (b.now < until && !b.over) b.tick();
  return { b, said };
}

describe('the bridge at Brodna', () => {
  it(
    'the suggested plan gets the first company over the bridge and wins',
    { timeout: 60000 },
    () => {
      const { b, said } = play(2, 400);
      expect(said).toContain('A:contact');
      expect(said).toContain('A:across');
      expect(b.over).toBe('won');
    },
  );

  it('plays the same from the same seed', { timeout: 60000 }, () => {
    const at = () => {
      const { b } = play(5, 45);
      return b.men.map((m) => [m.x, m.z, m.down]);
    };
    expect(at()).toEqual(at());
  });

  it('every line on the net has its recording', () => {
    for (const key of Object.keys(LINES))
      expect(existsSync(`public/audio/command/${key.replaceAll(':', '_')}.mp3`), key).toBe(true);
  });
});
