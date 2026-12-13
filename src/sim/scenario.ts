// Scripted fights in the slice block. The golden game (tests and the four-engine check) and
// the performance test both play these, so they must only ever change on purpose.
import { PANEL_WINDOW, SIDE_E, SIDE_N, SIDE_S, SIDE_W } from './block';
import { mm } from './fixed';
import {
  addMan,
  CMD_BLAST,
  CMD_MOVE,
  PACE_RUN,
  PACE_SNEAK,
  PACE_WALK,
  ROLE_LEADER,
  ROLE_MARKSMAN,
  ROLE_MEDIC,
  ROLE_MG,
  ROLE_RIFLE,
  ROLE_AT,
  TICK_HZ,
  type Command,
  type World,
} from './world';

// A squad of ten: two fireteams of leader, rifleman, MG, AT, marksman, and a medic in one.
const SQUAD = [
  ROLE_LEADER,
  ROLE_RIFLE,
  ROLE_MG,
  ROLE_AT,
  ROLE_MARKSMAN,
  ROLE_LEADER,
  ROLE_RIFLE,
  ROLE_MG,
  ROLE_AT,
  ROLE_MEDIC,
];

export interface Scripted {
  at: number; // tick
  cmd: Command;
}

// Where the attackers go, in order: [x m, z m, level, pace]. Squads start at different
// points of the list so a big battle spreads over the block.
const ATTACK: [number, number, number, number][] = [
  [-22, -24, 0, PACE_RUN], // into A by its street door
  [-22, -24, 2, PACE_SNEAK], // up to A's second floor
  [-4, -4, 0, PACE_WALK], // into the courtyard
  [2, -24, 1, PACE_SNEAK], // B first floor
  [-20, -24, 4, PACE_SNEAK], // A roof
  [0, 24, 1, PACE_RUN], // F first floor
  [22, -20, 2, PACE_SNEAK], // C second floor
  [-24, 0, 1, PACE_SNEAK], // D first floor
];
// Where the defenders hold: the windows of a facade facing the courtyard,
// [building, level, side].
const HOLD: [number, number, number][] = [
  [2, 1, SIDE_S], // C, first floor, south windows
  [5, 1, SIDE_N], // F, first floor, north windows
  [4, 1, SIDE_W], // E, first floor, west windows
  [5, 2, SIDE_N], // F, second floor
  [3, 2, SIDE_E], // D, second floor, east windows
];

/** Points 1.2 m inside each window of a facade, in mm: where a man stands to fire out. */
export function windowSpots(
  w: World,
  building: number,
  level: number,
  side: number,
): [number, number][] {
  const out: [number, number][] = [];
  for (const p of w.block.panels) {
    if (p.building !== building || p.floor !== level || p.side !== side || p.kind !== PANEL_WINDOW)
      continue;
    const mx = (p.ax + p.bx) / 2;
    const mz = (p.az + p.bz) / 2;
    const inX = side === SIDE_E ? -1200 : side === SIDE_W ? 1200 : 0;
    const inZ = side === SIDE_S ? -1200 : side === SIDE_N ? 1200 : 0;
    out.push([mx + inX, mz + inZ]);
  }
  return out;
}

export interface Scenario {
  world: World;
  script: Scripted[];
}

/** The attackers of squad `s` (a player's squad in co-op): ten men from id s * 20. */
export function squadMen(s: number): number[] {
  return Array.from({ length: 10 }, (_, k) => s * 20 + k);
}

/** Place `squads` squads a side and script ten minutes of their orders. Without
 * `scriptAttackers` the attackers wait for a player's orders. */
export function setupBattle(w: World, squads: number, scriptAttackers = true): Scripted[] {
  const script: Scripted[] = [];
  const minute = 60 * TICK_HZ;
  for (let s = 0; s < squads; s++) {
    // Attackers form up in the west street, one squad behind another.
    const men: number[] = [];
    for (let k = 0; k < 10; k++)
      men.push(
        addMan(
          w,
          0,
          SQUAD[k],
          mm(-44 + (k % 3) * 1.5),
          mm(-50 + s * 9 + Math.trunc(k / 3) * 1.5),
          0,
        ),
      );
    for (let step = 0; step < (scriptAttackers ? 6 : 0); step++) {
      const [x, z, level, pace] = ATTACK[(s + step) % ATTACK.length];
      const team = step % 2 === 0 ? men : step % 4 === 1 ? men.slice(0, 5) : men.slice(5);
      script.push({
        at: 40 + step * Math.trunc(1.5 * minute) + s * 60,
        cmd: { type: CMD_MOVE, men: team, x: mm(x), z: mm(z), level, pace },
      });
    }
    // Defenders.
    const [bld, hl, side] = HOLD[s % HOLD.length];
    const spots = windowSpots(w, bld, hl, side);
    const def: number[] = [];
    for (let k = 0; k < 10; k++) {
      const [x, z] = spots[k % spots.length];
      def.push(addMan(w, 1, SQUAD[k], x, z + (k >= spots.length ? 1000 : 0), hl));
    }
    const hx = spots[0][0];
    const hz = spots[0][1];
    // Half the defenders shift to the courtyard at minute four, then fall back.
    script.push({
      at: 4 * minute + s * 40,
      cmd: { type: CMD_MOVE, men: def.slice(0, 5), x: mm(4), z: mm(6), level: 0, pace: PACE_RUN },
    });
    script.push({
      at: 7 * minute + s * 40,
      cmd: { type: CMD_MOVE, men: def.slice(0, 5), x: hx, z: hz, level: hl, pace: PACE_RUN },
    });
  }
  script.sort((a, b) => a.at - b.at);
  return script;
}

/**
 * Three demolitions, `gap` ticks apart from tick `at`: the south-east corner of C, a breach
 * in A's west wall, and the north-west corner of F. The golden game plays them so every
 * engine checks destruction; ?charges=demo plays them in the browser.
 */
export function demoCharges(w: World, at: number, gap: number): Scripted[] {
  const [, , c, , , f] = w.block.buildings;
  const blast = (x: number, z: number, level: number, power: number): Command => ({
    type: CMD_BLAST,
    men: [],
    x,
    z,
    level,
    pace: 0,
    power,
  });
  return [
    { at, cmd: blast(c.x1 - 500, c.z0 + 500, 0, 20) },
    { at: at + gap, cmd: blast(mm(-30.6), mm(-24), 0, 3) },
    { at: at + gap * 2, cmd: blast(f.x0 + 500, f.z0 - 500, 0, 20) },
  ];
}

/** Commands due at this tick. */
export function due(script: Scripted[], tick: number): Command[] {
  const out: Command[] = [];
  for (const s of script) if (s.at === tick) out.push(s.cmd);
  return out;
}
