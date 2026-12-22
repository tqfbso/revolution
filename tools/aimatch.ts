// Headless match: AI against AI (or against nobody), printing a line a minute.
// Run: npx esbuild tools/aimatch.ts --bundle --platform=node --outfile=/tmp/aimatch.cjs && node /tmp/aimatch.cjs [seed] [minutes] [levelA] [levelB]
import { aiReport, aiThink, createAi, type AiLevel } from '../src/sim/ai';
import { CMD_NIGHT, type Command } from '../src/sim/commands';
import { B_HQ } from '../src/sim/economy';
import { generateMap, mapInfo } from '../src/sim/map';
import { skirmishCommands } from '../src/sim/scenarios';
import { Hold } from '../src/sim/hold';
import { LARGE } from '../src/sim/size';
import { step } from '../src/sim/sim';
import {
  EV_FLARE,
  NO_TEAM,
  STAT_LOST_POINTS,
  STAT_STRIDE,
  createWorld,
  hashWorld,
} from '../src/sim/world';

const seed = Number(process.argv[2] ?? 1);
const minutes = Number(process.argv[3] ?? 20);
const levels = [process.argv[4] ?? 'normal', process.argv[5] ?? 'normal'];
// MAP=river|ridge|euro|kowloon|four (the city by default).
const layout = mapInfo(process.env.MAP)?.id ?? 'city';
const w = createWorld(seed, generateMap(seed, layout));
// HUMANS=3 gives team 1 (the side the computer plays in a skirmish) its co-op tuning.
const humans = Number(process.env.HUMANS ?? 1);
const ais = levels.map((l, t) =>
  l === 'off' ? null : createAi(t, l as AiLevel, seed, t === 1 ? humans : 1),
);
// NOCOVER=0, 1 or 01: those teams fights without the cover drill (decision 147), for comparisons.
for (const t of process.env.NOCOVER ?? '') {
  const ai = ais[Number(t)];
  if (ai) ai.tune = { ...ai.tune, cover: false };
}
const hold = new Hold();
let cmds: Command[] = skirmishCommands(w.map);
// NIGHT=1: a night battle.
if (process.env.NIGHT) cmds.unshift({ type: CMD_NIGHT, on: true });
let worst = 0;
let flares = 0;
let total = 0;
let stepTotal = 0;
let stepWorst = 0;
const lastPlan = ['', ''];
for (let tick = 0; tick < minutes * 1200; tick++) {
  const t0 = performance.now();
  for (const ai of ais) if (ai) aiThink(ai, w, cmds);
  const ms = performance.now() - t0;
  total += ms;
  if (ms > worst) worst = ms;
  const t1 = performance.now();
  step(w, cmds);
  const sm = performance.now() - t1;
  if (LARGE) hold.advance(w);
  stepTotal += sm;
  if (sm > stepWorst) stepWorst = sm;
  if (sm > 40 && process.env.SPIKES)
    console.log(`  spike ${sm.toFixed(0)} ms at tick ${tick}, ${w.count} units`);
  cmds = [];
  for (let e = 0; e < w.events.length; e += 3) if (w.events[e] === EV_FLARE) flares++;
  w.events.length = 0;
  for (const ai of ais) {
    if (ai && ai.plan !== lastPlan[ai.team]) {
      lastPlan[ai.team] = ai.plan;
      if (process.env.PLANS) console.log(`  ${(tick / 1200).toFixed(1)}m t${ai.team}: ${ai.plan}`);
    }
  }
  if (tick % 1200 === 1199) {
    console.log(`min ${(tick + 1) / 1200}`);
    for (const ai of ais) if (ai) console.log('  ' + aiReport(ai, w));
    const lost = [0, 1].map((t) => w.stats[t * STAT_STRIDE + STAT_LOST_POINTS]);
    console.log(`  lost ${lost.join(' ')} hold t${hold.team} ${hold.seconds}`);
  }
  const hqs = [0, 0];
  for (let s = 0; s < w.map.structCount; s++) {
    if (w.sTeam[s] !== NO_TEAM && w.sType[s] === B_HQ && w.sHp[s] > 0) hqs[w.sTeam[s]]++;
  }
  if (hold.winner >= 0) {
    console.log(
      `GAME OVER at ${(tick / 1200).toFixed(1)} min: team ${hold.winner} holds the country`,
    );
    break;
  }
  if (tick > 10 && (hqs[0] === 0 || hqs[1] === 0)) {
    console.log(`GAME OVER at ${(tick / 1200).toFixed(1)} min: team ${hqs[0] === 0 ? 1 : 0} wins`);
    break;
  }
}
const air = [0, 1].map((t) => {
  const n = [0, 0, 0, 0];
  for (let i = 0; i < w.count; i++) {
    if (w.state[i] === 1 && w.team[i] === t && w.kind[i] >= 12) n[w.kind[i] - 12]++;
  }
  return `t${t} helis ${n[0]}+${n[1]} of ${w.heliCap[t]}, paras ${n[2]} down ${w.paraReserve[t]} waiting`;
});
console.log(`air: ${air.join('; ')}`);
console.log(
  `army points lost: t0 ${w.stats[STAT_LOST_POINTS]}, t1 ${w.stats[STAT_STRIDE + STAT_LOST_POINTS]}`,
);
console.log(
  `civilians ${w.civCount}: killed ${Array.from(w.civKilled).join('/')} escaped ${w.civEscaped} home ${w.civState.filter((s) => s === 1).length}`,
);
console.log(
  `step: worst ${stepWorst.toFixed(1)} ms, mean ${(stepTotal / w.tick).toFixed(2)} ms/tick`,
);
console.log(
  `ai think: worst ${worst.toFixed(2)} ms, mean ${(total / w.tick).toFixed(4)} ms/tick; hash ${hashWorld(w).toString(16)}`,
);
if (flares > 0) console.log(`flares fired: ${flares}`);
