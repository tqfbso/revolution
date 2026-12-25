// The sheets of the campaign: how far it has come, on the first sheet; what the next battle is about;
// and what came of it.
import type { Level } from '../../sim/front/commander';
import {
  BATTLES,
  type Help,
  type Mission,
  nextMission,
  ORDER,
  type Result,
} from '../../sim/front/missions';
import { fresh, save, saved, undo } from './store';
import { along, HELP, plain, STORY } from './story';

/** Opens a page of the game: the campaign, or the first sheet. */
export function open(campaign: boolean) {
  const u = new URL(location.href);
  for (const k of ['map', 'level', 'seed', 'mission', 'match']) u.searchParams.delete(k);
  if (campaign) u.searchParams.set('campaign', '');
  else u.searchParams.delete('campaign');
  location.assign(u);
}

/** What this page is to play of the campaign, if it is a page of it. */
export function current(): { level: Level; mission: Mission } | null {
  const c = saved();
  const mission = c && nextMission(c.id, c.done, null);
  return mission ? { level: c.level, mission } : null;
}

const SHORT: Record<Mission['battle'], (r: Result) => string> = {
  leave: (r) => `${r.people} people out`,
  castle: (r) => (r.won ? 'The call went out' : 'Lost'),
  home: (r) => (r.won ? 'Free' : 'Lost'),
};
/** The campaign's part of the first sheet. A campaign that has begun keeps its level (`.begun`). */
export function overview(sheet: HTMLElement) {
  const into = sheet.querySelector<HTMLElement>('div.all')!;
  const go = sheet.querySelector<HTMLButtonElement>('.go.on')!;
  let sure = false;
  const paint = () => {
    const c = saved();
    const at = c?.done.length ?? 0;
    into.innerHTML = `<p class="soft">Three battles. Each one changes the next.</p><ol class="steps">${ORDER.map(
      (b, i) => {
        const r = c?.done[i];
        const state = r ? (r.won ? 'won' : 'lost') : i === at ? 'next' : '';
        return `<li class="${state}"><b>${plain(STORY[b].title)}</b><span>${r ? SHORT[b](r) : STORY[b].when}</span></li>`;
      },
    ).join(
      '',
    )}</ol>${c && at ? `<button class="quiet">${sure ? 'Lose this campaign?' : 'Start over'}</button>` : ''}`;
    sheet.classList.toggle('begun', at > 0);
    go.textContent = !at ? 'Begin' : at < ORDER.length ? 'Next battle' : 'Play it again';
    const again = into.querySelector<HTMLButtonElement>('.quiet');
    if (again)
      again.onclick = () => {
        if (sure) save(fresh(c!.level));
        sure = !sure;
        paint();
      };
  };
  paint();
  return {
    begin(level: Level) {
      const c = saved();
      // One that has only just begun stays itself: its first battle may be waiting to be gone on with.
      if (!c || c.done.length === ORDER.length) save(fresh(level));
      else if (!c.done.length) save({ ...c, level });
      open(true);
    },
  };
}

/** What the next battle is about, and who comes along. */
export function briefing(m: Mission, level: Level, onHelp: (h: Help) => void): string {
  const { helps } = BATTLES[m.battle];
  const s = STORY[m.battle];
  const who = along(m);
  if (!m.help) onHelp(helps[0]);
  return `<p class="soft where">Battle ${ORDER.indexOf(m.battle) + 1} of ${ORDER.length}. ${s.when}</p><h1 class="long">${s.title}</h1><p>${s.text(m)}</p><p class="aim">${s.goal(level)}</p>${
    who ? `<p class="soft">With you: ${who}.</p>` : ''
  }<p class="soft offer">One of these can join you:</p><div class="seg">${helps
    .map((h) => `<button data-h="${h}">${HELP[h][0]}</button>`)
    .join('')}</div><p class="soft" id="helper"></p>`;
}
/** Makes the choice of a helper work, once the briefing is on the sheet. */
export function helper(sheet: HTMLElement, m: () => Mission, onHelp: (h: Help) => void) {
  const mark = () => {
    const { help } = m();
    sheet
      .querySelectorAll<HTMLElement>('[data-h]')
      .forEach((b) => b.classList.toggle('on', b.dataset.h === help));
    sheet.querySelector('#helper')!.textContent = help ? HELP[help][1] : '';
  };
  sheet.addEventListener('click', (e) => {
    const h = (e.target as HTMLElement).closest<HTMLElement>('[data-h]')?.dataset.h;
    if (!h) return;
    onHelp(h as Help);
    mark();
  });
  mark();
}

/** The last sheet of a battle of the campaign: the words over the numbers, and the ways on. */
export function ending(r: Result, run: string, guest: boolean) {
  const [title, text] = STORY[r.battle].end(r);
  const last = r.battle === ORDER.at(-1);
  const [on, again] = [last ? 'To the start' : 'Next battle', 'Fight it again'];
  return {
    title,
    text,
    acts: `<button class="go">${on}</button>${guest ? '' : `<button class="quiet">${again}</button>`}`,
    wire(sheet: HTMLElement, rejoin: () => void) {
      const go = sheet.querySelector<HTMLButtonElement>('.go')!;
      go.onclick = guest ? rejoin : () => open(!last);
      const b = sheet.querySelector<HTMLButtonElement>('.quiet');
      if (b)
        b.onclick = () => {
          undo(run);
          open(true);
        };
    },
  };
}
