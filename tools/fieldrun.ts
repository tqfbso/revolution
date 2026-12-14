// Headless battles of the field prototype with scripted plans, for balance:
//   npx vite-node tools/fieldrun.ts [plan] [seed] [verbose]
// Prints first contact, how long squads stay in contact, losses and the result.
import { createGame, tickGame } from '../src/sim/field/game';
import {
  type Battle,
  type Command,
  EV_BROKEN,
  EV_CONTACT,
  EV_DOWN,
  EV_KILLED,
  EV_OBJECTIVE,
  EV_SIDE_BROKEN,
  EV_WAVERING,
  EVENT_FIELDS,
  PHASE_FIGHT,
  PHASE_OVER,
  SIDE_PLAYER,
  V_ASSAULT,
  V_FIRE,
  V_HOLD,
  V_MOVE,
  V_RUSH,
  V_SMOKE,
  V_SNEAK,
  PRESETS,
} from '../src/sim/field/battle';
import { PLANS } from '../src/sim/field/plans';

const m = (v: number) => v * 1000;
void m;
void [V_ASSAULT, V_FIRE, V_HOLD, V_MOVE, V_RUSH, V_SMOKE, V_SNEAK, PRESETS];

export function run(plan: string, seed: number, verbose: boolean) {
  const g = createGame(seed);
  const b: Battle = g.b;
  const p = PLANS[plan];
  for (const c of p.setup) tickGame(g, [c]);
  tickGame(g, [{ t: 'go' }]);
  let firstContact = -1;
  let firstRange = 0;
  const names = (el: number) => (el >= 0 ? b.elements[el].name : 'side');
  const fired = p.when.map(() => -1);
  const shots = [0, 0];
  const hits = [0, 0];
  while (b.phase === PHASE_FIGHT) {
    const cmds: Command[] = [];
    p.when.forEach((w, k) => {
      if (fired[k] < 0 && w.test(b, fired)) {
        fired[k] = b.tick;
        cmds.push(...w.cmds);
      }
    });
    tickGame(g, cmds);
    for (let k = 0; k < b.shots.length; k += 8) {
      shots[b.side[b.shots[k + 7]]] += b.shots[k + 5];
      hits[b.side[b.shots[k + 7]]] += b.shots[k + 6];
    }
    for (let k = 0; k < b.events.length; k += EVENT_FIELDS) {
      const [t, side, el] = [b.events[k], b.events[k + 1], b.events[k + 2]];
      if (t === EV_CONTACT && firstContact < 0) {
        firstContact = b.tick;
        // range between the nearest pair of fighting men
        let best = 1e12;
        for (let i = 0; i < b.count; i++)
          for (let j = 0; j < b.count; j++)
            if (b.side[i] === 0 && b.side[j] === 1 && b.state[i] < 2 && b.state[j] < 2)
              best = Math.min(best, Math.hypot(b.x[i] - b.x[j], b.y[i] - b.y[j]));
        firstRange = Math.round(best / 1000);
      }
      if (
        verbose &&
        [
          EV_CONTACT,
          EV_DOWN,
          EV_KILLED,
          EV_BROKEN,
          EV_WAVERING,
          EV_SIDE_BROKEN,
          EV_OBJECTIVE,
        ].includes(t)
      )
        console.log(
          `${(b.tick / 600).toFixed(1).padStart(5)} min  ${['contact', 'down', 'killed', 'broken', 'wavering', 'SIDE BROKEN', 'objective'][[EV_CONTACT, EV_DOWN, EV_KILLED, EV_BROKEN, EV_WAVERING, EV_SIDE_BROKEN, EV_OBJECTIVE].indexOf(t)]}  ${side === SIDE_PLAYER ? 'us' : 'them'}  ${names(el)}`,
        );
    }
    if (verbose && b.tick % 600 === 0)
      console.log(
        `  [${b.tick / 600} min] morale ${b.morale.join('/')} ` +
          b.elements
            .filter((e) => e.men.length)
            .map(
              (e) =>
                `\n    ${e.name.padEnd(10)} st${e.state} coh${e.cohesion} at ${Math.round(e.ax / 1000)},${Math.round(e.ay / 1000)} men ${e.men.filter((i) => b.state[i] < 2).length}/${e.men.length} step ${e.stepAt}/${e.steps.length} supp ${Math.round(e.men.reduce((a, i) => a + b.supp[i], 0) / e.men.length)}`,
            )
            .join('') +
          `\n    shots ${shots.join('/')} hits ${hits.join('/')}`,
      );
  }
  return {
    plan,
    seed,
    result: ['-', 'WON', 'LOST', 'WITHDREW'][b.result],
    minutes: +(b.tick / 600).toFixed(1),
    firstContact: +(firstContact / 600).toFixed(1),
    firstRange,
    usDown: b.stats.down[0],
    usKilled: b.stats.killed[0],
    themDown: b.stats.down[1],
    themKilled: b.stats.killed[1],
    morale: b.morale.join('/'),
  };
}

const [plan = 'flank', seed = '1', verbose = ''] = process.argv.slice(2);
if (plan === 'all') {
  for (const p of Object.keys(PLANS))
    for (let s = 1; s <= Number(seed); s++) console.log(JSON.stringify(run(p, s, false)));
} else console.log(run(plan, Number(seed), verbose === 'v'));
void PHASE_OVER;
