import { describe, expect, it } from 'vitest';
import { createAi, thinkAi, type Ai } from '../src/sim/ai';
import { assault, due, setupBattle } from '../src/sim/scenario';
import {
  addMan,
  CMD_CLEAR,
  CMD_FALLBACK,
  CMD_SUPPRESS,
  createWorld,
  ROLE_RIFLE,
  SHOT_FIELDS,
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

describe('fire discipline', () => {
  it('in a full assault on the building, men almost never hit their own side', () => {
    let friendly = 0;
    let enemy = 0;
    for (const seed of [2, 5]) {
      const w = createWorld(seed);
      const ai = createAi();
      const sc = setupBattle(w, 1, false, ai);
      sc.push(...assault(w, 0, 0));
      for (let t = 0; t < 120 * TICK_HZ; t++) {
        step(w, [...due(sc, w.tick), ...thinkAi(w, ai)]);
        for (let k = 0; k < w.shots.length; k += SHOT_FIELDS) {
          const hit = w.shots[k + 7];
          if (hit < 0) continue;
          if (w.team[hit] === w.team[w.shots[k]]) friendly++;
          else enemy++;
        }
      }
    }
    // before fire discipline about one hit in four was on a mate
    expect(enemy).toBeGreaterThan(20);
    expect(friendly * 15).toBeLessThan(enemy);
  });
});
