import { describe, expect, it } from 'vitest';
import { STOREY } from '../src/sim/block';
import { mm } from '../src/sim/fixed';
import { findPath, nearestWalkable } from '../src/sim/nav';
import { PART_GONE, PART_HOLED, PART_INTACT } from '../src/sim/pieces';
import {
  CMD_BLAST,
  createWorld,
  hashWorld,
  step,
  type Command,
  type World,
} from '../src/sim/world';

const blastAt = (x: number, z: number, level: number, power: number): Command => ({
  type: CMD_BLAST,
  men: [],
  x,
  z,
  level,
  pace: 0,
  power,
});

function run(w: World, ticks: number, cmds: Command[] = []): void {
  step(w, cmds);
  for (let t = 1; t < ticks; t++) step(w, []);
}

const count = (a: Uint8Array, v: number) => a.reduce((n, s) => n + (s === v ? 1 : 0), 0);

describe('destruction', () => {
  it('the block as built stands up', () => {
    const w = createWorld(1);
    w.st.waveIn = 0;
    run(w, 40);
    expect(count(w.st.panel, PART_GONE)).toBe(0);
    expect(count(w.st.slab, PART_GONE)).toBe(0);
  });

  it('a small charge holes a wall and makes a way through it', () => {
    const w = createWorld(1);
    // Building A's west wall, second bay from the north, ground floor.
    const a = w.block.buildings[0];
    const p = w.block.panels.findIndex(
      (q) =>
        q.building === 0 && q.floor === 0 && q.side === 3 && Math.min(q.az, q.bz) === a.z0 + mm(6),
    );
    expect(p).toBeGreaterThanOrEqual(0);
    const q = w.block.panels[p];
    run(w, 30, [blastAt(q.ax - 600, (q.az + q.bz) / 2, 0, 2)]);
    expect(w.st.panel[p]).toBe(PART_HOLED);
    expect(count(w.st.slab, PART_GONE)).toBe(0);
    // Walk from just outside to just inside through the breach.
    const out = nearestWalkable(w.nav, q.ax - 1500, (q.az + q.bz) / 2, 0, 0);
    const inn = nearestWalkable(w.nav, q.ax + 1500, (q.az + q.bz) / 2, 0, 0);
    expect(out).toBeGreaterThanOrEqual(0);
    expect(inn).toBeGreaterThanOrEqual(0);
    const path = new Int32Array(400);
    const len = findPath(w.nav, out, inn, path);
    expect(len).toBeGreaterThan(0);
    expect(len).toBeLessThan(6);
  });

  it('a big charge at a corner brings the corner down and leaves the rest standing', () => {
    const w = createWorld(1);
    const c = w.block.buildings[2]; // C, five storeys
    const intactBefore = count(w.st.slab, PART_INTACT);
    run(w, 200, [blastAt(c.x1 - 500, c.z0 + 500, 0, 20)]);
    const gone = count(w.st.slab, PART_GONE);
    expect(gone).toBeGreaterThan(4); // the corner bays, all the way up
    expect(gone).toBeLessThan(intactBefore / 4);
    // Every slab of C that fell is near the blasted corner.
    w.block.slabs.forEach((s, i) => {
      if (w.st.slab[i] !== PART_GONE) return;
      expect(s.building).toBe(2);
      expect(Math.max(c.x1 - s.x1, s.z0 - c.z0)).toBeLessThan(mm(9.1));
    });
    // The top-floor corner panel came down with its wall, the far corner did not.
    const top = (side: number, k: (x: number, z: number) => boolean) =>
      w.block.panels.findIndex(
        (q) => q.building === 2 && q.floor === c.floors - 1 && q.side === side && k(q.ax, q.az),
      );
    expect(w.st.panel[top(0, (x) => x === c.x1 - mm(3))]).toBe(PART_GONE);
    expect(w.st.panel[top(0, (x) => x === c.x0)]).toBe(PART_INTACT);
    // Rubble lies at the foot of it.
    expect(w.st.rubble.some((h) => h > 400)).toBe(true);
    // Nothing waits to fall any more.
    expect(w.st.waveIn).toBe(-1);
  });

  it('collapses are the same every time', () => {
    const play = () => {
      const w = createWorld(3);
      const c = w.block.buildings[2];
      run(w, 120, [blastAt(c.x1 - 500, c.z0 + 500, 0, 20), blastAt(mm(-28), mm(-20), 1, 8)]);
      return hashWorld(w);
    };
    expect(play()).toBe(play());
  });

  it('men standing where a floor falls drop to the level below', () => {
    const w = createWorld(1);
    const c = w.block.buildings[2];
    // A slab cell in the corner, first floor.
    const s = w.block.slabs.find(
      (q) => q.building === 2 && q.floor === 1 && q.i === 6 && q.j === 0,
    )!;
    const node = nearestWalkable(w.nav, (s.x0 + s.x1) / 2, (s.z0 + s.z1) / 2, 1, 0);
    expect(node).toBeGreaterThanOrEqual(0);
    w.count = 1;
    w.node[0] = node;
    w.x[0] = (s.x0 + s.x1) / 2;
    w.z[0] = (s.z0 + s.z1) / 2;
    w.y[0] = STOREY;
    w.health[0] = 100;
    run(w, 200, [blastAt(c.x1 - 500, c.z0 + 500, 0, 20)]);
    expect(w.y[0]).toBe(0);
  });
});
