import { describe, expect, it } from 'vitest';
import { STOREY } from '../src/sim/block';
import { mm } from '../src/sim/fixed';
import { findPath, nearestWalkable, nodeLevel } from '../src/sim/nav';
import { MAT_BRICK, MAT_PLASTER } from '../src/sim/pieces';
import { windowSpots } from '../src/sim/scenario';
import { DIR_ONE, march } from '../src/sim/voxels';
import { addMan, canSee, createWorld, ROLE_RIFLE } from '../src/sim/world';

describe('the block in the simulation', () => {
  const w = createWorld(1);

  it('every building can be walked into from the street and climbed to its roof', () => {
    const street = nearestWalkable(w.nav, mm(-42), mm(-42), 0);
    const out = new Int32Array(2000);
    for (const b of w.block.buildings) {
      const roof = nearestWalkable(w.nav, (b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2, b.floors);
      expect(roof, `roof of ${b.id}`).toBeGreaterThanOrEqual(0);
      const len = findPath(w.nav, street, roof, out, 200000);
      expect(len, `route to roof of ${b.id}`).toBeGreaterThan(0);
      expect(nodeLevel(w.nav, out[len - 1])).toBe(b.floors);
    }
  });

  it('a rifle round goes through an interior wall but not an exterior one', () => {
    const interior = w.pieces.find(
      (p) => p.mat === MAT_PLASTER && p.y1 - p.y0 > 2000 && p.x1 - p.x0 < 400,
    )!;
    const exterior = w.pieces.find(
      (p) => p.mat === MAT_BRICK && p.y1 - p.y0 > 2000 && p.x1 - p.x0 < 400,
    )!;
    for (const [wall, through] of [
      [interior, true],
      [exterior, false],
    ] as const) {
      const x = wall.x0 - 1000;
      const z = Math.trunc((wall.z0 + wall.z1) / 2);
      const y = wall.y0 + 1200;
      const got = march(w.vox, x, y, z, DIR_ONE, 0, 0, 2000, 6);
      expect(got === 2000, `${through ? 'through' : 'stopped by'} wall`).toBe(through);
    }
  });

  it('a man standing at a window sees the courtyard; crouched behind the sill he is hidden', () => {
    const v = createWorld(1);
    const [x, z] = windowSpots(v, 2, 1, 2)[0];
    const def = addMan(v, 1, ROLE_RIFLE, x, z, 1);
    const att = addMan(v, 0, ROLE_RIFLE, x - mm(6), z + mm(14), 0);
    expect(v.y[def]).toBe(STOREY);
    expect(canSee(v, def, att, true)).toBe(true);
    expect(canSee(v, att, def)).toBe(false); // he is crouched below the sill
  });
});
