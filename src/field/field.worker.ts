// The field battle's simulation runs here at 10 ticks a second, away from the renderer. While
// the battle is paused for planning, orders apply at once and nothing else moves; after Go it
// never stops.
import {
  type Battle,
  type Command,
  HEARD,
  PHASE_FIGHT,
  PHASE_OVER,
  SEEN,
  SIDE_PLAYER,
  TICK_MS,
  apply,
} from '../sim/field/battle';
import { createGame, hashGame, tickGame, type Game } from '../sim/field/game';
import { PLANS } from '../sim/field/plans';
import { TURN } from '../sim/fixed';
import type { ElementView, FieldSnapshot, ToFieldWorker } from './protocol';

let game: Game | null = null;
let pending: Command[] = [];
let next = 0;
let plan: string | undefined;
let fired: number[] = [];
let tickMs = TICK_MS;

const mt = (v: number) => v / 1000;
const rad = (a: number) => (a / TURN) * Math.PI * 2;

function snapshot(b: Battle, stepMs: number): FieldSnapshot {
  const n = b.count;
  const x = new Float32Array(n);
  const y = new Float32Array(n);
  const heading = new Float32Array(n);
  const know = new Uint8Array(n);
  const lastX = new Float32Array(n);
  const lastY = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    x[i] = mt(b.x[i]);
    y[i] = mt(b.y[i]);
    heading[i] = rad(b.heading[i]);
    if (b.side[i] === SIDE_PLAYER) know[i] = 2;
    else {
      const k = b.know[SIDE_PLAYER * n + i];
      know[i] = k >= SEEN ? 2 : k >= HEARD ? 1 : 0;
      lastX[i] = mt(b.lastX[SIDE_PLAYER * n + i]);
      lastY[i] = mt(b.lastY[SIDE_PLAYER * n + i]);
    }
  }
  const elements: ElementView[] = b.elements.map((e) => ({
    state: e.state,
    cohesion: e.cohesion,
    broken: e.broken,
    shaken: e.shaken,
    ax: mt(e.ax),
    ay: mt(e.ay),
    facing: rad(e.facing),
    steps: e.steps.slice(e.stepAt).flatMap((s) => [s.verb, mt(s.x), mt(s.y), s.code]),
    started: e.started,
    path: e.side === SIDE_PLAYER ? e.path.slice(e.pathAt).map(mt) : [],
    rules: e.rules.slice(),
    smoke: e.smoke,
    he: e.he,
    smokeMissions: e.smokeMissions,
    dx: mt(e.dx),
    dy: mt(e.dy),
    hasFire: e.hasFire,
    fireX: mt(e.fireX),
    fireY: mt(e.fireY),
    lost: e.lost,
    pace: e.pace,
  }));
  const missions: number[] = [];
  for (const mi of b.missions)
    if (mi.side === SIDE_PLAYER) missions.push(mt(mi.x), mt(mi.y), (mi.landTick - b.tick) / 10);
  return {
    type: 'snapshot',
    tick: b.tick,
    phase: b.phase,
    result: b.result,
    hash: hashGame(game!),
    stepMs,
    x,
    y,
    heading,
    posture: b.posture.slice(),
    state: b.state.slice(),
    supp: b.supp.slice(),
    moving: b.moving.slice(),
    know,
    lastX,
    lastY,
    health: b.health.slice(),
    elements,
    missions,
    clouds: b.clouds.flatMap((c) => [mt(c.x), mt(c.y), mt(c.r)]),
    shots: b.shots.map((v, k) => (k % 8 === 4 || k % 8 >= 5 ? v : mt(v))),
    blasts: b.blasts.map((v, k) => (k % 3 === 2 ? v : mt(v))),
    events: b.events.map((v, k) => (k % 5 >= 3 ? mt(v) : v)),
    codes: b.codes.slice(),
    moraleState: b.moraleState.slice(),
    objectiveTicks: b.objectiveTicks,
    stats: { down: [...b.stats.down], killed: [...b.stats.killed], light: [...b.stats.light] },
  };
}

function send(stepMs: number) {
  const s = snapshot(game!.b, stepMs);
  postMessage(s);
}

function loop() {
  if (!game) return;
  const b = game.b;
  const now = performance.now();
  if (b.phase === PHASE_FIGHT) {
    // catch up after a stall, but never run more than five ticks at once
    let runs = 0;
    while (now >= next && runs < 40) {
      const cmds = pending;
      pending = [];
      if (plan) {
        const p = PLANS[plan];
        p.when.forEach((w, k) => {
          if (fired[k] < 0 && w.test(b, fired)) {
            fired[k] = b.tick;
            cmds.push(...w.cmds);
          }
        });
      }
      const t0 = performance.now();
      tickGame(game, cmds);
      send(performance.now() - t0);
      next += tickMs;
      runs++;
      if ((b.phase as number) === PHASE_OVER) break;
    }
    if (now - next > 500) next = now;
  } else if (pending.length) {
    // planning: orders apply at once
    const cmds = pending;
    pending = [];
    for (const c of cmds) {
      if (c.t === 'go') next = performance.now() + tickMs;
      apply(b, c);
    }
    send(0);
  }
  setTimeout(loop, 8);
}

onmessage = (ev: MessageEvent<ToFieldWorker>) => {
  const msg = ev.data;
  if (msg.type === 'start') {
    game = createGame(msg.seed);
    const b = game.b;
    plan = msg.plan && PLANS[msg.plan] ? msg.plan : undefined;
    tickMs = TICK_MS / Math.max(1, Math.min(20, msg.fast ?? 1));
    if (plan) {
      for (const c of PLANS[plan].setup) apply(b, c);
      fired = PLANS[plan].when.map(() => -1);
    }
    postMessage({
      type: 'init',
      count: b.count,
      side: b.side.slice(),
      el: b.el.slice(),
      role: b.role.slice(),
      elements: b.elements.map((e) => ({
        id: e.id,
        side: e.side,
        kind: e.kind,
        name: e.name,
        men: e.men.slice(),
      })),
    });
    send(0);
    loop();
  } else if (msg.type === 'commands') {
    pending.push(...msg.commands);
  }
};
