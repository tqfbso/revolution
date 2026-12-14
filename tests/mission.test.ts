import { describe, expect, it } from 'vitest';
import { createBlock } from '../src/sim/block';
import { createMission, roomAt } from '../src/client/mission';
import { INFO, type Snapshot } from '../src/worker/protocol';
import { MORALE_STATE_BROKEN, STATE_DEAD, STATE_DOWN, STATE_OK } from '../src/sim/world';

const block = createBlock();

/** A snapshot with just what the mission reads: men as [team, state, morale, x, y, z]. */
function snap(tick: number, men: [number, number, number, number, number, number][]): Snapshot {
  const info = new Uint8Array(men.length * INFO);
  const pos = new Float32Array(men.length * 3);
  men.forEach(([team, state, morale, x, y, z], i) => {
    info[i * INFO] = team;
    info[i * INFO + 1] = state;
    info[i * INFO + 6] = morale;
    pos.set([x, y, z], i * 3);
  });
  return { tick, count: men.length, info, pos } as unknown as Snapshot;
}

describe('mission', () => {
  const c = block.buildings[2]; // the enemy's building
  const inC = (dx: number, floor: number) =>
    [c.x0 / 1000 + dx, floor * 3, c.z0 / 1000 + 4] as [number, number, number];

  it('splits each building into two rooms per floor', () => {
    const a = roomAt(block, ...inC(2, 0));
    const b = roomAt(block, ...inC(19, 0));
    const up = roomAt(block, ...inC(2, 1));
    expect(new Set([a, b, up]).size).toBe(3);
    expect(roomAt(block, -44, 0, -50)).toBe(-1); // the street
  });

  it('runs until no enemy can fight, counting rooms cleared', () => {
    const m = createMission(block, 0);
    expect(
      m.update(
        snap(0, [
          [0, STATE_OK, 0, -44, 0, -50],
          [1, STATE_OK, 0, ...inC(2, 1)],
        ]),
      ),
    ).toBeNull();
    // Our man reaches the ground floor of C; the enemy upstairs is still fighting.
    expect(
      m.update(
        snap(400, [
          [0, STATE_OK, 0, ...inC(2, 0)],
          [1, STATE_OK, 0, ...inC(2, 1)],
        ]),
      ),
    ).toBeNull();
    expect(m.roomsCleared()).toBe(1);
    // Contested room: not cleared while the enemy there can fight.
    expect(
      m.update(
        snap(600, [
          [0, STATE_OK, 0, ...inC(2, 1)],
          [1, STATE_OK, 0, ...inC(2, 1)],
        ]),
      ),
    ).toBeNull();
    expect(m.roomsCleared()).toBe(1);
    const d = m.update(
      snap(1200, [
        [0, STATE_OK, 0, ...inC(2, 1)],
        [0, STATE_DOWN, 0, ...inC(2, 0)],
        [1, STATE_DEAD, 0, ...inC(2, 1)],
        [1, STATE_OK, MORALE_STATE_BROKEN, ...inC(19, 1)],
      ]),
    );
    expect(d).toMatchObject({
      outcome: 'won',
      seconds: 60,
      down: 1,
      enemyDead: 1,
      enemyBroken: 1,
      roomsCleared: 2,
      roomsHeld: c.floors * 2,
    });
  });

  it('is lost when none of your men can fight', () => {
    const m = createMission(block, 0);
    const d = m.update(
      snap(100, [
        [0, STATE_DEAD, 0, -44, 0, -50],
        [1, STATE_OK, 0, ...inC(2, 1)],
      ]),
    );
    expect(d?.outcome).toBe('lost');
    expect(d?.dead).toBe(1);
  });
});
