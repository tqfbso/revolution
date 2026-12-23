// What things are called and what the radio says. Lines with a recording are spoken in the voices of
// the Brodna battle; the others are only written.
import { line, SPOKEN } from '../command/radio';
import type { Who } from '../command/play';
import type { BuildingKind, UnitKind } from '../sim/front/kinds';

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
  eyes: ['Drone', 'Shows you everything around a spot for half a minute.'],
} as const;

const pick = <T>(l: readonly T[]): T => l[Math.floor(Math.random() * l.length)];
const recorded = (what: string, who: readonly Who[]) =>
  who.filter((k) => SPOKEN[`${k}:${what}`]).map((k) => `${k}:${what}`);

export interface Said {
  key: string;
  text: string;
}
let before = '';
/** One of several recordings of the same news, and not the one heard last. */
function one(keys: string[], text = ''): Said | null {
  const rest = keys.filter((k) => k !== before);
  const key = pick(rest.length ? rest : keys);
  if (!key) return text ? { key: '', text } : null;
  before = key;
  const [who, ...what] = key.split(':');
  return { key, text: line(who as Who, what.join(':')) };
}
const FOOT: Who[] = ['A', 'B', 'D', 'E'];
const WHEELS: Who[] = ['C', 'F'];

export const answer = (task: 'attack' | 'support' | 'hold', wheels: boolean) =>
  one(recorded(`roger:${task}`, wheels ? WHEELS : FOOT));

/** Turns what the rules say into words, or null if it is not worth the net. */
export function report(key: string): Said | null {
  const [what, of] = key.split(':');
  if (what === 'took' || what === 'gone') {
    const k = `H:${key}`;
    if (SPOKEN[k]) return { key: k, text: SPOKEN[k] };
    return {
      key: '',
      text:
        what === 'took'
          ? `Brigade. We have ${PLACE[of]}.`
          : `Brigade. They have taken ${PLACE[of]}.`,
    };
  }
  if (what === 'built') {
    if (of === 'sandbags' || of === 'wire') return null;
    return { key: '', text: `Engineers. ${BUILDING[of as BuildingKind][0]} ready.` };
  }
  switch (what) {
    case 'convoyhit':
      return one(['H:convoyhit']);
    case 'hit':
      return one(recorded('hit', ['D', 'F']));
    case 'lost':
      return one(recorded('lost', ['A', 'B', 'C', 'D', 'F']));
    case 'rocket':
      return one(recorded('rocket', ['A', 'B', 'C']));
    case 'kill':
      return one(['C:kill']);
    case 'shot':
      return one(['M:shot']);
    case 'smokeshot':
      return one(['M:smokeshot']);
    case 'basehit':
      return { key: '', text: 'Brigade. Our base is under fire.' };
    case 'baselost':
      return { key: '', text: 'Brigade. We have lost a building.' };
    case 'won':
      return { key: '', text: 'Brigade. Their command post is gone. The town is ours.' };
    case 'lostwar':
      return one(['H:lost']);
  }
  return null;
}
