// What things are called and what the radio says: recordings of this game's own (lines.ts) and those
// of the Brodna battle that fit.
import { SPOKEN } from '../command/radio';
import { ARMIES, type Army } from '../sim/front/armies';
import { type BuildingKind, laid, type UnitKind, UNITS } from '../sim/front/kinds';
import { DART, HOWL, MINES, SALVAGE, TUNNEL } from '../sim/front/war';
import { LINES } from './lines';

export const PLACE: Record<string, string> = {
  south: 'the south bank',
  west: 'the west bank',
  works: 'the works',
  estate: 'the estate',
  old: 'the old bridge',
  square: 'the town square',
  cross: 'the bridgehead',
  junction: 'the crossroads',
  station: 'the station',
  riverside: 'the east quarter',
  westend: 'the west end',
  sawmill: 'the sawmill',
  castle: 'the castle',
  market: 'the market',
  ridge: 'the ridge',
  brewery: 'the brewery',
  lumber: 'the lumber yard',
  eastend: 'the east end',
  farm: 'the farm',
};
type Named = [name: string, what: string];
const BUILDING: Record<BuildingKind, Named> = {
  command: [
    'Command post',
    'Your headquarters. It trains engineers, buys lorries and takes in what they bring. If it falls, you lose the battle.',
  ],
  depot: [
    'Supply depot',
    'Build it near a place you hold: that place then yields half as much again, and its lorries have a shorter trip.',
  ],
  barracks: [
    'Barracks',
    'Trains riflemen, machine gunners, rocket teams and engineers. Most other buildings require one.',
  ],
  motors: [
    'Motor pool',
    'Builds carriers and anti-air guns, and repairs vehicles parked beside it.',
  ],
  armour: [
    'Tank shed',
    'Builds tanks, howitzers and mine clearers, and repairs vehicles parked beside it.',
  ],
  forward: [
    'Forward post',
    'Your base at the front. You can build around it, and it heals soldiers and repairs vehicles nearby.',
  ],
  mortars: [
    'Mortar pit',
    'Unlocks mortar strikes and smoke screens. With more pits, you can fire more often.',
  ],
  drones: [
    'Drone post',
    'Unlocks the recon drone, so you can look before you attack, and drone pilots at the barracks.',
  ],
  bunker: [
    'Bunker',
    "A machine gun behind thick walls. Stops infantry. Can't hurt tanks. While it stands in a place you hold, the enemy can't capture it.",
  ],
  gunpit: [
    'Anti-tank gun',
    'Hits tanks and carriers from long range. Like a bunker, it keeps a place yours while it stands.',
  ],
  jammer: [
    'Jammer',
    `Enemy drones that come within ${DART.jam / 1000} m lose their signal and fall. Put one by your base and one by your tanks.`,
  ],
  sandbags: ['Sandbags', 'Cover for your soldiers. Drag to build a line.'],
  wire: ['Barbed wire', 'Slows all infantry to a crawl, yours too. Drag to build a line.'],
  mines: [
    'Mines',
    'Blow up enemy vehicles. Hidden until one goes off, and harmless to infantry and your own side. Drag to lay a belt across a road.',
  ],
  pontoon: [
    'Pontoon bridge',
    'A floating bridge. Cross the river where the enemy is weak. It can be sunk.',
  ],
};
const UNIT: Record<UnitKind, Named> = {
  rifle: [
    'Riflemen',
    "Six soldiers. Cheap, and good at capturing places and holding houses. Can't hurt armour.",
  ],
  gunner: [
    'Machine gunners',
    "Three gunners. They outrange riflemen and pin infantry down. Can't hurt armour.",
  ],
  rocket: [
    'Rocket team',
    'Three soldiers who destroy tanks and carriers. Their range is short, so hide them in houses.',
  ],
  pilot: [
    'Drone pilots',
    `Two soldiers who fly attack drones into tanks, carriers and guns up to ${UNITS.pilot.reach / 1000} m away. Jammers, anti-air guns, carriers and rifle fire bring drones down.`,
  ],
  engineer: [
    'Engineers',
    'Two builders. They put up your base, repair damaged buildings and dig up enemy mines you right-click. More engineers build faster.',
  ],
  ifv: [
    'Carrier',
    'Fast and armoured. Its cannon tears up infantry and shoots down drones, but barely scratches a tank.',
  ],
  flak: [
    'Anti-air gun',
    `Shoots down enemy drones within ${DART.guns / 1000} m, recon drones too, and tears up infantry in the open. Can't stop tanks, so keep it behind yours.`,
  ],
  howitzer: [
    'Howitzer',
    `Shells anything your side can see up to ${UNITS.howitzer.reach / 1000} m away, over houses too. Helpless closer than ${HOWL.near / 1000} m. Each salvo shows the enemy where it stands, so keep moving it.`,
  ],
  tank: [
    'Tank',
    'Your heaviest gun, against armour, buildings and infantry. Send riflemen with it to deal with rocket teams.',
  ],
  plough: [
    'Mine clearer',
    `A tank with a plough. Finds mines within ${MINES.plough / 1000} m and digs them up. Send it ahead of your tanks. Tough, but it carries no gun.`,
  ],
  lorry: [
    'Lorry',
    'An investment: it goes to one of your places by itself, and that place yields half as much again. Pays for itself in about three minutes.',
  ],
  // Nobody else has these.
  sniper: ['Marksmen', ''],
  crawler: ['Crawler bomb', ''],
};
/** How a number of them is written: `1 tank`, `3 tanks`. */
const COUNTED: Record<UnitKind, [one: string, many: string]> = {
  rifle: ['rifleman', 'riflemen'],
  gunner: ['machine gunner', 'machine gunners'],
  rocket: ['rocket soldier', 'rocket soldiers'],
  pilot: ['drone pilot', 'drone pilots'],
  engineer: ['engineer', 'engineers'],
  ifv: ['carrier', 'carriers'],
  flak: ['anti-air gun', 'anti-air guns'],
  tank: ['tank', 'tanks'],
  howitzer: ['howitzer', 'howitzers'],
  plough: ['mine clearer', 'mine clearers'],
  lorry: ['lorry', 'lorries'],
  sniper: ['marksman', 'marksmen'],
  crawler: ['crawler bomb', 'crawler bombs'],
};

const metres = (mm: number) => `${mm / 1000} m`;
const { units: theirs } = ARMIES.rebel;
/** What each army calls its buildings and units, and what it says of them. */
export const WORDS: Record<
  Army,
  {
    building: Record<BuildingKind, Named>;
    unit: Record<UnitKind, Named>;
    counted: Record<UnitKind, [one: string, many: string]>;
  }
> = {
  regular: { building: BUILDING, unit: UNIT, counted: COUNTED },
  rebel: {
    building: {
      ...BUILDING,
      command: [
        'Command post',
        'Your headquarters, and the mouth of every tunnel you dig. It trains sappers, buys lorries and takes in what they bring. If it falls, you lose the battle.',
      ],
      depot: [
        'Supply cache',
        'Put it near a place you hold: that place then yields half as much again, and its lorries have a shorter trip.',
      ],
      barracks: [
        'Safe house',
        'Trains fighters, gunners, rocket teams, marksmen and sappers. Most other buildings require one.',
      ],
      motors: [
        'Workshop',
        'Builds pickups, gun trucks, rocket trucks and crawler bombs, and repairs vehicles parked beside it.',
      ],
      forward: [
        'Tunnel',
        `Dig it anywhere, ${metres(TUNNEL.clear)} or more from their command post. Your soldiers walk underground from one mouth to another by themselves, unseen. It heals them, and you can build around it.`,
      ],
      drones: [
        'Drone post',
        'Unlocks the recon drone, so you can look before you attack, drone pilots at the safe house and crawler bombs at the workshop.',
      ],
      bunker: [
        'Gun nest',
        "A machine gun behind sandbags and logs. Cheap and quick. Stops infantry. Can't hurt tanks. While it stands in a place you hold, the enemy can't capture it.",
      ],
    },
    unit: {
      ...UNIT,
      rifle: [
        'Fighters',
        'Seven for the price of six. Hidden while they hold still, and hit hardest from hiding. Throw petrol bombs at vehicles close by. Weak against machine guns in the open.',
      ],
      gunner: [
        'Machine gunners',
        "Three gunners. They pin infantry down, best from a house or a wood. Can't hurt armour.",
      ],
      rocket: [
        'Rocket team',
        'Three soldiers with rockets. Let tanks come close: from hiding they hit more often, and from the side or behind they hurt most.',
      ],
      sniper: [
        'Marksmen',
        `Two who kill single soldiers from ${metres(theirs.sniper.reach)}, machine gunners and rocket soldiers first. Hidden while they hold still. Helpless up close, and against vehicles.`,
      ],
      pilot: [
        'Drone pilots',
        `Two soldiers who fly attack drones on a long wire, up to ${metres(theirs.pilot.reach)}. Jammers can't stop them. Anti-air guns, carriers and rifle fire can.`,
      ],
      engineer: [
        'Sappers',
        `Two builders. They dig tunnels, repair, take up mines, and get wrecked enemy vehicles going again: they do it by themselves within ${metres(SALVAGE.far)}, or right-click near one.`,
      ],
      ifv: [
        'Pickup',
        'Very fast, with a heavy machine gun. Good against infantry and drones, and for taking places far off. No armour: rifles can stop it.',
      ],
      flak: [
        'Gun truck',
        `A lorry with twin anti-air guns. Tears up infantry and carriers, and shoots down drones within ${metres(DART.guns)}. No armour, so shoot from a corner and drive on.`,
      ],
      howitzer: [
        'Rocket truck',
        `Twelve rockets on one stretch of ground, up to ${metres(theirs.howitzer.reach)} away. They scatter, so aim at crowds and buildings. Slow to load, and each salvo shows where it stands.`,
      ],
      crawler: [
        'Crawler bomb',
        `A small tracked robot full of explosives. Send it at a tank, a gun or a bunker: it goes off beside it. Rifle fire stops it, and it is gone after one use.`,
      ],
      lorry: [
        'Lorry',
        'An investment: it goes to one of your places by itself, and that place yields half as much again. Pays for itself in about three minutes.',
      ],
    },
    counted: {
      ...COUNTED,
      rifle: ['fighter', 'fighters'],
      engineer: ['sapper', 'sappers'],
      ifv: ['pickup', 'pickups'],
      flak: ['gun truck', 'gun trucks'],
      howitzer: ['rocket truck', 'rocket trucks'],
    },
  },
};
export const counted = (n: number, kind: UnitKind, army: Army) =>
  `${n} ${WORDS[army].counted[kind][n === 1 ? 0 : 1]}`;
/** What has to stand first, on a card and beside the pointer. */
export const requires = (kind: BuildingKind, army: Army) =>
  `Requires a ${WORDS[army].building[kind][0].toLowerCase()}`;
export const FIRES = {
  he: [
    'Mortar strike',
    'Nine shells on one spot, about six seconds after you call. They hit your own soldiers too.',
  ],
  smoke: ['Smoke screen', 'Nobody can see or shoot through it. Use it to cover an attack.'],
  eyes: [
    'Recon drone',
    'Circles a spot for half a minute and reveals enemy buildings, vehicles and anyone outdoors.',
  ],
} as const;

export interface Said {
  key: string;
  text: string;
  /** one voice, a little higher or lower for each soldier */
  rate?: number;
}
const TEXT: Record<string, string> = { ...SPOKEN, ...LINES };
/** The last time each line was heard, counted in lines: the one unheard for longest comes next. */
const heard = new Map<string, number>();
let count = 0;
function one(keys: string[], text = ''): Said | null {
  const l = keys.filter((k) => TEXT[k]);
  if (!l.length) return text ? { key: '', text } : null;
  const ago = (k: string) => (heard.get(k) ?? -9) + Math.random() * 1.5;
  const key = l.map((k) => [ago(k), k] as const).sort((a, b) => a[0] - b[0])[0][1];
  heard.set(key, ++count);
  return { key, text: TEXT[key] };
}
/** what a battle for two is about now (goal.ts has it for the screen) */
const GOAL: Record<string, string> = {
  banks: 'Clear your side of the river.',
  bridge: 'Take the bridgehead, both of you.',
  wings: 'Take the old bridge and the crossroads.',
  square: 'Take the town square together.',
  station: 'Take the station together, and hold it.',
  post: 'Their command post is all that is left. Destroy it.',
};
const both = (k: string) => [k, ...[1, 2, 3, 4, 5].map((n) => `${k}:${n}`)];

export type Task = 'pick' | 'go' | 'run' | 'fight' | 'house' | 'mend';
const SOLDIERS: Record<Army, string[]> = {
  regular: ['one', 'two', 'three'],
  rebel: ['four', 'five'],
};
/** What the soldier or crew at the head of those chosen says to an order. */
export function answer(
  task: Task,
  u: { id: number; kind: UnitKind; foot: boolean; army: Army },
): Said | null {
  const rebel = u.army === 'rebel';
  const foot = SOLDIERS[u.army][u.id % SOLDIERS[u.army].length];
  const who = u.foot ? (u.kind === 'engineer' && !rebel ? 'eng' : foot) : rebel ? 'crew' : u.kind;
  const own =
    u.kind === 'pilot' && !rebel
      ? one(both(`pilot:${task}`))
      : rebel && u.kind === 'howitzer'
        ? one(both(`howl:${task}`))
        : null;
  const s = own ?? one(both(`${who}:${task}`)) ?? (task === 'pick' ? null : one(both(`${who}:go`)));
  return s && { ...s, rate: 0.95 + ((u.id * 7) % 11) * 0.01 };
}

/** The Rebels' drivers have one voice, whatever they drive. A tank killed by a drone pilot is his. */
const REBEL: Record<string, string[]> = {
  hit: ['crew:hit'],
  lost: ['crew:lost'],
  kill: ['crew:kill'],
  flak: ['crew:down'],
  howitzer: ['howl:found'],
  rocket: ['crew:hit'],
  flanked: ['crew:hit'],
};
/** Turns what the rules say into words, or null if it is not worth the net. */
export function report(key: string, army: Army = 'regular'): Said | null {
  if (army === 'regular') return ofArmy(key, army);
  const [what] = key.split(':');
  const own = one([...both(`reb:${key}`), ...(REBEL[what] ?? []).flatMap(both)]);
  if (own) return own;
  // What the Rebels have no recording of is read, not said by the Army.
  const s = ofArmy(key, army);
  return s && !/^(four|five):/.test(s.key) ? { ...s, key: '' } : s;
}
function ofArmy(key: string, army: Army): Said | null {
  const [what, of] = key.split(':');
  switch (what) {
    case 'took':
      return one([`H:${key}`, `hq:${key}`], `We have ${PLACE[of]}.`);
    case 'gone':
      return one([`H:${key}`, `hq:${key}`], `They have taken ${PLACE[of]}.`);
    case 'goal':
      return one(of === 'hold' ? ['hq:losing:cross'] : [], `New goal. ${GOAL[of]}`);
    case 'reached':
      return one([], 'Goal reached. Supplies and new soldiers are on the way.');
    case 'grip':
      return one(both('hq:grip'), 'We have the town. Hold on to it.');
    case 'gripped':
      return one(both('hq:gripped'), 'They have most of the town. Take something back!');
    case 'slipped':
      return one(both('hq:slipped'), 'We have lost our grip on the town.');
    case 'broke':
      return one(both('hq:broke'), 'That broke their grip on the town.');
    case 'nearly':
      return one(both('hq:nearly'), 'One more minute. Hold on!');
    case 'lastminute':
      return one(both('hq:lastminute'), 'One minute left. Take a place back, now!');
    case 'reserves':
      return one(both('hq:reserves'), 'The last reserves are on the road to you.');
    case 'theirreserves':
      return one(both('hq:theirreserves'), 'They are sending in their last reserves.');
    case 'open':
      return one(both(`hq:${key}`));
    case 'enough':
      return one(both('hq:enough'), 'That is enough of them. Every one more helps.');
    case 'lasttrips':
      return one(both('hq:lasttrips'), 'Two minutes left. Last trips now.');
    case 'onair':
      return one(both('hq:onair'), 'The castle is ours. We are on the air.');
    case 'halfway':
      return one(both('hq:halfway'), 'Half of it is out. They have heard it too.');
    case 'wongoal':
      return of === 'people'
        ? one(both('hq:wongoal:people'), 'They are out. Fall back to the hills.')
        : one(both('hq:wongoal:stay'), 'The whole country has heard it.');
    case 'lostgoal':
      return one(both('hq:lostgoal'), 'Time is up. We could not get them all out.');
    case 'held':
      return one(both('hq:held'), 'The town is ours.');
    case 'lostheld':
      return one(both('hq:lostheld'), 'The town is theirs.');
    case 'losing':
      return one([`hq:${key}`], `The enemy is taking ${PLACE[of]}!`);
    case 'built':
      if (laid(of as BuildingKind)) return null;
      return one([`eng:${key}`], `${WORDS[army].building[of as BuildingKind][0]} ready.`);
    case 'launch':
      return one(both('pilot:launch'));
    case 'close':
      return one(['hq:basehit:2']);
    case 'convoyhit':
      return one(['H:convoyhit', ...both('hq:convoyhit')]);
    case 'shot':
    case 'smokeshot':
      return one([`M:${what}`]);
    case 'flak':
    case 'howitzer':
    case 'plough':
      return one(both(key));
    case 'hit':
    case 'kill':
    case 'lost':
      return one(both(`${of}:${what}`));
    case 'rocket':
      return one(of === 'tank' ? ['C:rocket', 'ifv:rocket'] : ['ifv:rocket', 'B:rocket']);
    case 'flanked':
      return one(both('tank:flanked'));
    case 'contact':
    case 'fallback':
    case 'grenade':
    case 'pinned':
    case 'down':
      return one(SOLDIERS[army].flatMap((w) => both(`${w}:${what}`)));
    default:
      return one(both(`hq:${key}`));
  }
}
