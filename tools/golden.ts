// The golden game: two squads (twenty men) in the slice block, ten minutes from one seed:
// each attacking squad plays a scripted assault on a building the AI defends. The world hash is taken every simulated minute. tests/determinism.test.ts pins
// the values in Node; tools/crossbrowser.mjs demands the same values in Chromium, Firefox
// and WebKit, and the per-tick hashes are folded into one value to catch any tick that differs.
import { createAi, thinkAi } from '../src/sim/ai';
import { assault, demoCharges, due, setupBattle } from '../src/sim/scenario';
import { hashInt } from '../src/sim/hash';
import { createWorld, hashWorld, step, STATE_DEAD, TICK_HZ } from '../src/sim/world';

export function play(seed: number, minutes: number, squads = 1) {
  const w = createWorld(seed);
  const ai = createAi();
  const script = [
    ...setupBattle(w, squads, false, ai),
    ...Array.from({ length: squads }, (_, s) => assault(w, s, 60 * TICK_HZ + s * 200)).flat(),
    ...demoCharges(w, 30 * TICK_HZ, 50 * TICK_HZ),
  ];
  const marks: string[] = [];
  let every = 0;
  for (let t = 0; t < minutes * 60 * TICK_HZ; t++) {
    step(w, [...due(script, w.tick), ...thinkAi(w, ai)]);
    every = hashInt(every, hashWorld(w));
    if (w.tick % (60 * TICK_HZ) === 0) marks.push(hashWorld(w).toString(16).padStart(8, '0'));
  }
  let dead = 0;
  for (let i = 0; i < w.count; i++) if (w.state[i] === STATE_DEAD) dead++;
  return { marks, every: every.toString(16).padStart(8, '0'), fired: w.fired, hits: w.hits, dead };
}

/** What tools/crossbrowser.mjs compares between JavaScript engines. */
export function crossCheck(): string[] {
  const a = play(7, 10, 1);
  const b = play(99, 3, 2);
  return [...a.marks, a.every, ...b.marks, b.every];
}
