// Plays the Velna without a screen, computer against computer:
//   npx vite-node tools/front/battle.ts [seed] [minutes] [level of 0] [level of 1] [quiet] [income, as 100,45]
/* global console, process */
import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { openField } from '../../src/sim/company/field';
import type { Level } from '../../src/sim/front/commander';
import { game } from '../../src/sim/front/game';
import { UNIT_KINDS } from '../../src/sim/front/kinds';
import { PLACES } from '../../src/sim/front/places';

const raw = inflateRawSync(readFileSync('public/models/command/field.bin'));
const f = openField(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
const [seed = '1', minutes = '10', a = 'normal', b = 'normal', quiet = '', earn = ''] =
  process.argv.slice(2);
let t0 = performance.now();
const g = game(f, {
  seed: Number(seed),
  computer: [a as Level, b as Level],
  ...(earn && { income: earn.split(',').map(Number) as [number, number] }),
});
const w = g.war;
console.log('raised in', Math.round(performance.now() - t0), 'ms');
t0 = performance.now();
w.prepare();
console.log('ways in', Math.round(performance.now() - t0), 'ms');
let worst = 0;
let worstAt = 0;
const tally: Record<string, number> = {};
t0 = performance.now();
const km = (v: number) => Math.round(v / 1000);
for (let i = 0; i < Number(minutes) * 1200 && w.over === null; i++) {
  const t = performance.now();
  g.step();
  const d = performance.now() - t;
  if (d > worst) [worst, worstAt] = [d, w.tick];
  for (const e of w.events) {
    tally[e.t] = (tally[e.t] ?? 0) + 1;
    if (quiet) continue;
    const s = `${(w.tick / 20).toFixed(0)}s`;
    if (e.t === 'say' && e.key !== 'brought') console.log(s, e.side ? 'them' : 'us', e.key);
    if (e.t === 'begun' || e.t === 'lost')
      console.log(
        s,
        e.b.side ? 'them' : 'us',
        e.t,
        e.b.kind,
        e.b.house >= 0 ? 'in a house' : '',
        km(e.b.x),
        km(e.b.z),
      );
  }
  w.events.length = 0;
  if (w.tick % 1200 === 0) {
    const line = [0, 1].map((side) => {
      const l = w.live.filter((u) => u.side === side);
      const st = w.store[side];
      return (
        `${side ? 'E' : 'P'} ${Math.round(st.supplies)}/${Math.round(st.fuel)} room ${w.used(side as 0)}/${w.room(side as 0)} ` +
        UNIT_KINDS.map((k) => `${k[0]}${k[1]}${l.filter((u) => u.kind === k).length}`).join(' ') +
        ` lost ${w.tally[side].lost} hauled ${w.tally[side].hauled} b${w.buildings.filter((x) => x.side === side && !x.dead).length} ` +
        JSON.stringify(g.minds[side].state, (k, v) =>
          k === 'b'
            ? v
              ? v.kind
              : null
            : k === 'x' || k === 'z'
              ? km(v)
              : k === 'since'
                ? undefined
                : v,
        )
      );
    });
    console.log(
      `--- ${w.tick / 1200} min  ${w.holds.map((h, j) => `${PLACES[j].key}:${h.side}`).join(' ')}`,
    );
    for (const l of line) console.log('   ', l);
  }
}
console.log('won by', w.over, 'after', (w.tick / 1200).toFixed(1), 'min', JSON.stringify(w.tally));
console.log(
  'ms a tick',
  ((performance.now() - t0) / w.tick).toFixed(2),
  'worst',
  worst.toFixed(1),
  'at',
  worstAt,
  JSON.stringify(tally),
  w.hash(),
);
