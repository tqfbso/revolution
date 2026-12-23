// The paper on the commander's table: the order sheet, a card for each company, the radio log,
// the slip that says how the battle stands, and what comes at the end.
import { type Choice, type Company, type Play, type Task, USUAL, type Who } from './play';
import { line, NAMES, PLACE } from './radio';

export type Pick = { kind: 'co'; slot: number; task: Task } | { kind: 'he' | 'smoke' } | null;

export const TASKS: [Task, string][] = [
  ['attack', 'Attack'],
  ['support', 'Cover from'],
  ['hold', 'Hold here'],
  ['back', 'Fall back to'],
];

const el = (tag: string, cls = '', html = ''): HTMLElement => {
  const e = document.createElement(tag);
  e.className = cls;
  e.innerHTML = html;
  return e;
};
/** What can be chosen before a battle, and the words for it. */
const CHOICES: { [K in keyof Choice]: [string, [Choice[K], string][]] } = {
  role: [
    'You',
    [
      ['attack', 'Attack'],
      ['defend', 'Defend'],
    ],
  ],
  level: [
    'Enemy',
    [
      ['easy', 'Easy'],
      ['normal', 'Normal'],
      ['hard', 'Hard'],
    ],
  ],
  length: [
    'Battle',
    [
      ['short', '20 minutes'],
      ['long', '45 minutes'],
    ],
  ],
};
const KEPT = 'brodna-choice';
/** The last choice made on this machine, as far as it still makes sense. */
function kept(): Choice {
  const c: Choice = { ...USUAL };
  try {
    const old = JSON.parse(localStorage.getItem(KEPT) ?? '{}') as Partial<Record<string, string>>;
    for (const k of Object.keys(CHOICES) as (keyof Choice)[])
      if (CHOICES[k][1].some(([v]) => v === old[k])) Object.assign(c, { [k]: old[k] });
  } catch {
    // Nothing kept, or not allowed to look: the usual battle.
  }
  return c;
}
const brief = ({ role, length }: Choice): string => {
  const long = length === 'long';
  const until = `until ${long ? '08:25' : '08:00'}`;
  const minutes = long ? 'three minutes' : 'a minute and a half';
  const places = long ? 'five of the seven ringed places' : 'three of the seven ringed places';
  return role === 'attack'
    ? `<p>They hold the town with five companies and armour. Everything we send north has to cross this river, and there are two bridges.</p>
    <p><b>Take ${places}, the square and the bridgehead among them, and hold them for ${minutes}.</b> You have ${until}.</p>
    <p>Lorries come up the road to whoever is lowest. Lose the road and that company goes without. When a company is spent, one of two in reserve sets out.</p>
    <p>A plan is drawn. To change it click a company, pick a task, click the map.</p>`
    : `<p>We hold the town and both bridges. They are coming up from the south with five companies and armour.</p>
    <p><b>Hold out ${until}.</b> They win with ${places}, the square and the bridgehead among them, held for ${minutes}.</p>
    <p>Lorries come down the road from the north to whoever is lowest. When a company is spent, one of two in reserve sets out.</p>
    <p>Everyone is dug in where he stands. To move a company click it, pick a task, click the map.</p>`;
};
/** What the enemy had in mind, told when it is over. */
const MEANT: Record<string, string> = {
  guard: 'They held every place a little, and sent help to wherever you pushed.',
  river: 'They put everything on the river line, with little behind it.',
  depth: 'They meant to let you over the river and hit you in the streets.',
  west: 'They meant to come round by the old bridge onto the road behind you.',
  raid: 'They held the town with little and sent the rest after your lorries.',
  bridge: 'They put everything over the main bridge.',
  old: 'Their weight was to come by the old bridge, at the square from the west.',
  both: 'They came for both bridges at once.',
  feint: 'The noise at the main bridge was a feint. The old bridge was what they wanted.',
};
const time = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export interface Ui {
  pick: Pick;
  /** the place among the six of the company picked, or -1 */
  slot: number;
  choose(slot: number): void;
  arm(p: Pick): void;
  refresh(p: Play): void;
  say(who: Who, key: string, clock: string): string;
  end(p: Play): void;
  started(): void;
  orders: HTMLElement;
  onStart: () => void;
  onMap: () => void;
  /** what kind of battle it is to be, and what happens when the player changes it */
  choice: Choice;
  onChoice: () => void;
  onHold: (slot: number) => void;
  /** a card pressed twice: go and look */
  onFind: (slot: number) => void;
}

export function ui(): Ui {
  const orders = el('div', 'slip');
  orders.id = 'orders';
  orders.innerHTML = `<h1>Brodna</h1><div class="when">26 November, 07:40. Two degrees, mist on the river.</div>
<div class="brief"></div>`;
  const choice = kept();
  const picks = el('div', 'picks');
  const tell = () => {
    orders.querySelector('.brief')!.innerHTML = brief(choice);
    for (const b of picks.querySelectorAll<HTMLElement>('button')) {
      const on = choice[b.dataset.k as keyof Choice] === b.dataset.v;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    }
  };
  for (const k of Object.keys(CHOICES) as (keyof Choice)[]) {
    const [name, all] = CHOICES[k];
    const row = el('div', 'pick', `<span>${name}</span>`);
    for (const [v, label] of all) {
      const b = el('button', '', label) as HTMLButtonElement;
      b.disabled = true;
      Object.assign(b.dataset, { k, v });
      b.onclick = () => {
        if (choice[k] === v) return;
        Object.assign(choice, { [k]: v });
        try {
          localStorage.setItem(KEPT, JSON.stringify(choice));
        } catch {
          // Not kept for next time, that is all.
        }
        tell();
        self.onChoice();
      };
      row.append(b);
    }
    picks.append(row);
  }
  orders.append(picks);
  tell();
  const go = el('button', 'go', 'Loading the ground') as HTMLButtonElement;
  go.disabled = true;
  orders.append(
    go,
    el(
      'p',
      'keys',
      'In the battle: W A S D move, Q E turn, wheel zooms. F1 to F6 pick a company, twice to go there. M or the Map button brings back this map. N turns sound off.',
    ),
    el('p', 'keys', 'Map data © OpenStreetMap contributors'),
  );
  const strip = el('div');
  strip.id = 'strip';
  const log = el('div');
  log.id = 'radio';
  const state = el('div', 'slip');
  state.id = 'state';
  const chart = el('button', 'slip', 'Map<kbd>M</kbd>');
  chart.id = 'chart';
  chart.onclick = () => self.onMap();
  document.body.append(orders, strip, log, state, chart);
  go.onclick = () => self.onStart();

  const buttons = (list: [string, string, string][], press: (i: number) => void) => {
    const t = el('div', 'tasks slip');
    list.forEach(([, label, key], i) => {
      const b = el('button', '', `${label}<kbd>${key}</kbd>`);
      b.onclick = (e) => {
        e.stopPropagation();
        press(i);
      };
      t.append(b);
    });
    return t;
  };
  const cards = Array.from({ length: 6 }, (_, slot) => {
    const c = el(
      'div',
      'co slip',
      `<b></b><div class="n"></div><div class="k"></div><div class="bar"><i></i></div><div class="bar ammo"><i></i></div>`,
    );
    c.append(
      buttons(
        TASKS.map(([t, label], i) => [t, label, String(i + 1)]),
        (i) => {
          const task = TASKS[i][0];
          if (task === 'hold') {
            self.onHold(slot);
            self.arm(null);
          } else self.arm({ kind: 'co', slot, task });
        },
      ),
    );
    let last = 0;
    c.onclick = () => {
      const t = performance.now();
      if (t - last < 350) self.onFind(slot);
      else self.choose(self.slot === slot ? -1 : slot);
      last = t;
    };
    strip.append(c);
    return c;
  });
  const m = el('div', 'co slip', `<b>Mortars</b><div class="n"></div>`);
  m.append(
    buttons(
      [
        ['he', 'High explosive', '5'],
        ['smoke', 'Smoke', '6'],
      ],
      (i) => self.arm({ kind: i ? 'smoke' : 'he' }),
    ),
  );
  m.onclick = () => {
    const on = !m.classList.contains('on');
    self.choose(-1);
    m.classList.toggle('on', on);
  };
  strip.append(m);

  const set = (e: Element, sel: string, text: string) => {
    const q = e.querySelector(sel)!;
    if (q.textContent !== text) q.textContent = text;
  };
  const bar = (e: Element, sel: string, k: number) => {
    const i = e.querySelector<HTMLElement>(sel)!;
    i.style.width = `${Math.round(Math.min(1, k) * 100)}%`;
    i.classList.toggle('low', k < 0.3);
  };

  const doing = (p: Play, co: Company): string => {
    const b = p.battle;
    if (co.gone || co.spent) return p.game.reserve[0].length ? 'Pulled out' : 'Out of the battle';
    let fear = 0;
    let up = 0;
    for (const x of b.men) if (x.co === co.id && b.alive(x)) [fear, up] = [fear + x.fear, up + 1];
    if (up && fear / up > 550) return 'Pinned down';
    const mine = b.squads.filter((q) => q.co === co.id && q.men.some((x) => b.alive(x)));
    if (mine.filter((q) => q.broken).length * 2 > mine.length) return 'Ran, regrouping';
    const there = mine.length
      ? mine.filter((q) => q.there && !q.broken).length > mine.length / 2
      : b.cars.every((c) => c.co !== co.id || !b.alive(c) || c.there);
    const t = co.order.task;
    const w = !b.live
      ? {
          attack: 'Will attack',
          support: 'Will cover',
          hold: 'Will hold',
          back: 'Will fall back',
        }[t]
      : t === 'hold'
        ? 'Holding'
        : there
          ? 'In position'
          : { attack: 'Attacking', support: 'Moving to cover', back: 'Falling back' }[t];
    if (b.live && co.ammo < 8000) return 'Out of ammunition';
    return b.live && p.since(co.contact) < 6 ? `${w}, in contact` : w;
  };

  const self: Ui = {
    pick: null,
    slot: -1,
    orders,
    onStart: () => {},
    onMap: () => {},
    choice,
    onChoice: () => {},
    onHold: () => {},
    onFind: () => {},
    choose(slot) {
      self.slot = slot;
      cards.forEach((c, i) => c.classList.toggle('on', i === slot));
      m.classList.remove('on');
      self.arm(null);
    },
    arm(p) {
      self.pick = p;
      document.body.classList.toggle('aim', !!p);
      if (p && p.kind !== 'co') {
        self.slot = -1;
        for (const c of cards) c.classList.remove('on');
        m.classList.add('on');
      }
      strip.querySelectorAll('.tasks button').forEach((b) => b.classList.remove('on'));
      if (p?.kind === 'co') {
        const i = TASKS.findIndex((x) => x[0] === p.task);
        cards[p.slot].querySelectorAll('.tasks button')[i].classList.add('on');
      } else if (p)
        m.querySelectorAll('.tasks button')[p.kind === 'he' ? 0 : 1].classList.add('on');
    },
    refresh(p) {
      const b = p.battle;
      p.mine().forEach((co, i) => {
        const c = cards[i];
        if (!co) return;
        const out = !p.ready(co);
        c.classList.toggle('out', out);
        const sq = b.squads.filter((q) => q.co === co.id && q.men.some((x) => b.alive(x))).length;
        const own = b.cars.filter((v) => v.co === co.id && b.alive(v));
        const wh = own.length;
        const hurt = own.filter((v) => v.hurt).length;
        const some = (n: number, what: string) => `${n || 'no'} ${what}${n === 1 ? '' : 's'}`;
        set(c, 'b', NAMES[p.who(co.id)]);
        set(
          c,
          '.n',
          (co.kind === 'tank'
            ? some(wh, 'tank')
            : wh
              ? `${some(sq, 'squad')}, ${some(wh, 'carrier')}`
              : some(sq, 'squad')) + (hurt ? `, ${hurt} hit` : ''),
        );
        const next = p.game.coming.find((r) => r.side === 0 && r.slot === i);
        set(
          c,
          '.k',
          next
            ? `Reserve sets out in ${time(Math.max(0, -p.since(next.at)))}`
            : doing(p, co) +
                (p.game.convoys.some((v) => !v.done && v.to === co.id) ? ', lorries coming' : ''),
        );
        bar(c, '.bar i', out ? 0 : p.strength(co));
        bar(c, '.ammo i', out ? 0 : co.ammo / 100000);
      });
      set(m, '.n', `Explosive ${b.rounds[0].he}, smoke ${b.rounds[0].smoke}`);
      const s = p.score();
      const n = p.game.reserve[0].length;
      const text =
        s.left >= 0
          ? `Hold for ${time(s.left)}`
          : s.theirs >= 0
            ? `They win in ${time(s.theirs)}`
            : p.game.south
              ? `Hold the town, ${s.ours} of 7`
              : `${s.ours} of 7 places`;
      const html = `<b>${text}</b><span>${time(s.clock)} left. ${n === 1 ? 'One company' : n ? 'Two companies' : 'Nobody'} in reserve, ${p.game.spare[0]} replacements.</span>`;
      if (state.innerHTML !== html) state.innerHTML = html;
    },
    say(who, key, clock) {
      const text = line(who, key);
      if (!text) return '';
      const d = el('div', `slip ${who}`, `<span>${clock}</span>${text}`);
      log.append(d);
      while (log.children.length > 5) log.firstChild!.remove();
      setTimeout(() => d.classList.add('old'), 15000);
      setTimeout(() => d.remove(), 16500);
      return text;
    },
    started() {
      orders.remove();
      document.body.classList.add('live');
    },
    end(p) {
      const g = p.game;
      const [ours, theirs] = [g.sent[0] - g.count(0), g.sent[1] - g.count(1)];
      const cars = p.battle.cars.filter((c) => !c.side && c.dead).length;
      const held = g.holds.flatMap((h, i) => (h.side ? [] : [PLACE[PLACE_KEYS[i]]]));
      const meant = `<div class="meant">${MEANT[g.plan]}</div>`;
      const tail = `${ours} of our men are down or out of it, and ${cars} vehicles are lost. ${theirs} of theirs.`;
      const e = el(
        'div',
        'slip',
        g.south
          ? p.over === 'won'
            ? `<h2>Brodna has held</h2><div>${time(p.now)} on the clock. ${tail}</div>${meant}`
            : `<h2>The town is lost</h2><div>They took it in ${time(p.now)}. ${tail}</div>${meant}`
          : p.over === 'won'
            ? `<h2>Brodna is yours</h2><div>Taken in ${time(p.now)}. ${tail}</div>${meant}`
            : `<h2>The attack has failed</h2><div>${tail} We still have ${held.length ? held.join(', ') : 'nothing north of the start line'}.</div>${meant}`,
      );
      e.id = 'end';
      const again = el('button', '', 'New battle');
      again.onclick = () => location.reload();
      const stay = el('button', 'plain', 'Look around');
      stay.onclick = () => e.remove();
      e.append(again, stay);
      document.body.append(e);
    },
  };
  return self;
}
const PLACE_KEYS = Object.keys(PLACE);

export function ready() {
  const b = document.querySelector<HTMLButtonElement>('#orders .go')!;
  b.textContent = 'Give the order';
  for (const o of document.querySelectorAll<HTMLButtonElement>('#orders button'))
    o.disabled = false;
}
