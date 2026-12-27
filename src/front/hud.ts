// Everything on the glass. Small pale capsules of one fixed size whatever the screen: the stores, the
// clock and the menu at the top, the round map bottom right, who is selected at the bottom, and what
// a building can do in a fan round the building itself. Nothing else shows until it is of use.
import { ARMIES, type Armies, type Army } from '../sim/front/armies';
import { type BuildingKind, KINDS, type UnitKind } from '../sim/front/kinds';
import { type Building, FIRE, GRIP, SERVE, TAKE, TRICKLE, type Unit } from '../sim/front/war';
import { type BattleKey, type Help, type Mission, resultOf } from '../sim/front/missions';
import type { MapKey } from '../sim/front/places';
import { enlisted } from './coop/party';
import { briefing, ending, helper, open as openCampaign, overview } from './campaign/sheets';
import { plain, STORY } from './campaign/story';
import { gives, GLYPH } from './glyphs';
import { goalView } from './goal';
import { SCENES } from './maps';
import type { Match } from './saves';
import { model } from './model/model';
import { TICK, type Play } from './play';
import { counted as counted_, FIRES, PLACE, requires as requires_, WORDS } from './words';

export type FireKind = keyof typeof FIRES;
export type Card =
  | { t: 'build'; kind: BuildingKind }
  | { t: 'train'; kind: UnitKind }
  | { t: 'fire'; kind: FireKind };
export type Level = 'easy' | 'normal' | 'hard';

/** where fuel is found, by the names on the map */
const fuelAt = (places: Play['places']) => {
  const names = places.filter((o) => o.fuel).map((o) => PLACE[o.key]);
  return `For more fuel, capture ${names.slice(0, -1).join(', ')} or ${names.at(-1)}.`;
};

/** What to expect, when it is not the Army on both sides. */
const AGAINST = {
  'rebel,regular': 'No tanks. More people, tunnels and ambushes against better armour.',
  'regular,rebel': 'They have no tanks. They have more people, tunnels and ambushes.',
  'rebel,rebel': 'No tanks on either side. More people, tunnels and ambushes.',
};
/** the armies on the first sheet */
export const SIDES: Record<Army, string> = { regular: 'Army', rebel: 'Rebels' };
const LEVELS: Record<Level, [string, string]> = {
  easy: ['Easy', 'Weaker enemy, later attacks'],
  normal: ['Normal', 'Slightly weaker enemy'],
  hard: ['Hard', 'Equal enemy, early attacks'],
};
/** the same in a battle for two */
const LEVELS_TWO: Record<Level, string> = {
  easy: 'Small attacks, few guards',
  normal: 'Larger attacks, more guards',
  hard: 'Heavy attacks, strong guards',
};

const RAISE: UnitKind[] = [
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
/** the cards of an army, and what else it may have: what it has taken from the enemy */
const CARDS: Record<Army, { raise: UnitKind[]; taken: UnitKind[] }> = {
  regular: { raise: RAISE, taken: [] },
  rebel: {
    raise: [
      'rifle',
      'gunner',
      'rocket',
      'sniper',
      'pilot',
      'engineer',
      'ifv',
      'flak',
      'howitzer',
      'crawler',
      'lorry',
    ],
    taken: ['tank', 'plough'],
  },
};
/** what is put up to hold ground, not to run the base */
const HOLD: BuildingKind[] = ['bunker', 'gunpit', 'jammer', 'sandbags', 'wire', 'mines', 'pontoon'];
const SHOOT: FireKind[] = ['he', 'smoke', 'eyes'];
const KEYS: Record<string, Card> = {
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
const KEYS_: Record<Army, Record<string, Card>> = {
  regular: KEYS,
  // They have no tanks to train.
  rebel: { ...KEYS, KeyG: { t: 'train', kind: 'flak' } },
};
const same = (a: Card | null, b: Card) => !!a && a.t === b.t && a.kind === b.kind;

const div = (id: string, cls = 'panel') => {
  const d = document.createElement('div');
  if (id) d.id = id;
  d.className = cls;
  return d;
};
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s) % 60).padStart(2, '0')}`;
/** `Today, 9:40 pm`; of an earlier day only which */
const when = (at: number) => {
  const d = new Date(at);
  const days = Math.round(
    (new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 864e5,
  );
  if (days === 1) return 'Yesterday';
  if (days > 1) return d.toLocaleDateString('en-AU', { day: 'numeric', month: 'long' });
  return `Today, ${d.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' })}`;
};
const number = (n: number) => n.toLocaleString('en');
const big = (t: string) => `${t[0].toUpperCase()}${t.slice(1)}`;
/** Writes only what has changed, so a click is never lost to an element that was just replaced. */
const put = (e: Element, text: string) => {
  if (e.textContent !== text) e.textContent = text;
};
const wide = (e: HTMLElement, share: number) => {
  const w = `${Math.round(Math.max(0, Math.min(1, share)) * 100)}%`;
  if (e.style.width === w) return;
  e.style.width = w;
  e.classList.toggle('low', share < 0.5);
};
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
  ['Click a building', 'See what it can train or fire'],
  ['Tab', 'Open all units, then all buildings'],
  ['Shift-click', 'Train five at once, or place several'],
  ['Right-click', 'Cancel the last one'],
  ['R', 'Rotate a building before you place it'],
  [`${ALT}-click`, 'With friends: point out a spot'],
  ['N', 'Sound on or off'],
  ['Esc', 'Cancel or deselect'],
];
/** Where the choices of a building stand round it: on a flat arc below, a twelfth of a turn apart. */
const arc = (i: number, n: number) => {
  const a = ((i - (n - 1) / 2) * Math.PI) / 6;
  return { x: 226 * Math.sin(a), y: 192 * Math.cos(a) };
};
/** The round map: its middle, from the right and the bottom, and how near a choice may come to it. */
const MAP = { at: 131, clear: 150 };

export function hud(icon: (kind: string) => string | null, dry = false) {
  /** the army at this screen: its tables, its words and its keys */
  let army_: Army = 'regular';
  let { units: UNITS, buildings: BUILDINGS } = ARMIES[army_];
  let { building: BUILDING, unit: UNIT } = WORDS[army_];
  const counted = (n: number, kind: UnitKind) => counted_(n, kind, army_);
  const requires = (kind: BuildingKind) => requires_(kind, army_);
  /** `Riflemen`, without how many. */
  const label = (n: number, kind: UnitKind) => big(counted(n, kind).replace(/^\d+ /, ''));
  const keyOf = (c: Card) =>
    Object.entries(KEYS_[army_])
      .find(([, o]) => o.t === c.t && o.kind === c.kind)?.[0]
      .slice(3) ?? '';
  /** all it may have, in the order they are shown in */
  const ranks = () => [...CARDS[army_].raise, ...CARDS[army_].taken];
  // ---------------------------------------------------------------- the top: stores, clock, menu
  const bar = div('bar', 'cap');
  const cell = (id: string, sign: string) =>
    `<div data-c="${id}">${sign}<b></b><span></span></div>`;
  bar.innerHTML = `${cell('supplies', GLYPH.supplies)}${cell('fuel', GLYPH.fuel)}${cell('army', GLYPH.army)}<button class="idle"></button><time></time><button class="menu" aria-label="Menu">${GLYPH.menu}</button>`;
  const at = (id: string) => bar.querySelector<HTMLElement>(`[data-c=${id}]`)!;
  const cells = { supplies: at('supplies'), fuel: at('fuel'), army: at('army') };
  const time = bar.querySelector('time')!;
  /** who has the town in his grip, and for how long yet */
  const grip = div('grip', 'cap');
  grip.innerHTML = '<i></i><b></b><span></span>';
  grip.hidden = true;
  const goal = goalView((x, z) => self.onLook(x, z));
  const idle = bar.querySelector<HTMLButtonElement>('.idle')!;
  idle.innerHTML = `<img src="${icon('engineer') ?? ''}" alt=""><b></b> idle`;
  const help = div('help');
  help.innerHTML = `<h2>Controls</h2><table>${HELP.map(([k, t]) => `<tr><td><kbd>${k}</kbd></td><td>${t}</td></tr>`).join('')}</table>`;
  const menu = div('menu');
  menu.innerHTML =
    '<button data-m="sound">Sound: on</button><button data-m="tips">Tips: on</button><button data-m="help">Controls</button><button data-m="new">New battle</button>';
  help.hidden = menu.hidden = true;

  // ---------------------------------------------------------------- the bottom: cards, groups, who
  const foot = div('foot', '');
  const cards = div('cards');
  cards.innerHTML = '<div class="row"></div><div class="row"></div>';
  const rows = [...cards.querySelectorAll<HTMLElement>('.row')];
  const groups = div('groups', '');
  groups.innerHTML = Array.from(
    { length: 9 },
    (_, i) =>
      `<button class="cap" data-n="${i + 1}" hidden><b>${i + 1}</b><i></i><span></span><s></s></button>`,
  ).join('');
  const pick = div('pick', 'cap');
  const ways = div('ways', 'cap');
  ways.innerHTML = '<button data-t="1">Build</button><button data-t="0">Train</button>';
  pick.hidden = cards.hidden = true;
  foot.append(cards, groups, pick, ways);

  /** the building that is selected: its name, and round it what it can do */
  const fan = div('fan', '');
  fan.hidden = true;
  const tip = div('tip');
  const hint = div('hint');
  hint.style.display = 'none';
  const net = div('net', '');
  const say = div('say', '');
  const box = div('box', '');
  for (const e of [fan, bar, grip, goal.el, help, menu, foot, hint, net, tip, say, box])
    document.body.append(e);
  // A button that keeps the focus would take the next Space or Tab for itself.
  for (const e of [bar, menu, foot, fan, hint])
    e.addEventListener('mousedown', (o) => o.preventDefault());

  const self = {
    level: 'easy' as Level,
    /** Why a card can not be used now, or ''. */
    blocked: (c: Card) => {
      const { off, short } = why(c);
      return off ? 'off' : short ? 'poor' : '';
    },
    /** Says why not, by the card if it is there, and on what there is too little of. */
    refuse(c: Card) {
      if (!play) return;
      const o = [...list].find((q) => same(q.card, c) && q.el.offsetParent);
      over(c, o?.el ?? bar);
      shake(o?.el ?? bar);
      clearTimeout(hush);
      if (!o) hush = window.setTimeout(away, 3500);
      const st = play.war.purse(play.me, play.by);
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
    /** what the other one of two is called */
    partner: () => 'Your ally',
    /** whether this page can keep the battle for another evening, and doing so */
    canSave: () => false,
    onSave: () => Promise.resolve(false),
    box,
    enlist,
    get keys() {
      return KEYS_[army_];
    },
    refresh,
    selected,
    radio,
    /** The battle starts: what was hidden behind the first sheet comes up. */
    begin() {
      document.body.classList.remove('before');
    },
    leave,
    /** the battlefield is loaded */
    ready: false,
    /** the miniature on the sheet that is up */
    sheet: null as ReturnType<typeof model> | null,
    /** Where the selected building is on the screen now, or null when it is out of sight. */
    fanAt(p: { x: number; y: number } | null) {
      const n = fan.childElementCount - 1;
      const [w, h] = n ? [272, 236] : [110, 24];
      const off = !p || p.x < -80 || p.y < -80 || p.x > innerWidth + 80 || p.y > innerHeight + 80;
      if (fan.classList.contains('off') !== off) fan.classList.toggle('off', off);
      if (!p || off) return;
      let x = Math.max(w, Math.min(innerWidth - w, p.x));
      let y = Math.max(96, Math.min(innerHeight - h - 24, p.y));
      // Its choices stay clear of the groups at the bottom and of the round map.
      const under = innerHeight - 32 - (cards.hidden ? foot.offsetHeight : 0);
      if (n) y = Math.max(96, Math.min(y, under - h));
      for (let i = 0; i < n; i++) {
        const c = arc(i, n);
        const down = y + c.y - (innerHeight - MAP.at);
        if (Math.abs(down) < MAP.clear)
          x = Math.min(x, innerWidth - MAP.at - Math.sqrt(MAP.clear ** 2 - down ** 2) - c.x);
      }
      x = Math.max(w, x);
      fan.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    },
    /** What the pointer is on on the small map: a place, by its number. */
    spot(i: number, x = 0, y = 0) {
      if (i < 0) return spotted >= 0 && ((spotted = -1), away());
      if (i === spotted) return;
      spotted = i;
      told = () => tell(placeOf(i), new DOMRect(x, y, 0, 0), 'left');
      told();
    },
    muted(off: boolean) {
      menu.querySelector('[data-m=sound]')!.firstChild!.textContent =
        `Sound: ${off ? 'off' : 'on'}`;
    },
    hint(text: string, next: Card | null = null) {
      hint.style.display = text ? '' : 'none';
      if (said !== text) {
        said = text;
        for (const o of list) if (o.el.parentElement === hint) list.delete(o);
        hint.replaceChildren();
        if (next) card(next, hint, 'round');
        const t = document.createElement('p');
        t.textContent = text;
        const b = document.createElement('button');
        b.className = 'x';
        b.innerHTML = GLYPH.close;
        b.ariaLabel = 'Hide tips';
        b.onclick = () => tips(false);
        hint.append(t, b);
        away();
      }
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
    offer,
    end,
  };
  const shake = (e: HTMLElement) =>
    e.animate(
      [0, -4, 4, -3, 2, 0].map((x) => ({ transform: `translateX(${x}px)` })),
      { duration: 260 },
    );
  let said = '';
  let play: Play | null = null;
  let hush = 0;
  let spotted = -1;

  // ---------------------------------------------------------------- the cards come and go
  /** which cards are open: none, 0 units and fire, 1 buildings */
  let tab = -1;
  const look = (t: number) => {
    tab = t;
    if (cards.hidden !== t < 0) away();
    cards.hidden = t < 0;
    rows.forEach((e, i) => (e.hidden = i !== t));
    ways
      .querySelectorAll<HTMLElement>('button')
      .forEach((b) => b.classList.toggle('on', Number(b.dataset.t) === t));
  };
  ways.addEventListener('click', (e) => {
    const t = Number((e.target as HTMLElement).closest<HTMLElement>('[data-t]')?.dataset.t ?? -1);
    look(t === tab ? -1 : t);
  });

  // ---------------------------------------------------------------- help and menu
  let sure = false;
  const pop = (e: HTMLElement | null) => {
    for (const o of [help, menu]) o.hidden = o !== e || !o.hidden;
    sure = false;
    menu.querySelector('[data-m=new]')!.textContent = self.canSave()
      ? 'Save and leave'
      : 'New battle';
  };
  let telling = true;
  const tips = (on: boolean) => {
    telling = on;
    menu.querySelector('[data-m=tips]')!.textContent = `Tips: ${on ? 'on' : 'off'}`;
    self.onTips(on);
  };
  bar.querySelector<HTMLElement>('.menu')!.onclick = () => pop(help.hidden ? menu : null);
  idle.onclick = () => self.onIdle();
  menu.addEventListener('click', (e) => {
    const what = (e.target as HTMLElement).closest<HTMLElement>('[data-m]');
    if (what?.dataset.m === 'sound') self.muted(self.onSound());
    if (what?.dataset.m === 'tips') tips(!telling);
    if (what?.dataset.m === 'help') return pop(help);
    if (what?.dataset.m === 'new') {
      if (sure) return home();
      const ask = (text: string) => {
        sure = true;
        what.textContent = text;
      };
      if (!self.canSave()) return ask('Leave this battle?');
      what.textContent = 'Saving';
      void self.onSave().then((ok) => (ok ? home() : ask('Not saved. Leave?')));
    }
  });
  addEventListener('pointerdown', (e) => {
    if (help.hidden && menu.hidden) return;
    if (![help, menu, bar].some((o) => o.contains(e.target as Node))) pop(null);
  });
  addEventListener('keydown', (e) => {
    if (e.code === 'Escape' && (!help.hidden || !menu.hidden)) {
      e.stopImmediatePropagation();
      return pop(null);
    }
    if (document.getElementById('sheet')) return;
    if (e.code === 'Escape' && !self.armed) return look(-1);
    if (e.code !== 'Tab' || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    look(tab === 1 ? -1 : tab + 1);
  });

  // ---------------------------------------------------------------- the cards
  interface Shown {
    card: Card;
    el: HTMLButtonElement;
    price: HTMLElement[];
    q: HTMLElement;
  }
  const list = new Set<Shown>();
  /** `round`: one of the choices round a building, or beside a tip */
  const card = (c: Card, into: HTMLElement, look: 'card' | 'round') => {
    const el = document.createElement('button');
    const src = icon(c.t === 'fire' ? `fire_${c.kind}` : c.kind);
    el.innerHTML = `${src ? `<img src="${src}" alt="" draggable="false">` : ''}<span class="n">${nameOf(c)[0]}</span><span class="c">${gives(priceOf(c), '')}</span><span class="q" hidden></span>`;
    el.dataset.look = `${look}${c.t === 'fire' ? ' shot' : c.t === 'train' && UNITS[c.kind].foot ? ' man' : ''}`;
    el.className = el.dataset.look;
    el.addEventListener('click', (e) => self.onCard(c, false, e.shiftKey));
    el.addEventListener('contextmenu', () => self.onCard(c, true));
    // The name shows at once; the rest only to somebody who stays.
    let meant = 0;
    el.addEventListener('pointerenter', () => {
      meant = window.setTimeout(() => over(c, el), self.blocked(c) ? 60 : 420);
    });
    el.addEventListener('pointerleave', () => {
      clearTimeout(meant);
      away();
    });
    into.append(el);
    const price = [...el.querySelectorAll<HTMLElement>('.c span')];
    list.add({ card: c, el, price, q: el.querySelector<HTMLElement>('.q')! });
    return el;
  };
  const priceOf = (c: Card): { supplies: number; fuel: number } =>
    c.t === 'build' ? BUILDINGS[c.kind] : c.t === 'train' ? UNITS[c.kind] : FIRE[c.kind];
  const nameOf = (c: Card): readonly [string, string] =>
    c.t === 'build' ? BUILDING[c.kind] : c.t === 'train' ? UNIT[c.kind] : FIRES[c.kind];
  const train = (kind: UnitKind): Card => ({ t: 'train', kind });
  const raise = (kind: BuildingKind): Card => ({ t: 'build', kind });
  /** Units and fire on one sheet, buildings on the other: seven to a line on a small screen. */
  const fill = (into: HTMLElement, ...lines: Card[][]) => {
    for (const o of list) if (into.contains(o.el)) list.delete(o);
    into.replaceChildren();
    for (const l of lines) for (const c of l) card(c, into, 'card');
  };
  /** The cards and the words of an army. */
  function enlist(army: Army) {
    army_ = army;
    ({ units: UNITS, buildings: BUILDINGS } = ARMIES[army]);
    ({ building: BUILDING, unit: UNIT } = WORDS[army]);
    fill(
      rows[0],
      CARDS[army].raise.map(train),
      SHOOT.map((kind) => ({ t: 'fire', kind })),
    );
    const offered = ARMIES[army].builds.filter((k) => !dry || k !== 'pontoon');
    // The base first, then what is put up to hold ground.
    fill(
      rows[1],
      offered.filter((k) => !HOLD.includes(k)).map(raise),
      offered.filter((k) => HOLD.includes(k)).map(raise),
    );
  }
  enlist(army_);

  /** What there is too little of, how many seconds until there is enough, and how much is there. */
  const lacking = (c: Card): { short: string; wait: number; have: number } => {
    const { war: w, me, by } = play!;
    const [cost, st] = [priceOf(c), w.purse(me, by)];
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
    const from = cost.fuel > st.fuel ? ` ${fuelAt(play!.places)}` : '';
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
    const { war: w, me, by: seat, mine } = play;
    const free: Why = { ...ok, ...lacking(c) };
    const need = (k: BuildingKind): Why => ({ ...free, off: `${requires(k)}.`, need: requires(k) });
    if (c.t === 'build') {
      const n = BUILDINGS[c.kind].needs;
      return n && !w.has(me, n) ? need(n) : free;
    }
    if (c.t === 'fire') {
      const from = FIRE[c.kind].from;
      if (!w.has(me, from, seat)) return need(from);
      const wait =
        Math.min(
          ...w.buildings
            .filter((b) => mine(b) && b.kind === from && w.standing(b))
            .map((b) => b.wait - w.tick),
        ) * TICK;
      return wait > 0 ? { ...free, off: `Ready in ${Math.ceil(wait)} s.`, wait } : free;
    }
    const by = KINDS.filter((k) => BUILDINGS[k].trains.includes(c.kind));
    if (!by.some((k) => w.has(me, k, seat))) return need(by[by.length - 1]);
    const also = UNITS[c.kind].needs;
    if (also && !w.has(me, also)) return need(also);
    if (c.kind === 'lorry' && w.lorryRoom(me) < 1)
      return {
        ...free,
        off: 'Every place you hold has all the lorries it can use. Capture another place first.',
        need: 'Capture a place',
      };
    return free;
  };
  /** the same for all the cards of one round */
  let gain: { supplies: number; fuel: number } | null = null;

  // ---------------------------------------------------------------- what the pointer is on
  let told: (() => void) | null = null;
  function away() {
    told = null;
    tip.style.display = 'none';
    fan.classList.remove('told');
  }
  /** Puts the words beside what they are about: under what is at the top, over what is at the bottom,
   * and beside the fan, so that none of its choices is covered. */
  const tell = (html: string, of: HTMLElement | DOMRect, side = '') => {
    if (tip.innerHTML !== html) tip.innerHTML = html;
    tip.style.display = 'block';
    const r = of instanceof DOMRect ? of : of.getBoundingClientRect();
    const [w, h] = [tip.offsetWidth, tip.offsetHeight];
    let x = r.left + r.width / 2 - w / 2;
    let y = r.bottom + 12;
    if (!(of instanceof DOMRect) && fan.contains(of)) {
      const f = fan.getBoundingClientRect();
      const left = r.left + r.width / 2 < f.left ? f.left - 256 - w : f.left + 256;
      x = left < 12 ? f.left + 256 : left + w > innerWidth - 12 ? f.left - 256 - w : left;
      y = f.top + 60;
      fan.classList.add('told');
    } else if (side === 'left') {
      x = r.left - w - 12;
      y = r.top - h / 2;
    } else if (r.top > innerHeight / 2) {
      const up =
        of instanceof DOMRect
          ? r
          : (of.closest('#cards, #groups, #pick') ?? of).getBoundingClientRect();
      y = up.top - h - 12;
    }
    tip.style.left = `${Math.round(Math.max(12, Math.min(innerWidth - w - 12, x)))}px`;
    tip.style.top = `${Math.round(Math.max(12, Math.min(innerHeight - h - 12, y)))}px`;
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
          ? '<p>Shift-click trains five. Right-click cancels one.</p>'
          : '';
      tell(
        `<b>${name}${keyOf(card) ? ` <kbd>${keyOf(card)}</kbd>` : ''}</b><p>${what}</p>${more}${off || short ? `<p class="why">${off || short}</p>` : ''}`,
        el,
      );
    };
    told();
  }

  /** What the tables say, as it comes in here. */
  const share = (o: { supplies: number; fuel: number }) => {
    const k = play!.war.pays / 100;
    return { supplies: Math.floor(o.supplies * k), fuel: Math.floor(o.fuel * k) };
  };
  /** Where the supplies come from, by the numbers at the top. */
  const income = () => {
    if (!play) return '';
    const { war: w, me } = play;
    const line = [['Command post', gives(share(TRICKLE))]];
    const mine = w.holds.filter((h) => h.side === me);
    const lorries = `${mine.reduce((n, h) => n + h.want, 0)} of ${mine.length * SERVE}`;
    play.places.forEach((o, i) => {
      if (w.holds[i].side !== me) return;
      const n = PLACE[o.key].replace(/^the /, '');
      const k = w.rate(i) / 100;
      const l = w.holds[i].want;
      line.push([
        `${big(n)}${l > 1 ? `, ${l} lorries` : ''}`,
        gives(share({ supplies: o.supplies * k, fuel: o.fuel * k })),
      ]);
    });
    return `<b>Income per minute</b><table>${line
      .map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`)
      .join(
        '',
      )}<tr><td>Lorries at work</td><td>${lorries}</td></tr></table>${play.two ? '<p>Both of you get all of this.</p>' : ''}<p>Every place you hold gets a free lorry, which drives itself. To earn more: capture more places, buy extra lorries at the command post (each adds half to a place, up to two per place), and build a ${BUILDING.depot[0].toLowerCase()} near a place (adds half again). A lost lorry is replaced for free.</p><p>${fuelAt(play.places)}</p>`;
  };
  const army = (p: Play) =>
    p.war.live.filter((u) => p.mine(u) && !u.dead && !u.gone && u.kind !== 'lorry');
  const roll = () => {
    if (!play) return '';
    const n = new Map<UnitKind, number>();
    for (const u of army(play)) n.set(u.kind, (n.get(u.kind) ?? 0) + 1);
    return `<b>Your army</b><table>${ranks()
      .filter((k) => n.has(k))
      .map((k) => `<tr><td>${label(2, k)}</td><td>${n.get(k)}</td></tr>`)
      .join('')}</table><p>There is no limit. Raise as many as you can pay for.</p>`;
  };
  hover(cells.supplies, income);
  hover(cells.fuel, income);
  hover(cells.army, roll);
  /** `yours in 9 s`, for a place that is changing hands */
  const soon = (i: number) => {
    const { side, taking } = play!.war.holds[i];
    return `${side === play!.me ? 'lost' : 'yours'} in ${TAKE - taking + 1} s`;
  };
  const placeOf = (i: number) => {
    if (!play) return '';
    const o = play.places[i];
    const { side, taking } = play.war.holds[i];
    const who =
      side < 0 ? 'Nobody holds it.' : side === play.me ? 'You hold it.' : 'The enemy holds it.';
    return `<b>${big(PLACE[o.key].replace(/^the /, ''))}</b><p>${who}${taking ? ` ${big(soon(i))}.` : ''}</p><p class="c">${gives(share(o))} per minute</p>${o.sees ? '<p>Whoever holds it sees far over open ground, but not into woods or behind houses.</p>' : ''}`;
  };

  /** What this battle of the campaign is about, and how far it has come. */
  const aim = (w: Play['war'], me: 0 | 1) => {
    const o = w.goal;
    const left = Math.max(0, o.seconds - Math.floor(w.tick * TICK));
    const safe = o.k === 'people' || w.holds[o.places[0]].side === me;
    grip.dataset.by = safe ? 'ours' : 'theirs';
    grip.classList.toggle('soon', o.k === 'people' && left <= 60);
    const [text, hint] =
      o.k === 'people'
        ? [
            o.done < o.need ? `${o.done} of ${o.need} people out` : `${o.done} people out`,
            o.done < o.need ? `${clock(left)} left` : `Every one more helps, ${clock(left)} left`,
          ]
        : [
            `On the air ${clock(o.done)} of ${clock(o.need)}`,
            safe ? 'Keep the castle' : 'Take the castle',
          ];
    put(grip.querySelector('b')!, text);
    put(grip.querySelector('span')!, hint);
    grip.querySelector('i')!.style.width = `${Math.min(100, (100 * o.done) / o.need)}%`;
  };
  /** The town is about to be won or lost: by whom, when, and what to do about it. */
  const hold = (war: Play['war'], me: 0 | 1) => {
    const { grip: o, over: done } = war;
    const side = o.on[me] ? me : 1 - me;
    // Broken: it stays in sight while it runs back.
    const quiet = !o.on[side] && o.held[side] < 5;
    grip.hidden = done !== null || (quiet && !war.goal.k);
    document.body.classList.toggle('gripped', !grip.hidden);
    if (grip.hidden) return;
    if (quiet) return aim(war, me);
    const left = Math.max(0, o.need[side] - o.held[side]);
    grip.dataset.by = side === me ? 'ours' : 'theirs';
    grip.classList.toggle('soon', o.on[side] && left <= GRIP.warn);
    const what = side === me ? 'The town is yours in' : 'The town is lost in';
    put(grip.querySelector('b')!, `${what} ${clock(left)}`);
    const hint = o.on[side]
      ? side === me
        ? `Keep ${o.places} places`
        : 'Take back a place'
      : side === me
        ? `Get back to ${o.places} places`
        : 'You broke their grip';
    put(grip.querySelector('span')!, hint);
    grip.querySelector('i')!.style.width = `${(100 * o.held[side]) / o.need[side]}%`;
  };
  hover(grip, () => {
    if (!play) return '';
    const { places } = play.war.grip;
    const all = play.places.length;
    const { goal, grip: g } = play.war;
    if (goal.k && !g.on.some((v) => v))
      return goal.k === 'people'
        ? '<b>Everyone out</b><p>Lorries bring people from the places where they wait, ten at a time, as long as you hold those places. More lorries are faster. When a lorry is hit, its people walk back.</p>'
        : '<b>The voice on the hill</b><p>While you hold the castle, the transmitter is on the air. If you lose it, the clock waits until you have it back.</p>';
    return `<b>The grip on the town</b><p>Whoever holds ${places} of the ${all} places long enough wins the battle. Take one away and the time runs back.</p>`;
  });

  // ---------------------------------------------------------------- a few times a second
  function refresh(p: Play) {
    play = p;
    const { war: w, me } = p;
    const st = w.purse(me, p.by);
    gain = w.earns(me);
    for (const k of ['supplies', 'fuel'] as const) {
      put(cells[k].querySelector('b')!, number(st[k]));
      put(cells[k].querySelector('span')!, `+${number(gain[k])}`);
    }
    put(cells.army.querySelector('b')!, String(army(p).length));
    cells.supplies.classList.toggle('low', st.supplies < 60);
    put(time, clock(p.now));
    if (!p.two) hold(w, me);
    goal.show(p, self.partner());
    document.body.classList.toggle('two', !!p.two);
    const free = w.live.filter(
      (u) => p.mine(u) && !u.dead && u.kind === 'engineer' && u.task !== 'work',
    ).length;
    idle.hidden = !free;
    put(idle.querySelector('b')!, String(free));

    const making = new Map<UnitKind, { n: number; k: number }>();
    const rising = new Map<BuildingKind, { n: number; k: number }>();
    for (const b of w.buildings) {
      if (!p.mine(b) || b.dead) continue;
      b.queue.forEach((q, i) => {
        const o = making.get(q.kind) ?? { n: 0, k: 0 };
        making.set(q.kind, o);
        o.n++;
        if (!i) o.k = Math.max(o.k, 1 - q.left / w.lasts(UNITS[q.kind].time));
      });
      if (b.done >= b.need) continue;
      const o = rising.get(b.kind) ?? { n: 0, k: 0 };
      rising.set(b.kind, o);
      o.n++;
      o.k = Math.max(o.k, b.done / b.need);
    }
    for (const o of list) {
      const { off, short } = why(o.card);
      const { t, kind } = o.card;
      const inside = fan.contains(o.el) ? within : null;
      // Round a building: only what that building is at.
      const busy =
        t === 'train'
          ? inside
            ? queued(inside, kind)
            : making.get(kind)
          : t === 'build'
            ? rising.get(kind)
            : undefined;
      const cls = `${o.el.dataset.look}${off ? ' lock' : short ? ' poor' : ''}${same(self.armed, o.card) ? ' on' : ''}${busy ? ' busy' : ''}`;
      if (o.el.className !== cls) o.el.className = cls;
      const cost = priceOf(o.card);
      for (const e of o.price)
        e.classList.toggle(
          'lack',
          e.classList.contains('sup') ? st.supplies < cost.supplies : st.fuel < cost.fuel,
        );
      o.q.hidden = !busy;
      if (busy) put(o.q, String(busy.n));
      o.el.style.setProperty('--k', `${busy ? Math.round(busy.k * 100) : 0}%`);
    }
    gain = null;
    told?.();
    // Out of the way while a spot is being picked for it.
    if (self.armed) look(-1);
  }
  const queued = (b: Building, kind: UnitKind) => {
    const n = b.queue.filter((q) => q.kind === kind).length;
    const [q] = b.queue;
    return n
      ? { n, k: q.kind === kind ? 1 - q.left / play!.war.lasts(UNITS[kind].time) : 0 }
      : undefined;
  };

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
      full += ARMIES[u.army].units[u.kind].hp;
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
      const cls = `cap${on ? ' on' : ''}${l.length && t - f.hit < 3000 ? ' hit' : ''}`;
      if (e.hidden !== !l.length) e.hidden = !l.length;
      if (e.className !== cls) e.className = cls;
      const most = [...kinds(l)]
        .sort((a, b) => b[1].length - a[1].length)
        .slice(0, 1)
        .map(([k]) => k);
      const pics = e.children[1] as HTMLElement;
      if (pics.dataset.of !== most.join()) {
        pics.dataset.of = most.join();
        pics.innerHTML = most.map(img).join('');
      }
      put(e.children[2], l.length ? String(l.length) : '');
      const s = e.children[3] as HTMLElement;
      s.hidden = share > 0.9;
      wide(s, share);
    }
  };
  for (const e of groups.children as HTMLCollectionOf<HTMLElement>) {
    const n = Number(e.dataset.n);
    let last = -1e9;
    e.addEventListener('click', (o) => {
      const t = performance.now();
      if (o.altKey || o.ctrlKey || o.metaKey) self.onGroup(n, 'save');
      else self.onGroup(n, t - last < 400 ? 'go' : 'call');
      last = t;
    });
    e.addEventListener('contextmenu', () => self.onGroup(n, 'save'));
    hover(
      e,
      () =>
        `<b>Group ${n}</b><p>Click or press ${n} to select. Twice goes there. Right-click saves the selected units here instead.</p>`,
    );
  }

  let was = '';
  /** the building the fan is about */
  let within: Building | null = null;
  let sureOf = false;
  const LOOSE: Record<string, string> = {
    stop: '<b>Stop</b><p>They stay where they are.</p>',
    save: `<b>Save as a group</b><p>Or press ${ALT} and a number from 1 to 9.</p>`,
    build:
      '<b>Build</b><p>Pick a building, then click the ground. Right-click a damaged building to repair it.</p>',
  };
  function selected(
    p: Play,
    units: readonly Unit[],
    b: Building | null,
    all: ReadonlyMap<number, readonly Unit[]>,
  ) {
    squads(units, all);
    const by = kinds(units);
    const order = ranks().filter((k) => by.has(k));
    const ready = !!b && b.done >= b.need;
    const builders = !b && order.length === 1 && order[0] === 'engineer';
    const shape = b ? `b${b.id}${ready}` : order.join();
    if (shape !== was) {
      was = shape;
      away();
      pick.hidden = !order.length;
      ways.hidden = !!shape;
      if (order.length) pick.innerHTML = crowd(order, builders);
      open(b, ready);
      // Whoever picks engineers wants to build.
      look(builders ? 1 : -1);
    }
    if (b) {
      const share = b.done / b.need;
      const [q] = b.queue;
      const more = b.queue.length - 1;
      put(
        fan.querySelector('.what')!,
        share < 1
          ? `${Math.round(100 * share)}% built`
          : q
            ? `${counted(UNITS[q.kind].n, q.kind)}, ${Math.max(1, Math.ceil(q.left * TICK))} s${more ? `, ${more} waiting` : ''}`
            : '',
      );
      fan.querySelector<HTMLElement>('[data-do=cancel]')!.hidden = !q;
      const hp = fan.querySelector<HTMLElement>('s')!;
      hp.hidden = share < 1 || b.hp >= b.full;
      wide(hp, b.hp / b.full);
    } else
      for (const [k, l] of by) {
        const e = pick.querySelector<HTMLElement>(`[data-kind=${k}]`)!;
        put(e.querySelector('b')!, String(l.length));
        const { share } = health(l);
        const s = e.querySelector('s')!;
        s.hidden = share > 0.9;
        wide(s, share);
      }
    void p;
  }
  /** The name of a building, and round it what it can train or fire. */
  const open = (b: Building | null, ready: boolean) => {
    within = b;
    sureOf = false;
    fan.hidden = !b;
    for (const o of list) if (fan.contains(o.el)) list.delete(o);
    if (!b) return fan.replaceChildren();
    const bin =
      b.kind === 'command'
        ? ''
        : `<button data-do="scrap" aria-label="Demolish">${GLYPH.bin}</button>`;
    fan.innerHTML = `<div class="cap name"><b>${BUILDING[b.kind][0]}</b><span class="what"></span><button data-do="cancel" aria-label="Cancel the last one">${GLYPH.close}</button>${bin}<s hidden></s></div>`;
    if (!ready) return;
    const all: Card[] = [
      ...BUILDINGS[b.kind].trains.map(train),
      ...SHOOT.filter((k) => FIRE[k].from === b.kind).map((kind): Card => ({ t: 'fire', kind })),
    ];
    all.forEach((c, i) => {
      const e = card(c, fan, 'round');
      const { x, y } = arc(i, all.length);
      e.style.left = `${x}px`;
      e.style.top = `${y}px`;
      e.style.setProperty('--i', String(i));
      e.dataset.side = Math.abs(x) < 60 && all.length > 2 ? 'low' : x < 0 ? 'left' : 'right';
    });
  };
  const crowd = (order: UnitKind[], builders: boolean) =>
    `${order
      .map(
        (k) =>
          `<button class="kind${UNITS[k].foot ? ' man' : ''}" data-kind="${k}" aria-label="${label(2, k)}">${img(k)}<b></b><s></s></button>`,
      )
      .join('')}<i></i>${
      builders ? '<button class="word" data-do="build">Build</button>' : ''
    }<button data-do="stop" aria-label="Stop">${GLYPH.stop}</button><button data-do="save" aria-label="Save as a group">${GLYPH.plus}</button>`;
  foot.addEventListener('click', (e) => {
    const on = (e.target as HTMLElement).closest<HTMLElement>('#pick button');
    const kind = on?.dataset.kind as UnitKind | undefined;
    if (kind) self.onKind(kind, e.shiftKey);
    if (on?.dataset.do === 'stop') self.onStop();
    if (on?.dataset.do === 'build') look(tab === 1 ? -1 : 1);
    if (on?.dataset.do === 'save') {
      const free = [...(groups.children as HTMLCollectionOf<HTMLElement>)].find((g) => g.hidden);
      self.onGroup(Number(free?.dataset.n ?? 9), 'save');
    }
  });
  pick.addEventListener('pointerover', (e) => {
    const on = (e.target as HTMLElement).closest<HTMLElement>('button');
    const kind = on?.dataset.kind as UnitKind | undefined;
    if (on && kind)
      tell(
        `<b>${label(2, kind)}</b><p>Click to keep only these. Shift-click to let them go.</p>`,
        on,
      );
    else if (on) tell(LOOSE[on.dataset.do!], on);
    else away();
  });
  pick.addEventListener('pointerleave', away);
  fan.addEventListener('click', (e) => {
    const on = (e.target as HTMLElement).closest<HTMLElement>('[data-do]');
    if (on?.dataset.do === 'cancel') self.onCancel();
    if (on?.dataset.do !== 'scrap') return;
    if (sureOf) return self.onScrap();
    sureOf = true;
    on.className = 'word';
    on.textContent = 'Demolish?';
  });
  fan.addEventListener('pointerover', (e) => {
    const name = (e.target as HTMLElement).closest<HTMLElement>('.name');
    if (!name || !within) return;
    const on = (e.target as HTMLElement).closest<HTMLElement>('[data-do]')?.dataset.do;
    const trains = BUILDINGS[within.kind].trains.length > 0;
    tell(
      on === 'scrap'
        ? '<b>Demolish</b><p>You get half its price back.</p>'
        : on === 'cancel'
          ? '<b>Cancel the last one</b><p>You get the price back.</p>'
          : `<b>${BUILDING[within.kind][0]}</b><p>${BUILDING[within.kind][1]}</p>${trains ? '<p>Right-click the ground to set where new units gather.</p>' : ''}`,
      name,
    );
  });
  fan.addEventListener('pointerout', (e) => {
    if ((e.target as HTMLElement).closest('.name')) away();
  });

  // ---------------------------------------------------------------- the radio
  function radio(text: string, o: { bad?: boolean; at?: { x: number; z: number } } = {}) {
    const p = document.createElement('p');
    p.className = `cap${o.bad ? ' bad' : ''}`;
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
    while (net.children.length > 3) net.firstChild!.remove();
    setTimeout(() => (p.style.opacity = '0'), 7000);
    setTimeout(() => p.remove(), 7800);
  }

  // ---------------------------------------------------------------- the first and the last sheet
  /** The sheet goes: into the town, and out of it onto the battlefield. */
  function leave() {
    const s = document.getElementById('sheet');
    if (!s) return;
    s.id = '';
    s.classList.add('gone');
    const town = self.sheet;
    self.sheet = null;
    town?.dive();
    setTimeout(() => {
      town?.stop();
      s.remove();
    }, 1250);
  }
  /** Back to the first sheet. */
  const home = () => {
    const u = new URL(location.href);
    for (const k of ['friends', 'match', 'map', 'army', 'enemy', 'two']) u.searchParams.delete(k);
    location.replace(u);
  };
  /** Battles to go on with, over the choices for a new one: the one that is at hand on a button of
   * its own, the others small under it. `go` says whether it could be gone on with, or that the
   * friends come first. */
  function offer(
    list: Match[],
    now: Match | undefined,
    go: (m: Match) => boolean | 'later',
    drop: (m: Match) => void,
  ) {
    const s = document.getElementById('sheet');
    if (!s || !list.length) return;
    const box = document.createElement('div');
    box.className = 'kept';
    // Over the choices for a new one; in the campaign after what the battle is about.
    const acts = s.querySelector('.brief .acts');
    if (acts) acts.before(box);
    else s.querySelector('h1')!.after(box);
    const what = (m: Match) =>
      `${m.battle && m.battle in STORY ? plain(STORY[m.battle as BattleKey].title) : SCENES[m.map as MapKey].name}, ${LEVELS[m.level as Level]?.[0] ?? m.level}${m.duo ? ', for two' : ''}${m.armies ? `, ${SIDES[m.armies[0] as Army]} against ${SIDES[m.armies[1] as Army]}` : ''}, ${Math.max(1, Math.round(m.played / 60))} min`;
    const button = (cls: string, ...parts: string[]) => {
      const b = document.createElement('button');
      b.className = cls;
      b.append(
        ...parts.map((t, i) => {
          const e = document.createElement(i ? 'span' : 'b');
          e.textContent = t;
          return e;
        }),
      );
      return b;
    };
    let note = '';
    const paint = () => {
      s.classList.toggle('has', !!now);
      box.replaceChildren();
      if (now) {
        const m = now;
        const b = button(
          'on',
          'Continue',
          what(m),
          when(m.at) + (m.friends ? ', with friends' : ''),
        );
        b.disabled = !self.ready;
        b.onclick = () => {
          b.disabled = true;
          b.firstElementChild!.textContent = 'Loading';
          // One picture first, so that the button says so.
          requestAnimationFrame(() =>
            setTimeout(() => {
              const on = go(m);
              if (on === 'later') return paint();
              if (on) return leave();
              note =
                "That battle was saved by an older version of the game and can't be continued.";
              list = list.filter((o) => o !== m);
              now = undefined;
              paint();
            }, 30),
          );
        };
        box.append(row(b, m));
      }
      if (note) {
        const p = document.createElement('p');
        p.className = 'soft';
        p.textContent = note;
        box.append(p);
      }
      for (const m of list) {
        if (m === now) continue;
        const b = button('', what(m), when(m.at));
        b.onclick = () => {
          if (m.map === here && String(m.armies) === String(fielded)) {
            now = m;
            note = '';
            return paint();
          }
          // Fought somewhere else: that is another page, as with the choice of map.
          const u = new URL(location.href);
          u.searchParams.set('map', m.map);
          u.searchParams.set('match', m.id);
          enlisted(u, m.armies as Armies | undefined);
          location.replace(u);
        };
        box.append(row(b, m));
      }
    };
    const row = (b: HTMLElement, m: Match) => {
      const d = document.createElement('div');
      const x = document.createElement('button');
      x.className = 'x';
      x.innerHTML = GLYPH.close;
      x.ariaLabel = 'Delete this battle';
      x.onclick = () => {
        if (!x.classList.contains('sure')) {
          x.classList.add('sure');
          x.textContent = 'Delete';
          return;
        }
        drop(m);
        list = list.filter((o) => o !== m);
        if (now === m) now = undefined;
        paint();
      };
      d.append(b, x);
      return d;
    };
    ready = paint;
    paint();
  }
  /** the map this page has loaded */
  let here = '';
  /** and the armies, if they are not both the regular one */
  let fielded: Armies | undefined;
  /** what else waits for the battlefield to be loaded */
  let ready = () => {};
  function start(
    level: Level,
    map: MapKey,
    go: (level: Level) => void,
    /** a battle of the campaign, and what to do when a helper is chosen */
    camp?: { mission(): Mission; onHelp(h: Help): void },
    armies?: Armies,
    /** whether a battle for two is chosen, when that changes */
    onTwo: (on: boolean) => void = () => {},
  ): () => void {
    here = map;
    fielded = armies;
    const s = div('sheet', 'sheet');
    if (camp) {
      s.innerHTML = `<div class="words brief">${briefing(camp.mission(), level, camp.onHelp)}<div class="acts"><button class="go" disabled>Loading</button></div><button class="quiet">Back</button></div>`;
      document.body.append(s);
      self.sheet = model(s, map);
      helper(s, camp.mission, camp.onHelp);
      s.querySelector<HTMLButtonElement>('.quiet')!.onclick = () => openCampaign(false);
      return arm(s, () => go(level));
    }
    const fights: Armies = armies ?? ['regular', 'regular'];
    const sideOf = (i: 0 | 1) =>
      `<div class="seg" role="group" aria-label="${i ? 'The enemy' : 'Your side'}">${Object.entries(
        SIDES,
      )
        .map(
          ([k, n]) =>
            `<button data-a="${i}${k}" class="${fights[i] === k ? 'on' : ''}">${n}</button>`,
        )
        .join('')}</div>`;
    const seg = (what: 'm' | 'l', list: [string, string][]) =>
      `<div class="seg">${list.map(([k, n]) => `<button data-${what}="${k}">${n}</button>`).join('')}</div>`;
    s.innerHTML = `<div class="words"><h1>The<br>Velna</h1><div class="seg" id="mode"><button data-w="one">Single battle</button><button data-w="two">For two</button><button data-w="all">Campaign</button></div><div class="pair"><p>You and a friend side by side. Each leads a base and an army of their own, one on each side of the river.</p><p>There is always one goal on the screen, for both of you. More units, sooner, from the first minute.</p><p class="soft">Nobody there? The computer leads the second army, and a friend can take over at any time.</p></div><div class="one">${seg(
      'm',
      Object.entries(SCENES).map(([k, o]) => [k, o.name]),
    )}<p class="soft">${SCENES[map].what}</p><div class="sides">${sideOf(0)}<span>against</span>${sideOf(1)}</div>${
      armies ? `<p class="soft">${AGAINST[armies.join() as keyof typeof AGAINST]}</p>` : ''
    }</div><div class="all"></div><div class="lev">${seg(
      'l',
      Object.entries(LEVELS).map(([k, [n]]) => [k, n]),
    )}<p class="soft" id="level"></p></div><div class="acts one"><button class="go" disabled>Loading</button></div><div class="acts all"><button class="go on"></button></div></div>`;
    document.body.append(s);
    self.sheet = model(s, map);
    s.querySelector(`[data-m="${map}"]`)!.classList.add('on');
    const mark = () => {
      s.querySelectorAll<HTMLElement>('[data-l]').forEach((b) =>
        b.classList.toggle('on', b.dataset.l === level),
      );
      s.querySelector('#level')!.textContent = s.classList.contains('two')
        ? LEVELS_TWO[level]
        : LEVELS[level][1];
    };
    s.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-l], [data-m], [data-a]');
      if (!b) return;
      const { l, m, a } = b.dataset;
      if (l) {
        level = l as Level;
        mark();
      } else if (!b.classList.contains('on')) {
        // Another place or another army is another page: what this one shows is on its way already.
        for (const o of b.parentElement!.children) o.classList.toggle('on', o === b);
        if (m) s.classList.add('swap');
        if (a) fights[+a[0]] = a.slice(1) as Army;
        const u = new URL(location.href);
        u.searchParams.set('map', m ?? map);
        enlisted(u, fights);
        u.searchParams.set('level', level);
        location.replace(u);
      }
    });
    mark();
    // The campaign is another page, so its own button never waits for this one to load.
    const on = s.querySelector<HTMLButtonElement>('.go.on')!;
    const all = overview(s);
    on.onclick = () => all.begin(level);
    /** It is fought in Brodna, between two regular armies: with anything else it is another page. */
    const fits = map === 'brodna' && !armies;
    const mode = (m: string) => {
      s.classList.toggle('whole', m === 'all');
      s.classList.toggle('two', m === 'two');
      onTwo(m === 'two');
      mark();
      s.querySelectorAll<HTMLElement>('[data-w]').forEach((b) =>
        b.classList.toggle('on', b.dataset.w === m),
      );
      try {
        localStorage.setItem('velna.mode', m);
      } catch {
        // Not remembered, then.
      }
    };
    s.querySelector('#mode')!.addEventListener('click', (e) => {
      const m = (e.target as HTMLElement).dataset.w;
      if (m) mode(m);
      if (m !== 'two' || fits) return;
      s.classList.add('swap');
      const u = new URL(location.href);
      u.searchParams.set('map', 'brodna');
      u.searchParams.set('two', '');
      u.searchParams.set('level', level);
      enlisted(u, undefined);
      location.replace(u);
    });
    let was: string | null = null;
    try {
      was = localStorage.getItem('velna.mode');
    } catch {
      // As above.
    }
    // Whoever waits for friends to a single battle sees that.
    if (new URLSearchParams(location.search).has('two')) was = 'two';
    mode(
      was === 'two' && fits
        ? 'two'
        : was === 'all' && !location.search.includes('friends')
          ? 'all'
          : 'one',
    );
    return arm(s, () => go(level));
  }
  /** Its button waits for the battlefield, and then begins the battle once. */
  const arm = (s: HTMLElement, go: () => void) => {
    const g = s.querySelector<HTMLButtonElement>('.go')!;
    g.onclick = () => {
      g.disabled = true;
      go();
      leave();
    };
    return () => {
      g.disabled = false;
      g.textContent = 'Start battle';
      self.ready = true;
      ready();
    };
  };
  /** `camp`: it was a battle of the campaign, and how a guest gets back to the host. */
  function end(p: Play, camp?: { mission: Mission; guest: boolean; rejoin(): void }) {
    const s = div('sheet', 'sheet late');
    const { war: w, me } = p;
    const won = w.over === me;
    const [a, b] = [w.tally[me], w.tally[1 - me]];
    const rows: [string, string | number][] = [
      ['Battle time', clock(p.now)],
      ['Units trained', a.raised],
      ['Units lost', a.lost],
      ['Enemy units lost', b.lost],
    ];
    const story = camp && ending(resultOf(w, camp.mission.battle), camp.mission.run, camp.guest);
    s.innerHTML = `<div class="words"><h1 class="long">${story?.title ?? `The town<br>is ${won ? 'yours' : 'theirs'}`}</h1><p class="soft">${
      story
        ? story.text
        : w.grip.won
          ? won
            ? 'You held it to the end.'
            : 'They held it to the end.'
          : won
            ? 'Their command post is gone.'
            : 'Your command post is gone.'
    }</p><dl>${rows
      .map(([n, x]) => `<div><dd>${x}</dd><dt>${n}</dt></div>`)
      .join(
        '',
      )}</dl><div class="acts">${story?.acts ?? '<button class="go">Play again</button>'}</div></div>`;
    document.body.append(s);
    self.sheet = model(s, w.map.key as MapKey, won ? [0.25, 0.51, 0.74] : [0.71, 0.26, 0.18]);
    if (camp) story?.wire(s, camp.rejoin);
    else s.querySelector<HTMLButtonElement>('.go')!.onclick = () => location.reload();
  }
  return self;
}
