// Plays the company battle without a screen:  npx vite-node tools/command/battle.ts [seed] [minutes]
/* global console, process */
import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { PLACES } from '../../src/sim/company/brodna';
import { openField } from '../../src/sim/company/field';
import { game } from '../../src/sim/company/game';

const raw = inflateRawSync(readFileSync('public/models/command/field.bin'));
const f = openField(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
const [seed = '1', minutes = '10', who = '1'] = process.argv.slice(2);
let t0 = performance.now();
const g = game(f, Number(seed), { ai: [...who].map(Number) as (0 | 1)[] });
const b = g.battle;
console.log('raised in', Math.round(performance.now() - t0), 'ms');
const M = 1000;
if (!who.includes('0')) {
  const go = (co: number, task: 'attack' | 'support', x: number, z: number) =>
    g.give({ k: 'order', side: 0, co, task, x: x * M, z: z * M });
  go(1, 'attack', -62, 150);
  go(2, 'support', -50, 110);
  go(0, 'attack', 96, -92);
  go(3, 'attack', -268, -246);
  go(4, 'support', -62, 150);
}
g.start();
const tally: Record<string, number> = {};
let worst = 0;
t0 = performance.now();
for (let i = 0; i < Number(minutes) * 60 * 20 && !g.over; i++) {
  const t = performance.now();
  g.step();
  worst = Math.max(worst, performance.now() - t);
  for (const e of b.events) {
    tally[e.t] = (tally[e.t] ?? 0) + 1;
    const at = (b.tick / 20).toFixed(0);
    if (e.t === 'say') console.log(`${at}s ${e.side ? 'them' : 'us'} ${e.co}: ${e.key}`);
    if (e.t === 'knocked')
      console.log(`${at}s knocked out ${e.c.side ? 'their' : 'our'} ${e.c.kind}`);
  }
  b.events.length = 0;
  if (b.tick % 1200 === 0) {
    console.log(
      `--- ${b.tick / 1200} min  men ${[0, 1].map((s) => b.men.filter((m) => m.side === s && b.alive(m)).length)}  ` +
        g.holds.map((h, i) => `${PLACES[i].key}:${h.side}`).join(' ') +
        '\n   ' +
        b.companies
          .filter((c) => !c.gone && c.kind !== 'supply')
          .map((c) => {
            const m = b.middle(c.id);
            return `${c.side ? 'E' : 'P'}${c.slot} ${Math.round(b.strength(c) / 10)}% ${Math.round(m.x / M)},${Math.round(m.z / M)} a${Math.round(c.ammo / M)}`;
          })
          .join(' | '),
    );
  }
}
console.log(g.over, (b.tick / 1200).toFixed(1), 'min', g.reserve);
console.log(
  'ms a tick',
  ((performance.now() - t0) / b.tick).toFixed(2),
  'worst',
  worst.toFixed(1),
  JSON.stringify(tally),
  'hash',
  g.hash(),
);
