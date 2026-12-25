// The campaign without a screen: the clumsy beginner of novice.ts, or the computer, plays side 0
// through all its battles, and what is left of one goes into the next.
//   npx vite-node tools/front/campaign.ts [level] [seed] [battle to play alone] [seconds an order]
/* global console, process */
import type { Level } from '../../src/sim/front/commander';
import {
  BATTLES,
  type BattleKey,
  nextMission,
  type Result,
  resultOf,
} from '../../src/sim/front/missions';
import { load } from './place';
import { novice } from './player';

const [level = 'easy', seed = '1', only = '', every = '15'] = process.argv.slice(2);
const run: Result[] = [];
for (;;) {
  const m = nextMission('try', run, null);
  if (!m) break;
  const { map } = BATTLES[m.battle];
  if (only && only !== m.battle) {
    run.push({
      battle: m.battle,
      won: true,
      seconds: 900,
      lost: 30,
      army: { rifle: 14, gunner: 3, ifv: 1 },
      supplies: 400,
      people: 200,
      ruins: [],
    });
    continue;
  }
  const r = novice({
    field: load(map),
    key: map,
    mission: m,
    level: level as Level,
    seed: Number(seed),
    every: Number(every),
    minutes: 45,
    gather: 26,
    tips: true,
    tell: only ? (s) => console.log(s) : null,
  });
  const o = resultOf(r.war, m.battle);
  run.push(o);
  const { ruins, ...rest } = o;
  console.log(
    m.battle,
    JSON.stringify(m.army),
    '->',
    JSON.stringify({
      ...rest,
      ruins: ruins.length,
      goal: r.war.goal.done,
      places: r.places,
      over: r.over,
      min: r.min,
      lost: r.lost,
      killed: r.killed,
    }),
  );
  if (only) break;
}
export type { BattleKey };
