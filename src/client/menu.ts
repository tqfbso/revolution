import { chapters, chapterLink } from '../sim/campaign';
import './dawn.css';
// The screens before a battle (decision 127): the main menu, the new battle screen where
// the map, the armies, the time, the weather and the opponent are chosen, the settings and
// how to play. Plain DOM over a picture of the game: nothing of the battle is built until
// one is asked for, and a battle is asked for by loading the page again with its choices in
// the address, exactly as the links and the test flags always did.
import { FACTIONS, factionByName } from '../sim/factions';
import { MAPS, mapInfo } from '../sim/map';
import { DEFAULT_MAP, HEARTLAND, LARGE_MAPS } from '../sim/size';
import { REMASTER } from './remaster';
import { FREE_MAP, MATCH_KEYS, matchFromParams, matchToParams } from './setup';
import { esc } from './wire';

declare const __BUILD__: string;

/** The version this build is, shown on the main menu. Bump it with each milestone. */
export const VERSION = HEARTLAND ? '0.1' : '1.5';

/** What's new, newest first: one short entry per milestone, in plain words. */
const RELEASES: { version: string; notes: string[] }[] = [
  ...(HEARTLAND
    ? [
        {
          version: 'Heartland 0.1',
          notes: [
            'One real battlefield, four kilometres on a side: a river town in Bohemia with its 3,200 buildings, roads, railway, fields and woods where they truly stand. Five crossings, ten flags.',
            'Armies of hundreds. The fight starts with a battalion on each side and grows into the hundreds.',
            'Real distances. Tanks open fire at two hundred metres and more, missiles reach further, and fire loses its bite with range.',
            'Troops have nerve. Under fire they go to ground, then break and run for cover, and rally out of danger. Win by breaking them, not only by killing them.',
            'The whole land is on your map from the start. Only the enemy is hidden.',
            'Two ways to win: hold seven of the ten flags for seven minutes, or take the enemy headquarters.',
          ],
        },
      ]
    : REMASTER
      ? [
          {
            version: 'Remastered',
            notes: [
              'The same game, rules, maps and opponents, with the units, bases, houses, trees, light, gunfire and sounds of The Velna.',
              'Houses are holed where they are hit and come down in their own dust. Shells leave holes in the ground.',
              'Soldiers and crews answer over the radio when you pick them or send them.',
              'No team colours painted on units. The rings and marks say whose they are.',
            ],
          },
        ]
      : []),
  {
    version: '2.0',
    notes: [
      'Three best-of-three operations, reserve columns and a planning map with 90 seconds of history.',
      'Dynamic dawn lighting and animated district markers.',
    ],
  },
  {
    version: '0.9',
    notes: [
      'Open ground kills: tank rounds, missiles and helicopter rockets burst among men in the open and throw them. Ruins, trenches and walls protect. Every rifle squad has a machine gun that pins infantry caught in the open.',
      'The main menu shows night battles from the game itself, three pictures in turn.',
      'Menus: a main menu, a New battle screen for the map, armies, time, weather and opponent, plus settings and how to play.',
      'A glass battle screen with a commander board: every commander and its orders in one list.',
      'Co-op with friends: two to four of you command one army against the computer, with one link for everyone.',
      'Versus: red against blue, with up to two players a side and no computer.',
      'Night battles, rain, fog and snow. At night gunfire and flares light the ground.',
      'Free-for-all: three or four armies on the four corners map, each fighting for itself.',
      'A European city map: a cathedral square, a station, a park and a motorway round it.',
      'Helicopters and paratroopers: trucks build a helipad for the helicopters, a barracks holds the paratroopers, and J drops them.',
      'Way points: Shift and right click queue the next place, and trucks build a list of buildings in order.',
      'See-through buildings (Y), close up, so you can see the street you are looking at.',
    ],
  },
];

/** What in the address asks for a battle: any of these and the menu is skipped. */
const BATTLE_KEYS = ['chapter', 'play', 'join', 'coop', ...MATCH_KEYS.filter((k) => k !== 'seed')];

export function wantsMenu(params: URLSearchParams): boolean {
  return !BATTLE_KEYS.some((k) => params.has(k));
}

/** The address without a battle in it: the test flags (renderer, fog, shadows…) stay. */
function carried(params: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(params);
  for (const k of BATTLE_KEYS) next.delete(k);
  return next;
}

/** Leave the battle for the main menu. */
export function toMenu(params: URLSearchParams): void {
  const next = carried(params).toString();
  location.href = `${location.origin}${location.pathname}${next ? `?${next}` : ''}`;
}

/** The battle just fought, for the main menu's corner. */
export interface LastBattle {
  label: string;
  won: boolean;
  time: string;
}

export function saveLastBattle(last: LastBattle): void {
  try {
    localStorage.setItem('revolution.last', JSON.stringify(last));
  } catch {
    // not remembered
  }
}

type Mode = 'skirmish' | 'coop' | 'versus';
type Choice = readonly [value: string, label: string, note?: string];

interface Setup {
  map: string;
  armies: string;
  time: string;
  weather: string;
  ai: string;
  army: string;
  foe: string;
  /** The map's layout number: terrain, blocks and heights grow from it. */
  seed: string;
}

const DEFAULTS: Setup = {
  map: DEFAULT_MAP,
  armies: '2',
  time: 'day',
  weather: 'clear',
  ai: 'easy',
  army: 'nato',
  foe: 'russia',
  seed: '',
};

/** A fresh layout number, short enough to read out to a friend. */
function rollSeed(): string {
  return String(1 + Math.floor(Math.random() * 9999));
}

// Heartland has the one battlefield it is about; the first game keeps the ones it had.
const MAP_CHOICES: Choice[] = MAPS.filter((m) => LARGE_MAPS.includes(m.id) === HEARTLAND).map(
  (m) => [m.id, m.name, m.blurb],
);
/** Where the choices of the last battle are kept: both games may live on one site. */
const SAVED_SETUP = HEARTLAND
  ? 'heartland.setup'
  : REMASTER
    ? 'remaster.setup'
    : 'revolution.setup';
const ARMIES: Choice[] = [
  ['2', 'Two', 'You against one computer.'],
  [
    '3',
    'Three',
    'Free-for-all on the four corners map: every army for itself, the computers fight each other too.',
  ],
  [
    '4',
    'Four',
    'Free-for-all on the four corners map: every army for itself, the computers fight each other too.',
  ],
];
const TIMES: Choice[] = [
  ['day', 'Day'],
  [
    'night',
    'Night',
    'Troops see six tenths as far. Gunfire, burning wrecks and flares (I) light what is near them.',
  ],
];
const WEATHERS: Choice[] = [
  ['clear', 'Clear'],
  ['rain', 'Rain', 'Everyone sees 85% as far. No dust.'],
  ['fog', 'Fog', 'Everyone sees 55% as far, scouts and drones included.'],
  ['snow', 'Snow', 'Everyone sees 80% as far. No dust.'],
];
const OPPONENTS: Choice[] = [
  ['recruit', 'Recruit'],
  ['easy', 'Easy'],
  ['normal', 'Normal'],
  ['hard', 'Hard'],
  ['off', 'None', 'No computer: an empty battlefield to try things on.'],
];
const POWERS: Choice[] = [
  ['nato', 'Western alliance'],
  ['russia', 'Russia'],
  ['china', 'China'],
  ['rebels', 'Rebels'],
];
const GRAPHICS: Choice[] = [
  ['low', 'Low'],
  ['normal', 'Normal'],
  ['high', 'High'],
];
const VOLUMES: Choice[] = [
  ['0', 'Off'],
  ['0.35', 'Quiet'],
  ['0.7', 'Normal'],
  ['1', 'Loud'],
];
const SPEEDS: Choice[] = [
  ['1', '1x'],
  ['0.75', '0.75x', 'The whole game a little slower.'],
];
const ON_OFF: Choice[] = [
  ['0', 'Off'],
  [
    '1',
    'On',
    'Fades the buildings between you and the street you look at. Y switches it in a battle.',
  ],
];

const read = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string): void => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // not remembered
  }
};

/** A row of choices, one of them taken. */
function seg(name: string, label: string, choices: Choice[], value: string): string {
  const taken = choices.find((c) => c[0] === value);
  let note = taken?.[2] ?? '';
  if ((name === 'army' || name === 'foe') && value !== 'none') {
    note = FACTIONS[factionByName(value)].line;
  }
  return (
    `<div class="opt"><span>${label}</span><div class="seg">` +
    choices
      .map(
        ([v, text]) =>
          `<button data-set="${name}" data-v="${v}"${v === value ? ' class="on"' : ''}>${text}</button>`,
      )
      .join('') +
    `</div>${note ? `<p>${note}</p>` : ''}</div>`
  );
}

function backdrop() {
  const el = document.createElement('div');
  el.className = HEARTLAND ? 'backdrop heartland' : 'backdrop';
  el.innerHTML =
    '<i class="on"></i>' +
    Array.from(
      { length: 36 },
      (_, k) =>
        `<span style="left:${(k * 37) % 100}%;animation-delay:-${k * 0.83}s;animation-duration:${7 + (k % 9)}s"></span>`,
    ).join('');
  return el;
}

const ACTIONS = [
  ['campaign', 'Campaign', 'M4 21V4L12 2L20 4V12L12 10L4 12'],
  ['skirmish', 'Skirmish', 'M3 3L7 4L20 17M15 19L21 13M21 3L17 4L4 17M9 19L3 13'],
  [
    'coop',
    'Co-op',
    'M2 20V18Q2 13 8 13T14 18V20M8 4A3 3 0 1 0 8.1 4M15 4A3 3 0 0 1 15 10M16 13Q22 13 22 19',
  ],
  ['versus', 'Versus', 'M2 7H19L15 3M22 17H5L9 21'],
  ['gallery', 'Model gallery', 'M12 2L22 7V17L12 22L2 17V7ZM2 7L12 12L22 7M12 12V22'],
  ['settings', 'Settings', 'M3 6H8M12 6H21M3 17H13M17 17H21M8 3V9H12V3ZM13 14V20H17V14Z'],
  ['howto', 'How to play', 'M12 6Q7 3 2 5V19Q7 17 12 20Q17 17 22 19V5Q17 3 12 6V20'],
  ['news', "What's new", 'M3 4H21V20H3ZM7 9H17M7 14H13'],
];

/** The campaign is fought on the maps of the first game. */
const actions = ACTIONS.filter(([id]) => !HEARTLAND || id !== 'campaign');

function campaign() {
  return (
    '<div class="brief"><small>REVOLUTION &nbsp; / &nbsp; SOLO CAMPAIGN</small><h1>City of Ash</h1><p>You command red. Win two fronts or destroy the enemy HQ. After first contact, the side with more ground units inside the ring earns a second of control each second. Ties freeze the clock.</p>' +
    chapters
      .map(
        (ch, i) =>
          `<button data-chapter="${i}"><small>0${i + 1} &nbsp; / &nbsp; ${ch.place} &nbsp; · &nbsp; ${ch.conditions}</small><strong>${ch.name} ${read('rev.fronts.' + i) ? '✓' : ''}</strong>${ch.brief}<b>${ch.goal} SEC &nbsp; →</b></button>`,
      )
      .join('') +
    '<p>Call reserves from the left panel. Other flags boost reserve income. Drag to select, right click to move. Tab opens the planning map. F2 gives you a cinematic view.</p><button data-go="home">← Back</button></div>'
  );
}
export function openMenu(params: URLSearchParams): void {
  const root = document.createElement('div');
  root.className = 'screen shots home';
  document.body.append(root);
  const shots = backdrop();

  const setup: Setup = { ...DEFAULTS };
  try {
    const saved = JSON.parse(read(SAVED_SETUP) ?? '{}') as Partial<Setup>;
    for (const k of Object.keys(DEFAULTS) as (keyof Setup)[]) {
      if (typeof saved[k] === 'string') setup[k] = saved[k];
    }
  } catch {
    // the defaults, then
  }
  let view: 'campaign' | 'home' | 'setup' | 'settings' | 'howto' | 'news' = 'home';
  let mode: Mode = 'skirmish';

  const start = (): void => {
    write(SAVED_SETUP, JSON.stringify(setup));
    // The choices as a Match (decision 140), written into the address the battle loads
    // with: the same reading and writing as every link and test flag goes through.
    const asked = new URLSearchParams({
      ...setup,
      armies: mode === 'versus' ? '2' : setup.armies,
      seed: params.get('seed') ?? (/^-?\d{1,9}$/.test(setup.seed) ? setup.seed : '1'),
    });
    const next = matchToParams(matchFromParams(asked), carried(params));
    if (mode === 'skirmish') next.set('play', '1');
    else {
      next.set('coop', 'host');
      try {
        sessionStorage.setItem('revolution.coop.mode', mode === 'versus' ? 'versus' : 'coop');
      } catch {
        // the lobby asks again
      }
    }
    location.search = next.toString();
  };

  const home = (): string => {
    let last = '';
    try {
      const l = JSON.parse(read('revolution.last') ?? 'null') as LastBattle | null;
      if (l && typeof l.label === 'string') {
        last =
          `<div class="pill last"><span>Last battle</span><b>${esc(l.label)}</b>` +
          `<span style="color:${l.won ? 'var(--good)' : 'var(--bad)'}">${l.won ? 'Victory' : 'Defeat'} in ${esc(l.time)}</span></div>`;
      }
    } catch {
      // no last battle
    }
    return (
      `<div class="identity"><small><em></em> REAL-TIME STRATEGY</small><h1>REVOLUTION</h1>${HEARTLAND ? '<h2>HEARTLAND</h2>' : REMASTER ? '<h2>REMASTERED</h2>' : ''}</div><nav>` +
      actions
        .map(
          ([id, label, path]) =>
            `<button data-go="${id}"><svg viewBox="0 0 24 24"><path d="${path}"/></svg>${label}${id === 'campaign' ? '<span>›</span>' : ''}</button>`,
        )
        .join('') +
      `</nav><div class="corner">V${VERSION} &nbsp; / &nbsp; BUILD ${__BUILD__}</div>${last}`
    );
  };

  const battle = (): string => {
    const free = setup.armies !== '2' && mode !== 'versus';
    const title =
      mode === 'skirmish' ? 'New battle' : mode === 'coop' ? 'Co-op with friends' : 'Versus';
    let left = seg('map', 'Map', MAP_CHOICES, free ? FREE_MAP : setup.map);
    if (mode !== 'versus' && !HEARTLAND) left += seg('armies', 'Armies', ARMIES, setup.armies);
    left +=
      seg('time', 'Time', TIMES, setup.time) + seg('weather', 'Weather', WEATHERS, setup.weather);
    let right =
      seg('army', mode === 'versus' ? 'Red army' : 'Your army', POWERS, setup.army) +
      seg('foe', mode === 'versus' ? 'Blue army' : 'Enemy', POWERS, setup.foe);
    if (free && setup.foe !== 'none') {
      right += `<p class="small">The third and fourth armies take the powers that follow the enemy's.</p>`;
    }
    if (mode !== 'versus') right += seg('ai', 'Opponent', OPPONENTS, setup.ai);
    if (!HEARTLAND)
      right +=
        `<div class="opt"><span>Layout</span><div class="seg seed">` +
        `<input data-seed type="text" inputmode="numeric" maxlength="6" value="${esc(setup.seed)}" aria-label="Layout number">` +
        `<button data-go="reroll">Randomise</button></div>` +
        `<p>The same number gives the same ground, blocks and heights: tell a friend to fight on yours.</p></div>`;
    if (mode === 'coop') {
      right += `<p class="small">Two to four of you command one army against the computer. The next screen gives you one link to send to everyone.</p>`;
    } else if (mode === 'versus') {
      right += `<p class="small">Red against blue, no computer. Players on the same side share its army. The next screen gives you one link to send to everyone, and everyone picks a side there.</p>`;
    }
    return (
      `<div class="top"><h1>${title}</h1><span>Esc to go back</span></div>` +
      `<div class="cols2"><div class="col">${left}</div><div class="col">${right}</div></div>` +
      `<div class="bar"><button data-go="home">Back</button>` +
      `<button class="go" data-go="start">${mode === 'skirmish' ? 'Start the battle' : 'Open the lobby'}</button></div>`
    );
  };

  const settings = (): string => {
    const quality = read('revolution.quality');
    const volume = Number(read('revolution.volume') ?? 0.7);
    const nearest = VOLUMES.map((v) => v[0]).reduce((a, b) =>
      Math.abs(Number(b) - volume) < Math.abs(Number(a) - volume) ? b : a,
    );
    return (
      `<div class="top"><h1>Settings</h1><span>Esc to go back</span></div>` +
      `<div class="cols2"><div class="col">` +
      seg(
        'quality',
        'Graphics',
        GRAPHICS,
        quality === 'low' || quality === 'high' ? quality : 'normal',
      ) +
      `<p class="small">If the game stutters, try Low first. The game also lowers its own detail when the frame rate drops.</p>` +
      seg('volume', 'Sound', VOLUMES, nearest) +
      `</div><div class="col">` +
      seg('speed', 'Game speed', SPEEDS, read('revolution.speed') === '0.75' ? '0.75' : '1') +
      seg(
        'seeThrough',
        'See through buildings',
        ON_OFF,
        read('revolution.seeThrough') === '1' ? '1' : '0',
      ) +
      `</div></div><div class="bar"><button data-go="home">Back</button></div>`
    );
  };

  const howto = (): string => {
    const text = (document.getElementById('help')?.innerHTML ?? '')
      .split(/<br\s*\/?>/)
      .map((p) => p.trim())
      .filter((p) => p !== '')
      .map((p) => `<p>${p}</p>`)
      .join('');
    return (
      `<div class="top"><h1>How to play</h1><span>Esc to go back · F1 shows this during a battle</span></div>` +
      `<div class="text">${text}</div><div class="bar"><button data-go="home">Back</button></div>`
    );
  };

  const news = (): string => {
    const releases = RELEASES.map(
      (r) =>
        `<h2>Version ${r.version}</h2><ul>` +
        r.notes.map((n) => `<li>${n}</li>`).join('') +
        `</ul>`,
    ).join('');
    return (
      `<div class="top"><h1>What's new</h1><span>Esc to go back</span></div>` +
      `<div class="text">${releases}</div><div class="bar"><button data-go="home">Back</button></div>`
    );
  };

  const render = (): void => {
    root.className = `screen shots${view === 'home' ? ' home' : ''}`;
    root.innerHTML =
      view === 'home'
        ? home()
        : view === 'campaign'
          ? campaign()
          : view === 'setup'
            ? battle()
            : view === 'settings'
              ? settings()
              : view === 'news'
                ? news()
                : howto();
    // The same node goes back in: the picture that was showing still is.
    root.prepend(shots);
    root.scrollTop = 0;
    root.querySelector<HTMLElement>('[autofocus]')?.focus();
  };

  root.addEventListener('click', (e) => {
    const button = (e.target as HTMLElement).closest('button');
    if (!button || button.disabled) return;
    const go = button.dataset.go;
    if (go === 'gallery') {
      location.search = '?gallery=1';
      return;
    }
    const set = button.dataset.set;
    const v = button.dataset.v ?? '';
    if (button.dataset.chapter) {
      location.search = chapterLink(Number(button.dataset.chapter));
      return;
    }
    if (go === 'campaign') {
      view = 'campaign';
      render();
      return;
    }
    if (go === 'start') {
      start();
      return;
    }
    if (go === 'skirmish' || go === 'coop' || go === 'versus') {
      mode = go;
      view = 'setup';
      // A new layout each time you sit down to a battle, unless you type one in.
      setup.seed = rollSeed();
    } else if (go === 'reroll') {
      setup.seed = rollSeed();
    } else if (go === 'home' || go === 'settings' || go === 'howto' || go === 'news') view = go;
    else if (set === 'quality') {
      write('revolution.quality', v);
      // The address would overrule the choice.
      params.delete('quality');
    } else if (set === 'volume' || set === 'speed' || set === 'seeThrough') {
      write(`revolution.${set}`, v);
    } else if (set && set in setup) {
      setup[set as keyof Setup] = v;
      // Three or four armies fight on the four corners; another map is for two.
      if (set === 'map' && (mapInfo(v)?.armies ?? 2) < 3) setup.armies = '2';
    }
    const top = root.scrollTop;
    render();
    if (set) root.scrollTop = top;
  });
  root.addEventListener('input', (e) => {
    const box = e.target as HTMLInputElement;
    if (!box.matches('[data-seed]')) return;
    box.value = box.value.replace(/[^0-9]/g, '');
    setup.seed = box.value;
  });
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape' && view !== 'home') {
      view = 'home';
      render();
    } else if (
      e.code === 'Enter' &&
      view === 'setup' &&
      !(e.target as HTMLElement).closest('button')
    ) {
      start();
    }
  });
  render();
}
