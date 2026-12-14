// The battle-feel prototype (src/sim/field): same orders, same battle; and the design's two
// promises, checked on scripted plans: the flank wins and walking at the farm across the open
// fields loses, with first contact at range rather than at the farm's door.
import { describe, expect, it } from 'vitest';
import { createGame, hashGame, tickGame } from '../src/sim/field/game';
import { PLANS } from '../src/sim/field/plans';
import {
  PHASE_FIGHT,
  RESULT_LOST,
  RESULT_WON,
  EV_CONTACT,
  EVENT_FIELDS,
} from '../src/sim/field/battle';
import { createFieldMap, findPath, sight } from '../src/sim/field/map';

function play(plan: string, seed: number, ticks = 1e9) {
  const g = createGame(seed);
  const p = PLANS[plan];
  for (const c of p.setup) tickGame(g, [c]);
  tickGame(g, [{ t: 'go' }]);
  const fired = p.when.map(() => -1);
  let contactTick = -1;
  const hashes: number[] = [];
  while (g.b.phase === PHASE_FIGHT && g.b.tick < ticks) {
    const cmds = [];
    for (let k = 0; k < p.when.length; k++)
      if (fired[k] < 0 && p.when[k].test(g.b, fired)) {
        fired[k] = g.b.tick;
        cmds.push(...p.when[k].cmds);
      }
    tickGame(g, cmds);
    for (let k = 0; k < g.b.events.length; k += EVENT_FIELDS)
      if (g.b.events[k] === EV_CONTACT && contactTick < 0) contactTick = g.b.tick;
    if (g.b.tick % 100 === 0) hashes.push(hashGame(g));
  }
  return { g, contactTick, hashes };
}

describe('field battle', () => {
  it('sees over open ground and not through the farmhouse', () => {
    const map = createFieldMap();
    // from the hedge line to the outpost's hedge across the crop field
    expect(sight(map, 0, -60_000, 1_650, 60_000, 150_000, 1_000)).toBeGreaterThan(0);
    // straight through the barn from one side to the other at chest height
    expect(sight(map, 130_000, 260_000, 1_200, 130_000, 312_000, 1_200)).toBe(0);
  });

  it('finds a route around the farm buildings', () => {
    const map = createFieldMap();
    const p = findPath(map, 60_000, 200_000, 60_000, 340_000);
    expect(p.length).toBeGreaterThan(2);
    expect(p.slice(-2)).toEqual([60_000, 340_000]);
  });

  it('plays the same battle from the same orders', () => {
    const a = play('flank', 7, 3000);
    const b = play('flank', 7, 3000);
    expect(a.hashes).toEqual(b.hashes);
    const c = play('flank', 8, 3000);
    expect(c.hashes).not.toEqual(a.hashes);
  });

  it('wins by the flank and loses walking at the farm', () => {
    const flank = play('flank', 1);
    const frontal = play('frontal', 1);
    expect(flank.g.b.result).toBe(RESULT_WON);
    expect(frontal.g.b.result).toBe(RESULT_LOST);
    const lost = (r: typeof flank) => r.g.b.stats.down[0] + r.g.b.stats.killed[0];
    expect(lost(frontal)).toBeGreaterThan(lost(flank));
    // firefights take minutes: the flank's battle lasts well past its first shots
    expect(flank.g.b.tick - flank.contactTick).toBeGreaterThan(6000);
  });
});
