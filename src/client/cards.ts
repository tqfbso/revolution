// Unit cards: the player's squad down the left edge, by fireteam. Each man shows his job,
// his wounds as a bar, his state in a word and in the colour of his ground ring, and the
// rounds he carries. Click a fireteam's title to select it.
import { INFO, FLAG_AID, FLAG_RELOAD, type Snapshot } from '../worker/protocol';
import { MORALE_COLOURS } from './marks';

const ROLE = ['Rifleman', 'Machine gunner', 'Marksman', 'AT gunner', 'Team leader', 'Medic'];
const MORALE = ['steady', 'shaken', 'pinned', 'broken'];
const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;

export interface Cards {
  update(snap: Snapshot | null, men: number[], team: number): void;
}

export function createCards(select: (team: number) => void): Cards {
  const el = document.createElement('div');
  el.id = 'cards';
  document.body.appendChild(el);
  let last = 0;
  el.addEventListener('click', (e) => {
    const t = (e.target as HTMLElement).closest('[data-team]');
    if (t) select(Number((t as HTMLElement).dataset.team));
  });
  return {
    update(snap, men, team) {
      const now = performance.now();
      if (!snap || now - last < 250) return;
      last = now;
      const teams = [men.slice(0, 5), men.slice(5)];
      el.innerHTML = teams
        .map((ids, t) => {
          const rows = ids
            .map((i, k) => {
              if (i >= snap.count) return '';
              const o = i * INFO;
              const state = snap.info[o + 1];
              const health = snap.info[o + 7];
              const flags = snap.info[o + 5];
              const role =
                t === 0 && k === 0 ? 'Squad leader' : (ROLE[snap.info[o + 3]] ?? 'Rifleman');
              const word =
                state === 2
                  ? 'dead'
                  : state === 1
                    ? 'down'
                    : flags & FLAG_AID
                      ? 'giving aid'
                      : flags & FLAG_RELOAD
                        ? 'reloading'
                        : MORALE[snap.info[o + 6]];
              const colour =
                state === 0
                  ? hex(MORALE_COLOURS[snap.info[o + 6]])
                  : state === 1
                    ? '#b0504a'
                    : '#6b6660';
              return `<div class="man${state === 2 ? ' dead' : ''}">
                <span class="role">${role}</span>
                <span class="bar"><i style="width:${Math.max(0, health)}%"></i></span>
                <span class="state" style="color:${colour}">${word}</span>
                <span class="ammo">${state === 2 ? '' : snap.ammo[i]}</span></div>`;
            })
            .join('');
          const sel = team === t || team === 2 ? ' selected' : '';
          return `<div class="team${sel}" data-team="${t}"><b>Fireteam ${'AB'[t]}</b> <kbd>${t + 1}</kbd>${rows}</div>`;
        })
        .join('');
    },
  };
}
