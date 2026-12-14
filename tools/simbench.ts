// Simulation cost in Node: mean and worst tick for a battle of `squads` squads a side over
// ten minutes (scripted attackers, AI defenders; the AI's thinking is timed too). The M1 gate is 100 men (five squads a side): mean under 2 ms, worst
// under 8 ms; it exits 1 when over.   npx vite-node tools/simbench.ts [squads] [minutes]
import { createAi, thinkAi } from '../src/sim/ai';
import { due, setupBattle } from '../src/sim/scenario';
import { createWorld, STATE_DEAD, STATE_DOWN, step, TICK_HZ } from '../src/sim/world';

const squads = Number(process.argv[2] ?? 5);
const minutes = Number(process.argv[3] ?? 10);
// One unmeasured game first, so the timings are of compiled code, not of the JIT warming up.
{
  const warm = createWorld(7);
  const wa = createAi();
  const ws = setupBattle(warm, squads, true, wa);
  for (let t = 0; t < 2 * 60 * TICK_HZ; t++)
    step(warm, [...due(ws, warm.tick), ...thinkAi(warm, wa)]);
}
const t0 = performance.now();
const w = createWorld(7);
const ai = createAi();
const script = setupBattle(w, squads, true, ai);
const setup = performance.now() - t0;
const times: number[] = [];
for (let t = 0; t < minutes * 60 * TICK_HZ; t++) {
  const a = performance.now();
  const cmds = [...due(script, w.tick), ...thinkAi(w, ai)];
  step(w, cmds);
  times.push(performance.now() - a);
  if (process.env.SLOW && times[times.length - 1] > 1)
    console.log('slow tick', t, times[times.length - 1].toFixed(2), cmds.length);
}
const sorted = [...times].sort((a, b) => a - b);
const mean = times.reduce((a, b) => a + b, 0) / times.length;
let dead = 0;
let down = 0;
for (let i = 0; i < w.count; i++) {
  if (w.state[i] === STATE_DEAD) dead++;
  if (w.state[i] === STATE_DOWN) down++;
}
console.log(
  `${w.count} men, ${minutes} min: setup ${setup.toFixed(0)} ms, tick mean ${mean.toFixed(3)} ms, p99 ${sorted[Math.floor(sorted.length * 0.99)].toFixed(2)} ms, worst ${sorted[sorted.length - 1].toFixed(2)} ms; fired ${w.fired}, hits ${w.hits}, dead ${dead}, down ${down}`,
);
const worst = sorted[sorted.length - 1];
if (squads === 5 && (mean > 2 || worst > 8)) {
  console.log('OVER the M1 budget: mean 2 ms, worst 8 ms');
  process.exit(1);
}
