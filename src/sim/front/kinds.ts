// Everything that can be raised or built, and its numbers. Lengths in mm, times in ticks (20 a
// second), prices in supplies and fuel, `room` is what one takes of the size of an army.
import { BARN_, CHURCH_, CIVIC_, FLATS_, GARAGES_, HALL_, HOUSE_, TOWNHOUSE_ } from './styles';

const s = (seconds: number) => seconds * 20;

export type UnitKind =
  | 'rifle'
  | 'gunner'
  | 'rocket'
  | 'pilot'
  | 'engineer'
  | 'ifv'
  | 'flak'
  | 'tank'
  | 'howitzer'
  | 'plough'
  | 'lorry'
  | 'sniper'
  | 'crawler';
export type BuildingKind =
  | 'command'
  | 'depot'
  | 'barracks'
  | 'motors'
  | 'armour'
  | 'forward'
  | 'mortars'
  | 'drones'
  | 'bunker'
  | 'gunpit'
  | 'jammer'
  | 'sandbags'
  | 'wire'
  | 'mines'
  | 'pontoon';

export interface UnitSpec {
  foot: boolean;
  hp: number;
  /** mm a second: in a hurry, and on a march */
  run: number;
  walk: number;
  /** how far it shoots */
  reach: number;
  /** what it is worth in a fight, for the enemy commander */
  worth: number;
  room: number;
  /** how many come out for one price */
  n: number;
  supplies: number;
  fuel: number;
  time: number;
  /** what has to stand, besides the building it comes out of */
  needs?: BuildingKind;
  /** a vehicle without armour: rifles and machine guns do it harm */
  soft?: boolean;
  /** what its shots do to a vehicle, in % of what such shots do */
  bite?: number;
  /** its salvos, if they are not those of a howitzer */
  salvo?: Salvo;
  /** drones that hang on a thread of glass: no jammer stops them */
  wired?: boolean;
}
/** Shells that come down out of sight of whoever sends them. */
export interface Salvo {
  /** how near is too near; how far apart they fall, and how far they fly in a tick */
  near: number;
  wide: number;
  pace: number;
  /** rounds of a salvo, and the ticks between them as they leave and as they come down */
  rounds: number;
  gap: number;
  fall: number;
  /** ticks to the next salvo: least and most */
  wait: readonly [number, number];
  /** ticks for which each round gives it away */
  shown: number;
  /** how heavy each is */
  what: 'he' | 'heavy';
}

export const UNITS: Record<UnitKind, UnitSpec> = {
  rifle: {
    foot: true,
    hp: 100,
    run: 4300,
    walk: 3300,
    reach: 210000,
    worth: 10,
    room: 1,
    n: 6,
    supplies: 100,
    fuel: 0,
    time: s(14),
  },
  gunner: {
    foot: true,
    hp: 100,
    run: 4000,
    walk: 3200,
    reach: 280000,
    worth: 20,
    room: 1,
    n: 3,
    supplies: 90,
    fuel: 0,
    time: s(14),
  },
  rocket: {
    foot: true,
    hp: 100,
    run: 4000,
    walk: 3200,
    reach: 190000,
    worth: 20,
    room: 1,
    n: 3,
    supplies: 120,
    fuel: 0,
    time: s(16),
  },
  pilot: {
    foot: true,
    hp: 100,
    run: 4000,
    walk: 3200,
    reach: 420000,
    worth: 30,
    room: 1,
    n: 2,
    supplies: 180,
    fuel: 0,
    time: s(18),
    needs: 'drones',
  },
  engineer: {
    foot: true,
    hp: 100,
    run: 4200,
    walk: 3300,
    reach: 130000,
    worth: 4,
    room: 1,
    n: 2,
    supplies: 80,
    fuel: 0,
    time: s(12),
  },
  ifv: {
    foot: false,
    hp: 160,
    run: 8200,
    walk: 6400,
    reach: 300000,
    worth: 70,
    room: 3,
    n: 1,
    supplies: 200,
    fuel: 40,
    time: s(26),
  },
  flak: {
    foot: false,
    hp: 150,
    run: 8600,
    walk: 6400,
    reach: 260000,
    worth: 80,
    room: 3,
    n: 1,
    supplies: 220,
    fuel: 40,
    time: s(28),
  },
  tank: {
    foot: false,
    hp: 380,
    run: 7200,
    walk: 5400,
    reach: 360000,
    worth: 160,
    room: 4,
    n: 1,
    supplies: 340,
    fuel: 100,
    time: s(42),
  },
  howitzer: {
    foot: false,
    hp: 150,
    run: 7600,
    walk: 5800,
    reach: 550000,
    worth: 110,
    room: 4,
    n: 1,
    supplies: 380,
    fuel: 120,
    time: s(46),
  },
  plough: {
    foot: false,
    hp: 420,
    run: 6200,
    walk: 5000,
    reach: 0,
    worth: 20,
    room: 3,
    n: 1,
    supplies: 260,
    fuel: 60,
    time: s(32),
  },
  lorry: {
    foot: false,
    hp: 70,
    run: 9000,
    walk: 9000,
    reach: 0,
    worth: 5,
    room: 0,
    n: 1,
    supplies: 150,
    fuel: 0,
    time: s(14),
  },
  // The Rebels' own: see armies.ts.
  sniper: {
    foot: true,
    hp: 80,
    run: 4000,
    walk: 3200,
    reach: 380000,
    worth: 30,
    room: 1,
    n: 2,
    supplies: 150,
    fuel: 0,
    time: s(18),
  },
  crawler: {
    foot: false,
    hp: 60,
    run: 5600,
    walk: 4800,
    reach: 0,
    worth: 30,
    room: 1,
    n: 1,
    supplies: 110,
    fuel: 5,
    time: s(18),
    needs: 'drones',
    soft: true,
  },
};

export interface BuildingSpec {
  /** half across and half deep; the front is ahead */
  hw: number;
  hl: number;
  hp: number;
  supplies: number;
  fuel: number;
  /** work for one engineer */
  time: number;
  /** what has to stand before it can be begun */
  needs: BuildingKind | null;
  trains: UnitKind[];
  /** how far from it others may be built, 0 for none */
  zone: number;
  /** stops people, vehicles and sight */
  solid: boolean;
  /** kinds of house it can be set up in, and the least floor space, in m2 with all floors */
  inside: number[];
  space: number;
}

export const HALF_PRICE = 2;

export const BUILDINGS: Record<BuildingKind, BuildingSpec> = {
  command: {
    hw: 8000,
    hl: 12000,
    hp: 3600,
    supplies: 900,
    fuel: 0,
    time: s(150),
    needs: null,
    trains: ['engineer', 'lorry'],
    zone: 120000,
    solid: true,
    inside: [CIVIC_, FLATS_, HALL_],
    space: 700,
  },
  depot: {
    hw: 9000,
    hl: 8000,
    hp: 1500,
    supplies: 220,
    fuel: 0,
    time: s(44),
    needs: null,
    trains: ['lorry'],
    zone: 80000,
    solid: true,
    inside: [HALL_, BARN_, CIVIC_],
    space: 200,
  },
  barracks: {
    hw: 6000,
    hl: 9000,
    hp: 1200,
    supplies: 200,
    fuel: 0,
    time: s(40),
    needs: null,
    trains: ['rifle', 'gunner', 'rocket', 'pilot', 'engineer'],
    zone: 40000,
    solid: true,
    inside: [FLATS_, CIVIC_, TOWNHOUSE_],
    space: 260,
  },
  motors: {
    hw: 9000,
    hl: 10000,
    hp: 1700,
    supplies: 320,
    fuel: 0,
    time: s(56),
    needs: 'barracks',
    trains: ['ifv', 'flak'],
    zone: 40000,
    solid: true,
    inside: [HALL_, GARAGES_],
    space: 220,
  },
  armour: {
    hw: 10000,
    hl: 13000,
    hp: 2200,
    supplies: 500,
    fuel: 60,
    time: s(80),
    needs: 'motors',
    trains: ['tank', 'howitzer', 'plough'],
    zone: 40000,
    solid: true,
    inside: [HALL_],
    space: 500,
  },
  forward: {
    hw: 5000,
    hl: 5000,
    hp: 800,
    supplies: 150,
    fuel: 0,
    time: s(28),
    needs: 'barracks',
    trains: [],
    zone: 80000,
    solid: true,
    inside: [HOUSE_, TOWNHOUSE_, CIVIC_, FLATS_],
    space: 90,
  },
  mortars: {
    hw: 5000,
    hl: 5000,
    hp: 900,
    supplies: 240,
    fuel: 0,
    time: s(36),
    needs: 'barracks',
    trains: [],
    zone: 0,
    solid: false,
    inside: [],
    space: 0,
  },
  drones: {
    hw: 4000,
    hl: 4000,
    hp: 700,
    supplies: 200,
    fuel: 20,
    time: s(34),
    needs: 'barracks',
    trains: [],
    zone: 0,
    solid: true,
    inside: [CHURCH_, FLATS_, CIVIC_, TOWNHOUSE_],
    space: 90,
  },
  bunker: {
    hw: 3000,
    hl: 3000,
    hp: 1100,
    supplies: 110,
    fuel: 0,
    time: s(26),
    needs: 'barracks',
    trains: [],
    zone: 0,
    solid: true,
    inside: [HOUSE_, TOWNHOUSE_, FLATS_, CIVIC_, BARN_, CHURCH_],
    space: 50,
  },
  gunpit: {
    hw: 4000,
    hl: 4000,
    hp: 700,
    supplies: 210,
    fuel: 0,
    time: s(32),
    needs: 'barracks',
    trains: [],
    zone: 0,
    solid: false,
    inside: [],
    space: 0,
  },
  jammer: {
    hw: 3000,
    hl: 3000,
    hp: 650,
    supplies: 140,
    fuel: 0,
    time: s(26),
    needs: 'barracks',
    trains: [],
    zone: 0,
    solid: true,
    inside: [],
    space: 0,
  },
  sandbags: {
    hw: 3000,
    hl: 500,
    hp: 260,
    supplies: 8,
    fuel: 0,
    time: s(4),
    needs: null,
    trains: [],
    zone: 0,
    solid: false,
    inside: [],
    space: 0,
  },
  wire: {
    hw: 3000,
    hl: 700,
    hp: 90,
    supplies: 6,
    fuel: 0,
    time: s(3),
    needs: null,
    trains: [],
    zone: 0,
    solid: false,
    inside: [],
    space: 0,
  },
  // Its hp are its charges, `MINES.charge` to each.
  mines: {
    hw: 3000,
    hl: 2300,
    hp: 400,
    supplies: 20,
    fuel: 0,
    time: s(6),
    needs: 'barracks',
    trains: [],
    zone: 0,
    solid: false,
    inside: [],
    space: 0,
  },
  pontoon: {
    hw: 3000,
    hl: 4000,
    hp: 1400,
    supplies: 350,
    fuel: 0,
    time: s(80),
    needs: 'barracks',
    trains: [],
    zone: 0,
    solid: false,
    inside: [],
    space: 0,
  },
};
/** Laid by the length, by dragging: not a building to defend, to report or to go for. */
export const laid = (kind: BuildingKind) =>
  kind === 'sandbags' || kind === 'wire' || kind === 'mines';
export const KINDS = Object.keys(BUILDINGS) as BuildingKind[];
export const UNIT_KINDS = Object.keys(UNITS) as UnitKind[];
