// The armies of the Velna. Each has its own table of units and buildings and its own ways of
// fighting. They share the names of kinds, because a kind is what somebody does (a 'rifle' takes
// places, an 'ifv' is the light vehicle with a gun): so orders, saved battles, the enemy commander
// and the screen work for all of them. A third army is one more entry here, its plan in
// commander.ts, its words in src/front/words.ts and its models.
import {
  type BuildingKind,
  BUILDINGS,
  type BuildingSpec,
  KINDS,
  type UnitKind,
  UNITS,
  type UnitSpec,
} from './kinds';

const s = (seconds: number) => seconds * 20;

export type Army = 'regular' | 'rebel';
type Men = Partial<Record<UnitKind, number>>;

export interface ArmySpec {
  units: Record<UnitKind, UnitSpec>;
  /** A building may have other prices, strength and uses in another army, but not another size:
   * the ground, the models and the screen go by the size of its kind. */
  buildings: Record<BuildingKind, BuildingSpec>;
  /** what it can build, in the order of the cards */
  builds: readonly BuildingKind[];
  /** who is there when a battle begins */
  start: Men;
  /** its last reserves, given what the regular army would get */
  relief(r: Men): Men;
  /** Its people keep out of sight: whoever holds still is seen only from close by, waits until
   * the others are near, and hits better with the first shots. */
  hides: boolean;
  /** Its forward posts and command posts are the mouths of tunnels, and it may dig one anywhere. */
  tunnels: boolean;
  /** Takes what is left in wrecks, and its engineers get enemy vehicles going again. */
  salvage: boolean;
  /** Its riflemen throw petrol bombs at vehicles close by. */
  bottles: boolean;
}

const foot = { hp: 80 };
const REBEL_UNITS: Record<UnitKind, UnitSpec> = {
  ...UNITS,
  rifle: { ...UNITS.rifle, ...foot, run: 4500, walk: 3400, reach: 170000, worth: 8, n: 8 },
  gunner: { ...UNITS.gunner, ...foot, reach: 250000, worth: 17 },
  rocket: { ...UNITS.rocket, ...foot, reach: 130000, worth: 16, supplies: 90, bite: 85 },
  pilot: { ...UNITS.pilot, ...foot, reach: 300000, supplies: 160, wired: true },
  engineer: { ...UNITS.engineer, ...foot, supplies: 70 },
  ifv: {
    ...UNITS.ifv,
    hp: 90,
    run: 10800,
    walk: 7600,
    reach: 260000,
    worth: 38,
    room: 2,
    supplies: 110,
    fuel: 10,
    time: s(17),
    soft: true,
    bite: 60,
  },
  flak: {
    ...UNITS.flak,
    hp: 120,
    run: 8200,
    walk: 6400,
    reach: 240000,
    worth: 60,
    supplies: 170,
    fuel: 20,
    time: s(24),
    soft: true,
  },
  howitzer: {
    ...UNITS.howitzer,
    hp: 90,
    run: 8600,
    walk: 6400,
    reach: 480000,
    worth: 80,
    room: 3,
    supplies: 220,
    fuel: 40,
    time: s(34),
    needs: 'mortars',
    soft: true,
    salvo: {
      near: 120000,
      wide: 30000,
      pace: 6500,
      rounds: 12,
      gap: 8,
      fall: 6,
      wait: [s(48), s(58)],
      shown: s(9),
      what: 'he',
    },
  },
  lorry: { ...UNITS.lorry, supplies: 120 },
};

const build = (kind: BuildingKind, o: Partial<BuildingSpec>): BuildingSpec => ({
  ...BUILDINGS[kind],
  ...o,
});
const REBEL_BUILDINGS: Record<BuildingKind, BuildingSpec> = {
  ...BUILDINGS,
  command: build('command', { hp: 3200 }),
  depot: build('depot', { hp: 1000, supplies: 160, time: s(30) }),
  barracks: build('barracks', {
    hp: 900,
    supplies: 150,
    time: s(28),
    trains: ['rifle', 'gunner', 'rocket', 'sniper', 'pilot', 'engineer'],
  }),
  motors: build('motors', {
    hp: 1200,
    supplies: 240,
    time: s(40),
    trains: ['ifv', 'flak', 'howitzer', 'crawler'],
  }),
  forward: build('forward', { hp: 600, supplies: 120, time: s(24) }),
  mortars: build('mortars', { hp: 700, supplies: 200, time: s(28) }),
  drones: build('drones', { hp: 600, supplies: 160, fuel: 10, time: s(26) }),
  bunker: build('bunker', { hp: 700, supplies: 80, time: s(18) }),
  sandbags: build('sandbags', { supplies: 6 }),
  mines: build('mines', { supplies: 14, time: s(4) }),
};

export const ARMIES: Record<Army, ArmySpec> = {
  regular: {
    units: UNITS,
    buildings: BUILDINGS,
    builds: KINDS.filter((k) => k !== 'command'),
    start: { engineer: 4, rifle: 8, ifv: 1 },
    relief: (r) => r,
    hides: false,
    tunnels: false,
    salvage: false,
    bottles: false,
  },
  rebel: {
    units: REBEL_UNITS,
    buildings: REBEL_BUILDINGS,
    builds: [
      'depot',
      'barracks',
      'motors',
      'forward',
      'mortars',
      'drones',
      'bunker',
      'sandbags',
      'mines',
    ],
    start: { engineer: 4, rifle: 12, sniper: 2, ifv: 1 },
    // No tanks come: more people and pickups in their place.
    relief: (r) => ({
      ifv: (r.ifv ?? 0) + (r.tank ?? 0),
      rifle: (r.rifle ?? 0) + 8 * (r.tank ?? 0),
      gunner: r.gunner,
      rocket: (r.rocket ?? 0) + 2 * (r.tank ?? 0),
    }),
    hides: true,
    tunnels: true,
    salvage: true,
    bottles: true,
  },
};
export const ARMY_KEYS = Object.keys(ARMIES) as Army[];
export const isArmy = (v: unknown): v is Army => v === 'regular' || v === 'rebel';
export type Armies = [Army, Army];
/** The armies of both sides out of something that was sent, saved or typed; null if it is not that. */
export const readArmies = (v: unknown): Armies | null =>
  Array.isArray(v) && v.length === 2 && v.every(isArmy) ? [v[0] as Army, v[1] as Army] : null;
/** Can not be built by an army at all. */
export const never = (army: Army, kind: BuildingKind) =>
  kind !== 'command' && !ARMIES[army].builds.includes(kind);
