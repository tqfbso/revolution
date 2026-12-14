// Words over your men when something happens to them, so the fight reads at a glance from
// high up: "hit" for two seconds when a round strikes him, "down" while he lies wounded,
// "pinned" and "broken" while his morale says so, "under fire" briefly when rounds pass
// close. A man going down, or a whole fireteam pinned, also makes a news line. Plain HTML
// labels placed over the men each frame; only your own men carry them.
import * as THREE from 'three/webgpu';
import { FLAG_HIT, INFO, type Snapshot } from '../worker/protocol';
import { say } from './news';

const ROLE = ['Rifleman', 'Machine gunner', 'Marksman', 'AT gunner', 'Team leader', 'Medic'];
const SQUAD = ['1st squad', '2nd squad', '3rd squad'];
const HIT_MS = 2000;
const NEAR_MS = 1200;

export interface Badges {
  update(snap: Snapshot | null, men: number[], camera: THREE.Camera, now: number): void;
}

export function createBadges(): Badges {
  const layer = document.createElement('div');
  layer.id = 'badges';
  document.body.appendChild(layer);
  const tags = new Map<number, HTMLDivElement>();
  const hitAt = new Map<number, number>();
  const nearAt = new Map<number, number>();
  let lastTick = -1;
  let prev: Uint8Array | null = null;
  const pinnedTeams = new Set<string>();
  const v = new THREE.Vector3();

  const tag = (i: number) => {
    let t = tags.get(i);
    if (!t) {
      t = document.createElement('div');
      t.className = 'badge';
      layer.appendChild(t);
      tags.set(i, t);
    }
    return t;
  };

  return {
    update(snap, men, camera, now) {
      if (!snap) return;
      const mine = new Set(men);
      if (snap.tick !== lastTick) {
        lastTick = snap.tick;
        for (const i of men) {
          if (i >= snap.count) continue;
          const o = i * INFO;
          if (snap.info[o + 5] & FLAG_HIT) hitAt.set(i, now);
          // Down: a news line, once.
          if (prev && i * INFO < prev.length && prev[o + 1] === 0 && snap.info[o + 1] !== 0) {
            const k = men.indexOf(i);
            const who = ROLE[snap.info[o + 3]] ?? 'Rifleman';
            const squad = men.length > 10 ? `, ${SQUAD[Math.trunc(k / 10)]}` : '';
            say(`${who} ${snap.info[o + 1] === 2 ? 'killed' : 'down'}${squad}`, 'bad');
          }
        }
        // Rounds passing close to your men: "under fire".
        for (let k = 0; k < snap.shots.length; k += 8) {
          const shooter = snap.shots[k + 7];
          if (mine.has(shooter)) continue;
          const ex = snap.shots[k + 3];
          const ez = snap.shots[k + 5];
          for (const i of men) {
            if (i >= snap.count) continue;
            const dx = snap.pos[i * 3] - ex;
            const dz = snap.pos[i * 3 + 2] - ez;
            if (dx * dx + dz * dz < 9) nearAt.set(i, now);
          }
        }
        // A fireteam with most of its men pinned: a news line, once until it recovers.
        for (let f = 0; f * 5 < men.length; f++) {
          const team = men.slice(f * 5, f * 5 + 5).filter((i) => i < snap.count);
          const up = team.filter((i) => snap.info[i * INFO + 1] === 0);
          const pinned = up.filter((i) => snap.info[i * INFO + 6] >= 2).length;
          const key = String(f);
          if (up.length >= 2 && pinned * 2 > up.length) {
            if (!pinnedTeams.has(key)) {
              pinnedTeams.add(key);
              const name = `Fireteam ${'AB'[f % 2]}${men.length > 10 ? `, ${SQUAD[Math.trunc(f / 2)]}` : ''}`;
              say(`${name} pinned down`, 'bad');
            }
          } else if (pinned === 0) pinnedTeams.delete(key);
        }
        prev = snap.info;
      }
      const w = window.innerWidth;
      const h = window.innerHeight;
      for (const i of men) {
        const t = tag(i);
        if (i >= snap.count) {
          t.style.display = 'none';
          continue;
        }
        const o = i * INFO;
        const state = snap.info[o + 1];
        const morale = snap.info[o + 6];
        let word = '';
        let tone = '';
        if (state === 2) word = '';
        else if (state === 1) [word, tone] = ['down', 'bad'];
        else if (now - (hitAt.get(i) ?? -1e9) < HIT_MS) [word, tone] = ['hit', 'bad'];
        else if (morale === 3) [word, tone] = ['broken', 'bad'];
        else if (morale === 2) [word, tone] = ['pinned', 'warn'];
        else if (now - (nearAt.get(i) ?? -1e9) < NEAR_MS) [word, tone] = ['under fire', 'warn'];
        if (!word) {
          t.style.display = 'none';
          continue;
        }
        v.set(
          snap.pos[i * 3],
          snap.pos[i * 3 + 1] + (state === 1 ? 0.6 : 2.1),
          snap.pos[i * 3 + 2],
        );
        v.project(camera);
        if (v.z > 1 || v.x < -1.1 || v.x > 1.1 || v.y < -1.1 || v.y > 1.1) {
          t.style.display = 'none';
          continue;
        }
        t.style.display = 'block';
        t.className = `badge ${tone}`;
        if (t.textContent !== word) t.textContent = word;
        t.style.transform = `translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px) translate(-50%, -100%)`;
      }
    },
  };
}
