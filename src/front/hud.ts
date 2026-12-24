// Everything on the glass, laid out as in the first Revolution: stores and places top left, the clock
// and the menu top right, the radio bottom left, the small map bottom right, and between them the
// groups, what is selected and the cards.
import { type BuildingKind, BUILDINGS, KINDS, type UnitKind, UNITS } from '../sim/front/kinds';
import { PLACES } from '../sim/front/places';
import { type Building, FIRE, ROOM, SERVE, TAKE, TRICKLE, type Unit } from '../sim/front/war';
import { gives, GLYPH } from './glyphs';
import { M, TICK, type Play } from './play';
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
/** what is put up to hold ground, not to run the base */
const HOLD: BuildingKind[] = ['bunker', 'gunpit', 'jammer', 'sandbags', 'wire', 'mines', 'pontoon'];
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
const number = (n: number) => n.toLocaleString('en');
const big = (t: string) => `${t[0].toUpperCase()}${t.slice(1)}`;
/** `Riflemen`, without how many. */
const label = (n: number, kind: UnitKind) => big(counted(n, kind).replace(/^\d+ /, ''));
/** Writes only what has changed, so a click is never lost to an element that was just replaced. */
const put = (e: Element, text: string) => {
  if (e.textContent !== text) e.textContent = text;
};
const wide = (e: HTMLElement, share: number) => {
  const w = `${Math.round(Math.max(0, Math.min(1, share)) * 100)}%`;
  if (e.style.width !== w) e.style.width = w;
};
/** how many a building can have waiting */
const SLOTS = 8;
const MAC = /Mac/.test(navigator.platform);
const ALT = MAC ? 'Option' : 'Alt';
const HELP: [string, string][] = [
  ['W A S D', 'Move the view. Q and E turn it'],
  ['Mouse wheel', 'Zoom'],
  ['Click or drag', 'Select. Shift adds or removes'],
  ['Double-click', 'Select all of that kind in view'],
  ['Right-click', 'Move and fight, attack, enter a house, repair'],
  ['Double right-click', 'Run'],
  ['1 to 9', 'Select a group. Twice goes to it'],
  [`${ALT} + 1 to 9`, 'Save the selected units as a group'],
  ['T', 'Select everyone who fights'],
  ['B', 'Go to idle engineers'],
  ['Space', 'Go to the latest report'],
  ['Tab', 'Open the cards, or switch between units and buildings'],
  ['Shift-click a card', 'Train five at once, or place several'],
  ['Right-click a card', 'Cancel one'],
  ['R', 'Rotate a building before you place it'],
  ['N', 'Sound on or off'],
  ['Esc', 'Cancel or deselect'],
];
const whose = (side: number, me: number) => (side < 0 ? '' : side === me ? 'ours' : 'theirs');

export function hud(icon: (kind: string) => string | null) {
  // ---------------------------------------------------------------- top left: stores and places
  const left = div('left', '');
  const top = div('top', 'panel bar');
  const cell = (id: string, sign: string, under: string) =>
    `<div data-c="${id}">${sign}<p><b></b><span>${under}</span></p></div>`;
  top.innerHTML =
    cell('supplies', `<span class="sup">${GLYPH.supplies}</span>`, 'Supplies <em></em>') +
    cell('fuel', `<span class="fuel">${GLYPH.fuel}</span>`, 'Fuel <em></em>') +
    cell('army', GLYPH.army, 'Army') +
    cell('lorry', GLYPH.lorry, 'Lorries') +
    `<button class="buy">Buy <span class="sup">${GLYPH.supplies}${UNITS.lorry.supplies}</span></button>`;
  const at = (id: string) => top.querySelector<HTMLElement>(`[data-c=${id}]`)!;
  const cells = {
    supplies: at('supplies'),
    fuel: at('fuel'),
    army: at('army'),
    lorry: at('lorry'),
  };
  const buy = top.querySelector<HTMLButtonElement>('.buy')!;
  const spots = div('places', 'panel');
  spots.innerHTML = `<span>Places <b></b></span><div>${PLACES.map(
    (o, i) => `<button data-i="${i}">${o.fuel ? GLYPH.fuel : ''}</button>`,
  ).join('')}</div><span class="now"></span>`;
  const pips = [...spots.querySelectorAll('button')];
  left.append(top, spots);

  // ---------------------------------------------------------------- top right: clock and menu
  const right = div('right', '');
  const act = div('act', 'panel bar');
  act.innerHTML = `<b></b><span></span><button class="idle"><i></i> <kbd>B</kbd></button><button class="help" aria-label="Controls">?</button><button class="menu" aria-label="Menu">${GLYPH.menu}</button>`;
  const [time, hard] = [act.querySelector('b')!, act.querySelector('span')!];
  const idle = act.querySelector<HTMLButtonElement>('.idle')!;
  right.append(act);
  const help = div('help');
  help.innerHTML = `<h2>Controls</h2><table>${HELP.map(([k, t]) => `<tr><td><kbd>${k}</kbd></td><td>${t}</td></tr>`).join('')}</table>`;
  const menu = div('menu');
  menu.innerHTML =
    '<button data-m="sound">Sound: on <kbd>N</kbd></button><button data-m="tips">Tips: on</button><button data-m="new">New battle</button>';
  help.hidden = menu.hidden = true;

  // ---------------------------------------------------------------- bottom: groups, selection, cards
  const bottom = div('bottom', '');
  const groups = div('groups', '');
  groups.innerHTML = Array.from(
    { length: 9 },
    (_, i) =>
      `<button class="panel" data-n="${i + 1}"><b>${i + 1}</b><i></i><span></span><s></s></button>`,
  ).join('');
  const pick = div('pick');
  pick.hidden = true;
  const dock = div('dock', 'panel bar');
  dock.innerHTML =
    '<div class="fold"><div class="row"></div><div class="row"></div></div><div class="tabs"><button data-t="0">Units</button><button data-t="1">Buildings</button><kbd>Tab</kbd><p></p></div>';
  const rows = [...dock.querySelectorAll<HTMLElement>('.row')];
  const tabs = [...dock.querySelectorAll<HTMLElement>('[data-t]')];
  const work = dock.querySelector('.tabs p')!;
  bottom.append(groups, pick, dock);

  const tip = div('tip');
  const hint = div('hint');
  hint.style.display = 'none';
  const net = div('net', '');
  const say = div('say');
  const box = div('box', '');
  for (const e of [left, right, help, menu, bottom, tip, hint, net, say, box])
    document.body.append(e);
  // A button that keeps the focus would take the next Space or Tab for itself.
  for (const e of [left, right, menu, bottom, hint])
    e.addEventListener('mousedown', (o) => o.preventDefault());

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
      look(o.card.t === 'build' ? 1 : 0);
      open(5);
      over(c, o.el);
      shake(o.el);
      const st = play.war.store[play.me];
      const cost = priceOf(c);
      if (why(c).off) return;
      if (st.supplies < cost.supplies) shake(cells.supplies);
      if (st.fuel < cost.fuel) shake(cells.fuel);
    },
    /** what a click on the ground will do, when it is not an order */
    armed: null as Card | null,
    onCard: (() => {}) as (c: Card, back: boolean, many?: boolean) => void,
    onScrap: () => {},
    onStop: () => {},
    /** the last one in the queue of the building that is selected */
    onCancel: () => {},
    /** one kind out of those selected: only these, or all but these */
    onKind: (() => {}) as (kind: UnitKind, drop: boolean) => void,
    onGroup: (() => {}) as (n: number, how: 'call' | 'go' | 'save') => void,
    onIdle: () => {},
    onLook: (() => {}) as (x: number, z: number) => void,
    /** turns the sound on or off, and says whether it is off now */
    onSound: () => false,
    onTips: (() => {}) as (on: boolean) => void,
    box,
    refresh,
    selected,
    radio,
    /** The battle starts: what was hidden behind the first sheet comes up. */
    begin() {
      document.body.classList.remove('before');
      open(20);
    },
    muted(off: boolean) {
      menu.querySelector('[data-m=sound]')!.firstChild!.textContent =
        `Sound: ${off ? 'off' : 'on'} `;
    },
    hint(text: string, next: Card | null = null) {
      hint.style.display = text ? '' : 'none';
      if (said !== text) {
        said = text;
        hint.textContent = text;
        if (text) {
          const b = document.createElement('button');
          b.textContent = 'Hide tips';
          b.onclick = () => tips(false);
          hint.append(b);
        }
        if (next) look(next.t === 'build' ? 1 : 0);
      }
      ahead = next;
    },
    /** A few words by the pointer. */
    say(text: string, x = 0, y = 0, no = false) {
      say.style.display = text ? 'block' : 'none';
      if (!text) return;
      put(say, text);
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
  /** the card the tip at the top is about */
  let ahead: Card | null = null;
  let play: Play | null = null;

  // ---------------------------------------------------------------- the cards fold away
  let tab = 0;
  let stay = 0;
  let inside = false;
  let held = false;
  const look = (t: number) => {
    tab = t;
    tabs.forEach((e, i) => e.classList.toggle('on', i === t));
    rows.forEach((e, i) => e.classList.toggle('on', i === t));
  };
  const fold = () =>
    dock.classList.toggle('open', inside || held || !!ahead || performance.now() < stay);
  const open = (seconds: number) => {
    stay = Math.max(stay, performance.now() + seconds * 1000);
    fold();
  };
  look(0);
  let meant = 0;
  dock.addEventListener('pointerenter', () => {
    // Not for a pointer that only passes.
    meant = window.setTimeout(() => {
      inside = true;
      fold();
    }, 90);
  });
  // The groups and the selection sit on the cards: nothing moves while the pointer is on them.
  bottom.addEventListener('pointerenter', () => {
    if (dock.classList.contains('open')) inside = true;
  });
  dock.addEventListener('pointerleave', () => clearTimeout(meant));
  bottom.addEventListener('pointerleave', () => {
    if (inside) stay = Math.max(stay, performance.now() + 3000);
    inside = false;
  });
  dock.querySelector('.tabs')!.addEventListener('click', (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('[data-t]')?.dataset.t;
    if (t) look(Number(t));
    open(3);
  });

  // ---------------------------------------------------------------- help and menu
  let sure = false;
  const pop = (e: HTMLElement | null) => {
    for (const o of [help, menu]) o.hidden = o !== e || !o.hidden;
    sure = false;
    menu.querySelector('[data-m=new]')!.textContent = 'New battle';
  };
  let telling = true;
  const tips = (on: boolean) => {
    telling = on;
    menu.querySelector('[data-m=tips]')!.textContent = `Tips: ${on ? 'on' : 'off'}`;
    self.onTips(on);
  };
  act.querySelector<HTMLElement>('.help')!.onclick = () => pop(help);
  act.querySelector<HTMLElement>('.menu')!.onclick = () => pop(menu);
  idle.onclick = () => self.onIdle();
  menu.addEventListener('click', (e) => {
    const what = (e.target as HTMLElement).closest<HTMLElement>('[data-m]');
    if (what?.dataset.m === 'sound') self.muted(self.onSound());
    if (what?.dataset.m === 'tips') tips(!telling);
    if (what?.dataset.m === 'new') {
      if (sure) return location.reload();
      sure = true;
      what.textContent = 'Leave this battle?';
    }
  });
  addEventListener('pointerdown', (e) => {
    if (help.hidden && menu.hidden) return;
    if (![help, menu, act].some((o) => o.contains(e.target as Node))) pop(null);
  });
  addEventListener('keydown', (e) => {
    if (e.code === 'Escape' && (!help.hidden || !menu.hidden)) {
      e.stopImmediatePropagation();
      return pop(null);
    }
    if (e.code !== 'Tab' || e.ctrlKey || e.metaKey || e.altKey) return;
    if (document.getElementById('sheet')) return;
    e.preventDefault();
    if (dock.classList.contains('open')) look(1 - tab);
    open(6);
  });

  // ---------------------------------------------------------------- the cards
  interface Shown {
    card: Card;
    el: HTMLButtonElement;
    price: HTMLElement[];
    need: HTMLElement;
    q: HTMLElement;
    wait: HTMLElement;
    bar: HTMLElement;
  }
  const list: Shown[] = [];
  const row = (all: Card[], into: HTMLElement) => {
    for (const card of all) {
      const el = document.createElement('button');
      const src = icon(card.t === 'fire' ? `fire_${card.kind}` : card.kind);
      el.innerHTML = `${src ? `<img src="${src}" alt="" draggable="false">` : ''}<kbd>${keyOf(card)}</kbd><span class="n">${nameOf(card)[0]}</span><span class="c">${gives(priceOf(card), '')}</span><span class="need" hidden></span><span class="q" hidden></span><span class="in" hidden></span><s></s>`;
      const of = (c: string) => el.querySelector<HTMLElement>(c)!;
      el.addEventListener('click', (e) => self.onCard(card, false, e.shiftKey));
      el.addEventListener('contextmenu', () => self.onCard(card, true));
      el.addEventListener('pointerenter', () => over(card, el));
      el.addEventListener('pointerleave', away);
      into.append(el);
      const price = [...el.querySelectorAll<HTMLElement>('.c span')];
      list.push({ card, el, price, need: of('.need'), q: of('.q'), wait: of('.in'), bar: of('s') });
    }
  };
  const gap = (into: HTMLElement) => into.append(div('', 'gap'));
  const priceOf = (c: Card): { supplies: number; fuel: number } =>
    c.t === 'build' ? BUILDINGS[c.kind] : c.t === 'train' ? UNITS[c.kind] : FIRE[c.kind];
  const nameOf = (c: Card): readonly [string, string] =>
    c.t === 'build' ? BUILDING[c.kind] : c.t === 'train' ? UNIT[c.kind] : FIRES[c.kind];
  const train = (kind: UnitKind): Card => ({ t: 'train', kind });
  const raise = (kind: BuildingKind): Card => ({ t: 'build', kind });
  const men = RAISE.filter((k) => UNITS[k].foot);
  row(men.map(train), rows[0]);
  gap(rows[0]);
  row(RAISE.filter((k) => !men.includes(k)).map(train), rows[0]);
  gap(rows[0]);
  row(
    SHOOT.map((kind) => ({ t: 'fire', kind })),
    rows[0],
  );
  // The base first, then what is put up to hold ground.
  const base = BUILD.filter((k) => !HOLD.includes(k));
  row(base.map(raise), rows[1]);
  gap(rows[1]);
  row(BUILD.filter((k) => HOLD.includes(k)).map(raise), rows[1]);

  /** What there is too little of, how many seconds until there is enough, and how much is there. */
  const lacking = (c: Card): { short: string; wait: number; have: number } => {
    const { war: w, me } = play!;
    const [cost, st] = [priceOf(c), w.store[me]];
    const n = gain ?? w.earns(me);
    const l: string[] = [];
    let wait = 0;
    let have = 1;
    for (const k of ['supplies', 'fuel'] as const) {
      const less = cost[k] - st[k];
      if (less <= 0) continue;
      l.push(`${less} more ${k}`);
      wait = Math.max(wait, n[k] ? (less / n[k]) * 60 : 1e9);
      have = Math.min(have, st[k] / cost[k]);
    }
    if (!l.length) return { short: '', wait, have };
    const s = Math.max(5, Math.ceil(wait / 5) * 5);
    const time = s < 60 ? `${s} seconds` : s > 60 ? `${Math.ceil(s / 60)} minutes` : 'a minute';
    const from = cost.fuel > st.fuel ? ` ${FUEL}` : '';
    const short = `You need ${l.join(' and ')}.${wait < 1e8 ? ` You will have it in about ${time}.` : ''}${from}`;
    return { short, wait, have };
  };
  interface Why {
    /** what is missing, in full, and in the few words that fit on the card */
    off: string;
    need: string;
    /** too little in store */
    short: string;
    wait: number;
    have: number;
  }
  /**
   * Why a card can not be used now: what is missing first, or that there is too little in store.
   * One rule for all of them: whoever can not pay the price on the card can not pick it.
   */
  const why = (c: Card): Why => {
    const ok = { off: '', need: '', short: '', wait: 0, have: 1 };
    if (!play) return ok;
    const { war: w, me } = play;
    const free: Why = { ...ok, ...lacking(c) };
    const need = (k: BuildingKind): Why => ({ ...free, off: `${requires(k)}.`, need: requires(k) });
    if (c.t === 'build') {
      const n = BUILDINGS[c.kind].needs;
      return n && !w.has(me, n) ? need(n) : free;
    }
    if (c.t === 'fire') {
      const from = FIRE[c.kind].from;
      if (!w.has(me, from)) return need(from);
      const wait =
        Math.min(
          ...w.buildings
            .filter((b) => b.side === me && b.kind === from && w.standing(b))
            .map((b) => b.wait - w.tick),
        ) * TICK;
      return wait > 0 ? { ...free, off: `Ready in ${Math.ceil(wait)} s.`, wait } : free;
    }
    const by = KINDS.filter((k) => BUILDINGS[k].trains.includes(c.kind));
    if (!by.some((k) => w.has(me, k))) return need(by[by.length - 1]);
    const also = UNITS[c.kind].needs;
    if (also && !w.has(me, also)) return need(also);
    if (c.kind === 'lorry' && w.lorryRoom(me) < 1)
      return {
        ...free,
        off: 'Every place you hold has all the lorries it can use. Capture another place first.',
        need: 'Capture a place',
      };
    const o = UNITS[c.kind];
    if ((many ?? w.used(me)) + o.room * o.n > ROOM)
      return {
        ...free,
        off: `Your army is as large as it can be: ${ROOM}.`,
        need: 'Your army is full',
      };
    return free;
  };
  /** the same for all the cards of one round */
  let gain: { supplies: number; fuel: number } | null = null;
  let many: number | null = null;

  // ---------------------------------------------------------------- what the pointer is on
  let told: (() => void) | null = null;
  function away() {
    told = null;
    tip.style.display = 'none';
  }
  /** Puts the words beside what they are about: under what is at the top, over what is at the bottom. */
  const tell = (html: string, el: HTMLElement) => {
    tip.innerHTML = html;
    tip.style.display = 'block';
    const r = el.getBoundingClientRect();
    const up = r.top > innerHeight / 2;
    const y = (el.closest('#dock, #groups, #pick') ?? el).getBoundingClientRect().top;
    const x = Math.min(r.left, innerWidth - tip.offsetWidth - 12);
    tip.style.left = `${x}px`;
    tip.style.top = `${up ? y - tip.offsetHeight - 8 : r.bottom + 10}px`;
  };
  const hover = (el: HTMLElement, what: () => string) => {
    el.addEventListener('pointerenter', () => {
      told = () => tell(what(), el);
      told();
    });
    el.addEventListener('pointerleave', away);
  };
  function over(card: Card, el: HTMLElement) {
    told = () => {
      const [name, what] = nameOf(card);
      const { off, short } = why(card);
      const house = card.t === 'build' && BUILDINGS[card.kind].inside.length > 0;
      const more = house
        ? '<p>In a highlighted house: half the price, half the time.</p>'
        : card.t === 'train' && card.kind !== 'lorry'
          ? '<p>Hold Shift to train five at once. Right-click to cancel one.</p>'
          : '';
      tell(
        `<b>${name}</b><p>${what}</p>${more}${off || short ? `<p class="why">${off || short}</p>` : ''}`,
        el,
      );
    };
    told();
  }

  /** Where the supplies come from, by the numbers at the top. */
  const income = () => {
    if (!play) return '';
    const { war: w, me } = play;
    const line = [['Command post', gives(TRICKLE)]];
    PLACES.forEach((o, i) => {
      if (w.holds[i].side !== me) return;
      const n = PLACE[o.key].replace(/^the /, '');
      const k = w.rate(i) / 100;
      const l = w.holds[i].want;
      line.push([
        `${big(n)}${l > 1 ? `, ${l} lorries` : ''}`,
        gives({ supplies: Math.floor(o.supplies * k), fuel: Math.floor(o.fuel * k) }),
      ]);
    });
    return `<b>Income per minute</b><table>${line
      .map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`)
      .join(
        '',
      )}</table><p>Every place you hold gets a free lorry, which drives itself. To earn more: capture more places, buy extra lorries (each adds half to a place, up to two per place), and build a supply depot near a place (adds half again). A lost lorry is replaced for free.</p><p>${FUEL}</p>`;
  };
  const roll = () => {
    if (!play) return '';
    const { war: w, me } = play;
    const n = new Map<UnitKind, number>();
    for (const u of w.live)
      if (u.side === me && !u.dead && !u.gone && u.kind !== 'lorry')
        n.set(u.kind, (n.get(u.kind) ?? 0) + 1);
    return `<b>Your army</b><table>${RAISE.filter((k) => n.has(k))
      .map((k) => `<tr><td>${label(2, k)}</td><td>${n.get(k)}</td></tr>`)
      .join('')}</table><p>It can grow to ${ROOM}. Vehicles count for more than one.</p>`;
  };
  hover(cells.supplies, income);
  hover(cells.fuel, income);
  hover(cells.army, roll);
  for (const e of [cells.lorry, buy]) {
    e.addEventListener('pointerenter', () => over(train('lorry'), cells.lorry));
    e.addEventListener('pointerleave', away);
  }
  buy.onclick = () => self.onCard(train('lorry'), false);
  /** `yours in 9 s`, for a place that is changing hands */
  const soon = (i: number) => {
    const { side, taking } = play!.war.holds[i];
    return `${side === play!.me ? 'lost' : 'yours'} in ${TAKE - taking + 1} s`;
  };
  pips.forEach((e, i) => {
    const o = PLACES[i];
    hover(e, () => {
      if (!play) return '';
      const { side, taking } = play.war.holds[i];
      const who =
        side < 0 ? 'Nobody holds it.' : side === play.me ? 'You hold it.' : 'The enemy holds it.';
      return `<b>${big(PLACE[o.key].replace(/^the /, ''))}</b><p>${who}${taking ? ` ${big(soon(i))}.` : ''}</p><p class="c">${gives(o)} per minute</p><p>Click to look there.</p>`;
    });
    e.onclick = () => self.onLook(o.x / M, o.z / M);
  });

  // ---------------------------------------------------------------- a few times a second
  function refresh(p: Play) {
    play = p;
    const { war: w, me } = p;
    const st = w.store[me];
    gain = w.earns(me);
    many = w.used(me);
    for (const k of ['supplies', 'fuel'] as const) {
      put(cells[k].querySelector('b')!, number(st[k]));
      put(cells[k].querySelector('em')!, `+${number(gain[k])}/min`);
    }
    // The limit is so far off that it only shows when it comes near.
    put(cells.army.querySelector('b')!, many < ROOM * 0.8 ? String(many) : `${many} / ${ROOM}`);
    cells.supplies.classList.toggle('low', st.supplies < 60);
    cells.army.classList.toggle('low', many >= ROOM);
    const mine = w.holds.filter((h) => h.side === me);
    const lorries = mine.reduce((n, h) => n + h.want, 0);
    put(cells.lorry.querySelector('b')!, `${lorries} / ${mine.length * SERVE}`);
    buy.classList.toggle('off', !!self.blocked(train('lorry')));
    put(spots.querySelector('b')!, `${mine.length} of ${PLACES.length}`);
    let now = '';
    w.holds.forEach((h, i) => {
      const { taking, side } = h;
      const cls = `${whose(side, me)}${taking ? ' taking' : ''}`;
      if (pips[i].className !== cls) pips[i].className = cls;
      pips[i].style.setProperty('--k', `${Math.round((taking / TAKE) * 100)}%`);
      if (taking) now ||= `${big(PLACE[PLACES[i].key].replace(/^the /, ''))}: ${soon(i)}`;
    });
    put(spots.querySelector('.now')!, now);

    put(time, clock(p.now));
    put(hard, LEVELS[self.level][0]);
    const free = w.live.filter(
      (u) => u.side === me && !u.dead && u.kind === 'engineer' && u.task !== 'work',
    ).length;
    idle.hidden = !free;
    put(idle.querySelector('i')!, `${free} idle ${free === 1 ? 'engineer' : 'engineers'}`);

    const making = new Map<UnitKind, { n: number; k: number }>();
    const rising = new Map<BuildingKind, { n: number; k: number }>();
    for (const b of w.buildings) {
      if (b.side !== me || b.dead) continue;
      b.queue.forEach((q, i) => {
        const o = making.get(q.kind) ?? { n: 0, k: 0 };
        making.set(q.kind, o);
        o.n++;
        if (!i) o.k = Math.max(o.k, 1 - q.left / UNITS[q.kind].time);
      });
      if (b.done >= b.need) continue;
      const o = rising.get(b.kind) ?? { n: 0, k: 0 };
      rising.set(b.kind, o);
      o.n++;
      o.k = Math.max(o.k, b.done / b.need);
    }
    const some = (l: string[]) => (l.length > 3 ? [...l.slice(0, 3), 'more'] : l).join(', ');
    const doing = [
      making.size && `Training ${some([...making].map(([k, o]) => counted(o.n * UNITS[k].n, k)))}.`,
      rising.size &&
        `Building ${some([...rising].map(([k, o]) => `${BUILDING[k][0].toLowerCase()}${o.n > 1 ? ` × ${o.n}` : ''}`))}.`,
    ];
    put(work, doing.filter(Boolean).join(' '));

    for (const o of list) {
      const { off, need, short, wait, have } = why(o.card);
      const { t, kind } = o.card;
      const busy = t === 'train' ? making.get(kind) : t === 'build' ? rising.get(kind) : undefined;
      const cls = `card${t === 'fire' ? ' full' : ''}${need ? ' lock' : off || short ? ' wait' : ''}${same(self.armed, o.card) ? ' on' : ''}${same(ahead, o.card) ? ' next' : ''}`;
      if (o.el.className !== cls) o.el.className = cls;
      const cost = priceOf(o.card);
      for (const e of o.price)
        e.classList.toggle(
          'lack',
          e.classList.contains('sup') ? st.supplies < cost.supplies : st.fuel < cost.fuel,
        );
      o.need.hidden = !need;
      put(o.need, need);
      o.q.hidden = !busy;
      if (busy) put(o.q, String(busy.n));
      o.wait.hidden = !!need || !wait || wait > 1e8;
      if (!o.wait.hidden)
        put(o.wait, wait < 60 ? `${Math.ceil(wait)} s` : `${Math.ceil(wait / 60)} min`);
      o.bar.classList.toggle('save', !busy);
      wide(o.bar, busy ? busy.k : need || off || !short ? 0 : have);
    }
    gain = many = null;
    told?.();
    fold();
  }

  // ---------------------------------------------------------------- groups and selection
  /** how fit each group was, and when it last lost something */
  const fit = Array.from({ length: 10 }, () => ({
    of: null as readonly Unit[] | null,
    hp: 0,
    hit: -1e9,
  }));
  const health = (l: readonly Unit[]) => {
    let hp = 0;
    let full = 0;
    for (const u of l) {
      hp += Math.max(0, u.hp);
      full += UNITS[u.kind].hp;
    }
    return { hp, share: full ? hp / full : 0 };
  };
  const kinds = (l: readonly Unit[]) => {
    const n = new Map<UnitKind, Unit[]>();
    for (const u of l) {
      const q = n.get(u.kind);
      if (q) q.push(u);
      else n.set(u.kind, [u]);
    }
    return n;
  };
  const img = (k: string) => `<img src="${icon(k) ?? ''}" alt="" draggable="false">`;
  const squads = (units: readonly Unit[], all: ReadonlyMap<number, readonly Unit[]>) => {
    const chosen = new Set(units);
    const t = performance.now();
    for (const e of groups.children as HTMLCollectionOf<HTMLElement>) {
      const n = Number(e.dataset.n);
      const l = all.get(n) ?? [];
      const { hp, share } = health(l);
      const f = fit[n];
      if (f.of !== l) Object.assign(f, { of: l, hit: -1e9 });
      else if (hp < f.hp) f.hit = t;
      f.hp = hp;
      const on = l.length > 0 && l.length === units.length && l.every((u) => chosen.has(u));
      const cls = `panel${l.length ? '' : ' none'}${on ? ' on' : ''}${l.length && t - f.hit < 3000 ? ' hit' : ''}`;
      if (e.className !== cls) e.className = cls;
      const most = [...kinds(l)]
        .sort((a, b) => b[1].length - a[1].length)
        .slice(0, 2)
        .map(([k]) => k);
      const pics = e.children[1] as HTMLElement;
      if (pics.dataset.of !== most.join()) {
        pics.dataset.of = most.join();
        pics.innerHTML = most.map(img).join('');
      }
      put(e.children[2], l.length ? String(l.length) : '');
      wide(e.children[3] as HTMLElement, share);
    }
  };
  for (const e of groups.children as HTMLCollectionOf<HTMLElement>) {
    const n = Number(e.dataset.n);
    let last = -1e9;
    e.addEventListener('click', (o) => {
      const empty = e.classList.contains('none');
      const t = performance.now();
      if (empty || o.altKey || o.ctrlKey || o.metaKey) self.onGroup(n, 'save');
      else self.onGroup(n, t - last < 400 ? 'go' : 'call');
      last = t;
    });
    e.addEventListener('contextmenu', () => self.onGroup(n, 'save'));
    hover(e, () =>
      e.classList.contains('none')
        ? `<b>Group ${n}</b><p>Select units, then click here to save them as a group. Or press ${ALT} + ${n}.</p>`
        : `<b>Group ${n}</b><p>Click or press ${n} to select. Twice goes there. Right-click saves the selected units here instead.</p>`,
    );
  }

  let was = '';
  function selected(
    p: Play,
    units: readonly Unit[],
    b: Building | null,
    all: ReadonlyMap<number, readonly Unit[]>,
  ) {
    squads(units, all);
    const by = kinds(units);
    const order = RAISE.filter((k) => by.has(k));
    const trains = !!b && b.done >= b.need && BUILDINGS[b.kind].trains.length > 0;
    const builders = !b && order.length === 1 && order[0] === 'engineer';
    const shape = b ? `b${b.id}${trains}` : order.join();
    if (shape !== was) {
      was = shape;
      pick.hidden = !shape;
      pick.innerHTML = b ? houseOf(b, trains) : order.length ? crowd(order) : '';
      // Whoever picks a barracks wants to train, and whoever picks engineers wants to build.
      held = trains || builders;
      if (held) look(builders ? 1 : 0);
      fold();
    }
    const of = (c: string) => pick.querySelector<HTMLElement>(c)!;
    if (b) {
      const share = b.done / b.need;
      put(
        of('.what'),
        share < 1
          ? `Under construction: ${Math.round(100 * share)}%. Send more engineers to finish sooner.`
          : trains
            ? 'Right-click the ground to set where new units gather.'
            : BUILDING[b.kind][1],
      );
      wide(of('.hp s'), b.hp / b.full);
      if (!trains) return;
      const slots = [...pick.querySelectorAll<HTMLElement>('.slots button')];
      slots.forEach((e, i) => {
        const q = b.queue[i];
        const kind = q?.kind ?? '';
        if (e.dataset.of !== kind) {
          e.dataset.of = kind;
          e.innerHTML = q ? `${img(kind)}<s></s>` : '';
        }
        e.dataset.do = q && i === b.queue.length - 1 ? 'cancel' : '';
        if (q) wide(e.querySelector('s')!, i ? 0 : 1 - q.left / UNITS[q.kind].time);
      });
    } else if (units.length) {
      put(of('.big b'), String(units.length));
      const n = units.reduce((k, u) => k + Number(u.house >= 0), 0);
      put(of('.big span'), n ? `selected, ${n} in houses` : 'selected');
      for (const [k, l] of by) {
        const e = of(`[data-kind=${k}]`);
        put(e.querySelector('b')!, String(l.length));
        put(e.querySelector('span')!, label(l.length, k));
        wide(e.querySelector('s')!, health(l).share);
      }
    }
    void p;
  }
  const houseOf = (b: Building, trains: boolean) =>
    `${img(b.kind)}<div class="big name"><b>${BUILDING[b.kind][0]}</b><span class="what"></span><div class="hp"><s></s></div></div>${
      trains ? `<div class="slots">${'<button></button>'.repeat(SLOTS)}</div>` : ''
    }${b.kind === 'command' ? '' : '<button class="btn bad" data-do="scrap">Demolish<span>half its price back</span></button>'}`;
  const crowd = (order: UnitKind[]) => {
    const how =
      order.length > 4
        ? ''
        : order.join() === 'engineer'
          ? '<b>Pick a building</b>, then click the ground<br><b>Right-click</b> a damaged one to repair it'
          : '<b>Right-click</b> to move and fight<br><b>Double right-click</b> to run';
    return `<div class="big"><b></b><span></span></div><div class="kinds${order.length > 5 ? ' many' : ''}">${order
      .map(
        (k) => `<button data-kind="${k}">${img(k)}<div><b></b><span></span></div><s></s></button>`,
      )
      .join(
        '',
      )}</div>${how && `<p class="how">${how}</p>`}<button class="btn" data-do="stop">Stop</button>`;
  };
  pick.addEventListener('click', (e) => {
    const on = (e.target as HTMLElement).closest<HTMLElement>('button');
    const kind = on?.dataset.kind as UnitKind | undefined;
    if (kind) self.onKind(kind, e.shiftKey);
    if (on?.dataset.do === 'scrap') self.onScrap();
    if (on?.dataset.do === 'stop') self.onStop();
    if (on?.dataset.do === 'cancel') self.onCancel();
  });
  pick.addEventListener('pointerover', (e) => {
    const on = (e.target as HTMLElement).closest<HTMLElement>('button');
    const kind = on?.dataset.kind as UnitKind | undefined;
    if (on && kind)
      tell(
        `<b>${label(2, kind)}</b><p>Click to keep only these. Shift-click to let them go.</p>`,
        on,
      );
    else if (on?.dataset.do === 'cancel')
      tell('<p>Click to cancel. You get the price back.</p>', on);
    else away();
  });
  pick.addEventListener('pointerleave', away);

  // ---------------------------------------------------------------- the radio
  function radio(text: string, o: { bad?: boolean; at?: { x: number; z: number } } = {}) {
    const p = document.createElement('p');
    p.className = `panel${o.bad ? ' bad' : o.at ? ' good' : ''}`;
    const t = document.createElement('span');
    t.textContent = text;
    p.append(t);
    const { at } = o;
    if (at) {
      // Space goes to the newest of them.
      net.querySelectorAll('kbd').forEach((k) => k.remove());
      const k = document.createElement('kbd');
      k.textContent = 'Space';
      p.append(k);
      p.classList.add('to');
      p.onclick = () => self.onLook(at.x, at.z);
    }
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
