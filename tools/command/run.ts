// Plays the bridge battle without a screen:  npx vite-node tools/command/run.ts [seed] [plan]
/* global console, process */
import { readFileSync } from 'node:fs';
import { battle, HEAD, SQUARE, type Out } from '../../src/command/battle';
import { layStreet } from '../../src/command/street';
import { openTown, type TownFile } from '../../src/command/town';
import { ways } from '../../src/command/ways';

const town = openTown(
  JSON.parse(readFileSync('public/models/command/town.json', 'utf8')) as TownFile,
);
const w = ways(town);
const cover = layStreet(town, w).cover;
const tally: Record<string, number> = {};
const note = (k: string) => () => void (tally[k] = (tally[k] ?? 0) + 1);
const [seed = '1', plan = 'default'] = process.argv.slice(2);
const out: Out = {
  shot: note('shots'),
  strike: note('strikes'),
  gun: note('guns'),
  rocket: note('rockets'),
  hole: note('holes'),
  blast: note('blasts'),
  smoke: note('smoke'),
  shell: note('shells'),
  knocked: (c) =>
    console.log(`${b.now.toFixed(0)}s  knocked out: ${c.side ? 'their' : 'our'} ${c.kind}`),
  fell: note('fell'),
  say: (who, what) => console.log(`${b.now.toFixed(0)}s  ${who}: ${what}`),
};
const t0 = performance.now();
const b = battle(town, w, cover, out, Number(seed));
console.log('raised in', Math.round(performance.now() - t0), 'ms', b.total);
if (plan === 'default') {
  b.order('A', { task: 'attack', x: SQUARE.x, z: SQUARE.z });
  b.order('B', { task: 'support', x: -112, z: 40 });
  b.order('C', { task: 'support', x: -62, z: 78, then: { x: 50, z: -120 } });
}
b.start();
if (plan === 'default') b.mortar('smoke', HEAD.x + 8, HEAD.z - 30);
const t1 = performance.now();
let n = 0;
while (b.now < 420 && !b.over) {
  b.tick();
  if (++n % 600 === 0) {
    const a = b.men.filter((m) => m.squad.company === 'A' && !m.down);
    const mid = [
      a.reduce((s, m) => s + m.x, 0) / Math.max(1, a.length),
      a.reduce((s, m) => s + m.z, 0) / Math.max(1, a.length),
    ];
    console.log(
      `${b.now.toFixed(0)}s  ours ${b.count(0)} theirs ${b.count(1)}  A at ${mid.map(Math.round)}  ifv ${b.cars
        .filter((c) => c.company === 'A')
        .map((c) => (c.dead ? 'x' : `${Math.round(c.x)},${Math.round(c.z)}`))
        .join(' ')}`,
    );
  }
}
console.log(
  b.over,
  `${b.now.toFixed(0)}s`,
  'ms per tick',
  ((performance.now() - t1) / n).toFixed(2),
  JSON.stringify(tally),
);
