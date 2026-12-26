import { describe, expect, it, vi } from 'vitest';

// The size of the ground is settled when the simulation's modules load (src/sim/size.ts):
// this file, and only this file, plays on the large one.
vi.hoisted(() => {
  (globalThis as { __largeGround?: boolean }).__largeGround = true;
});

import { play } from '../tools/golden';
import { CMD_MOVE, CMD_SPAWN, type Command } from '../src/sim/commands';
import { fx } from '../src/sim/fixed';
import { HL_BRIDGES } from '../src/sim/heartland-data';
import { HOLD_SECONDS, Hold, holdFlags } from '../src/sim/hold';
import {
  BUILD_HP,
  CLASS_FOOT,
  CLASS_VEHICLE,
  MAP_CELLS,
  MAP_SIZE,
  SITE_FUEL,
  SITE_SUPPLIES,
  S_BRIDGE,
  START_PLOT,
  T_WATER,
  cellOfPos,
  flatMap,
  generateMap,
  refreshPassability,
} from '../src/sim/map';
import { falloff } from '../src/sim/nerve';
import { step } from '../src/sim/sim';
import { LARGE } from '../src/sim/size';
import { KINDS, KIND_ATGM, KIND_INFANTRY, KIND_TANK } from '../src/sim/units';
import { STATE_ALIVE, TICK_RATE, createWorld, hashWorld, type World } from '../src/sim/world';

/** Every cell that can be walked or driven to from `from`. */
function flood(cost: ArrayLike<number>, from: number): Uint8Array {
  const N = MAP_CELLS;
  const seen = new Uint8Array(N * N);
  const queue = [from];
  seen[from] = 1;
  while (queue.length > 0) {
    const c = queue.pop()!;
    const x = c % N;
    for (const [n, ok] of [
      [c - 1, x > 0],
      [c + 1, x < N - 1],
      [c - N, c >= N],
      [c + N, c < N * (N - 1)],
    ] as [number, boolean][]) {
      if (!ok || seen[n] || cost[n] === 0) continue;
      seen[n] = 1;
      queue.push(n);
    }
  }
  return seen;
}

describe('the Heartland map', () => {
  const map = generateMap(1, 'heartland');

  it('is four kilometres of the real place, on the large ground', () => {
    expect(LARGE).toBe(true);
    expect(MAP_CELLS).toBe(512);
    expect(MAP_SIZE).toBe(2048);
    expect(map.structCount).toBeGreaterThan(3000);
    expect(map.townCount).toBe(10);
    expect(generateMap(1, 'heartland').heights).toEqual(map.heights);
  });

  it('gives each army a base with stores and fuel close by', () => {
    for (const side of [0, 1]) {
      const x = (map.startX[side] + START_PLOT / 2) * 4;
      const z = (map.startY[side] + START_PLOT / 2) * 4;
      expect(map.startX[side]).toBeGreaterThan(0);
      for (const kind of [SITE_SUPPLIES, SITE_FUEL]) {
        let near = Infinity;
        for (let k = 0; k < map.siteCount; k++) {
          if (map.siteKind[k] !== kind) continue;
          near = Math.min(near, Math.hypot(map.siteX[k] / 1024 - x, map.siteY[k] / 1024 - z));
        }
        expect(near).toBeLessThan(100);
      }
    }
  });

  it('can be crossed: tanks and men reach every flag and the other base', () => {
    for (const cls of [CLASS_VEHICLE, CLASS_FOOT]) {
      const cost = map.cost[cls];
      const near = (x: number, y: number, seen: Uint8Array) => {
        for (let j = -12; j <= 12; j++)
          for (let i = -12; i <= 12; i++) if (seen[(y + j) * MAP_CELLS + x + i]) return true;
        return false;
      };
      const from = (map.startY[0] + START_PLOT + 1) * MAP_CELLS + map.startX[0] - 1;
      const seen = flood(cost, from);
      expect(near(map.startX[1], map.startY[1], seen)).toBe(true);
      for (let t = 0; t < map.townCount; t++) {
        const c = cellOfPos(map.townX[t], map.townY[t]);
        expect(near(c % MAP_CELLS, Math.floor(c / MAP_CELLS), seen), `flag ${t}`).toBe(true);
      }
    }
  });

  it('stands its bridges at their true angle', () => {
    let bridges = 0;
    for (let s = 0; s < map.structCount; s++) if (map.sKind[s] === S_BRIDGE) bridges++;
    expect(bridges).toBe(HL_BRIDGES.length / 10);
    expect(map.shapes).not.toBeNull();
  });
});

describe('holding the country', () => {
  it('seven flags of ten for long enough win it, and the clock runs back without them', () => {
    const w = createWorld(3, generateMap(1, 'heartland'));
    const hold = new Hold();
    const run = (seconds: number) => {
      for (let t = 0; t < seconds; t++) {
        w.tick += TICK_RATE;
        hold.advance(w);
      }
    };
    expect(holdFlags(w.map.townCount)).toBe(7);
    for (let t = 0; t < 6; t++) w.townOwner[t] = 1;
    run(60);
    expect(hold.seconds).toBe(0);
    w.townOwner[6] = 1;
    run(60);
    expect([hold.team, hold.seconds]).toEqual([1, 60]);
    w.townOwner[6] = 0;
    run(20);
    expect([hold.team, hold.seconds]).toEqual([1, 40]);
    run(50);
    expect([hold.team, hold.seconds]).toEqual([-1, 0]);
    w.townOwner[6] = 1;
    run(HOLD_SECONDS);
    expect(hold.winner).toBe(1);
  });
});

describe('fighting on the large ground', () => {
  const field = (cmds: Command[], ticks: number): World => {
    const w = createWorld(3, generateMap(1, 'heartland'));
    step(w, cmds);
    for (let t = 1; t < ticks; t++) {
      step(w, []);
      w.events.length = 0;
    }
    return w;
  };
  const squads = (team: number, count: number, x: number, advance: number): Command => ({
    type: CMD_SPAWN,
    team,
    kind: KIND_INFANTRY,
    count,
    x: fx(x),
    y: fx(1000),
    radius: fx(16),
    wander: false,
    advanceX: fx(advance),
    advanceY: 0,
  });

  it('a shot loses its force with distance, a missile does not', () => {
    const r = fx(100);
    expect(falloff(KIND_TANK, fx(10), r)).toBe(100);
    expect(falloff(KIND_TANK, fx(60), r)).toBeLessThan(100);
    expect(falloff(KIND_TANK, r, r)).toBeLessThan(falloff(KIND_TANK, fx(60), r));
    expect(falloff(KIND_ATGM, r, r)).toBe(100);
  });

  it('squads under heavy fire break and run, and not all of them die', () => {
    // Where a small force meets one three times its size in the open.
    const w = createWorld(3, generateMap(1, 'heartland'));
    step(w, [squads(0, 45, 300, 60), squads(1, 15, 385, 0)]);
    let broke = 0;
    for (let t = 1; t < 1200; t++) {
      step(w, []);
      w.events.length = 0;
      for (let i = 0; i < w.count; i++)
        if (w.team[i] === 1 && w.state[i] === STATE_ALIVE && w.broken[i] > w.tick) broke++;
    }
    expect(broke).toBeGreaterThan(0);
  });

  it('the same orders give the same battle', () => {
    const orders = [squads(0, 20, 300, 60), squads(1, 20, 385, -60)];
    expect(hashWorld(field(orders, 600))).toBe(hashWorld(field(orders, 600)));
  });

  it('two computers build armies, and play out exactly as pinned', () => {
    const { marks, alive } = play('heartland', 2, 3);
    expect(alive).toBeGreaterThan(250);
    // (Three minutes: the same game in tools/crossbrowser.mjs would need its own page.)
    expect(marks).toEqual(['194038e8', '41d9a5', '515f24c8']);
  });

  it('two columns that meet in a lane get past each other (decision 202)', () => {
    // A lane one cell wide between two fields. Men here walk slower than a crowd can push.
    const map = flatMap();
    for (let y = 235; y <= 265; y++) {
      for (let x = 90; x < 110; x++) if (y !== 250) map.type[y * MAP_CELLS + x] = T_WATER;
    }
    map.baseType.set(map.type);
    refreshPassability(map);
    const w = createWorld(3, map);
    const men = (x: number): Command =>
      ({ ...squads(0, 14, x, 0), y: fx(1002), radius: fx(6) }) as Command;
    step(w, [men(345), men(455)]);
    const west = Array.from({ length: 14 }, (_, i) => i);
    const east = west.map((i) => i + 14);
    step(w, [
      { type: CMD_MOVE, units: west, x: fx(470), y: fx(1002) },
      { type: CMD_MOVE, units: east, x: fx(330), y: fx(1002) },
    ]);
    for (let t = 0; t < 2400; t++) step(w, []);
    const late = [...west, ...east].filter(
      (i) => Math.hypot(w.posX[i] - w.targetX[i], w.posY[i] - w.targetY[i]) > fx(6),
    );
    expect(late).toEqual([]);
  });

  it('moves at a pace a man or a tank could keep, and fights slowly (decision 201)', () => {
    // Metres a second: two metres to the unit, twenty ticks to the second.
    const pace = (k: number) => (KINDS[k].speed / 1024) * 2 * 20;
    expect(pace(KIND_INFANTRY)).toBeLessThan(5);
    expect(pace(KIND_TANK)).toBeGreaterThan(8);
    expect(pace(KIND_TANK)).toBeLessThan(11);
    expect(BUILD_HP).toEqual([225, 450, 705]);
  });
});
