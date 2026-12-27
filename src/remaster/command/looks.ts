// What each house of a town looks like. The survey only says where a house stands, how big it is,
// how many floors it has and what sort of house it is; its shape, roof and colours are chosen here
// from those numbers, its seed and what stands round it, so any town in the same format gets a town
// of its own. Nothing here may touch the rules: only the picture asks for it.
//
// A town file can name its own landmarks, as pairs of a building's number in the file and one of
// the makes below: "landmarks": [[12, "keep", 30], [40, "townhall"]]. A tower's height in metres, up
// to its battlements or eaves, may follow.
import {
  ASHLAR,
  blend,
  BOARDS,
  BRICKS,
  CLAD,
  hash,
  PAN,
  PANELS,
  PLAIN,
  PLASTER,
  RIBS,
  SEAMS,
  SLATES,
  STRIPS,
  TIMBER,
} from './shell';
import {
  apart,
  bayOf,
  fitted,
  type Front,
  HOME,
  LOWS,
  MODERN,
  SECOND,
  TOWN,
  TRIMS,
  unlike,
  windows,
} from './fronts';
import {
  BARN,
  CHURCH,
  CIVIC,
  FLATS,
  GARAGES,
  HALL,
  HOUSE,
  LAND,
  SHED,
  TOWNHOUSE,
  type House,
  type Town,
} from './town';

export type Make =
  /** the old town */
  | 'row' // eaves to the street
  | 'gabled' // a gable to the street, plain, stepped or curved
  | 'mansard'
  | 'tenement' // taller, with a parapet and balconies
  | 'infill' // a flat-roofed shop or office of the 1970s
  | 'turret' // a corner house with a round tower at its corner
  /** where people live */
  | 'cottage'
  | 'villa' // a hipped roof
  | 'cube' // two square floors under a low or flat roof
  | 'modern' // white walls, dark roof, sun panels
  | 'chalet' // a wooden upper floor under a wide roof
  | 'annex' // a lean-to against another house
  | 'panel' // a block of concrete panels
  | 'walkup' // an older, lower block with a hipped roof
  /** what a town needs */
  | 'palace'
  | 'school'
  | 'office'
  | 'market' // one large floor under a flat roof
  | 'sports' // the same under a curved one
  | 'pavilion'
  /** work */
  | 'works' // a plain hall under a low gable
  | 'saw' // a sawtooth roof
  | 'monitor' // a raised strip of windows along the ridge
  | 'vault'
  | 'mill' // tall and of brick
  | 'silo'
  | 'barn'
  | 'garages'
  | 'hut'
  /** landmarks */
  | 'church' // an onion tower
  | 'spire' // a pointed one
  | 'townhall'
  | 'station'
  | 'watertower'
  | 'keep' // a square stone tower
  | 'round'; // a round one

export type Roof = 'gable' | 'hip' | 'mansard' | 'barrel' | 'flat' | 'mono' | 'saw' | 'none';

export interface Look {
  make: Make;
  /** the ridge runs across the long side instead of along it */
  turned: boolean;
  /** Which wall looks on the street, in the frame the house is drawn in: one of its long walls,
   * w = 1 or -1, or one of its ends, l = 1 or -1. */
  front: { w: number; l: number };
  /** walls joined to the next house: ends at -l and +l, sides at -w and +w */
  joined: [boolean, boolean, boolean, boolean];
  floors: number;
  floorH: number;
  /** eaves above the ground, and ridge above the eaves */
  h: number;
  roof: number;
  form: Roof;
  /** an end wall that stands up past the roof */
  gable: 'plain' | 'steps' | 'curve' | 'clip';
  paint: number;
  tile: number;
  /** what the walls are made of and the roof is covered with, as shell.ts numbers them */
  skin: number;
  cover: number;
  /** a second colour: balconies, bands, doors, signs */
  accent: number;
  /** its windows, and what is round them */
  face: Front;
  /** Part of it is lower, at one end: which end, how much of its length, and what that part is. */
  wing?: { end: number; share: number; look: Look };
  /** a gable that breaks the eaves over the front */
  breaks: boolean;
  /** a factory chimney */
  stack: boolean;
  /** all that hangs together looks alike: this is the same for all of it */
  kin: number;
}

/** How high it reaches above the ground, towers and all. */
export const topOf = (k: Look): number =>
  k.h +
  k.roof +
  (k.make === 'church' || k.make === 'spire'
    ? 24
    : k.make === 'townhall'
      ? 17
      : k.stack
        ? 18
        : k.make === 'station' || k.make === 'turret'
          ? 8
          : k.make === 'silo'
            ? 6
            : 3);

/** What is left when it has come down. */
export const stuffOf = (k: Look): 'stone' | 'concrete' | 'wood' | 'steel' => {
  switch (k.make) {
    case 'panel':
    case 'office':
    case 'school':
    case 'infill':
    case 'silo':
    case 'garages':
    case 'market':
      return 'concrete';
    case 'works':
    case 'monitor':
    case 'vault':
    case 'sports':
    case 'saw':
      return 'steel';
    case 'barn':
    case 'hut':
      return 'wood';
    default:
      return 'stone';
  }
};

// ---------------------------------------------------------------- colours
/** What plaster is painted in an old town, and what it is out where people build for themselves. */
const STREET = [
  0xb58a3e, 0xa87d38, 0xb67a58, 0xa2604c, 0x73392d, 0x84997a, 0x667c5f, 0x7f99aa, 0x5d7587,
  0xc8c4b8, 0xc2b48c, 0x8d8b85, 0x66635f, 0xa8683f, 0x83804e, 0xb99b8c,
];
const VILLAGE = [
  0xc6c2b6, 0xbdb294, 0x8a867e, 0xb8974e, 0x7f9268, 0x6d8a9e, 0xaa7c6a, 0x7d6248, 0x9b9a94,
  0xa9663f, 0x5f7360, 0xc0a878,
];
/** and boards */
const STAINED = [0x4f3827, 0x6a4a30, 0x3b3029, 0x5a3329, 0x38463c, 0x4a545a, 0x7a7268, 0x8c7350];
const OCHRE = [0xa98f58, 0xa38f62, 0xb39a62, 0x9f8450];
const CREAM = [0xb3aa90, 0xb8b1a0, 0xada591, 0xa6a196, 0xb5a988];
const PASTEL = [0x9c7062, 0x848f76, 0x838d92, 0x9f8a80, 0x95674a, 0x8a937d, 0x7e8a93];
const GREY = [0x9b9993, 0x8b8a85, 0x7f7d77, 0x94918a, 0x736f69];
const WHITE = [0xbab7ae, 0xc0bdb4, 0xb2b0a9];
const EARTH = [0x8d7f50, 0x90806a, 0x997455, 0x7c5a44, 0x86694f];
const REDBRICK = [0x7a4e3d, 0x6f4638, 0x84594a, 0x8d6a55];
const PANEL = [0xa3a19b, 0x9f9a8d, 0x8f8f8c, 0xaaa79f, 0x9c9384];

const CLAY = [0x7d4b36, 0x8a5538, 0x74493a, 0x925f43, 0x6b4030, 0x63392d];
const NEWCLAY = [0x96573a, 0x8a4b33, 0x9c6545];
const BROWN = [0x4d3c33, 0x5d443b, 0x55463c];
const SLATE = [0x3f4145, 0x4a4b4f, 0x35383c, 0x54555a];
const SHEET = [0x6d7375, 0x5a6362, 0x6a4a3c, 0x7b7d7b, 0x4f5a52, 0x5f5f5d];
const COPPER = [0x4f625a, 0x56675f];
const TAR = [0x4c4b49, 0x3f3f3f, 0x5b5852, 0x67645d];
const ACCENT = [0x64403a, 0x3f525c, 0x4c5a47, 0x7a6a46, 0x574c58, 0x6d4c38, 0x40494d];

const of = (list: readonly number[], k: number) =>
  list[Math.min(list.length - 1, Math.floor(k * list.length))];

/** Picks by weight: [what, weight] pairs and a number from 0 to 1. */
function pick<T>(list: readonly (readonly [T, number])[], k: number): T {
  let all = 0;
  for (const [, w] of list) all += w;
  let left = k * all;
  for (const [t, w] of list) {
    left -= w;
    if (left < 0) return t;
  }
  return list[list.length - 1][0];
}

// ---------------------------------------------------------------- what stands round it
/** The way each wall of a house sees a street: scores for -w, +w, -l, +l. */
function streets(town: Town, h: House): number[] {
  const out = [0, 0, 0, 0];
  for (let e = 0; e < 4; e++) {
    const s = e & 1 ? 1 : -1;
    for (const a of [-0.6, 0, 0.6])
      for (let d = 2; d < 26; d += 3) {
        const l = e < 2 ? a * h.hl : s * (h.hl + d);
        const w = e < 2 ? s * (h.hw + d) : a * h.hw;
        if (town.kind(h.x + l * h.c - w * h.s, h.z + l * h.s + w * h.c) === LAND.street) {
          out[e] += 30 - d;
          break;
        }
      }
  }
  return out;
}

/** What a neighbourhood has a liking for: its middle is found on a grid of jittered points. */
const QUARTER = 170;
function quarter(x: number, z: number): number {
  let best = 1e9;
  let id = 0;
  const i0 = Math.floor(x / QUARTER);
  const j0 = Math.floor(z / QUARTER);
  for (let j = j0 - 1; j <= j0 + 1; j++)
    for (let i = i0 - 1; i <= i0 + 1; i++) {
      const px = (i + 0.15 + 0.7 * hash(i * 0.37 + 0.1, j * 0.71)) * QUARTER;
      const pz = (j + 0.15 + 0.7 * hash(i * 0.59, j * 0.43 + 0.2)) * QUARTER;
      const d = (px - x) ** 2 + (pz - z) ** 2;
      if (d < best) {
        best = d;
        id = hash(i * 0.83 + 0.4, j * 0.29 + 0.6);
      }
    }
  return id;
}

/** Whether two houses stand wall to wall. */
function touch(a: House, b: House): boolean {
  const reach = Math.hypot(a.hl, a.hw) + Math.hypot(b.hl, b.hw);
  if (Math.abs(a.x - b.x) > reach || Math.abs(a.z - b.z) > reach) return false;
  for (const [p, q] of [
    [a, b],
    [b, a],
  ])
    for (const [l, w] of [
      [-1, -1],
      [-1, 0],
      [-1, 1],
      [0, -1],
      [0, 1],
      [1, -1],
      [1, 0],
      [1, 1],
    ]) {
      const x = p.x + l * p.hl * p.c - w * p.hw * p.s - q.x;
      const z = p.z + l * p.hl * p.s + w * p.hw * p.c - q.z;
      if (Math.abs(x * q.c + z * q.s) < q.hl + 1.2 && Math.abs(-x * q.s + z * q.c) < q.hw + 1.2)
        return true;
    }
  return false;
}

/** how far a point is from a line of x, z pairs */
function offLine(p: number[], x: number, z: number): number {
  let best = 1e9;
  for (let i = 0; i + 3 < p.length; i += 2) {
    const [ax, az, bx, bz] = [p[i], p[i + 1], p[i + 2] - p[i], p[i + 3] - p[i + 1]];
    const t = Math.max(0, Math.min(1, ((x - ax) * bx + (z - az) * bz) / (bx * bx + bz * bz || 1)));
    best = Math.min(best, Math.hypot(ax + bx * t - x, az + bz * t - z));
  }
  return best;
}

const known = new WeakMap<Town, Look[]>();

/** The look of every house, by its id. */
export function looks(town: Town): Look[] {
  let all = known.get(town);
  if (!all) known.set(town, (all = choose(town)));
  return all;
}

function choose(town: Town): Look[] {
  const { houses } = town;
  // Houses by squares of 64 m.
  const CELL = 64;
  const near = new Map<string, House[]>();
  for (const h of houses) {
    const k = `${Math.floor(h.x / CELL)},${Math.floor(h.z / CELL)}`;
    const list = near.get(k);
    if (list) list.push(h);
    else near.set(k, [h]);
  }
  const around = (x: number, z: number, r: number): House[] => {
    const out: House[] = [];
    for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++)
      for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++)
        for (const h of near.get(`${i},${j}`) ?? [])
          if ((h.x - x) ** 2 + (h.z - z) ** 2 < r * r) out.push(h);
    return out;
  };

  // The survey cuts long buildings in lengths. What was one building looks like one: halls, blocks
  // and public buildings also share their look with what they stand wall to wall with.
  const root = houses.map((_, i) => i);
  const find = (i: number): number => {
    while (root[i] !== i) i = root[i] = root[root[i]];
    return i;
  };
  const join = (a: number, b: number) => {
    const [p, q] = [find(a), find(b)];
    root[Math.max(p, q)] = Math.min(p, q);
  };
  const whole = (s: number) => s === CIVIC || s === HALL || s === FLATS || s === GARAGES;
  for (const h of houses) {
    if (!whole(h.style)) continue;
    for (const o of around(h.x, h.z, 70))
      if (o.id > h.id && o.style === h.style && o.floors === h.floors && touch(h, o))
        join(h.id, o.id);
  }
  /** the ground all of it covers, in m2 */
  const ground = new Map<number, number>();
  for (const h of houses) ground.set(find(h.id), (ground.get(find(h.id)) ?? 0) + 4 * h.hl * h.hw);
  /** how long the length of building it belongs to is, along its ridge */
  const run = houses.map((h) => h.hl * 2);
  for (let i = 0; i < houses.length;) {
    let j = i;
    let all = run[i];
    while (houses[j].ends & 2 && j + 1 < houses.length && houses[j + 1].ends & 1) all += run[++j];
    for (; i <= j; i++) run[i] = all;
  }

  // Landmarks: the ones the map names, and one of a kind where the town asks for it.
  const named = new Map<number, Make>();
  const heights = new Map<number, number>();
  for (const [i, m, up] of town.file.landmarks ?? [])
    if (houses[i]) {
      named.set(i, m as Make);
      if (up) heights.set(i, up);
    }
  const has = (m: Make) => [...named.values()].includes(m);
  /** The best of the houses for a make, by a score that must be above 0. */
  const best = (score: (h: House) => number): House | null => {
    let out: House | null = null;
    let top = 0;
    for (const h of houses) {
      if (named.has(h.id) || h.style === SHED) continue;
      const s = score(h);
      if (s > top) [out, top] = [h, s];
    }
    return out;
  };
  const middle = (r: number[]) => {
    const p = town.line(r, r.length & 1);
    let [x, z, wide] = [0, 0, 0];
    for (let i = 0; i < p.length; i += 2) {
      x += (p[i] * 2) / p.length;
      z += (p[i + 1] * 2) / p.length;
    }
    for (let i = 0; i < p.length; i += 2) wide = Math.max(wide, Math.hypot(p[i] - x, p[i + 1] - z));
    return { x, z, wide };
  };
  const squares = town.file.squares.map(middle).sort((a, b) => b.wide - a.wide);
  const oldness = (x: number, z: number) =>
    around(x, z, 90).filter((o) => o.style === TOWNHOUSE).length;
  if (!has('townhall')) {
    const sq = squares.find((s) => oldness(s.x, s.z) > 5);
    const h =
      sq &&
      best((q) =>
        (q.style === CIVIC || q.style === TOWNHOUSE) && q.floors > 1 && q.hl > 5 && q.hw > 3.5
          ? Math.min(q.hl * q.hw, 80) - (Math.hypot(q.x - sq.x, q.z - sq.z) - sq.wide) * 1.6 + 30
          : 0,
      );
    if (h) named.set(h.id, 'townhall');
  }
  if (!has('station') && town.file.rails.length) {
    const rail = town.file.rails.map((r) => town.line(r, r.length & 1));
    const h = best((q) => {
      if (q.style !== CIVIC || q.hl < 11 || q.hw > 11) return 0;
      const d = Math.min(...rail.map((l) => offLine(l, q.x, q.z)));
      return d < 90 ? 100 - d + q.hl : 0;
    });
    if (h) named.set(h.id, 'station');
  }
  /** Marks some houses that suit, none nearer to another than `apart`. */
  const some = (make: Make, apart: number, suits: (h: House) => boolean) => {
    const at: House[] = houses.filter((h) => named.get(h.id) === make);
    for (const h of [...houses].sort((a, b) => a.seed - b.seed))
      if (
        !named.has(h.id) &&
        suits(h) &&
        at.every((o) => Math.hypot(o.x - h.x, o.z - h.z) > apart)
      ) {
        named.set(h.id, make);
        at.push(h);
      }
  };
  const size = (h: House) => 4 * h.hl * h.hw;
  const works = (h: House) =>
    around(h.x, h.z, 80).filter((o) => o.style === HALL && size(o) > 150).length;
  some(
    'round',
    330,
    (h) =>
      h.style === TOWNHOUSE &&
      !h.ends &&
      h.hw > 3 &&
      size(h) < 95 &&
      h.hl / h.hw < 1.5 &&
      oldness(h.x, h.z) > 12,
  );
  some(
    'silo',
    260,
    (h) => h.style === HALL && size(h) > 45 && size(h) < 200 && h.hw > 3 && works(h) > 1,
  );
  some(
    'watertower',
    700,
    (h) => (h.style === HALL || h.style === CIVIC) && !h.ends && size(h) < 130 && h.hw > 3.4,
  );
  const stacks = new Set<number>();
  {
    const at: House[] = [];
    for (const h of [...houses].sort((a, b) => size(b) - size(a)))
      if (
        h.style === HALL &&
        size(h) > 150 &&
        !named.has(h.id) &&
        at.every((o) => Math.hypot(o.x - h.x, o.z - h.z) > 210)
      ) {
        stacks.add(h.id);
        at.push(h);
      }
  }

  const done: Look[] = [];
  for (const h of houses) done.push(one(h));
  return done;

  function one(h: House): Look {
    const kin = houses[find(h.id)].seed;
    const own = h.seed;
    const r = (k: number) => hash(own, k);
    const g = (k: number) => hash(kin, k);
    const taste = quarter(h.x, h.z);
    const isOld = h.style === TOWNHOUSE || (h.style === CIVIC && oldness(h.x, h.z) > 3);
    const wide = h.hw * 2;
    const long = run[h.id];
    const small = size(h) < 46;
    let make: Make;
    if (named.has(h.id)) make = named.get(h.id)!;
    else if (h.style === SHED) make = 'hut';
    else if (h.style === BARN) make = 'barn';
    else if (h.style === GARAGES) make = 'garages';
    else if (h.style === CHURCH) make = r(80) < 0.5 ? 'church' : 'spire';
    else if (h.style === FLATS) make = h.floors > 3 ? 'panel' : 'walkup';
    else if (h.style === HALL)
      make =
        wide < 9
          ? r(81) < 0.5
            ? 'annex'
            : 'works'
          : h.floors > 1 && wide < 15 && g(82) < 0.5
            ? 'mill'
            : pick<Make>(
                [
                  ['saw', long > 20 ? 1.3 : 0],
                  ['monitor', 1],
                  ['works', 0.9],
                  ['vault', 0.9],
                  ['market', 0.5],
                ],
                g(83),
              );
    else if (h.style === CIVIC)
      make =
        h.floors > 1
          ? isOld || (h.floors > 2 && ground.get(find(h.id))! > 2200)
            ? 'palace'
            : pick<Make>(
                [
                  ['school', 1.2],
                  ['office', h.floors > 2 ? 1.2 : 0.3],
                  ['palace', 0.7],
                ],
                g(84),
              )
          : wide > 20
            ? g(85) < 0.45
              ? 'sports'
              : 'market'
            : isOld
              ? 'row'
              : 'pavilion';
    else if (h.style === TOWNHOUSE) {
      const square = h.hl / h.hw < 1.6 && h.hw > 3 && h.hl < 9;
      make =
        small && h.ends
          ? 'annex'
          : pick<Make>(
              [
                ['gabled', square ? 1.5 : 0],
                ['row', 1],
                ['mansard', h.hw > 4 ? 0.35 + (taste > 0.55 ? 0.35 : 0) : 0],
                ['tenement', h.hw > 4.4 && h.hl > 5 ? 0.3 + (taste > 0.5 ? 0.35 : 0) : 0],
                ['infill', h.hl > 5.5 ? 0.14 : 0],
                ['turret', !h.ends && h.hl > 5.5 ? 0.18 : 0],
              ],
              r(86),
            );
    } else {
      const t = Math.floor(taste * 5);
      const like = (n: number) => (t === n ? 3.2 : 0.4);
      make =
        h.ends && size(h) < 60
          ? 'annex'
          : pick<Make>(
              [
                ['cottage', 0.9 + like(0) + like(4)],
                ['villa', 0.3 + like(1)],
                ['cube', h.hl / h.hw < 1.5 && !h.ends ? like(2) : 0],
                ['modern', like(3) * 0.8],
                ['chalet', h.hw > 3.6 && !h.ends ? 0.2 + like(0) * 0.25 : 0],
              ],
              r(87),
            );
    }

    // ---------------------------------------------------------------- the way it stands
    const see = streets(town, h);
    const [m, p] = [!!(h.ends & 1), !!(h.ends & 2)];
    const long2 = see[1] > see[0] || (see[1] === see[0] && own >= 0.5) ? 1 : -1;
    const end =
      (m ? 0 : see[2]) > (p ? 0 : see[3]) ? -1 : (p ? 0 : see[3]) > (m ? 0 : see[2]) ? 1 : 0;
    const best4 = Math.max(see[0], see[1]);
    const endBest = end && Math.max(m ? 0 : see[2], p ? 0 : see[3]) > best4 + 12;
    const wantTurn =
      make === 'gabled' ||
      (h.style === HOUSE &&
        (make === 'cottage' || make === 'modern' || make === 'chalet') &&
        h.hl / h.hw < 1.35 &&
        !h.ends &&
        r(88) < 0.45);
    // A gable to the street: if the street is at an end already, the ridge runs to it as it is.
    const turned = wantTurn && !(make === 'gabled' && endBest);
    let front = { w: long2, l: 0 };
    if (endBest) front = { w: 0, l: end };
    if (turned) front = endBest ? { w: -end, l: 0 } : { w: 0, l: long2 };
    const joined: Look['joined'] = turned ? [false, false, p, m] : [m, p, false, false];

    // ---------------------------------------------------------------- how high, and under what
    let { floors, floorH } = h;
    const hw = turned ? h.hl : h.hw;
    if (h.style === TOWNHOUSE) floorH = Math.round((2.9 + r(89) * 0.45) * 20) / 20;
    if (make === 'tenement') floors += floors < 4 ? 1 : 0;
    const plus = floorH * floors - h.floorH * h.floors;
    let eaves = h.h + plus;
    let form: Roof = 'gable';
    let roof = h.roof;
    let gable: Look['gable'] = 'plain';
    let paint = of(CREAM, r(90));
    let tile = of(CLAY, r(91));
    let accent = of(ACCENT, r(92));
    const alone = !m && !p;
    const pitch = (k: number, most = 6.5) => Math.min(hw * k, most);
    switch (make) {
      case 'row':
        paint = of(r(93) < 0.35 ? OCHRE : r(93) < 0.75 ? PASTEL : CREAM, r(90));
        if (r(94) < 0.2) tile = of(SLATE, r(91));
        else if (r(94) < 0.34) tile = of(BROWN, r(91));
        roof = pitch(0.72 + r(95) * 0.3);
        if (alone && r(96) < 0.3) form = 'hip';
        else if (r(97) < 0.16) gable = 'steps';
        else if (r(97) < 0.4) gable = 'clip';
        break;
      case 'gabled': {
        paint = of(r(93) < 0.3 ? OCHRE : r(93) < 0.75 ? PASTEL : WHITE, r(90));
        if (r(94) < 0.22) tile = of(BROWN, r(91));
        else if (r(94) < 0.35) tile = of(SLATE, r(91));
        roof = pitch(1.15 + r(95) * 0.25, 7);
        const k = r(97);
        gable = k < 0.3 ? 'steps' : k < 0.62 ? 'curve' : k < 0.8 ? 'clip' : 'plain';
        break;
      }
      case 'mansard':
        form = 'mansard';
        paint = of(r(93) < 0.5 ? CREAM : r(93) < 0.75 ? GREY : OCHRE, r(90));
        tile = of(r(94) < 0.7 ? SLATE : r(94) < 0.94 ? CLAY : COPPER, r(91));
        roof = Math.min(4.4, hw * 0.95);
        break;
      case 'tenement':
        form = 'flat';
        paint = of(
          r(93) < 0.3 ? GREY : r(93) < 0.55 ? REDBRICK : r(93) < 0.8 ? OCHRE : EARTH,
          r(90),
        );
        tile = of(TAR, r(91));
        roof = 0;
        break;
      case 'turret':
        paint = of(r(93) < 0.5 ? OCHRE : CREAM, r(90));
        tile = of(r(94) < 0.5 ? SLATE : CLAY, r(91));
        accent = of(r(94) < 0.7 ? COPPER : SLATE, r(98));
        form = 'hip';
        roof = pitch(0.85);
        break;
      case 'infill':
        form = 'flat';
        paint = of(GREY, r(90));
        tile = of(TAR, r(91));
        roof = 0;
        break;
      case 'cottage': {
        const brick = taste > 0.8;
        paint = of(r(93) < (brick ? 0.6 : 0.12) ? REDBRICK : r(93) < 0.75 ? CREAM : EARTH, r(90));
        const k = r(94) + (brick ? 0.1 : 0);
        tile = of(k < 0.62 ? CLAY : k < 0.76 ? NEWCLAY : k < 0.9 ? SHEET : BROWN, r(91));
        roof = pitch(0.75 + r(95) * 0.4);
        if (r(97) < 0.35) gable = 'clip';
        break;
      }
      case 'villa':
        form = 'hip';
        paint = of(r(93) < 0.4 ? OCHRE : r(93) < 0.7 ? PASTEL : WHITE, r(90));
        tile = of(r(94) < 0.45 ? SLATE : r(94) < 0.7 ? BROWN : CLAY, r(91));
        roof = pitch(0.62 + r(95) * 0.3);
        if (r(96) < 0.25) {
          form = 'mansard';
          roof = Math.min(3.6, hw * 0.8);
        }
        break;
      case 'cube':
        paint = of(r(93) < 0.55 ? GREY : r(93) < 0.8 ? WHITE : EARTH, r(90));
        tile = of(r(94) < 0.5 ? TAR : SHEET, r(91));
        form = r(96) < 0.45 ? 'flat' : 'hip';
        roof = form === 'flat' ? 0 : pitch(0.24);
        if (floors < 2) {
          floors = 2;
          floorH = 2.75;
          eaves = 5.7;
        }
        break;
      case 'modern':
        paint = of(r(93) < 0.7 ? WHITE : GREY, r(90));
        tile = of(r(94) < 0.75 ? SLATE : NEWCLAY, r(91));
        form = r(96) < 0.62 ? 'gable' : r(96) < 0.8 ? 'mono' : 'flat';
        roof = form === 'gable' ? pitch(0.72, 5) : form === 'mono' ? Math.min(2.2, hw * 0.35) : 0;
        break;
      case 'chalet':
        paint = of(CREAM, r(90));
        accent = [0x4d3828, 0x5a4230, 0x3f3027][Math.floor(r(92) * 3)];
        tile = of(r(94) < 0.5 ? BROWN : SHEET, r(91));
        roof = pitch(0.62, 5);
        break;
      case 'annex':
        paint = of(r(93) < 0.4 ? CREAM : r(93) < 0.7 ? GREY : PASTEL, r(90));
        tile = of(r(94) < 0.6 ? SHEET : TAR, r(91));
        form = r(96) < 0.6 ? 'mono' : 'flat';
        roof = form === 'mono' ? Math.min(1.8, hw * 0.4) : 0;
        break;
      case 'panel':
        form = 'flat';
        // Some have been wrapped and painted since, some are as they were built.
        paint = g(93) < 0.45 ? of(PANEL, g(90)) : of(g(93) < 0.75 ? CREAM : OCHRE, g(90));
        accent = of([0x75604a, 0x5b6c73, 0x6b7560, 0x80594c, 0x857656, 0x6b6e70], g(92));
        tile = of(TAR, g(91));
        roof = 0;
        break;
      case 'walkup':
        form = 'hip';
        paint = g(93) < 0.4 ? of(REDBRICK, g(90)) : of(g(93) < 0.7 ? OCHRE : GREY, g(90));
        tile = of(g(94) < 0.5 ? BROWN : SHEET, g(91));
        roof = pitch(0.5, 3.6);
        break;
      case 'palace': {
        const k = g(93);
        paint = of(k < 0.3 ? WHITE : k < 0.65 ? OCHRE : k < 0.85 ? CREAM : REDBRICK, g(90));
        tile = of(g(94) < 0.4 ? BROWN : g(94) < 0.7 ? CLAY : SLATE, g(91));
        form = g(96) < 0.35 && h.floors > 2 ? 'mansard' : alone ? 'hip' : 'gable';
        roof = form === 'mansard' ? Math.min(5, hw * 0.8) : pitch(0.7, 6);
        break;
      }
      case 'school':
        form = 'flat';
        paint = of(g(93) < 0.5 ? WHITE : g(93) < 0.75 ? REDBRICK : OCHRE, g(90));
        accent = of(ACCENT, g(92));
        tile = of(TAR, g(91));
        roof = 0;
        break;
      case 'office':
        form = 'flat';
        paint = of(g(93) < 0.6 ? GREY : PANEL, g(90));
        accent = of(ACCENT, g(92));
        tile = of(TAR, g(91));
        roof = 0;
        break;
      case 'market':
        form = 'flat';
        paint = of(g(93) < 0.6 ? WHITE : GREY, g(90));
        accent = of([0x7a3a30, 0x2f5063, 0x45603f, 0x7d7044], g(92));
        tile = of(TAR, g(91));
        roof = 0;
        break;
      case 'sports':
        form = 'barrel';
        paint = of(g(93) < 0.5 ? WHITE : REDBRICK, g(90));
        accent = of(ACCENT, g(92));
        tile = of(SHEET, g(91));
        roof = Math.min(5.2, hw * 0.4);
        break;
      case 'pavilion':
        paint = of(g(93) < 0.5 ? CREAM : g(93) < 0.75 ? OCHRE : GREY, g(90));
        accent = of(ACCENT, g(92));
        form = g(96) < 0.5 ? 'flat' : alone ? 'hip' : 'gable';
        tile = form === 'flat' ? of(TAR, g(91)) : of(g(94) < 0.5 ? SHEET : BROWN, g(91));
        roof = form === 'flat' ? 0 : pitch(0.42, 3.4);
        break;
      case 'works':
      case 'monitor':
      case 'vault':
      case 'saw':
        paint =
          make === 'saw' && g(93) < 0.65
            ? of(REDBRICK, g(90))
            : of(g(93) < 0.5 ? GREY : [0x68757a, 0x77806f, 0x8d8468, 0x7d6354], g(90));
        accent = of(ACCENT, g(92));
        tile = of(make === 'saw' ? (g(94) < 0.5 ? CLAY : SHEET) : SHEET, g(91));
        form = make === 'saw' ? 'saw' : make === 'vault' ? 'barrel' : 'gable';
        roof = make === 'saw' ? 2.6 : make === 'vault' ? Math.min(5.5, hw * 0.5) : pitch(0.24, 3);
        break;
      case 'mill':
        paint = of(REDBRICK, g(90));
        tile = of(g(94) < 0.5 ? SLATE : CLAY, g(91));
        floors = 4;
        floorH = 3.6;
        eaves = 14.8;
        roof = pitch(0.55, 4);
        break;
      case 'silo':
        paint = of(PANEL, r(90));
        form = 'none';
        eaves = 19 + r(95) * 4;
        roof = 0;
        break;
      case 'barn':
        paint = r(93) < 0.5 ? of([0x5d4a38, 0x54453a, 0x6a5642], r(90)) : of(EARTH, r(90));
        tile = of(r(94) < 0.45 ? SHEET : r(94) < 0.8 ? CLAY : BROWN, r(91));
        form = r(96) < 0.3 ? 'mansard' : r(96) < 0.45 ? 'barrel' : 'gable';
        roof = form === 'gable' ? pitch(0.85, 5) : Math.min(4.4, hw * 0.85);
        break;
      case 'garages':
        form = 'flat';
        paint = of(GREY, g(90));
        accent = of([0x5c6a5a, 0x6b4a3a, 0x4f5f6a, 0x77736a], g(92));
        tile = of(TAR, g(91));
        roof = 0;
        break;
      case 'hut':
        paint = of([0x6f6558, 0x7b746a, 0x655c52, 0x5a4c3d, 0x59605a, 0x84807a], r(90));
        tile = of(r(94) < 0.3 ? CLAY : r(94) < 0.75 ? SHEET : TAR, r(91));
        form = r(96) < 0.45 ? 'gable' : 'mono';
        roof = form === 'mono' ? Math.min(0.9, hw * 0.35) : pitch(0.5);
        break;
      case 'church':
        paint = of(r(93) < 0.5 ? OCHRE : WHITE, r(90));
        tile = of(CLAY, r(91));
        accent = of(COPPER, r(92));
        roof = pitch(1.15);
        eaves = Math.max(eaves, 8.5);
        break;
      case 'spire':
        paint = of(REDBRICK, r(90));
        tile = of(SLATE, r(91));
        accent = of(SLATE, r(92));
        roof = pitch(1.35, 7);
        eaves = Math.max(eaves, 9.5);
        break;
      case 'townhall':
        paint = of(OCHRE, r(90));
        tile = of(CLAY, r(91));
        accent = COPPER[0];
        form = alone ? 'hip' : 'gable';
        roof = pitch(0.95);
        break;
      case 'station':
        paint = of(OCHRE, r(90));
        tile = of(SLATE, r(91));
        accent = of(SLATE, r(92));
        form = alone ? 'hip' : 'gable';
        roof = pitch(0.6, 4);
        break;
      case 'watertower':
        paint = of(REDBRICK, r(90));
        tile = of(SLATE, r(91));
        form = 'none';
        eaves = 21;
        roof = 4;
        break;
      case 'keep':
      case 'round':
        paint = of([0x8a8375, 0x7d776a, 0x918a7c], r(90));
        tile = of(r(94) < 0.6 ? CLAY : SLATE, r(91));
        form = 'none';
        eaves = heights.get(h.id) ?? Math.max(h.h, make === 'keep' ? 15 : 12) + r(95) * 3;
        roof = make === 'keep' ? 4.5 : 6;
        break;
    }
    // ---------------------------------------------------------------- what it is made of
    const brick = REDBRICK.includes(paint);
    let skin = brick ? BRICKS : PLASTER;
    switch (make) {
      case 'row':
      case 'gabled':
        // Timber frames keep together: some streets of the old town have many, most have none.
        if (r(100) < (taste > 0.62 ? 0.45 : 0.06) && gable !== 'curve' && gable !== 'steps') {
          skin = TIMBER;
          paint = of([...WHITE, ...CREAM, 0xa98f58], r(90));
        } else if (r(100) > 0.9) {
          skin = BRICKS;
          paint = of(REDBRICK, r(90));
        }
        break;
      case 'cottage':
        if (!brick && r(100) < (taste < 0.2 ? 0.4 : 0.07)) skin = TIMBER;
        break;
      case 'hut':
      case 'barn':
        skin = make === 'barn' && EARTH.includes(paint) ? PLASTER : BOARDS;
        break;
      case 'panel':
        if (PANEL.includes(paint)) skin = PANELS;
        break;
      case 'garages':
      case 'silo':
      case 'watertower':
        skin = PANELS;
        break;
      case 'school':
      case 'office':
      case 'infill':
        if (!brick) skin = STRIPS;
        break;
      case 'market':
      case 'works':
      case 'monitor':
      case 'vault':
      case 'saw':
      case 'sports':
        if (!brick) skin = g(100) < 0.7 ? CLAD : PLASTER;
        break;
      case 'keep':
      case 'round':
        skin = ASHLAR;
        break;
    }
    const metal = SHEET.includes(tile) || COPPER.includes(tile);
    const cover = SLATE.includes(tile)
      ? SLATES
      : metal || TAR.includes(tile)
        ? h.style === HALL || h.style === BARN || h.style === SHED
          ? RIBS
          : SEAMS
        : r(101) < 0.5
          ? PAN
          : PLAIN;

    const made: Look = {
      make,
      turned,
      front,
      joined,
      floors,
      floorH,
      h: eaves,
      roof,
      form,
      gable,
      paint,
      tile,
      skin,
      cover,
      accent,
      face: faceOf(make, h.style, floorH, g),
      breaks: false,
      stack: stacks.has(h.id),
      kin,
    };
    if ((h.style !== HOUSE && h.style !== TOWNHOUSE) || named.has(h.id)) return made;

    // A house in a street is chosen to be unlike the ones already standing round it: some ways it
    // might look are drawn, and the one that differs most from its neighbours is built.
    const by = around(h.x, h.z, 60)
      .filter((o) => o.id < h.id && done[o.id].make !== 'hut')
      .map((o) => ({
        look: done[o.id],
        near: 1 / (12 + Math.hypot(o.x - h.x, o.z - h.z) - Math.min(o.hl + h.hl, 14)),
      }));
    let best_ = made;
    let most = -1;
    for (let i = 0; i < 9; i++) {
      const k = dressed(made, h.style, taste, (n) => r(n + 211 * (i + 1)));
      let sum = 0;
      let all = 0;
      for (const { look, near } of by) {
        const wall = apart(k.paint, look.paint);
        const d =
          Math.min(wall, 0.6) * 1.5 +
          unlike(k.face, look.face) +
          apart(k.tile, look.tile) * 0.5 +
          (k.skin === look.skin ? 0 : 0.25) +
          (k.breaks === look.breaks ? 0 : 0.1);
        // The nearest count most, and one that looks the same counts against it.
        sum += near * near * (d - (wall < 0.12 ? 1 : 0));
        all += near * near;
      }
      const score = all ? sum / all : 0;
      if (score > most) [best_, most] = [k, score];
    }
    return winged(best_, h, r);
  }
}

/** One draw from a list of [weight, what] pairs. */
const draw = (l: readonly (readonly [number, Front])[], k: number): Front =>
  pick(
    l.map(([w, f]) => [f, w] as const),
    k,
  );

/** The face of whatever has one because of what it is, not because of who lives there. */
function faceOf(make: Make, style: number, floorH: number, g: (k: number) => number): Front {
  const second = Math.floor(g(150) * SECOND.length);
  const frame = g(151) < 0.5 ? 0 : g(151) < 0.75 ? 1 : 2;
  switch (make) {
    case 'panel':
      return windows(2.85, [0.78, 1.08, 0.58][Math.floor(g(152) * 3)], 0.85, 1.4, {
        panes: g(153) < 0.6 ? 2 : 0,
        second,
        low: g(154) < 0.4 ? LOWS.painted : LOWS.none,
      });
    case 'walkup':
      return windows(3, 0.68, 0.85, 1.4, { rhythm: 1, second, trim: TRIMS.band });
    case 'palace':
    case 'townhall':
    case 'station':
      return fitted(
        windows(g(152) < 0.5 ? 2.4 : 3, 0.58, 0.85, 1.65, {
          trim: [TRIMS.hood, TRIMS.corner, TRIMS.pilaster][Math.floor(g(155) * 3)],
          low: g(154) < 0.4 ? LOWS.grooved : g(154) < 0.7 ? LOWS.stone : LOWS.none,
          second,
          rhythm: g(156) < 0.4 ? 3 : 0,
          frame: g(151) < 0.6 ? 0 : 1,
        }),
        floorH,
      );
    case 'church':
    case 'spire':
      return windows(4.2, 0.78, 1.35, 3, { trim: TRIMS.band, frame: 2, second });
    case 'garages':
      return windows(3, 0.58, 0.85, 1.4, { second });
    default:
      if (style === HALL || style === BARN)
        return windows(4.65, make === 'mill' ? 0.88 : 1.08, make === 'mill' ? 0.85 : 1.9, 1.15, {
          panes: 3,
          trim: g(155) < 0.4 ? TRIMS.lintel : TRIMS.none,
          frame: 2,
          second,
        });
      return fitted(
        windows(3, 1.08, 0.85, 1.4, { panes: 2, frame, second, trim: TRIMS.none }),
        floorH,
      );
  }
}

/** The same colour, greyer. */
function calm(c: number, much: number): number {
  const g = Math.round((c >> 16) * 0.3 + ((c >> 8) & 255) * 0.59 + (c & 255) * 0.11);
  return blend(c, g * 0x10101, much);
}

/** A way a house may be painted and dressed. */
function dressed(k: Look, style: number, taste: number, r: (n: number) => number): Look {
  const out: Look = { ...k };
  const old = style === TOWNHOUSE;
  const { make } = k;
  // ---- walls
  if (k.skin === TIMBER) {
    out.paint = of([...WHITE, ...CREAM, 0xb08d50, 0x9a5b44], r(1));
  } else {
    const what = r(2);
    const curved = k.gable === 'curve' || k.gable === 'steps';
    if (make === 'modern') {
      out.skin = PLASTER;
      out.paint = r(3) < 0.55 ? of(WHITE, r(1)) : of([0x4a4b4c, 0x8f8c84, 0x6f5a45], r(1));
    } else if (what < (old ? 0.17 : 0.2)) {
      out.skin = BRICKS;
      out.paint = of([...REDBRICK, 0x5f3a2f, 0x9a7a58, 0xa08a6a], r(1));
    } else if (!old && what < 0.34 && make !== 'cube') {
      out.skin = BOARDS;
      out.paint = of(STAINED, r(1));
    } else if (what > 0.95 && !curved) {
      out.skin = ASHLAR;
      out.paint = of([0x9a927f, 0x878173, 0xa79b80], r(1));
    } else {
      out.skin = PLASTER;
      // Two in five are plain: a strong colour tells only among quiet ones.
      out.paint =
        r(80) < 0.4
          ? of([...CREAM, ...GREY, ...WHITE, ...OCHRE], r(1))
          : calm(of(old ? STREET : VILLAGE, r(1)), 0.18);
    }
    // A street keeps a little of its own colour.
    if (out.skin === PLASTER) out.paint = blend(out.paint, of(STREET, hash(taste, 3)), 0.07);
    if (make === 'chalet') out.paint = k.paint;
  }
  // ---- roof
  if (k.form !== 'flat' && make !== 'turret' && make !== 'modern') {
    const t = r(4);
    out.tile = of(
      t < 0.4
        ? CLAY
        : t < 0.54
          ? NEWCLAY
          : t < 0.72
            ? BROWN
            : t < 0.9
              ? SLATE
              : t < 0.97 || !old
                ? SHEET
                : COPPER,
      r(5),
    );
    out.cover = SLATE.includes(out.tile)
      ? SLATES
      : SHEET.includes(out.tile) || COPPER.includes(out.tile)
        ? SEAMS
        : r(6) < 0.5
          ? PAN
          : PLAIN;
  }
  // ---- windows
  const list = make === 'modern' ? MODERN : old ? TOWN : HOME;
  const plaster = out.skin === PLASTER;
  const t = r(8);
  let trim: number = TRIMS.none;
  if (plaster && old)
    trim = pick(
      [
        [TRIMS.band, 1],
        [TRIMS.hood, 1.1],
        [TRIMS.corner, 0.9],
        [TRIMS.pilaster, 1],
        [TRIMS.carved, 0.5],
        [TRIMS.none, 0.9],
      ],
      t,
    );
  else if (plaster && make !== 'modern')
    trim = t < 0.3 ? TRIMS.band : t < 0.48 ? TRIMS.carved : t < 0.56 ? TRIMS.corner : TRIMS.none;
  else if (out.skin === BRICKS) trim = t < 0.5 ? TRIMS.lintel : t < 0.8 ? TRIMS.band : TRIMS.corner;
  else if (out.skin === BOARDS) trim = t < 0.75 ? TRIMS.carved : TRIMS.none;
  const l = r(9);
  let low: number = LOWS.none;
  if (make !== 'modern' && make !== 'chalet' && out.skin !== TIMBER)
    low = old
      ? pick(
          [
            [LOWS.none, 1],
            [LOWS.painted, 1.2],
            [LOWS.grooved, plaster ? 1.1 : 0],
            [LOWS.stone, 0.8],
            [LOWS.brick, plaster ? 0.4 : 0],
          ],
          l,
        )
      : pick(
          [
            [LOWS.none, 1.1],
            [LOWS.wainscot, plaster ? 0.8 : 0],
            [LOWS.stone, 0.8],
            [LOWS.brick, plaster ? 0.5 : 0],
            [LOWS.painted, k.floors > 1 ? 0.5 : 0],
            [LOWS.boards, k.floors > 1 && k.form !== 'flat' ? 1 : 0],
          ],
          l,
        );
  // Its second colour stands out from the first.
  let second = 0;
  let most = -1;
  for (let i = 0; i < 4; i++) {
    const c = Math.floor(r(10 + i) * SECOND.length);
    const d = Math.min(0.5, apart(SECOND[c], out.paint));
    if (d > most) [second, most] = [c, d];
  }
  if (low === LOWS.boards) second = r(14) < 0.6 ? 5 : r(14) < 0.8 ? 14 : 13;
  if (trim === TRIMS.carved && r(15) < 0.5) second = [0, 15, 5, 3][Math.floor(r(16) * 4)];
  const f = r(17);
  const base = draw(list, r(7));
  out.face = fitted(
    {
      ...base,
      trim,
      low,
      second,
      frame: base.frame || (f < 0.5 ? 0 : f < 0.78 ? 1 : f < 0.88 ? 3 : 2),
      shutters:
        !base.pair && base.half < 6 && bayOf(base) > 2.3 && r(18) < (old ? 0.22 : 0.45) ? 1 : 0,
      panes: base.panes === 0 && r(19) < 0.2 ? 3 : base.panes,
    },
    k.floorH,
  );
  out.breaks = r(20) < 0.3;
  return out;
}

/** Some houses have a lower part at one end: a stable that became a garage, a kitchen, a shop. */
function winged(k: Look, h: House, r: (n: number) => number): Look {
  const long = k.turned ? h.hw : h.hl;
  const half = k.turned ? h.hl : h.hw;
  // Only a gable or a hip over the long front has room for one of its own.
  const room =
    long > 4.4 && k.roof > 1.9 && !!k.front.w && (k.form === 'gable' || k.form === 'hip');
  k.breaks &&= room && k.make !== 'chalet' && k.make !== 'annex';
  const free = [!k.joined[0], !k.joined[1]];
  if (long < 5 || half < 2.6 || !(free[0] || free[1]) || k.form === 'mansard' || r(160) > 0.42)
    return k;
  const end = k.front.l ? -k.front.l : free[0] && (!free[1] || r(161) < 0.5) ? -1 : 1;
  if (!free[end < 0 ? 0 : 1]) return k;
  const share = Math.min(0.42, Math.max(0.24, 2.4 / long + r(162) * 0.14));
  const floors = Math.max(1, k.floors - 1);
  const flat = r(163) < 0.25;
  const eaves = k.floors > 1 ? floors * k.floorH + 0.3 : 2.35;
  const wood = r(164) < 0.35;
  const look: Look = {
    ...k,
    make: 'annex',
    joined:
      end < 0
        ? [k.joined[0], true, k.joined[2], k.joined[3]]
        : [true, k.joined[1], k.joined[2], k.joined[3]],
    front: k.front.w ? k.front : { w: r(161) < 0.5 ? 1 : -1, l: 0 },
    floors,
    h: eaves,
    form: flat ? 'flat' : 'gable',
    gable: 'plain',
    roof: flat ? 0 : Math.min(half * (0.45 + r(165) * 0.3), k.h + k.roof - eaves - 0.7),
    tile: flat ? of(TAR, r(166)) : r(167) < 0.5 ? k.tile : of(SHEET, r(166)),
    skin: wood ? BOARDS : r(168) < 0.4 ? BRICKS : PLASTER,
    paint: wood
      ? of(STAINED, r(169))
      : r(168) < 0.4
        ? of(REDBRICK, r(169))
        : blend(k.paint, 0x9a968c, r(168) - 0.3),
    cover: flat ? SEAMS : k.cover,
    face: fitted({ ...k.face, low: LOWS.none, trim: TRIMS.none, rhythm: 2 }, k.floorH),
    breaks: false,
  };
  if (look.tile !== k.tile && !flat) look.cover = SEAMS;
  k.joined =
    end < 0
      ? [true, k.joined[1], k.joined[2], k.joined[3]]
      : [k.joined[0], true, k.joined[2], k.joined[3]];
  k.wing = { end, share, look };
  return k;
}
