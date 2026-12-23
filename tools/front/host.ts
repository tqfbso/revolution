// Measures the rules of the Velna with a great many units, all of them ordered over the river at
// each other in groups, again and again:
//   npx vite-node tools/front/host.ts [units a side] [seconds] [units in a group]
/* global console, process */
import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { openField } from '../../src/sim/company/field';
import { game } from '../../src/sim/front/game';
import { BASES, PLACES } from '../../src/sim/front/places';

const raw = inflateRawSync(readFileSync('public/models/command/field.bin'));
const f = openField(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
const [host = '200', seconds = '120', size = '40'] = process.argv.slice(2);
const g = game(f, { seed: 5, computer: [null, null], host: Number(host) });
const w = g.war;
w.prepare();
const times: number[] = [];
const orders: number[] = [];
for (let i = 0; i < Number(seconds) * 20; i++) {
  // Every ten seconds a third of the groups gets a new order.
  if (i % 200 === 0)
    for (const side of [0, 1] as const) {
      const l = w.live.filter((u) => u.side === side && u.kind !== 'lorry' && !u.dead);
      const n = Number(size);
      for (let k = 0; k * n < l.length; k++) {
        if (i && (k + i / 200) % 3) continue;
        const to = k % 3 ? PLACES[(k * 5 + i / 200) % PLACES.length] : BASES[side ? 0 : 1];
        const t = performance.now();
        w.run({
          k: 'go',
          side,
          units: l.slice(k * n, k * n + n).map((u) => u.id),
          x: to.x,
          z: to.z,
          rush: false,
        });
        orders.push(performance.now() - t);
      }
    }
  const t = performance.now();
  g.step();
  times.push(performance.now() - t);
  w.events.length = 0;
}
const part = (l: number[], p: number) => {
  const s = l.slice().sort((a, b) => a - b);
  return (s[Math.floor((s.length - 1) * p)] ?? 0).toFixed(1);
};
const left = [0, 1].map((s) => w.live.filter((u) => u.side === s && u.kind !== 'lorry').length);
console.log(
  `${host} a side: tick mean ${(times.reduce((a, b) => a + b, 0) / times.length).toFixed(1)} ms, ` +
    `half ${part(times, 0.5)}, 95% ${part(times, 0.95)}, worst ${part(times, 1)}; ` +
    `an order ${part(orders, 0.5)}, worst ${part(orders, 1)}; left ${left.join(' v ')} ` +
    `hash ${w.hash()}`,
);
