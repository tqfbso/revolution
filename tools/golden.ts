// The golden game: the same scripted minutes played from the same seed. The world hash is
// taken every simulated minute. tests/determinism.test.ts pins these values in Node;
// tools/crossbrowser.mjs demands the same values in Chromium, Firefox and WebKit.
import { createWorld, hashWorld, step, TICK_HZ } from '../src/sim/world';

export function play(seed: number, minutes: number): string[] {
  const w = createWorld(seed);
  const marks: string[] = [];
  for (let t = 0; t < minutes * 60 * TICK_HZ; t++) {
    step(w);
    if (w.tick % (60 * TICK_HZ) === 0) marks.push(hashWorld(w).toString(16).padStart(8, '0'));
  }
  return marks;
}

/** What tools/crossbrowser.mjs compares between JavaScript engines. */
export function crossCheck(): string[] {
  return [...play(7, 3), ...play(1234, 2)];
}
