import { describe, expect, it } from 'vitest';
import { STOREY } from '../src/sim/block';
import { mm } from '../src/sim/fixed';
import { nodeLevel } from '../src/sim/nav';
import {
  addMan,
  buildingAt,
  canSee,
  CMD_BREACH,
  CMD_CLEAR,
  CMD_FALLBACK,
  CMD_HOLD,
  CMD_MOVE,
  CMD_ROOF,
  CMD_SMOKE,
  CMD_SUPPRESS,
  createWorld,
  PACE_WALK,
  ROLE_AT,
  ROLE_RIFLE,
  STATE_OK,
  step,
  TICK_HZ,
  type Command,
  type World,
} from '../src/sim/world';

const X = mm(-44);
const Z = mm(-46);

const order = (type: number, men: number[], x: number, z: number, level = 0, y?: number) =>
  ({ type, men, x, z, level, pace: PACE_WALK, y }) as Command;

const run = (w: World, seconds: number, first: Command[] = []) => {
  for (let t = 0; t < seconds * TICK_HZ; t++) step(w, t === 0 ? first : []);
};

describe('orders', () => {
  it('suppress: the men fire at the point though they see no one there', () => {
    const w = createWorld(5);
    const a = addMan(w, 0, ROLE_RIFLE, X, Z, 0);
    run(w, 6, [order(CMD_SUPPRESS, [a], mm(-20), mm(-24), 1, STOREY + 1200)]);
    expect(w.fired).toBeGreaterThan(5);
    run(w, 20);
    const after = w.fired;
    run(w, 5);
    expect(w.fired).toBe(after); // the order ran out
  });

  it('hold: a man on the move stops where he is', () => {
    const w = createWorld(5);
    const a = addMan(w, 0, ROLE_RIFLE, X, Z, 0);
    run(w, 2, [order(CMD_MOVE, [a], mm(-4), mm(-4))]);
    const x = w.x[a];
    run(w, 3, [order(CMD_HOLD, [a], 0, 0)]);
    expect(Math.abs(w.x[a] - x)).toBeLessThan(400);
  });

  it('breach: the AT gunner plants a charge on the wall, gets back, and it blows a hole', () => {
    const w = createWorld(5);
    const r = addMan(w, 0, ROLE_RIFLE, mm(-38), mm(-24), 0);
    const at = addMan(w, 0, ROLE_AT, mm(-38), mm(-22), 0);
    run(w, 30, [order(CMD_BREACH, [r, at], mm(-30.6), mm(-24), 0)]);
    expect(w.st.panel.some((p) => p !== 0)).toBe(true);
    expect(w.state[at]).toBe(STATE_OK);
    expect(w.state[r]).toBe(STATE_OK);
  });

  it('smoke: a cloud between two men hides them from each other, then clears', () => {
    const w = createWorld(5);
    const a = addMan(w, 0, ROLE_RIFLE, X, Z, 0);
    const b = addMan(w, 0, ROLE_RIFLE, X + mm(20), Z, 0);
    expect(canSee(w, a, b)).toBe(true);
    run(w, 5, [order(CMD_SMOKE, [a], X + mm(10), Z)]);
    expect(w.smoke.length).toBe(4);
    expect(canSee(w, a, b)).toBe(false);
    run(w, 50);
    expect(w.smoke.length).toBe(0);
    expect(canSee(w, a, b)).toBe(true);
  });

  it('clear: a grenade goes into the room first, then the team follows', () => {
    const w = createWorld(5);
    const men = [0, 1, 2].map((k) => addMan(w, 0, ROLE_RIFLE, mm(-38), mm(-26 + k), 0));
    const b = w.block.buildings[0];
    const cx = Math.trunc((b.x0 + b.x1) / 2);
    const cz = Math.trunc((b.z0 + b.z1) / 2);
    let blasts = 0;
    for (let t = 0; t < 40 * TICK_HZ; t++) {
      step(w, t === 0 ? [order(CMD_CLEAR, men, cx, cz, 0)] : []);
      blasts += w.blasts.length / 4;
    }
    expect(blasts).toBe(1);
    expect(men.every((m) => w.state[m] === STATE_OK)).toBe(true);
    expect(men.some((m) => buildingAt(w, w.x[m], w.z[m]) === 0)).toBe(true);
  });

  it('roof: up the stairs to the top of the building', () => {
    const w = createWorld(5);
    const a = addMan(w, 0, ROLE_RIFLE, mm(-38), mm(-24), 0);
    const b = w.block.buildings[0];
    run(w, 60, [order(CMD_ROOF, [a], b.x0 + 3000, b.z0 + 3000)]);
    expect(nodeLevel(w.nav, w.node[a])).toBe(b.floors);
  });

  it('fall back: even a broken man runs back', () => {
    const w = createWorld(5);
    const a = addMan(w, 0, ROLE_RIFLE, mm(-4), mm(-4), 0);
    w.broken[a] = 1;
    w.morale[a] = 100;
    run(w, 25, [order(CMD_FALLBACK, [a], X, Z)]);
    const dx = w.x[a] - X;
    const dz = w.z[a] - Z;
    expect(dx * dx + dz * dz).toBeLessThan(5000 * 5000);
  });
});
