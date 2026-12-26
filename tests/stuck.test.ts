import { describe, expect, it } from 'vitest';
import { CMD_MOVE, CMD_SPAWN, type Command } from '../src/sim/commands';
import { fx } from '../src/sim/fixed';
import { MAP_CELLS, flatMap } from '../src/sim/map';
import { sendTo, step } from '../src/sim/sim';
import { KIND_INFANTRY, KIND_TANK } from '../src/sim/units';
import { WORK_RUBBLE, placeWork } from '../src/sim/works';
import { FLAG_MOVING, MAX_FIELDS, createWorld, type World } from '../src/sim/world';

// Decision 202: four ways in which units under orders used to stand and shake for good.

const spawnAt = (kind: number, count: number, x: number, y: number): Command => ({
  type: CMD_SPAWN,
  count,
  team: 0,
  kind,
  x: fx(x),
  y: fx(y),
  radius: fx(3),
  wander: false,
});
const run = (w: World, ticks: number) => {
  for (let t = 0; t < ticks; t++) step(w, []);
};
const moving = (w: World, i: number) => (w.flags[i] & FLAG_MOVING) !== 0;
const cellAt = (x: number, y: number) => (y >> 2) * MAP_CELLS + (x >> 2);
/** Rubble on the cells of column `x` from `y0` to `y1` (map units). */
const rubble = (w: World, x: number, y0: number, y1: number) => {
  for (let y = y0; y <= y1; y += 4) placeWork(w, WORK_RUBBLE, cellAt(x, y));
  w.groundChanged = true;
  step(w, []);
};

describe('units do not get stuck (decision 202)', () => {
  it('squads sent one by one to the same spot all come to rest there', () => {
    const w = createWorld(5, flatMap());
    step(w, [spawnAt(KIND_INFANTRY, 8, 200, 200)]);
    for (let i = 0; i < 8; i++) sendTo(w, i, fx(230), fx(200));
    run(w, 600);
    const at = Array.from(w.posX.slice(0, 8));
    for (let i = 0; i < 8; i++) {
      expect(moving(w, i), `squad ${i} still pushing`).toBe(false);
      expect(Math.hypot(w.posX[i] - fx(230), w.posY[i] - fx(200))).toBeLessThan(fx(6));
    }
    run(w, 100);
    for (let i = 0; i < 8; i++) expect(Math.abs(w.posX[i] - at[i])).toBeLessThan(fx(1));
  });

  it('a tank whose goal is buried by rubble on the way stops beside it', () => {
    const w = createWorld(5, flatMap());
    step(w, [spawnAt(KIND_TANK, 1, 200, 200)]);
    // A wall of rubble with a way round it, so that the tank goes by a route.
    rubble(w, 240, 160, 240);
    step(w, [{ type: CMD_MOVE, units: [0], x: fx(262), y: fx(202) }]);
    run(w, 40);
    expect(w.path[0]).toBeGreaterThanOrEqual(0);
    const goal = w.fieldGoal[w.path[0]];
    placeWork(w, WORK_RUBBLE, goal);
    placeWork(w, WORK_RUBBLE, cellAt(262, 202));
    w.groundChanged = true;
    run(w, 1200);
    expect(moving(w, 0)).toBe(false);
    expect(Math.hypot(w.posX[0] - fx(262), w.posY[0] - fx(202))).toBeLessThan(fx(16));
  });

  it('with every route slot taken, units still find their way round', () => {
    const w = createWorld(5, flatMap());
    const n = MAX_FIELDS + 12;
    step(w, [spawnAt(KIND_TANK, n, 200, 200)]);
    // A long bar of rubble across the way, and every tank to a place of its own beyond it.
    rubble(w, 260, 120, 280);
    for (let i = 0; i < n; i++) {
      sendTo(w, i, fx(300 + 16 * (i % 9)), fx(108 + 16 * Math.trunc(i / 9)));
    }
    run(w, 120);
    expect(new Set(w.path.slice(0, n)).size).toBeGreaterThan(MAX_FIELDS - 5);
    // The ground changes, as it does in a battle, while all the slots are in use: every
    // route has to be drawn again.
    for (let k = 0; k < 20; k++) {
      placeWork(w, WORK_RUBBLE, cellAt(600 + 4 * k, 600));
      w.groundChanged = true;
      run(w, 20);
    }
    run(w, 1000);
    const late = Array.from({ length: n }, (_, i) => i).filter(
      (i) => Math.hypot(w.posX[i] - w.targetX[i], w.posY[i] - w.targetY[i]) > fx(6),
    );
    expect(late).toEqual([]);
  });
});
