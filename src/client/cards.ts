// Unit cards: the player's squad down the left edge, by fireteam. Each man shows his job,
// his wounds as a bar, his state in a word and in the colour of his ground ring, and the
// rounds he carries. Click a fireteam's title to select it. A platoon shows the selected
// squad in full and the others folded to a line of pips.
import { INFO, FLAG_AID, FLAG_RELOAD, type Snapshot } from '../worker/protocol';
import { MORALE_COLOURS } from './marks';

const ROLE = ['Rifleman', 'Machine gunner', 'Marksman', 'AT gunner', 'Team leader', 'Medic'];
const MORALE = ['steady', 'shaken', 'pinned', 'broken'];
const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;

export interface Cards {
  update(snap: Snapshot | null, men: number[], selection: number): void;
}

const SQUAD_NAMES = ['1st squad', '2nd squad', '3rd squad'];
const PLATOON = 99;

/** One man's line: job, wounds, state in a word, rounds. */
function row(snap: Snapshot, i: number, leader: boolean): string {
  if (i >= snap.count) return '';
  const o = i * INFO;
  const state = snap.info[o + 1];
  const health = snap.info[o + 7];
  const flags = snap.info[o + 5];
  const role = leader ? 'Squad leader' : (ROLE[snap.info[o + 3]] ?? 'Rifleman');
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
  return `<div class="man${state === 2 ? ' dead' : ''}">
    <span class="role">${role}</span>
    <span class="bar"><i style="width:${Math.max(0, health)}%"></i></span>
    <span class="state" style="color:${colour(snap, i)}">${word}</span>
    <span class="ammo">${state === 2 ? '' : snap.ammo[i]}</span></div>`;
}

function colour(snap: Snapshot, i: number): string {
  const o = i * INFO;
  const state = snap.info[o + 1];
  return state === 0 ? hex(MORALE_COLOURS[snap.info[o + 6]]) : state === 1 ? '#b0504a' : '#6b6660';
}

/** A squad folded to one line: a pip per man in his state's colour, and how many can fight. */
function folded(snap: Snapshot, ids: number[]): string {
  let fit = 0;
  const pips = ids
    .map((i, k) => {
      if (i >= snap.count) return '';
      const ok = snap.info[i * INFO + 1] === 0 && snap.info[i * INFO + 6] !== 3;
      if (ok) fit++;
      return `<i class="pip${k === 5 ? ' gap' : ''}" style="background:${colour(snap, i)}"></i>`;
    })
    .join('');
  return `<div class="pips">${pips}<span class="fit">${fit}/${ids.length}</span></div>`;
}

export function createCards(select: (selection: number) => void): Cards {
  const el = document.createElement('div');
  el.id = 'cards';
  document.body.appendChild(el);
  let last = 0;
  el.addEventListener('click', (e) => {
    const t = (e.target as HTMLElement).closest('[data-sel]');
    if (t) select(Number((t as HTMLElement).dataset.sel));
  });
  return {
    update(snap, men, selection) {
      const now = performance.now();
      if (!snap || now - last < 250) return;
      last = now;
      const squads = Math.max(1, Math.ceil(men.length / 10));
      const parts: string[] = [];
      for (let s = 0; s < squads; s++) {
        const ids = men.slice(s * 10, s * 10 + 10);
        const open = squads === 1 || (selection !== PLATOON && Math.trunc(selection / 3) === s);
        const whole = selection === PLATOON || selection === s * 3 + 2;
        if (!open) {
          parts.push(
            `<div class="team${whole ? ' selected' : ''}" data-sel="${s * 3 + 2}"><b>${SQUAD_NAMES[s]}</b> <kbd>${s + 1}</kbd>${folded(snap, ids)}</div>`,
          );
          continue;
        }
        if (squads > 1)
          parts.push(`<div class="squad">${SQUAD_NAMES[s]} <kbd>${s + 1}</kbd></div>`);
        [ids.slice(0, 5), ids.slice(5)].forEach((team, t) => {
          const sel = whole || selection === s * 3 + t ? ' selected' : '';
          const rows = team.map((i, k) => row(snap, i, t === 0 && k === 0)).join('');
          const key = squads === 1 ? `<kbd>${t + 1}</kbd>` : '';
          parts.push(
            `<div class="team${sel}" data-sel="${s * 3 + t}"><b>Fireteam ${'AB'[t]}</b> ${key}${rows}</div>`,
          );
        });
      }
      if (squads > 1)
        parts.push(
          `<div class="team platoon${selection === PLATOON ? ' selected' : ''}" data-sel="${PLATOON}"><b>Whole platoon</b> <kbd>4</kbd></div>`,
        );
      el.innerHTML = parts.join('');
    },
  };
}
