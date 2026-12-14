import { describe, expect, it } from 'vitest';
import { createAi, thinkAi, type Ai } from '../src/sim/ai';
import { setupBattle } from '../src/sim/scenario';
import {
  addMan,
  CMD_CLEAR,
  CMD_FALLBACK,
  CMD_SUPPRESS,
  createWorld,
  ROLE_RIFLE,
  STATE_OK,
  step,
  TICK_HZ,
  type Command,
  type World,
} from '../src/sim/world';

function run(w: World, ai: Ai, seconds: number, log: Command[]): void {
  for (let t = 0; t < seconds * TICK_HZ; t++) {
    const cmds = thinkAi(w, ai);
    log.push(...cmds);
    step(w, cmds);
  }
}

describe('the AI squad defends a building in depth', () => {
  it('a fireteam pressed from the street falls back under covering fire from the other', () => {
    const w = createWorld(7);
    const ai = createAi();
    setupBattle(w, 1, false, ai);
    const sq = ai.squads[0];
    const s = sq.ladder[0][1];
    const e = addMan(w, 0, ROLE_RIFLE, s.x, s.z + 5000, 0);
    w.health[e] = 30000; // he keeps pressing
    const log: Command[] = [];
    run(w, ai, 12, log);
    const cover = log.findIndex((c) => c.type === CMD_SUPPRESS);
    const back = log.findIndex((c) => c.type === CMD_FALLBACK);
    expect(cover).toBeGreaterThanOrEqual(0);
    expect(back).toBeGreaterThan(cover); // suppress before moving
    expect(sq.teams[0].at).toBeGreaterThanOrEqual(2);
    expect(log[cover].men.every((m) => sq.teams[1].men.includes(m))).toBe(true);
  });

  it('an enemy who gets into the building is counter-attacked and killed', () => {
    const w = createWorld(7);
    const ai = createAi();
    setupBattle(w, 1, false, ai);
    const sq = ai.squads[0];
    const s = sq.ladder[0][0];
    const e = addMan(w, 0, ROLE_RIFLE, s.x + 2000, s.z - 2000, 1);
    const log: Command[] = [];
    run(w, ai, 30, log);
    expect(log.some((c) => c.type === CMD_CLEAR)).toBe(true);
    expect(w.state[e]).not.toBe(STATE_OK);
  });
});
