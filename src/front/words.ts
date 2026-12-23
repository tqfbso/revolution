// What things are called and what the radio says: recordings of this game's own (lines.ts) and those
// of the Brodna battle that fit.
import { SPOKEN } from '../command/radio';
import type { BuildingKind, UnitKind } from '../sim/front/kinds';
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
};
export const BUILDING: Record<BuildingKind, [name: string, what: string]> = {
  command: ['Command post', 'The heart of your army. Lose the last one and the war is lost.'],
  depot: [
    'Supply depot',
    'Lorries unload here. Put one near the places you hold and they earn more.',
  ],
  barracks: ['Barracks', 'Raises riflemen, machine gunners, rocket teams and engineers.'],
  motors: ['Motor pool', 'Builds carriers: quick, and their cannon is deadly to men.'],
  armour: ['Tank shed', 'Builds tanks. Needs a motor pool.'],
  forward: [
    'Forward post',
    'Lets you build around it, close to the fighting, and patches up the hurt.',
  ],
  mortars: ['Mortar pit', 'Gives you mortar fire and smoke anywhere within reach.'],
  drones: ['Drone post', 'Sends up a drone to show you what is there.'],
  bunker: ['Bunker', 'A machine gun behind thick walls. Strong against men, weak against tanks.'],
  gunpit: ['Anti-tank gun', 'Stops vehicles from far away. Men can get round it.'],
  sandbags: ['Sandbags', 'Cover for your men. Drag to lay a line of them.'],
  wire: ['Barbed wire', 'Slows men to a crawl. Drag to lay a line of it.'],
  pontoon: ['Floating bridge', 'A new way over the river, wherever you like.'],
};
export const UNIT: Record<UnitKind, [name: string, what: string]> = {
  rifle: ['Riflemen', 'Four soldiers. They take places and hold houses.'],
  gunner: ['Machine gunners', 'Two gunners who pin down anyone in front of them.'],
  rocket: ['Rocket team', 'Two soldiers who knock out tanks, best from a house.'],
  engineer: ['Engineers', 'Two builders. They also mend buildings and vehicles.'],
  ifv: ['Carrier', 'Quick, with a cannon that is deadly to men.'],
  tank: ['Tank', 'Breaks walls and everything behind them. Keep soldiers near it.'],
  lorry: ['Lorry', 'Fetches supplies from the places you hold, by itself.'],
};
export const FIRES = {
  he: ['Mortars', 'Nine rounds on one spot, six seconds after you ask.'],
  smoke: ['Smoke', 'A wall of smoke nobody can shoot through.'],
  eyes: [
    'Drone',
    'Flies out, circles a spot for half a minute and shows you everything around it.',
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
const both = (k: string) => [k, `${k}:1`, `${k}:2`, `${k}:3`];

export type Task = 'pick' | 'go' | 'run' | 'fight' | 'house' | 'mend';
/** What the soldier or crew at the head of those chosen says to an order. */
export function answer(task: Task, u: { id: number; kind: UnitKind; foot: boolean }): Said | null {
  const who = u.kind === 'engineer' ? 'eng' : u.foot ? ['one', 'two', 'three'][u.id % 3] : u.kind;
  const s = one(both(`${who}:${task}`)) ?? (task === 'pick' ? null : one(both(`${who}:go`)));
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
    case 'built':
      if (of === 'sandbags' || of === 'wire') return null;
      return one([`eng:${key}`], `${BUILDING[of as BuildingKind][0]} ready.`);
    case 'convoyhit':
      return one(['H:convoyhit', ...both('hq:convoyhit')]);
    case 'shot':
    case 'smokeshot':
      return one([`M:${what}`]);
    case 'hit':
    case 'kill':
    case 'lost':
      return one(both(`${of}:${what}`));
    case 'rocket':
      return one(of === 'tank' ? ['C:rocket', 'ifv:rocket'] : ['ifv:rocket', 'B:rocket']);
    case 'contact':
    case 'pinned':
    case 'down':
      return one(SOLDIERS.flatMap((w) => both(`${w}:${what}`)));
    default:
      return one(both(`hq:${key}`));
  }
}
