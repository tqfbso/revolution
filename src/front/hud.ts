// Everything on the glass: stores, the cards to build and raise with, what is picked, the radio, and
// the first steps for somebody new.
import { type BuildingKind, BUILDINGS, KINDS, type UnitKind, UNITS } from '../sim/front/kinds';
import { PLACES } from '../sim/front/places';
import { type Building, FIRE, ROOM, TRICKLE, type Unit } from '../sim/front/war';
import { TICK, type Play } from './play';
import { BUILDING, counted, FIRES, PLACE, requires, UNIT } from './words';

export type FireKind = keyof typeof FIRES;
export type Card =
  | { t: 'build'; kind: BuildingKind }
  | { t: 'train'; kind: UnitKind }
  | { t: 'fire'; kind: FireKind };
export type Level = 'easy' | 'normal' | 'hard';

/** where fuel is found, by the names on the map */
const names = PLACES.filter((o) => o.fuel).map((o) => PLACE[o.key]);
const FUEL = `For more fuel, capture ${names.slice(0, -1).join(', ')} or ${names.at(-1)}.`;

const LEVELS: Record<Level, [string, string]> = {
  easy: ['Easy', 'Weaker enemy, later attacks'],
  normal: ['Normal', 'Slightly weaker enemy'],
  hard: ['Hard', 'Equal enemy, early attacks'],
};

export const RAISE: UnitKind[] = [
  'rifle',
  'gunner',
  'rocket',
  'pilot',
  'engineer',
  'ifv',
  'flak',
  'tank',
  'howitzer',
  'plough',
  'lorry',
];
const BUILD = KINDS.filter((k) => k !== 'command');
const SHOOT: FireKind[] = ['he', 'smoke', 'eyes'];
export const KEYS: Record<string, Card> = {
  KeyZ: { t: 'train', kind: 'rifle' },
  KeyX: { t: 'train', kind: 'gunner' },
  KeyC: { t: 'train', kind: 'rocket' },
  KeyV: { t: 'train', kind: 'engineer' },
  KeyF: { t: 'train', kind: 'ifv' },
  KeyG: { t: 'train', kind: 'tank' },
  KeyL: { t: 'train', kind: 'lorry' },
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
  const small = [...top.querySelectorAll('span')];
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
    level: 'easy' as Level,
    /** Why a card can not be used now, or ''. */
    blocked: (c: Card) => {
      const { off, short } = why(c);
      return off ? 'off' : short ? 'poor' : '';
    },
    /** Says why not, on the card itself and on what there is too little of. */
    refuse(c: Card) {
      const o = list.find((q) => same(q.card, c));
      if (!o || !play) return;
      over(c, o.el);
      shake(o.el);
      const st = play.war.store[play.me];
      const cost = priceOf(c);
      if (why(c).off) return;
      if (st.supplies < cost.supplies) shake(cells[0]);
      if (st.fuel < cost.fuel) shake(cells[1]);
    },
    /** what a click on the ground will do, when it is not an order */
    armed: null as Card | null,
    onCard: (() => {}) as (c: Card, back: boolean, many?: boolean) => void,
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
  const shake = (e: HTMLElement) =>
    e.animate(
      [0, -4, 4, -3, 2, 0].map((x) => ({ transform: `translateX(${x}px)` })),
      { duration: 260 },
    );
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
        `<span class="n">${name_}</span><span class="p"><u>${o.supplies || ''}</u>${o.fuel ? ` <i>${o.fuel}<s> fuel</s></i>` : ''}</span><span class="k">${keyOf(card)}</span>`;
      const q = div('', 'q');
      const g = div('', 'g');
      q.style.display = g.style.display = 'none';
      el.append(q, g);
      el.addEventListener('click', (e) => self.onCard(card, false, e.shiftKey));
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
    'Units',
    RAISE.map((kind) => ({ t: 'train', kind })),
    one,
  );
  row(
    'Support',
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

  /** What there is too little of, and how long until there is enough. */
  const lacking = (c: Card): string => {
    const { war: w, me } = play!;
    const [cost, st, n] = [priceOf(c), w.store[me], w.earns(me)];
    const l: string[] = [];
    let wait = 0;
    for (const k of ['supplies', 'fuel'] as const) {
      const less = cost[k] - st[k];
      if (less <= 0) continue;
      l.push(`${less} more ${k}`);
      wait = Math.max(wait, n[k] ? (less / n[k]) * 60 : 1e9);
    }
    if (!l.length) return '';
    const s = Math.max(5, Math.ceil(wait / 5) * 5);
    const time = s < 60 ? `${s} seconds` : s > 60 ? `${Math.ceil(s / 60)} minutes` : 'a minute';
    const from = cost.fuel > st.fuel ? ` ${FUEL}` : '';
    return `You need ${l.join(' and ')}.${wait < 1e8 ? ` You will have it in about ${time}.` : ''}${from}`;
  };
  /**
   * Why a card can not be used now: what is missing first, or that there is too little in store.
   * One rule for all of them: whoever can not pay the price on the card can not pick it.
   */
  const why = (c: Card): { off: string; short: string } => {
    if (!play) return { off: '', short: '' };
    const { war: w, me } = play;
    const short = lacking(c);
    const need = (k: BuildingKind) => `${requires(k)}.`;
    if (c.t === 'build') {
      const n = BUILDINGS[c.kind].needs;
      return { off: n && !w.has(me, n) ? need(n) : '', short };
    }
    if (c.t === 'fire') {
      const from = FIRE[c.kind].from;
      if (!w.has(me, from)) return { off: need(from), short };
      const wait = Math.min(
        ...w.buildings
          .filter((b) => b.side === me && b.kind === from && w.standing(b))
          .map((b) => b.wait - w.tick),
      );
      return { off: wait > 0 ? `Ready in ${Math.ceil(wait * TICK)} s.` : '', short };
    }
    const by = KINDS.filter((k) => BUILDINGS[k].trains.includes(c.kind));
    if (!by.some((k) => w.has(me, k))) return { off: need(by[by.length - 1]), short };
    const also = UNITS[c.kind].needs;
    if (also && !w.has(me, also)) return { off: need(also), short };
    if (c.kind === 'lorry' && w.lorryRoom(me) < 1)
      return {
        off: 'Every place you hold has all the lorries it can use. Capture another place first.',
        short,
      };
    const o = UNITS[c.kind];
    if (w.used(me) + o.room * o.n > ROOM)
      return { off: `Your army is as large as it can be: ${ROOM}.`, short };
    return { off: '', short };
  };
  let shown: { card: Card; el: HTMLElement } | null = null;
  function over(card: Card, el: HTMLElement) {
    shown = { card, el };
    const [name, what] = nameOf(card);
    const { off, short } = why(card);
    const inside = card.t === 'build' && BUILDINGS[card.kind].inside.length > 0;
    tip.innerHTML = `<b>${name}</b><p>${what}</p>${
      inside
        ? '<p>In a highlighted house: half the price, half the time.</p>'
        : card.t === 'train' && card.kind !== 'lorry'
          ? '<p>Hold Shift to train five at once. Right-click to cancel one.</p>'
          : ''
    }${off ? `<p class="why">${off}</p>` : short ? `<p class="why">${short}</p>` : ''}`;
    tip.style.display = 'block';
    const r = el.getBoundingClientRect();
    tip.style.left = `${Math.min(r.left, innerWidth - 280)}px`;
    tip.style.top = `${cards.getBoundingClientRect().top - tip.offsetHeight - 8}px`;
  }

  /** Where the supplies come from, by the numbers at the top. */
  const income = () => {
    if (!play) return;
    const { war: w, me } = play;
    const of = (o: { supplies: number; fuel: number }) =>
      `${o.supplies}${o.fuel ? ` <i>+${o.fuel} fuel</i>` : ''}`;
    const rows = [['Command post', of(TRICKLE)]];
    PLACES.forEach((o, i) => {
      if (w.holds[i].side !== me) return;
      const n = PLACE[o.key].replace(/^the /, '');
      const k = w.rate(i) / 100;
      const l = w.holds[i].want;
      rows.push([
        `${n[0].toUpperCase()}${n.slice(1)}${l > 1 ? `, ${l} lorries` : ''}`,
        of({ supplies: Math.floor(o.supplies * k), fuel: Math.floor(o.fuel * k) }),
      ]);
    });
    tip.innerHTML = `<b>Income per minute</b><table>${rows
      .map(([a, b]) => `<tr><td>${a}</td><td>+${b}</td></tr>`)
      .join(
        '',
      )}</table><p>Every place you hold gets a free lorry, which drives itself. To earn more: capture more places, buy extra lorries (each adds half to a place, up to two per place), and build a supply depot near a place (adds half again). A lost lorry is replaced for free.</p><p>${FUEL}</p>`;
    tip.style.display = 'block';
    tip.style.left = '12px';
    tip.style.top = `${top.getBoundingClientRect().bottom + 6}px`;
  };
  let looking = false;
  top.addEventListener('pointerenter', () => {
    looking = true;
    shown = null;
    income();
  });
  top.addEventListener('pointerleave', () => {
    looking = false;
    tip.style.display = 'none';
  });

  function refresh(p: Play) {
    play = p;
    const { war: w, me } = p;
    const st = w.store[me];
    const { now } = p;
    const text = [
      String(st.supplies),
      String(st.fuel),
      // The limit is so far off that it only shows when it comes near.
      w.used(me) < ROOM * 0.8 ? String(w.used(me)) : `${w.used(me)} / ${ROOM}`,
      clock(now),
    ];
    const n = w.earns(me);
    const under = [
      `Supplies +${n.supplies}/min`,
      `Fuel +${n.fuel}/min`,
      'Army',
      LEVELS[self.level][0],
    ];
    small.forEach((e, i) => e.textContent !== under[i] && (e.textContent = under[i]));
    nums.forEach((n, i) => n.textContent !== text[i] && (n.textContent = text[i]));
    cells[0].classList.toggle('low', st.supplies < 60);
    cells[2].classList.toggle('low', w.used(me) >= ROOM);
    for (const o of list) {
      const { off, short } = why(o.card);
      const cls = `card${off ? ' off' : short ? ' off poor' : ''}${same(self.armed, o.card) ? ' on' : ''}${o.el.classList.contains('next') ? ' next' : ''}`;
      if (o.el.className !== cls) o.el.className = cls;
      const cost = priceOf(o.card);
      o.el.querySelector('.p u')!.classList.toggle('lack', st.supplies < cost.supplies);
      o.el.querySelector('.p i')?.classList.toggle('lack', st.fuel < cost.fuel);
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
    if (looking) income();
    else if (shown && tip.style.display === 'block') over(shown.card, shown.el);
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
            ? `In production: ${q[0].toLowerCase()}.${q.length > 1 ? ` ${q.length - 1} more in the queue.` : ''}`
            : what
          : `Under construction: ${Math.round((100 * b.done) / b.need)}%. Send more engineers to finish sooner.`
      }</p>${
        BUILDINGS[b.kind].trains.length && ready
          ? '<p>Right-click the ground to set where new units gather.</p>'
          : ''
      }${b.kind === 'command' ? '' : '<button data-do="scrap">Demolish for half its price back</button>'}`;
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
      const all = [...n].map(([k, c]) => counted(c, k)).join(', ');
      html = `<b>${n.size === 1 ? all : `${units.length} units`}</b><div class="hp"><i style="width:${Math.round((100 * hp) / full)}%"></i></div>${
        n.size > 1 ? `<p>${all}</p>` : ''
      }${inside ? `<p>${inside} inside houses</p>` : ''}<button data-do="stop">Stop</button>`;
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
    const levels = Object.entries(LEVELS).map(([k, l]) => [k, ...l]);
    s.innerHTML = `<h1>The Velna</h1><p>One river, one town, two armies. You hold the south bank.</p><p>Build your base. Capture places to bring in supplies. Then cross the river and destroy the enemy command post before yours falls.</p><div class="levels">${levels
      .map(([k, n, t]) => `<button data-l="${k}"><b>${n}</b><span>${t}</span></button>`)
      .join('')}</div><button class="go" disabled>Loading the battlefield</button>`;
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
      g.textContent = 'Start battle';
    };
  }
  function end(p: Play) {
    const s = div('sheet');
    const { war: w, me } = p;
    const [a, b] = [w.tally[me], w.tally[1 - me]];
    const rows: [string, number, number][] = [
      ['Units trained', a.raised, b.raised],
      ['Units lost', a.lost, b.lost],
      ['Buildings finished', a.built, b.built],
      ['Buildings lost', a.ruined, b.ruined],
      ['Supplies and fuel delivered', a.hauled, b.hauled],
    ];
    s.innerHTML = `<h1>${w.over === me ? 'Victory' : 'Defeat'}</h1><p>${
      w.over === me
        ? 'You destroyed the enemy command post. The town is yours.'
        : 'They destroyed your command post. The town is theirs.'
    }</p><p>Battle time: ${clock(p.now)}. Difficulty: ${LEVELS[self.level][0]}.</p><table><tr><td></td><td>You</td><td>Enemy</td></tr>${rows
      .map(([n, x, y]) => `<tr><td>${n}</td><td>${x}</td><td>${y}</td></tr>`)
      .join('')}</table><button class="go">Play again</button>`;
    document.body.append(s);
    s.querySelector<HTMLButtonElement>('.go')!.onclick = () => location.reload();
  }
  return self;
}
