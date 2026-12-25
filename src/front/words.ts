// What things are called and what the radio says: recordings of this game's own (lines.ts) and those
// of the Brodna battle that fit.
import { SPOKEN } from '../command/radio';
import { type BuildingKind, laid, type UnitKind, UNITS } from '../sim/front/kinds';
import { DART, HOWL, MINES } from '../sim/front/war';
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
export const BUILDING: Record<BuildingKind, [name: string, what: string]> = {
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
export const UNIT: Record<UnitKind, [name: string, what: string]> = {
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
};
export const counted = (n: number, kind: UnitKind) => `${n} ${COUNTED[kind][n === 1 ? 0 : 1]}`;
/** What has to stand first, on a card and beside the pointer. */
export const requires = (kind: BuildingKind) => `Requires a ${BUILDING[kind][0].toLowerCase()}`;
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
const both = (k: string) => [k, ...[1, 2, 3, 4, 5].map((n) => `${k}:${n}`)];

export type Task = 'pick' | 'go' | 'run' | 'fight' | 'house' | 'mend';
/** What the soldier or crew at the head of those chosen says to an order. */
export function answer(task: Task, u: { id: number; kind: UnitKind; foot: boolean }): Said | null {
  const who = u.kind === 'engineer' ? 'eng' : u.foot ? ['one', 'two', 'three'][u.id % 3] : u.kind;
  const own = u.kind === 'pilot' ? one(both(`pilot:${task}`)) : null;
  const s = own ?? one(both(`${who}:${task}`)) ?? (task === 'pick' ? null : one(both(`${who}:go`)));
  return s && { ...s, rate: 0.95 + ((u.id * 7) % 11) * 0.01 };
}

const SOLDIERS = ['one', 'two', 'three'];
/** Turns what the rules say into words, or null if it is not worth the net. */
export function report(key: string): Said | null {
  const [what, of] = key.split(':');
  switch (what) {
    case 'took':
      return one([`H:${key}`, `hq:${key}`], `We have ${PLACE[of]}.`);
    case 'gone':
      return one([`H:${key}`, `hq:${key}`], `They have taken ${PLACE[of]}.`);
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
      return one([`eng:${key}`], `${BUILDING[of as BuildingKind][0]} ready.`);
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
      return one(SOLDIERS.flatMap((w) => both(`${w}:${what}`)));
    default:
      return one(both(`hq:${key}`));
  }
}
