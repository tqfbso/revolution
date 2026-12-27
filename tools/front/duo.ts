// Plays a battle for two without a screen, the computer in the place of both or of one:
//   npx vite-node tools/front/duo.ts [seed] [minutes] [level] [who is missing: both, one] [quiet] [how
//   large the computer lets an army grow]
/* global console, process */
import type { Level } from '../../src/sim/front/commander';
import { ALLY } from '../../src/sim/front/duo';
import { game } from '../../src/sim/front/game';
import { field } from './place';

const [seed = '1', minutes = '25', level = 'easy', who = 'both', quiet = '', room] =
  process.argv.slice(2);
if (room) ALLY.room = Number(room);
const g = game(field, { seed: Number(seed), computer: [null, level as Level], duo: true });
const w = g.war;
const two = g.two!;
if (who === 'both') two.man[0] = false;
let worst = 0;
let n = -1;
const at = () =>
  `${Math.floor(w.tick / 1200)}:${String(Math.floor(w.tick / 20) % 60).padStart(2, '0')}`;
const t0 = performance.now();
for (let i = 0; i < Number(minutes) * 1200 && w.over === null; i++) {
  const t = performance.now();
  g.step();
  worst = Math.max(worst, performance.now() - t);
  if (two.state.stage !== n) console.log(at(), 'goal', STAGE((n = two.state.stage)));
  if (!quiet)
    for (const e of w.events)
      if (e.t === 'say' && !e.side && /^(took|gone|reached|contact|close|baselost)/.test(e.key))
        console.log('  ', at(), e.key);
  w.events.length = 0;
  if (w.tick % 1200 === 0) {
    const of = (side: number, by: number) => {
      const l = w.live.filter((u) => u.side === side && u.by === by && u.kind !== 'lorry');
      return `${l.length} (${l.filter((u) => !u.foot).length} vehicles)`;
    };
    const st = w.store.map((q) => `${q.supplies}/${q.fuel}`);
    console.log(
      at(),
      `| west ${of(0, 0)} ${st[0]} | east ${of(0, 1)} ${st[2]} | enemy guards ${of(1, 0)} waves ${of(1, 1)} | lost ${w.tally[0].lost}:${w.tally[1].lost} waves ${two.state.waves}`,
    );
  }
}
function STAGE(i: number) {
  return `${i + 1} ${two.goal.key}`;
}
console.log(
  w.over === null ? 'nobody' : w.over ? 'the enemy' : 'the two',
  'won at',
  at(),
  `ms a tick ${((performance.now() - t0) / w.tick).toFixed(2)} worst ${worst.toFixed(0)}`,
  w.hash(),
);
