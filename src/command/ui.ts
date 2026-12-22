// The paper on the commander's table: the order sheet, the company strip, the radio log, and the
// tags that say who is who on the ground.
import type { Battle, Company, Task } from './battle';
import { strength, TASKS } from './map';
import { LINES, NAMES, type Who } from './radio';

export type Pick = { kind: 'co'; co: Company; task: Task } | { kind: 'he' | 'smoke' } | null;

const el = (tag: string, cls = '', html = ''): HTMLElement => {
  const e = document.createElement(tag);
  e.className = cls;
  e.innerHTML = html;
  return e;
};

export interface Ui {
  pick: Pick;
  company: Company | null;
  choose(co: Company | null): void;
  arm(p: Pick): void;
  refresh(b: Battle): void;
  say(who: Who, key: string, seconds: string): string;
  end(b: Battle): void;
  started(): void;
  orders: HTMLElement;
  onStart: () => void;
  onHold: (co: Company) => void;
}

export function ui(): Ui {
  const orders = el('div', 'slip');
  orders.id = 'orders';
  orders.innerHTML = `<h1>The bridge at Brodna</h1><div class="when">26 November, 07:40. Two degrees, mist on the river.</div>
    <p>They hold the old town with about eighty men and some armour behind it. Everything we send north has to cross this river, and there are two bridges.</p>
    <p>A plan is drawn. <b>Alder</b> goes over the main bridge behind smoke. <b>Birch</b> covers from the bank. <b>Anvil</b>'s tanks shoot them in, then follow.</p>
    <p>Change it if you like: click a company, pick a task, click the map.</p>`;
  const go = el('button', 'go', 'Loading the ground') as HTMLButtonElement;
  go.disabled = true;
  orders.append(
    go,
    el(
      'p',
      'keys',
      'In the battle: W A S D move, Q E turn, wheel zooms. M brings back this map. N turns sound off.',
    ),
    el('p', 'keys', 'Map data © OpenStreetMap contributors'),
  );
  const strip = el('div');
  strip.id = 'strip';
  const log = el('div');
  log.id = 'radio';
  document.body.append(orders, strip, log);
  go.onclick = () => self.onStart();

  const cards = new Map<string, HTMLElement>();
  const what: Record<Company, string> = {
    A: '6 squads, 4 carriers',
    B: '6 squads, 4 carriers',
    C: '5 tanks',
  };
  for (const co of ['A', 'B', 'C'] as Company[]) {
    const c = el(
      'div',
      'co slip',
      `<div class="n">${NAMES[co]}<small>${what[co]}</small></div><div class="k"></div><div class="bar"><i></i></div>`,
    );
    const t = el('div', 'tasks slip');
    TASKS.forEach(([task, label], i) => {
      const b = el('button', '', `${label}<kbd>${i + 1}</kbd>`);
      b.onclick = (e) => {
        e.stopPropagation();
        if (task === 'hold') {
          self.onHold(co);
          self.arm(null);
        } else self.arm({ kind: 'co', co, task });
      };
      t.append(b);
    });
    c.append(t);
    c.onclick = () => self.choose(self.company === co ? null : co);
    cards.set(co, c);
    strip.append(c);
  }
  const m = el(
    'div',
    'co slip',
    `<div class="n">Mortars<small>off the map</small></div><div class="k"></div><div class="bar"></div>`,
  );
  const t = el('div', 'tasks slip');
  for (const [kind, label, key] of [
    ['he', 'High explosive', '5'],
    ['smoke', 'Smoke', '6'],
  ] as const) {
    const b = el('button', '', `${label}<kbd>${key}</kbd>`);
    b.onclick = (e) => {
      e.stopPropagation();
      self.arm({ kind });
    };
    t.append(b);
  }
  m.append(t);
  m.onclick = () => {
    const on = !m.classList.contains('on');
    self.choose(null);
    m.classList.toggle('on', on);
  };
  strip.append(m);

  const doing = (b: Battle, co: Company): string => {
    const o = b.orders.get(co);
    const mine = b.squads.filter((q) => q.company === co && q.men.some((x) => !x.down));
    const up = b.men.filter((x) => x.squad.company === co && !x.down);
    const fear = up.reduce((a, x) => a + x.fear, 0) / Math.max(1, up.length);
    if (fear > 0.55) return 'Pinned down';
    if (!o) return 'Waiting for orders';
    const fight =
      mine.some((q) => b.now - q.contact < 5) ||
      b.cars.some((c) => c.company === co && b.now - c.fired < 6);
    const there = mine.length
      ? mine.filter((q) => q.there).length > mine.length / 2
      : b.cars.filter((c) => c.company === co).every((c) => c.there || c.dead);
    const w =
      b.now < 0.02
        ? {
            attack: 'Will attack',
            support: 'Will cover',
            hold: 'Will hold',
            back: 'Will fall back',
          }[o.task]
        : there
          ? 'In position'
          : {
              attack: 'Attacking',
              support: 'Moving to cover',
              hold: 'Holding',
              back: 'Falling back',
            }[o.task];
    return fight ? `${w}, in contact` : w;
  };

  const self: Ui = {
    pick: null,
    company: null,
    orders,
    onStart: () => {},
    onHold: () => {},
    choose(co) {
      self.company = co;
      for (const [k, c] of cards) c.classList.toggle('on', k === co);
      m.classList.remove('on');
      self.arm(null);
    },
    arm(p) {
      self.pick = p;
      document.body.classList.toggle('aim', !!p);
      if (p && p.kind !== 'co') {
        self.company = null;
        for (const c of cards.values()) c.classList.remove('on');
        m.classList.add('on');
      }
      strip.querySelectorAll('.tasks button').forEach((b) => b.classList.remove('on'));
      if (p?.kind === 'co') {
        const i = TASKS.findIndex((x) => x[0] === p.task);
        cards.get(p.co)!.querySelectorAll('.tasks button')[i].classList.add('on');
      } else if (p)
        m.querySelectorAll('.tasks button')[p.kind === 'he' ? 0 : 1].classList.add('on');
    },
    refresh(b) {
      for (const [k, c] of cards) {
        const co = k as Company;
        c.querySelector<HTMLElement>('.k')!.textContent = doing(b, co);
        const sq = b.squads.filter((q) => q.company === co && q.men.some((x) => !x.down)).length;
        const wh = b.cars.filter((v) => v.company === co && !v.dead && v.kind !== 'lorry').length;
        const some = (n: number, what: string) => `${n || 'no'} ${what}${n === 1 ? '' : 's'}`;
        c.querySelector<HTMLElement>('small')!.textContent =
          co === 'C' ? some(wh, 'tank') : `${some(sq, 'squad')}, ${some(wh, 'carrier')}`;
        c.querySelector<HTMLElement>('.bar i')!.style.width =
          `${Math.round(strength(b, co) * 100)}%`;
      }
      m.querySelector<HTMLElement>('.k')!.textContent =
        `Explosive ${b.rounds.he}, smoke ${b.rounds.smoke}`;
    },
    say(who, key, clock) {
      const all = LINES[`${who}:${key}`];
      if (!all) return '';
      const text = all[0];
      const d = el('div', `slip ${who}`, `<span>${clock}</span>${text}`);
      log.append(d);
      while (log.children.length > 5) log.firstChild!.remove();
      setTimeout(() => d.classList.add('old'), 15000);
      setTimeout(() => d.remove(), 16500);
      return text;
    },
    started() {
      orders.remove();
    },
    end(b) {
      const lost = b.total[0] - b.count(0);
      const cars = b.cars.filter((c) => c.side === 0 && c.dead).length;
      const theirs = b.total[1] - b.count(1);
      const min = Math.floor(b.now / 60);
      const sec = String(Math.floor(b.now % 60)).padStart(2, '0');
      const e = el(
        'div',
        'slip',
        b.over === 'won'
          ? `<h2>The bridge is yours</h2><div>Taken in ${min}:${sec}. ${lost} of our men are down and ${cars} vehicles are lost. ${theirs} of theirs are out of it.</div>`
          : `<h2>The attack has failed</h2><div>${lost} of our men are down and ${cars} vehicles are lost. They still hold the old town.</div>`,
      );
      e.id = 'end';
      const again = el('button', '', 'Fight it again');
      again.onclick = () => location.reload();
      e.append(again);
      document.body.append(e);
    },
  };
  return self;
}

export function ready() {
  const b = document.querySelector<HTMLButtonElement>('#orders .go')!;
  b.textContent = 'Give the order';
  b.disabled = false;
}
