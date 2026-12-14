// The simulation runs here, at a fixed tick, away from the renderer.
import { TURN } from '../sim/fixed';
import { nodeCentre } from '../sim/nav';
import { createAi, thinkAi, type Ai } from '../sim/ai';
import { assault, demoCharges, due, setupBattle, type Scripted } from '../sim/scenario';
import { missionInfo, setupMission, thinkMission, type Mission } from '../sim/mission';
import {
  createWorld,
  hashWorld,
  moraleState,
  ORDER_SUPPRESS,
  PATH_MAX,
  STATE_OK,
  SMOKE_FIELDS,
  smokeRadius,
  THING_FIELDS,
  TICK_HZ,
  SHOT_FIELDS,
  step,
  TICK_MS,
  type Command,
  type World,
} from '../sim/world';
import {
  FLAG_AID,
  FLAG_DRY,
  FLAG_FIRED,
  FLAG_HIT,
  FLAG_RELOAD,
  FLAG_TREATED,
  INFO,
  SHOT_STRIDE,
  type Mode,
  type Snapshot,
  type ToWorker,
} from './protocol';

let world: World | null = null;
let script: Scripted[] = [];
let ai: Ai = createAi();
let mission: Mission | null = null;
let pending: Command[] = [];
const frames: { tick: number; cmds: Command[] }[] = [];
let mode: Mode = 'solo';
let paused = false;
let next = 0;
let sentVersion = 0;

function send(w: World, stepMs: number, cmds: Command[]): void {
  const n = w.count;
  const pos = new Float32Array(n * 3);
  const heading = new Float32Array(n);
  const info = new Uint8Array(n * INFO);
  const suppress = new Uint16Array(n);
  const ammo = new Uint16Array(n);
  const target = new Int16Array(n);
  const dest = new Float32Array(n * 3).fill(NaN);
  const aim = new Float32Array(n * 3).fill(NaN);
  for (let i = 0; i < n; i++) {
    pos[i * 3] = w.x[i] / 1000;
    pos[i * 3 + 1] = w.y[i] / 1000;
    pos[i * 3 + 2] = w.z[i] / 1000;
    heading[i] = (w.heading[i] / TURN) * Math.PI * 2;
    const o = i * INFO;
    info[o] = w.team[i];
    info[o + 1] = w.state[i];
    info[o + 2] = w.posture[i];
    info[o + 3] = w.role[i];
    info[o + 4] = w.pathAt[i] < w.pathLen[i] ? 1 + w.pace[i] : 0;
    info[o + 5] =
      (w.reload[i] > 0 ? FLAG_RELOAD : 0) |
      (w.aid[i] >= 0 && w.aidTicks[i] > 0 ? FLAG_AID : 0) |
      (w.treated[i] ? FLAG_TREATED : 0) |
      (w.ammo[i] <= 0 ? FLAG_DRY : 0);
    info[o + 6] = moraleState(w, i);
    info[o + 7] = Math.max(0, w.health[i]);
    info[o + 8] = w.order[i];
    suppress[i] = w.suppress[i];
    ammo[i] = Math.max(0, w.ammo[i]);
    target[i] = w.state[i] === STATE_OK ? w.target[i] : -1;
    if (w.state[i] === STATE_OK && w.pathLen[i] > 0 && w.pathAt[i] < w.pathLen[i]) {
      const [x, y, z] = nodeCentre(w.nav, w.path[i * PATH_MAX + w.pathLen[i] - 1]);
      dest[i * 3] = x / 1000;
      dest[i * 3 + 1] = y / 1000;
      dest[i * 3 + 2] = z / 1000;
    }
    if (w.order[i] === ORDER_SUPPRESS) {
      aim[i * 3] = w.orderX[i] / 1000;
      aim[i * 3 + 1] = w.orderY[i] / 1000;
      aim[i * 3 + 2] = w.orderZ[i] / 1000;
    }
  }
  const shotCount = w.shots.length / SHOT_FIELDS;
  for (let s = 0; s < shotCount; s++) {
    info[w.shots[s * SHOT_FIELDS] * INFO + 5] |= FLAG_FIRED;
    const hit = w.shots[s * SHOT_FIELDS + 7];
    if (hit >= 0) info[hit * INFO + 5] |= FLAG_HIT;
  }
  const shots = new Float32Array(shotCount * SHOT_STRIDE);
  for (let s = 0; s < shotCount; s++) {
    const o = s * SHOT_STRIDE;
    for (let k = 0; k < 6; k++) shots[o + k] = w.shots[s * SHOT_FIELDS + 1 + k] / 1000;
    shots[o + 6] = w.shots[s * SHOT_FIELDS + 7] >= 0 ? 1 : 0;
    shots[o + 7] = w.shots[s * SHOT_FIELDS];
  }
  const blasts = Float32Array.from(w.blasts, (v) => v / 1000);
  const things = new Float32Array((w.things.length / THING_FIELDS) * 5);
  for (let k = 0, o = 0; k < w.things.length; k += THING_FIELDS, o += 5) {
    things[o] = w.things[k];
    things[o + 1] = w.things[k + 1] / 1000;
    things[o + 2] = w.things[k + 2] / 1000;
    things[o + 3] = w.things[k + 3] / 1000;
    things[o + 4] = w.things[k + 4] / TICK_HZ;
  }
  const smoke = new Float32Array(w.smoke.length);
  for (let k = 0; k < w.smoke.length; k += SMOKE_FIELDS) {
    smoke[k] = w.smoke[k] / 1000;
    smoke[k + 1] = w.smoke[k + 1] / 1000;
    smoke[k + 2] = w.smoke[k + 2] / 1000;
    smoke[k + 3] = smokeRadius(w, k / SMOKE_FIELDS) / 1000;
  }
  const debris = Int32Array.from(w.st.events);
  const transfer: Transferable[] = [];
  let structure: Snapshot['structure'];
  if (w.st.version !== sentVersion) {
    sentVersion = w.st.version;
    structure = {
      version: w.st.version,
      panel: w.st.panel.slice(),
      slab: w.st.slab.slice(),
      rubble: w.st.rubble.slice(),
    };
    transfer.push(structure.panel.buffer, structure.slab.buffer, structure.rubble.buffer);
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
    ammo,
    target,
    dest,
    aim,
    shots,
    stepMs,
    cmds,
    behind: frames.length,
    blasts,
    things,
    smoke,
    debris,
    structure,
    mission: mission ? missionInfo(w, mission) : undefined,
  };
  (self as unknown as Worker).postMessage(msg, [
    pos.buffer,
    heading.buffer,
    info.buffer,
    suppress.buffer,
    ammo.buffer,
    target.buffer,
    dest.buffer,
    aim.buffer,
    shots.buffer,
    blasts.buffer,
    things.buffer,
    smoke.buffer,
    debris.buffer,
    ...(msg.mission ? [msg.mission.buffer] : []),
    ...transfer,
  ]);
}

/** The enemy's orders this tick (and the mission's events). */
const enemy = (w: World) => (mission ? thinkMission(w, mission) : thinkAi(w, ai));

function runTick(w: World, cmds: Command[]): void {
  const t0 = performance.now();
  step(w, [...due(script, w.tick), ...enemy(w), ...cmds]);
  send(w, performance.now() - t0, cmds);
}

function loop(): void {
  if (!world) return;
  const now = performance.now();
  if (mode === 'guest') {
    // Run the host's frames as they come; catch up quickly if several are waiting.
    let ran = 0;
    while (
      frames.length > 0 &&
      frames[0].tick === world.tick &&
      (ran === 0 || frames.length > 2) &&
      ran < 20
    ) {
      runTick(world, frames.shift()!.cmds);
      ran++;
    }
    while (frames.length > 0 && frames[0].tick < world.tick) frames.shift();
    setTimeout(loop, ran > 0 ? TICK_MS * 0.8 : 4);
    return;
  }
  if (!paused && now >= next) {
    const cmds = pending;
    pending = [];
    runTick(world, cmds);
    next += TICK_MS;
    if (now - next > 500) next = now; // fell far behind (tab hidden): do not spiral
  }
  setTimeout(loop, paused ? 50 : Math.max(0, next - performance.now()));
}

onmessage = (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  if (m.type === 'start') {
    mode = m.mode;
    world = createWorld(m.seed);
    ai = createAi();
    mission = m.mission ? setupMission(world) : null;
    script = mission ? [] : setupBattle(world, m.squads, false, ai);
    // ?watch: each attacking squad plays the set-piece assault on the AI's building.
    if (mode === 'watch')
      for (let k = 0; k < m.squads; k++) script.push(...assault(world, k, 20 * TICK_HZ + k * 200));
    if (m.demo) script.push(...demoCharges(world, m.skipTicks + 60, 10)); // three at once
    // Fast-forward for screenshots and testing: ?skip=seconds.
    while (world.tick < m.skipTicks) step(world, [...due(script, world.tick), ...enemy(world)]);
    next = performance.now();
    paused = m.paused === true;
    if (paused) send(world, 0, []); // the men in place behind the start screen
    loop();
  } else if (m.type === 'pause') {
    paused = m.paused;
    next = performance.now();
  } else if (m.type === 'commands') pending.push(...m.commands);
  else if (m.type === 'frames') frames.push(...m.frames);
};
