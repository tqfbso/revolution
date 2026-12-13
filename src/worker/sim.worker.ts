// The simulation runs here, at a fixed tick, away from the renderer.
import { TURN } from '../sim/fixed';
import { due, setupBattle, type Scripted } from '../sim/scenario';
import {
  createWorld,
  hashWorld,
  SHOT_FIELDS,
  step,
  TICK_MS,
  type Command,
  type World,
} from '../sim/world';
import type { Snapshot, ToWorker } from './protocol';

let world: World | null = null;
let script: Scripted[] = [];
let pending: Command[] = [];
let paused = false;
let next = 0;

function send(w: World, stepMs: number): void {
  const n = w.count;
  const pos = new Float32Array(n * 3);
  const heading = new Float32Array(n);
  const info = new Uint8Array(n * 4);
  const suppress = new Uint16Array(n);
  for (let i = 0; i < n; i++) {
    pos[i * 3] = w.x[i] / 1000;
    pos[i * 3 + 1] = w.y[i] / 1000;
    pos[i * 3 + 2] = w.z[i] / 1000;
    heading[i] = (w.heading[i] / TURN) * Math.PI * 2;
    info[i * 4] = w.team[i];
    info[i * 4 + 1] = w.state[i];
    info[i * 4 + 2] = w.posture[i];
    info[i * 4 + 3] = w.role[i];
    suppress[i] = w.suppress[i];
  }
  const shotCount = w.shots.length / SHOT_FIELDS;
  const shots = new Float32Array(shotCount * 7);
  for (let s = 0; s < shotCount; s++) {
    for (let k = 0; k < 6; k++) shots[s * 7 + k] = w.shots[s * SHOT_FIELDS + 1 + k] / 1000;
    shots[s * 7 + 6] = w.shots[s * SHOT_FIELDS + 7] >= 0 ? 1 : 0;
  }
  const msg: Snapshot = {
    type: 'snapshot',
    tick: w.tick,
    hash: hashWorld(w),
    count: n,
    pos,
    heading,
    info,
    suppress,
    shots,
    stepMs,
  };
  (self as unknown as Worker).postMessage(msg, [
    pos.buffer,
    heading.buffer,
    info.buffer,
    suppress.buffer,
    shots.buffer,
  ]);
}

function loop(): void {
  if (!world) return;
  const now = performance.now();
  if (!paused && now >= next) {
    const t0 = performance.now();
    step(world, [...due(script, world.tick), ...pending]);
    pending = [];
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
    script = setupBattle(world, m.squads);
    // Fast-forward for screenshots and testing: ?skip=seconds.
    while (world.tick < m.skipTicks) step(world, due(script, world.tick));
    next = performance.now();
    loop();
  } else if (m.type === 'pause') paused = m.paused;
  else if (m.type === 'commands') pending.push(...m.commands);
};
