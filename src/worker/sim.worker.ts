// The simulation runs here, at a fixed tick, away from the renderer.
import { createWorld, hashWorld, step, TICK_MS, type World } from '../sim/world';
import { TURN } from '../sim/fixed';
import type { Snapshot, ToWorker } from './protocol';

let world: World | null = null;
let paused = false;
let next = 0;

function send(w: World, stepMs: number): void {
  const pos = new Float32Array(w.count * 3);
  const heading = new Float32Array(w.count);
  for (let i = 0; i < w.count; i++) {
    pos[i * 3] = w.x[i] / 1000;
    pos[i * 3 + 1] = w.y[i] / 1000;
    pos[i * 3 + 2] = w.z[i] / 1000;
    heading[i] = (w.heading[i] / TURN) * Math.PI * 2;
  }
  const msg: Snapshot = {
    type: 'snapshot',
    tick: w.tick,
    hash: hashWorld(w),
    count: w.count,
    pos,
    heading,
    stepMs,
  };
  (self as unknown as Worker).postMessage(msg, [pos.buffer, heading.buffer]);
}

function loop(): void {
  if (!world) return;
  const now = performance.now();
  if (!paused && now >= next) {
    const t0 = performance.now();
    step(world);
    const t1 = performance.now();
    send(world, t1 - t0);
    next += TICK_MS;
    if (now - next > 500) next = now; // fell far behind (tab hidden): do not spiral
  }
  setTimeout(loop, Math.max(0, next - performance.now()));
}

onmessage = (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  if (m.type === 'start') {
    world = createWorld(m.seed);
    next = performance.now();
    loop();
  } else if (m.type === 'pause') paused = m.paused;
};
