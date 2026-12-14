// The slice's one mission, "Take the block": an enemy squad holds the block and your squad
// must clear it. Read from the snapshots alone, so it works the same for every player:
// - won when no enemy can fight on (each one dead, down or broken);
// - lost when none of your men can;
// - a room is cleared once one of your men stands in it with no enemy able to fight there.
// Each building is two rooms per floor, either side of its interior partition.
import { BAY, STOREY, type Block } from '../sim/block';
import { MORALE_STATE_BROKEN, STATE_DEAD, STATE_DOWN, STATE_OK } from '../sim/world';
import { FLAG_TREATED, INFO, type Snapshot } from '../worker/protocol';

export const TICK_HZ = 20;

export interface Debrief {
  outcome: 'won' | 'lost';
  seconds: number;
  /** your men: killed, down (wounded), treated by a buddy or the medic */
  dead: number;
  down: number;
  treated: number;
  /** enemy: killed, down, broken */
  enemyDead: number;
  enemyDown: number;
  enemyBroken: number;
  roomsCleared: number;
  /** rooms of the building the enemy held at the start */
  roomsHeld: number;
}

export interface Mission {
  /** feed every snapshot; returns the debrief once the mission ends (and then always) */
  update(snap: Snapshot): Debrief | null;
  roomsCleared(): number;
}

/** Room id of a point (m), or -1 outside every building. */
export function roomAt(block: Block, x: number, y: number, z: number): number {
  const mmX = x * 1000;
  const mmZ = z * 1000;
  for (const b of block.buildings) {
    if (mmX < b.x0 || mmX >= b.x1 || mmZ < b.z0 || mmZ >= b.z1) continue;
    const nx = (b.x1 - b.x0) / BAY;
    const nz = (b.z1 - b.z0) / BAY;
    const half =
      nx >= nz
        ? mmX >= b.x0 + Math.floor(nx / 2) * BAY
          ? 1
          : 0
        : mmZ >= b.z0 + Math.floor(nz / 2) * BAY
          ? 1
          : 0;
    const floor = Math.max(0, Math.min(b.floors - 1, Math.floor((y * 1000 + 500) / STOREY)));
    return (b.id * 16 + floor) * 2 + half;
  }
  return -1;
}

export function createMission(block: Block, myTeam: number): Mission {
  const cleared = new Set<number>();
  let held: number | null = null;
  let done: Debrief | null = null;
  return {
    roomsCleared: () => cleared.size,
    update(snap) {
      if (done) return done;
      const n = snap.count;
      const fighting = (i: number) =>
        snap.info[i * INFO + 1] === STATE_OK && snap.info[i * INFO + 6] !== MORALE_STATE_BROKEN;
      const enemyIn = new Set<number>();
      const mineIn = new Set<number>();
      let mine = 0;
      let foes = 0;
      for (let i = 0; i < n; i++) {
        if (!fighting(i)) continue;
        const room = roomAt(block, snap.pos[i * 3], snap.pos[i * 3 + 1], snap.pos[i * 3 + 2]);
        if (snap.info[i * INFO] === myTeam) {
          mine++;
          if (room >= 0) mineIn.add(room);
        } else {
          foes++;
          if (room >= 0) enemyIn.add(room);
        }
      }
      if (held === null) {
        // The building most of the enemy start in.
        const count = new Map<number, number>();
        for (let i = 0; i < n; i++) {
          if (snap.info[i * INFO] === myTeam) continue;
          const r = roomAt(block, snap.pos[i * 3], snap.pos[i * 3 + 1], snap.pos[i * 3 + 2]);
          if (r >= 0) count.set(Math.floor(r / 32), (count.get(Math.floor(r / 32)) ?? 0) + 1);
        }
        const top = [...count].sort((a, b) => b[1] - a[1])[0];
        held = top ? block.buildings[top[0]].floors * 2 : 0;
      }
      for (const r of mineIn) if (!enemyIn.has(r)) cleared.add(r);
      if (foes > 0 && mine > 0) return null;
      const tally = (team: boolean, state: number) => {
        let k = 0;
        for (let i = 0; i < n; i++)
          if ((snap.info[i * INFO] === myTeam) === team && snap.info[i * INFO + 1] === state) k++;
        return k;
      };
      let treated = 0;
      let broken = 0;
      for (let i = 0; i < n; i++) {
        const o = i * INFO;
        if (snap.info[o] === myTeam && snap.info[o + 5] & FLAG_TREATED) treated++;
        if (
          snap.info[o] !== myTeam &&
          snap.info[o + 1] === STATE_OK &&
          snap.info[o + 6] === MORALE_STATE_BROKEN
        )
          broken++;
      }
      done = {
        outcome: foes === 0 ? 'won' : 'lost',
        seconds: Math.round(snap.tick / TICK_HZ),
        dead: tally(true, STATE_DEAD),
        down: tally(true, STATE_DOWN),
        treated,
        enemyDead: tally(false, STATE_DEAD),
        enemyDown: tally(false, STATE_DOWN),
        enemyBroken: broken,
        roomsCleared: cleared.size,
        roomsHeld: held,
      };
      return done;
    },
  };
}
