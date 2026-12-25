// How even two armies are: plays them against each other from both sides of a map, computer against
// computer, and says who came out ahead and by how much.
//   MAP=strazna npx vite-node tools/front/sides.ts rebel regular [first seed] [seeds] [minutes] [level]
/* global console, process */
import type { Army } from '../../src/sim/front/armies';
import type { Level } from '../../src/sim/front/commander';
import { game } from '../../src/sim/front/game';
import { UNIT_KINDS } from '../../src/sim/front/kinds';
import { field, key, map } from './place';

const [a = 'rebel', b = 'regular', first = '1', seeds = '1', minutes = '15', level = 'normal'] =
  process.argv.slice(2);
/** what a side has standing, in supplies, with fuel at three for one */
const worth = (w: ReturnType<typeof game>['war'], side: number) =>
  w.live.reduce((n, u) => {
    const o = w.specOf(u);
    return u.side === side && !u.dead ? n + (o.supplies + 3 * o.fuel) / o.n : n;
  }, 0);
for (let seed = Number(first); seed < Number(first) + Number(seeds); seed++)
  for (const turned of [false, true]) {
    const armies = (turned ? [b, a] : [a, b]) as [Army, Army];
    const l = level as Level;
    const g = game(field, { seed, map: key, computer: [l, l], armies });
    const w = g.war;
    const me = turned ? 1 : 0;
    /** places held by the first army less those of the other, summed over the war */
    let ground = 0;
    while (w.tick < Number(minutes) * 1200 && w.over === null) {
      g.step();
      w.events.length = 0;
      if (w.tick % 1200 === 0)
        for (const h of w.holds) if (h.side >= 0) ground += h.side === me ? 1 : -1;
    }
    const min = w.tick / 1200;
    const [x, y] = [worth(w, me), worth(w, 1 - me)];
    const who = w.over === null ? 'open' : w.over === me ? `${a} WON` : `${b} WON`;
    const has = (side: number) =>
      UNIT_KINDS.map((k) => [k, w.live.filter((u) => u.side === side && u.kind === k).length])
        .filter(([, n]) => n)
        .map(([k, n]) => `${String(k).slice(0, 3)}${n}`)
        .join(' ');
    console.log(
      `${map.key} ${seed} ${turned ? 'S1' : 'S0'} ${who} ${min.toFixed(1)}m ground ${(ground / min).toFixed(1)} worth ${Math.round(x)}:${Math.round(y)} lost ${w.tally[me].lost}:${w.tally[1 - me].lost} hauled ${w.tally[me].hauled}:${w.tally[1 - me].hauled} fuel ${Math.round(w.store[me].fuel)}:${Math.round(w.store[1 - me].fuel)} | ${has(me)} | ${has(1 - me)}`,
    );
  }
