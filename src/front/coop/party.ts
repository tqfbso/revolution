// Playing with friends, as the player sees it: the invitation on the first sheet, the sheet of
// somebody who was invited, and in the battle who is here, where they look and what they point at.
import type { Level } from '../../sim/front/commander';
import type { Armies } from '../../sim/front/armies';
import type { Mission } from '../../sim/front/missions';
import type { MapKey } from '../../sim/front/places';
import { plain, STORY } from '../campaign/story';
import { model } from '../model/model';
import { joinRoom, openRoom } from './link';
import {
  called,
  type Guesting,
  guesting,
  type Host,
  hosting,
  type Joined,
  type Team,
} from './team';
import { clean, NAME, PLAYERS } from './wire';

declare const __BUILD__: string;

/** one colour for each player, none of them that of an army */
export const SEAT = [0xd9b65e, 0x8fbf8a, 0xb99ad0, 0x7fc4c4];
const css = (i: number) => `#${SEAT[i].toString(16)}`;

const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text = '',
  cls = '',
): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (text) e.textContent = text;
  if (cls) e.className = cls;
  return e;
};
const read = (store: Storage, key: string) => {
  try {
    return store.getItem(key) ?? '';
  } catch {
    return '';
  }
};
const keep = (store: Storage, key: string, v: string) => {
  try {
    store.setItem(key, v);
  } catch {
    // Not remembered, then.
  }
};
/** Writes the armies into the address of the page, or that it is the regular one on both sides. */
export function enlisted(u: URL, armies: Armies | undefined) {
  u.searchParams.delete('army');
  u.searchParams.delete('enemy');
  if (armies) {
    u.searchParams.set('army', armies[0]);
    u.searchParams.set('enemy', armies[1]);
  }
}
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';
const random = (n: number) =>
  Array.from(crypto.getRandomValues(new Uint32Array(n)), (v) => LETTERS[v % LETTERS.length]).join(
    '',
  );
const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

const nameField = (onName: (name: string) => void) => {
  const label = el('label', 'Your name', 'name');
  const input = el('input');
  input.maxLength = NAME;
  input.autocomplete = 'off';
  input.value = clean(read(localStorage, 'velna.name'));
  input.addEventListener('input', () => {
    const v = clean(input.value);
    keep(localStorage, 'velna.name', v);
    onName(v);
  });
  label.append(input);
  return { label, input };
};

const roster = (into: HTMLElement, t: Pick<Team, 'seats' | 'you'>) => {
  into.replaceChildren(
    ...t.seats.map((s, i) => {
      const p = el('p', '', s.here ? 'who' : 'who away');
      const dot = el('i');
      dot.style.background = css(i);
      p.append(dot, called(t.seats, i) + (i === t.you ? ' (you)' : ''));
      return p;
    }),
  );
};

const invitation = (id: string) => {
  const u = new URL(location.href);
  const [net, map, army, enemy] = ['net', 'map', 'army', 'enemy'].map((k) => u.searchParams.get(k));
  u.hash = u.search = '';
  u.searchParams.set('join', id);
  if (map) u.searchParams.set('map', map);
  // Saves whoever comes a second loading.
  if (army) u.searchParams.set('army', army);
  if (enemy) u.searchParams.set('enemy', enemy);
  if (net) u.searchParams.set('net', net);
  return u.href;
};
const copier = (link: string, field?: HTMLInputElement) => {
  const b = el('button', 'Copy link');
  b.addEventListener('click', () => {
    const said = (t: string) => {
      b.textContent = t;
      setTimeout(() => (b.textContent = 'Copy link'), 2500);
    };
    const byHand = () => {
      if (!field) return void prompt('Copy this link', link);
      field.select();
      said('Press copy');
    };
    if (!navigator.clipboard) return byHand();
    navigator.clipboard.writeText(link).then(() => said('Copied'), byHand);
  });
  return b;
};

/** The room of this browser. The link stays the same, so friends can keep it for next time. */
async function open(admit: Host['admit']): Promise<string> {
  let id = read(localStorage, 'velna.room');
  if (!/^velna-[a-z0-9]{10}$/.test(id))
    keep(localStorage, 'velna.room', (id = `velna-${random(10)}`));
  for (let i = 0; ; i++)
    try {
      const room = await openRoom(id);
      room.onLink = admit;
      return id;
    } catch (e) {
      if ((e as { type?: string }).type !== 'unavailable-id' || i > 5) throw e;
      // The page just left may still hold it for a moment; another tab holds it for good.
      if (i > 2) id = `velna-${random(10)}`;
      else await wait(1500);
    }
}

/**
 * The friends box on the first sheet. `onHost`: from now on this is a shared battle.
 */
export function friendsBox(
  sheet: HTMLElement,
  o: {
    seed: number;
    map: MapKey;
    level: Level;
    armies?: Armies;
    mission: () => Mission | null;
    duo: () => boolean;
    again: boolean;
    kept: boolean;
    onHost: (h: Host) => void;
  },
) {
  const box = el('div', '', 'friends');
  const ask = el('button', 'Play with friends', 'ask');
  box.append(ask);
  sheet.querySelector('.acts')!.append(box);
  /** whether it is the saved battle they are invited to */
  const same = () => sheet.classList.contains('same');
  const go = async () => {
    box.classList.add('open');
    const field = nameField((v) => (h.name = v));
    const h = hosting({
      build: __BUILD__,
      match: random(12),
      seed: o.seed,
      map: o.map,
      armies: o.armies,
      mission: o.mission(),
      duo: o.duo(),
      name: clean(field.input.value),
    });
    h.level = o.level;
    const text = el('p', 'Opening your battle to friends…');
    box.replaceChildren(text);
    let id: string;
    try {
      id = await open(h.admit);
    } catch {
      text.textContent =
        "Can't connect to the meeting point for friends. Check your internet connection, then try again.";
      ask.textContent = 'Try again';
      box.append(ask);
      return;
    }
    // A reload, or another battle, opens the room again.
    const u = new URL(location.href);
    u.searchParams.set('friends', '');
    history.replaceState(null, '', u);
    const link = invitation(id);
    const row = el('div', '', 'link');
    const shown = el('input');
    shown.readOnly = true;
    shown.value = link;
    shown.setAttribute('aria-label', 'Invitation link');
    shown.addEventListener('focus', () => shown.select());
    row.append(shown, copier(link, shown));
    const list = el('div', '', 'list');
    box.replaceChildren(text, row, field.label, list);
    const paint = () => {
      text.textContent = o.duo()
        ? "Send this link to your friend. They open it in a browser on a computer, and they're in. You each lead your own base and army. A third and a fourth friend can join too, and help one of you."
        : `Send this link to up to ${PLAYERS - 1} friends. They open it in a browser on a computer, and they're in. You share one base and one army.`;
      roster(list, h);
      const n = h.seats.length;
      list.append(
        el(
          'p',
          n > 1
            ? `Everyone here? ${same() ? 'Continue' : 'Start'} the battle.`
            : 'Waiting for friends. They can also join later.',
          'soft',
        ),
      );
      if (!sheet.querySelector('.kept .on')) return;
      const other = el(
        'button',
        same() ? 'Start a new battle' : 'Continue the saved battle',
        'other',
      );
      other.addEventListener('click', () => {
        sheet.classList.toggle('same');
        paint();
      });
      list.append(other);
    };
    h.onChange = paint;
    paint();
    o.onHost(h);
  };
  ask.addEventListener('click', () => {
    sheet.classList.remove('same');
    void go();
  });
  sheet.classList.toggle('same', o.kept);
  if (o.again) void go();
  /** Opens the box for the saved battle, unless it is open; says whether it was not. */
  return () => {
    if (box.classList.contains('open')) return false;
    sheet.classList.add('same');
    void go();
    return true;
  };
}
/** The next page goes straight into the room again: the friend has begun another battle there. */
export function comeBack() {
  keep(sessionStorage, 'velna.in', new URLSearchParams(location.search).get('join') ?? '');
  location.reload();
}

/** The sheet of somebody who opened an invitation. */
export function guestSheet(
  room: string,
  map: MapKey,
  armies: Armies | undefined,
  onRoom: (g: Guesting, r: Joined) => void,
) {
  const s = el('div', '', 'sheet');
  s.id = 'sheet';
  const words = el('div', '', 'words');
  const title = el('h1', 'The');
  title.append(el('br'), 'Velna');
  const what = el('p', 'A friend has invited you. You fight on the same side.', 'soft');
  words.append(title, what);
  const box = el('div', '', 'friends open');
  const field = nameField(() => {});
  const list = el('div', '', 'list');
  const go = el('button', 'Join battle', 'go');
  const status = el('p', '', 'soft');
  box.append(field.label, list, status);
  words.append(box, go);
  s.append(words);
  document.body.append(s);
  const town = model(s, map);
  field.input.focus();
  const join = () => {
    let id = read(sessionStorage, 'velna.me');
    if (!id) keep(sessionStorage, 'velna.me', (id = random(12)));
    const g = guesting({
      build: __BUILD__,
      id,
      name: clean(field.input.value),
      dial: () => joinRoom(room),
    });
    go.disabled = true;
    field.input.disabled = true;
    let in_ = false;
    const paint = () => {
      if (g.refused === 'build') {
        g.onChange = () => {};
        g.alone();
        go.textContent = 'Reload the page';
        go.disabled = false;
        go.onclick = () => location.reload();
        status.textContent =
          'You and your friend have different versions of the game. Both reload the page, then join again.';
        return;
      }
      if (g.refused === 'full') go.textContent = 'The battle is full. Trying again';
      else if (g.line === 'lost') {
        go.textContent = 'Looking for your friend';
        status.textContent = 'Your friend needs to have the game open. This page keeps trying.';
      } else {
        roster(list, g);
        const b = g.room?.mission?.battle;
        if (g.room)
          what.textContent = g.room.duo
            ? 'A battle for two. You lead your own base and army, your friend leads the other. There is one goal at a time for both of you, and the screen always says what it is.'
            : 'You fight on the same side, and everyone can command the whole army.';
        status.textContent = b ? `Campaign: ${plain(STORY[b].title)}` : '';
        go.textContent = g.room?.live
          ? 'Loading the battlefield'
          : `Waiting for ${called(g.seats, 0)} to start`;
        if (g.room && (g.room.map !== map || String(g.room.armies) !== String(armies))) {
          // The friend has chosen another place or army: this page has loaded the wrong one.
          g.onChange = () => {};
          g.alone();
          keep(sessionStorage, 'velna.in', room);
          const u = new URL(location.href);
          u.searchParams.set('map', g.room.map);
          enlisted(u, g.room.armies);
          return location.replace(u);
        }
        if (g.room && g.ready && !in_) {
          in_ = true;
          onRoom(g, g.room);
        }
      }
    };
    g.onChange = paint;
    paint();
    beatWith(g);
  };
  go.onclick = join;
  field.input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !go.disabled) join();
  });
  // Sent here from another map: the name is given and the button pressed already.
  if (read(sessionStorage, 'velna.in') === room) {
    keep(sessionStorage, 'velna.in', '');
    join();
  }
  return town;
}

/** Keeps the lines alive. */
export function beatWith(t: Team) {
  t.tend(performance.now());
  setInterval(() => t.tend(performance.now()), 1000);
}

export interface Eyes {
  /** where to look */
  to(x: number, z: number): void;
  say(text: string): void;
}

/** In the battle: who is here. */
export function partyPanel(t: Team, mini: HTMLElement, o: Eyes) {
  const panel = el('div', '', 'cap');
  panel.id = 'party';
  const list = el('div');
  const foot = el('div', '', 'foot');
  panel.append(list, foot);
  document.body.append(panel);
  const views = SEAT.map((_, i) => {
    const v = el('div', '', 'view');
    v.style.borderColor = css(i);
    v.style.display = 'none';
    mini.append(v);
    return v;
  });
  const id = new URLSearchParams(location.search).get('join') ?? read(localStorage, 'velna.room');
  const copy = copier(invitation(id));
  const solo = el('button', 'Play on alone');
  solo.addEventListener('click', () => (t as Guesting).alone());
  const back = el('button', 'Rejoin');
  back.addEventListener('click', () => location.reload());
  let was = t.seats.map((s) => s.here);
  const paint = () => {
    roster(list, t);
    [...list.children].forEach((p, i) =>
      p.addEventListener('click', () => {
        const l = t.looks[i];
        if (l) o.to(l.x / 1000, l.z / 1000);
      }),
    );
    t.seats.forEach((s, i) => {
      if (i === t.you || t.line !== 'open' || !!was[i] === s.here) return;
      const name = called(t.seats, i);
      o.say(
        s.here ? `${name} joined the battle.` : `${name} left. The same link brings them back.`,
      );
    });
    if (t.line === 'open') was = t.seats.map((s) => s.here);
    foot.replaceChildren();
    panel.classList.toggle('bad', t.line === 'lost' || t.odd >= 0);
    if (t.line === 'lost')
      foot.append(el('p', `Connection to ${called(t.seats, 0)} lost. Reconnecting…`), solo);
    else if (t.odd >= 0) foot.append(el('p', 'Your battle no longer matches the others.'), back);
    else if (t.line === 'alone') foot.append(el('p', 'You play on alone.'), back);
    else foot.append(copy);
  };
  t.onChange = paint;
  paint();
  return {
    /** The others on the small map; `half`: metres from its middle to its edge. */
    step(half: number) {
      views.forEach((v, i) => {
        const l = i === t.you ? null : t.looks[i];
        v.style.display = l ? '' : 'none';
        if (!l) return;
        v.style.left = `${50 + (l.x / 1000 / half) * 50}%`;
        v.style.top = `${50 + (l.z / 1000 / half) * 50}%`;
      });
    },
  };
}
export type { Host, Team };
