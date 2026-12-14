// The mission on screen. The full mission (sim/mission.ts) is judged in the simulation and
// comes in each snapshot: this shows its objectives, the time left and the news, and scores
// the debrief. The one-squad battle (?battle, ?watch, co-op), "Take the block", is judged
// here from the snapshots alone, so it works the same for every player:
// - won when no enemy can fight on (each one dead, down or broken);
// - lost when none of your men can;
// - a room is cleared once one of your men stands in it with no enemy able to fight there.
// Each building is two rooms per floor, either side of its interior partition.
import { BAY, STOREY, type Block } from '../sim/block';
import { MORALE_STATE_BROKEN, STATE_DEAD, STATE_DOWN, STATE_OK } from '../sim/world';
import {
  END_HELD,
  END_RETAKEN,
  END_ROUTED,
  END_TIME,
  END_WIPED,
  NEWS_COUNTER,
  NEWS_LOST,
  NEWS_RESERVE,
  NEWS_RETAKEN,
  NEWS_TAKEN,
  NEWS_WAVE,
  NEWS_WON,
  PHASE_ASSAULT,
  PHASE_HOLD,
  PHASE_WON,
} from '../sim/mission';
import { FLAG_TREATED, INFO, type Snapshot } from '../worker/protocol';

export const TICK_HZ = 20;

export interface Debrief {
  outcome: 'won' | 'lost';
  /** the full mission: why it ended, the objectives held at the end and the score */
  why?: string;
  held?: string[];
  score?: { total: number; grade: string; lines: [string, number][] };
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

function createBattle(block: Block, myTeam: number): Mission {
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

const LETTER = 'ABCDEF';
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** The mission for this game: the full one if the snapshots carry it, else the battle. */
export function createMission(block: Block, myTeam: number): Mission {
  const battle = createBattle(block, myTeam);
  let full: Mission | null = null;
  return {
    roomsCleared: () => (full ?? battle).roomsCleared(),
    update(snap) {
      if (!snap.mission) return battle.update(snap);
      full ??= createFull(block, myTeam);
      return full.update(snap);
    },
  };
}

function createFull(block: Block, myTeam: number): Mission {
  const hud = document.createElement('div');
  hud.id = 'objectives';
  document.body.appendChild(hud);
  const feed = document.createElement('div');
  feed.id = 'news';
  document.body.appendChild(feed);
  let done: Debrief | null = null;
  let shown = 0;
  let start = -1;
  const say = (text: string, tone = '') => {
    const line = document.createElement('div');
    line.className = `item ${tone}`;
    line.textContent = text;
    feed.prepend(line);
    setTimeout(() => line.classList.add('old'), 7000);
    setTimeout(() => line.remove(), 9000);
  };
  const name = (b: number) => LETTER[b] ?? '?';
  return {
    roomsCleared: () => 0,
    update(snap) {
      if (done) return done;
      const m = snap.mission!;
      if (start < 0) start = snap.tick;
      const phase = m[0];
      const n = m[3];
      const objs = Array.from({ length: n }, (_, k) => ({
        b: m[4 + k * 4],
        ours: m[5 + k * 4] === 1,
        contested: m[6 + k * 4] === 1,
        progress: m[7 + k * 4],
      }));
      // News.
      for (let k = 4 + n * 4; k + 1 < m.length; k += 2) {
        const [kind, b] = [m[k], m[k + 1]];
        if (kind === NEWS_TAKEN) say(`${name(b)} is ours`, 'good');
        else if (kind === NEWS_RETAKEN) say(`The enemy has taken ${name(b)} back`, 'bad');
        else if (kind === NEWS_RESERVE)
          say(`Enemy reserve moving out of E to take back ${name(b)}`, 'bad');
        else if (kind === NEWS_COUNTER)
          say(
            'Both buildings taken. Counter-attack expected from the south and east: hold them',
            'bad',
          );
        else if (kind === NEWS_WAVE) say(`More enemy coming at ${name(b)}`, 'bad');
        else if (kind === NEWS_WON) say('The counter-attack is beaten', 'good');
        else if (kind === NEWS_LOST) say('Mission failed', 'bad');
      }
      // Enemy still able to fight inside each objective.
      const left = new Map<number, number>();
      for (let i = 0; i < snap.count; i++) {
        const o = i * INFO;
        if (snap.info[o] === myTeam || snap.info[o + 1] !== STATE_OK) continue;
        if (snap.info[o + 6] === MORALE_STATE_BROKEN) continue;
        const r = roomAt(block, snap.pos[i * 3], snap.pos[i * 3 + 1], snap.pos[i * 3 + 2]);
        if (r >= 0) left.set(r >> 5, (left.get(r >> 5) ?? 0) + 1);
      }
      if (snap.tick - shown >= 5 || phase > PHASE_HOLD) {
        shown = snap.tick;
        const task =
          phase === PHASE_ASSAULT
            ? `Take ${objs.map((o) => name(o.b)).join(' and ')}`
            : phase === PHASE_HOLD
              ? `Hold ${objs.map((o) => name(o.b)).join(' and ')}`
              : phase === PHASE_WON
                ? 'Mission accomplished'
                : 'Mission failed';
        const chips = objs
          .map((o) => {
            const e = left.get(o.b) ?? 0;
            const word = o.ours
              ? o.contested
                ? `ours, ${e} enemy inside`
                : 'ours'
              : o.progress > 0
                ? `clearing ${o.progress}%`
                : o.contested
                  ? `contested, ${e} enemy inside`
                  : `enemy${e ? `, ${e} inside` : ''}`;
            const tone = o.ours ? (o.contested ? 'warn' : 'good') : o.contested ? 'warn' : 'bad';
            return `<span class="obj ${tone}"><b>${name(o.b)}</b> ${word}</span>`;
          })
          .join('');
        const time = phase <= PHASE_HOLD ? `<span class="time">${clock(m[2])} left</span>` : '';
        hud.innerHTML = `<span class="task">${task}</span>${chips}${time}`;
      }
      if (phase <= PHASE_HOLD) return null;
      done = debrief(
        snap,
        myTeam,
        phase === PHASE_WON,
        m[1],
        objs,
        Math.round((snap.tick - start) / TICK_HZ),
      );
      return done;
    },
  };
}

function debrief(
  snap: Snapshot,
  myTeam: number,
  won: boolean,
  end: number,
  objs: { b: number; ours: boolean }[],
  seconds: number,
): Debrief {
  let dead = 0;
  let down = 0;
  let treated = 0;
  let enemyDead = 0;
  let enemyDown = 0;
  let enemyBroken = 0;
  for (let i = 0; i < snap.count; i++) {
    const o = i * INFO;
    const state = snap.info[o + 1];
    if (snap.info[o] === myTeam) {
      if (state === STATE_DEAD) dead++;
      if (state === STATE_DOWN) down++;
      if (snap.info[o + 5] & FLAG_TREATED) treated++;
    } else {
      if (state === STATE_DEAD) enemyDead++;
      if (state === STATE_DOWN) enemyDown++;
      if (state === STATE_OK && snap.info[o + 6] === MORALE_STATE_BROKEN) enemyBroken++;
    }
  }
  const held = objs.filter((o) => o.ours).map((o) => LETTER[o.b]);
  const lines: [string, number][] = [
    [`Objectives held at the end (${held.join(', ') || 'none'})`, held.length * 300],
    ['Mission accomplished', won ? 1000 : 0],
    [
      `Enemy out of the fight (${enemyDead + enemyDown + enemyBroken})`,
      20 * (enemyDead + enemyDown + enemyBroken),
    ],
    [`Your men killed (${dead})`, -60 * dead],
    [`Your men wounded (${down})`, -20 * down],
    [`Wounded treated (${treated})`, 10 * treated],
  ];
  if (won) lines.push(['Speed of the assault', Math.max(0, 22 * 60 - seconds + 6 * 60) * 1]);
  const total = Math.max(
    0,
    lines.reduce((a, [, v]) => a + v, 0),
  );
  const grade =
    total >= 2600 ? 'S' : total >= 2000 ? 'A' : total >= 1400 ? 'B' : total >= 800 ? 'C' : 'D';
  const why =
    end === END_HELD
      ? 'You held both buildings until the counter-attack ran out of time.'
      : end === END_ROUTED
        ? 'The counter-attack was beaten off before the time was up.'
        : end === END_WIPED
          ? 'Your platoon could no longer fight.'
          : end === END_RETAKEN
            ? 'The enemy took both buildings back.'
            : end === END_TIME
              ? 'The assault ran out of time: both buildings were not taken in 22 minutes.'
              : '';
  return {
    outcome: won ? 'won' : 'lost',
    seconds,
    dead,
    down,
    treated,
    enemyDead,
    enemyDown,
    enemyBroken,
    roomsCleared: 0,
    roomsHeld: 0,
    why,
    held,
    score: { total, grade, lines },
  };
}
