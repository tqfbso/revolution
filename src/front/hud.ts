// Everything on the glass: stores, the cards to build and raise with, what is picked, the radio, and
// the first steps for somebody new.
import { type BuildingKind, BUILDINGS, KINDS, type UnitKind, UNITS } from '../sim/front/kinds';
import { type Building, FIRE, type Unit } from '../sim/front/war';
import { TICK, type Play } from './play';
import { BUILDING, FIRES, UNIT } from './words';

export type FireKind = keyof typeof FIRES;
export type Card =
  | { t: 'build'; kind: BuildingKind }
  | { t: 'train'; kind: UnitKind }
  | { t: 'fire'; kind: FireKind };
export type Level = 'easy' | 'normal' | 'hard';

export const RAISE: UnitKind[] = ['rifle', 'gunner', 'rocket', 'engineer', 'ifv', 'tank'];
const BUILD = KINDS.filter((k) => k !== 'command');
const SHOOT: FireKind[] = ['he', 'smoke', 'eyes'];
export const KEYS: Record<string, Card> = {
  KeyZ: { t: 'train', kind: 'rifle' },
  KeyX: { t: 'train', kind: 'gunner' },
  KeyC: { t: 'train', kind: 'rocket' },
  KeyV: { t: 'train', kind: 'engineer' },
  KeyF: { t: 'train', kind: 'ifv' },
  KeyG: { t: 'train', kind: 'tank' },
  KeyH: { t: 'fire', kind: 'he' },
  KeyJ: { t: 'fire', kind: 'smoke' },
  KeyK: { t: 'fire', kind: 'eyes' },
};
const keyOf = (c: Card) =>
  Object.entries(KEYS)
    .find(([, o]) => o.t === c.t && o.kind === c.kind)?.[0]
    .slice(3) ?? '';
const same = (a: Card | null, b: Card) => !!a && a.t === b.t && a.kind === b.kind;

const div = (id: string, cls = 'panel') => {
  const d = document.createElement('div');
  if (id) d.id = id;
  d.className = cls;
  return d;
};
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s) % 60).padStart(2, '0')}`;

export function hud(icon: (kind: string) => string | null) {
  const top = div('top');
  top.innerHTML = ['Supplies', 'Fuel', 'Army', 'Time']
    .map((n) => `<div><b></b><span>${n}</span></div>`)
    .join('');
  const nums = [...top.querySelectorAll('b')];
  const cells = [...top.querySelectorAll('div')];
  const cards = div('cards');
  const tip = div('tip');
  const pick = div('pick');
  const hint = div('hint');
  hint.style.display = 'none';
  const net = div('net', '');
  const say = div('say');
  const box = div('box', '');
  for (const e of [top, cards, tip, pick, hint, net, say, box]) document.body.append(e);

  const self = {
    /** what a click on the ground will do, when it is not an order */
    armed: null as Card | null,
    onCard: (() => {}) as (c: Card, back: boolean) => void,
    onScrap: () => {},
    onStop: () => {},
    box,
    refresh,
    selected,
    radio,
    hint(text: string, next: Card | null = null) {
      hint.style.display = text ? '' : 'none';
      if (said !== text) {
        said = text;
        hint.textContent = text;
        if (text) {
          const b = document.createElement('button');
          b.textContent = 'Hide tips';
          b.onclick = () => self.onQuiet();
          hint.append(b);
        }
      }
      for (const o of list) o.el.classList.toggle('next', same(next, o.card));
    },
    onQuiet: () => {},
    /** A few words by the pointer. */
    say(text: string, x = 0, y = 0, no = false) {
      say.style.display = text ? 'block' : 'none';
      if (!text) return;
      if (say.textContent !== text) say.textContent = text;
      say.classList.toggle('no', no);
      say.style.left = `${x}px`;
      say.style.top = `${y}px`;
    },
    start,
    end,
  };
  let said = '';
  let play: Play | null = null;

  const list: { card: Card; el: HTMLButtonElement; q: HTMLElement; g: HTMLElement }[] = [];
  const row = (name: string, all: Card[], into: HTMLElement) => {
    const em = document.createElement('em');
    em.textContent = name;
    into.append(em);
    for (const card of all) {
      const el = document.createElement('button');
      el.className = 'card';
      const src = icon(card.t === 'fire' ? `fire_${card.kind}` : card.kind);
      const o = priceOf(card);
      const name_ = nameOf(card)[0];
      el.innerHTML =
        (src ? `<img src="${src}" alt="" draggable="false">` : '') +
        `<span class="n">${name_}</span><span class="p">${o.supplies || ''}${o.fuel ? ` <i>${o.fuel} fuel</i>` : ''}</span><span class="k">${keyOf(card)}</span>`;
      const q = div('', 'q');
      const g = div('', 'g');
      q.style.display = g.style.display = 'none';
      el.append(q, g);
      el.addEventListener('click', () => self.onCard(card, false));
      el.addEventListener('contextmenu', () => self.onCard(card, true));
      el.addEventListener('pointerenter', () => over(card, el));
      el.addEventListener('pointerleave', () => (tip.style.display = 'none'));
      into.append(el);
      list.push({ card, el, q, g });
    }
  };
  const priceOf = (c: Card): { supplies: number; fuel: number } =>
    c.t === 'build' ? BUILDINGS[c.kind] : c.t === 'train' ? UNITS[c.kind] : FIRE[c.kind];
  const nameOf = (c: Card): readonly [string, string] =>
    c.t === 'build' ? BUILDING[c.kind] : c.t === 'train' ? UNIT[c.kind] : FIRES[c.kind];
  const one = document.createElement('div');
  one.className = 'row';
  row(
    'Raise',
    RAISE.map((kind) => ({ t: 'train', kind })),
    one,
  );
  row(
    'Call',
    SHOOT.map((kind) => ({ t: 'fire', kind })),
    one,
  );
  const two = document.createElement('div');
  two.className = 'row';
  row(
    'Build',
    BUILD.map((kind) => ({ t: 'build', kind })),
    two,
  );
  cards.append(one, two);

  /** Why a card can not be used now: what is missing, or that there is too little in store. */
  const why = (c: Card): { off: string; poor: boolean } => {
    if (!play) return { off: '', poor: false };
    const { war: w, me } = play;
    const poor = !w.afford(me, priceOf(c));
    const need = (k: BuildingKind) => `Needs a ${BUILDING[k][0].toLowerCase()}.`;
    if (c.t === 'build') {
      const n = BUILDINGS[c.kind].needs;
      const half = { ...w.price(c.kind, true) };
      const cheap = BUILDINGS[c.kind].inside.length > 0 && w.afford(me, half);
      return { off: n && !w.has(me, n) ? need(n) : '', poor: poor && !cheap };
    }
    if (c.t === 'fire') {
      const from = FIRE[c.kind].from;
      if (!w.has(me, from)) return { off: need(from), poor };
      const wait = Math.min(
        ...w.buildings
          .filter((b) => b.side === me && b.kind === from && w.standing(b))
          .map((b) => b.wait - w.tick),
      );
      return { off: wait > 0 ? `Ready in ${Math.ceil(wait * TICK)} seconds.` : '', poor };
    }
    const by = KINDS.filter((k) => BUILDINGS[k].trains.includes(c.kind));
    if (!by.some((k) => w.has(me, k))) return { off: need(by[by.length - 1]), poor };
    const o = UNITS[c.kind];
    if (w.used(me) + o.room * o.n > w.room(me))
      return { off: 'Your army is full. Hold more places to lead a bigger one.', poor };
    return { off: '', poor };
  };
  let shown: { card: Card; el: HTMLElement } | null = null;
  function over(card: Card, el: HTMLElement) {
    shown = { card, el };
    const [name, what] = nameOf(card);
    const o = priceOf(card);
    const { off, poor } = why(card);
    const inside = card.t === 'build' && BUILDINGS[card.kind].inside.length > 0;
    tip.innerHTML = `<b>${name}</b><p>${what}</p>${
      inside ? `<p>In a house that lights up: ${o.supplies / 2} and half the time.</p>` : ''
    }${off ? `<p class="why">${off}</p>` : poor ? '<p class="why">Not enough in store yet.</p>' : ''}`;
    tip.style.display = 'block';
    const r = el.getBoundingClientRect();
    tip.style.left = `${Math.min(r.left, innerWidth - 280)}px`;
    tip.style.top = `${cards.getBoundingClientRect().top - tip.offsetHeight - 8}px`;
  }

  function refresh(p: Play) {
    play = p;
    const { war: w, me } = p;
    const st = w.store[me];
    const { now } = p;
    const text = [
      String(st.supplies),
      String(st.fuel),
      `${w.used(me)} / ${w.room(me)}`,
      clock(now),
    ];
    nums.forEach((n, i) => n.textContent !== text[i] && (n.textContent = text[i]));
    cells[0].classList.toggle('low', st.supplies < 60);
    cells[2].classList.toggle('low', w.used(me) >= w.room(me));
    for (const o of list) {
      const { off, poor } = why(o.card);
      const cls = `card${off ? ' off' : poor ? ' poor' : ''}${same(self.armed, o.card) ? ' on' : ''}${o.el.classList.contains('next') ? ' next' : ''}`;
      if (o.el.className !== cls) o.el.className = cls;
      let [n, k] = [0, 0];
      if (o.card.t === 'train') {
        for (const b of w.buildings)
          if (b.side === me && !b.dead)
            b.queue.forEach((q, i) => {
              if (q.kind !== o.card.kind) return;
              n++;
              if (!i) k = Math.max(k, 1 - q.left / UNITS[q.kind].time);
            });
      } else if (o.card.t === 'build') {
        for (const b of w.buildings)
          if (b.side === me && !b.dead && b.kind === o.card.kind && b.done < b.need) {
            n++;
            k = Math.max(k, b.done / b.need);
          }
      }
      o.q.style.display = n ? '' : 'none';
      if (o.q.textContent !== String(n)) o.q.textContent = String(n);
      o.g.style.display = k ? '' : 'none';
      o.g.style.width = `${k * 100}%`;
    }
    if (shown && tip.style.display === 'block') over(shown.card, shown.el);
  }

  let was = '';
  function selected(p: Play, units: readonly Unit[], b: Building | null) {
    let html = '';
    if (b) {
      const [name, what] = BUILDING[b.kind];
      const ready = b.done >= b.need;
      const q = b.queue.map((o) => UNIT[o.kind][0]);
      html = `<b>${name}</b><div class="hp"><i style="width:${Math.round((100 * b.hp) / b.full)}%"></i></div><p>${
        ready
          ? q.length
            ? `Raising ${q[0].toLowerCase()}${q.length > 1 ? `, ${q.length - 1} more waiting` : ''}.`
            : what
          : `Being built, ${Math.round((100 * b.done) / b.need)}%. More engineers make it quicker.`
      }</p>${
        BUILDINGS[b.kind].trains.length && ready
          ? '<p>Right-click the ground to choose where new soldiers go.</p>'
          : ''
      }${b.kind === 'command' ? '' : '<button data-do="scrap">Take down, half back</button>'}`;
    } else if (units.length) {
      const n = new Map<UnitKind, number>();
      let hp = 0;
      let full = 0;
      let inside = 0;
      for (const u of units) {
        n.set(u.kind, (n.get(u.kind) ?? 0) + 1);
        hp += Math.max(0, u.hp);
        full += UNITS[u.kind].hp;
        if (u.house >= 0) inside++;
      }
      const all = [...n].map(([k, c]) => `${c} ${UNIT[k][0].toLowerCase()}`).join(', ');
      html = `<b>${n.size === 1 ? UNIT[units[0].kind][0] : `${units.length} selected`}</b><div class="hp"><i style="width:${Math.round((100 * hp) / full)}%"></i></div><p>${all}${
        inside ? `. ${inside} in a house` : ''
      }.</p><button data-do="stop">Stop</button>`;
    }
    void p;
    if (html === was) return;
    was = html;
    pick.innerHTML = html;
    pick.style.display = html ? 'block' : 'none';
  }
  pick.addEventListener('click', (e) => {
    const what = (e.target as HTMLElement).dataset.do;
    if (what === 'scrap') self.onScrap();
    if (what === 'stop') self.onStop();
  });

  function radio(text: string) {
    const p = document.createElement('p');
    p.textContent = text;
    net.append(p);
    while (net.children.length > 4) net.firstChild!.remove();
    setTimeout(() => (p.style.opacity = '0'), 7000);
    setTimeout(() => p.remove(), 7800);
  }

  function start(level: Level, go: (level: Level) => void): () => void {
    const s = div('sheet');
    const levels: [Level, string, string][] = [
      ['easy', 'Easy', 'Your first war'],
      ['normal', 'Normal', 'A fair fight'],
      ['hard', 'Hard', 'They are quicker'],
    ];
    s.innerHTML = `<h1>The Velna</h1><p>One town, one river, two armies. Yours is on the south bank. Build a base, take places that send you supplies, get over the river, and bring down their command post.</p><div class="levels">${levels
      .map(([k, n, t]) => `<button data-l="${k}"><b>${n}</b><span>${t}</span></button>`)
      .join('')}</div><button class="go" disabled>Loading the town</button>`;
    document.body.append(s);
    const mark = () =>
      s
        .querySelectorAll<HTMLElement>('[data-l]')
        .forEach((b) => b.classList.toggle('on', b.dataset.l === level));
    s.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-l]');
      if (!b) return;
      level = b.dataset.l as Level;
      mark();
    });
    mark();
    const g = s.querySelector<HTMLButtonElement>('.go')!;
    g.onclick = () => {
      s.remove();
      go(level);
    };
    return () => {
      g.disabled = false;
      g.textContent = 'Start';
    };
  }
  function end(p: Play) {
    const s = div('sheet');
    const { war: w, me } = p;
    const [a, b] = [w.tally[me], w.tally[1 - me]];
    const rows: [string, number, number][] = [
      ['Raised', a.raised, b.raised],
      ['Lost', a.lost, b.lost],
      ['Built', a.built, b.built],
      ['Buildings lost', a.ruined, b.ruined],
      ['Supplies brought in', a.hauled, b.hauled],
    ];
    s.innerHTML = `<h1>${w.over === me ? 'The town is yours' : 'The town is lost'}</h1><p>${
      w.over === me ? 'Their last command post came down' : 'Your last command post came down'
    } after ${clock(p.now)}.</p><table><tr><td></td><td>You</td><td>Them</td></tr>${rows
      .map(([n, x, y]) => `<tr><td>${n}</td><td>${x}</td><td>${y}</td></tr>`)
      .join('')}</table><button class="go">Play again</button>`;
    document.body.append(s);
    s.querySelector<HTMLButtonElement>('.go')!.onclick = () => location.reload();
  }
  return self;
}
