// Heartland: a real town and the country round it, at true scale. The ground is Tyn nad
// Vltavou in South Bohemia as surveyed (called Brodna here, on the river Velna): 4 km
// square, 139 m from the river to the highest hill, about 2,400 buildings where they stand
// and turned as they stand, every road, wood, field and pond. tools/heartland/build.py makes
// the data (heartland-data.ts) from map data (c) OpenStreetMap contributors, Open Database
// Licence, and the Terrain Tiles heights; this file lays the map on it.
//
// It is played on the large ground (src/sim/size.ts): 2,048 units of two metres. Red comes
// from the fields west of the rail yard on the south bank, blue from those above the housing
// estate on the north bank. Between them runs the river, 75 m wide, with four bridges and
// a ford, and the flags come in pairs across it. Two bridges were not there in the survey
// (at the lock, and east of the town): a river line with one crossing makes one battle.
import { fx } from './fixed';
import { HL_BRIDGES, HL_BUILDINGS, HL_CELLS, HL_FORD, HL_HEIGHTS } from './heartland-data';
import {
  CELL_COUNT,
  CELL_FX,
  CELL_SHIFT,
  MAP_CELLS,
  MAP_VERTS,
  MAX_STRUCTS,
  ROAD_PAVED,
  ROAD_STREET,
  SITE_FUEL,
  SITE_SUPPLIES,
  START_PLOT,
  S_BRIDGE,
  S_BUILDING,
  T_FORD,
  T_FOREST,
  T_OPEN,
  T_WATER,
  addSite,
  addStructure,
  addTown,
  canPlace,
  findCell,
  finishMap,
  newMap,
  type GameMap,
  type Lane,
} from './map';
import { LARGE } from './size';

// What a cell of the real ground is (tools/heartland/build.py).
export const HL_RIVER = 0;
export const HL_POND = 1;
export const HL_STREET = 2;
export const HL_TRACK = 3;
export const HL_YARD = 4;
export const HL_FIELD = 5;
export const HL_MEADOW = 6;
export const HL_WOOD = 7;
export const HL_WORKS = 8;
export const HL_PARK = 9;
export const HL_RAIL = 10;
/** A belt or a scrap of trees: room for a vehicle between them. */
export const HL_GROVE = 11;

// What a building is (map.sStyle).
export const HS_HOUSE = 1;
/** A house of the old town, wall to wall with its neighbours. */
export const HS_TOWN = 2;
/** A slab of flats of concrete panels. */
export const HS_FLATS = 3;
export const HS_HALL = 4;
export const HS_BARN = 5;
export const HS_CHURCH = 6;
export const HS_CIVIC = 7;
export const HS_GARAGES = 8;

/** Numbers a structure has in `map.shapes`: middle x and z, length, width (1/8 unit), turn, ends. */
export const SHAPE = 6;

let cellsCache: Uint8Array | null = null;

/** Run-length coded kinds, a letter and how many, into `out`. */
export function unrle(text: string, out: Uint8Array): Uint8Array {
  let k = 0;
  let i = 0;
  while (i < text.length) {
    const kind = text.charCodeAt(i++) - 97;
    let run = 0;
    while (i < text.length) {
      const c = text.charCodeAt(i);
      if (c < 48 || c > 57) break;
      run = run * 10 + (c - 48);
      i++;
    }
    if (run === 0) run = 1;
    out.fill(kind, k, k + run);
    k += run;
  }
  return out;
}

/** Heights packed as steps from vertex to vertex (build.py's `pack`), in 1/1024 unit. */
export function unpackHeights(text: string, side: number): Int32Array {
  const raw = atob(text);
  const out = new Int32Array(side * side);
  let at = 0;
  for (let j = 0; j < side; j++) {
    let h = j > 0 ? out[(j - 1) * side] >> 5 : 0;
    for (let i = 0; i < side; i++) {
      let z = 0;
      let shift = 0;
      let b: number;
      do {
        b = raw.charCodeAt(at++);
        z |= (b & 127) << shift;
        shift += 7;
      } while (b > 127);
      h += (z & 1) === 0 ? z >> 1 : -((z + 1) >> 1);
      out[j * side + i] = h << 5;
    }
  }
  return out;
}

/** The kind of every cell of the real ground, row by row. */
export function hlCells(): Uint8Array {
  cellsCache ??= unrle(HL_CELLS, new Uint8Array(CELL_COUNT));
  return cellsCache;
}

/** A place worth holding: where its flag stands (cells) and the radius of its circle (units). */
interface Flag {
  name: string;
  x: number;
  y: number;
  r: number;
}

/** In pairs, one on the south bank and its counterpart on the north (see Lane and the AI). */
const FLAG_PLAN: readonly Flag[] = [
  { name: 'Rail Yard', x: 172, y: 283, r: 60 },
  { name: 'Estate', x: 336, y: 206, r: 60 },
  { name: 'South Bank', x: 243, y: 322, r: 62 },
  { name: 'Old Town', x: 268, y: 244, r: 62 },
  { name: 'Lock', x: 133, y: 184, r: 52 },
  { name: 'Hillside', x: 215, y: 192, r: 56 },
  { name: 'Works', x: 292, y: 394, r: 64 },
  { name: 'Dairy', x: 279, y: 122, r: 60 },
  { name: 'Farm', x: 350, y: 440, r: 58 },
  { name: 'Ferry', x: 473, y: 474, r: 54 },
];

/** Where each army sets up (cells): the fields west of the rail yard, and above the estate. */
const BASES: readonly (readonly [number, number])[] = [
  [92, 250],
  [414, 192],
];
const BASE_CLEAR = 24;

/** Supplies and fuel: kind, stock, cell. */
const sitePlan = (): readonly (readonly [number, number, number, number])[] => [
  // Red's own, then its side of the river.
  [SITE_SUPPLIES, 12000, 86, 240],
  [SITE_SUPPLIES, 12000, 101, 257],
  [SITE_FUEL, 260, 86, 260],
  [SITE_SUPPLIES, 14000, 158, 300],
  [SITE_FUEL, 260, 150, 262],
  [SITE_SUPPLIES, 12000, 76, 392],
  [SITE_FUEL, 260, 122, 330],
  // Blue's own, then its side.
  [SITE_SUPPLIES, 12000, 422, 184],
  [SITE_SUPPLIES, 12000, 406, 200],
  [SITE_FUEL, 260, 420, 203],
  [SITE_SUPPLIES, 14000, 352, 246],
  [SITE_FUEL, 260, 368, 178],
  [SITE_SUPPLIES, 12000, 392, 76],
  [SITE_FUEL, 260, 372, 118],
  // Worth a fight: the works, the dairy, the farm and the ferry, the lock and the hillside.
  [SITE_SUPPLIES, 20000, 276, 408],
  [SITE_FUEL, 260, 306, 376],
  [SITE_SUPPLIES, 20000, 296, 106],
  [SITE_FUEL, 260, 262, 132],
  [SITE_SUPPLIES, 14000, 334, 452],
  [SITE_FUEL, 260, 366, 420],
  [SITE_SUPPLIES, 14000, 462, 452],
  [SITE_FUEL, 260, 480, 424],
  [SITE_SUPPLIES, 12000, 110, 128],
  [SITE_FUEL, 260, 88, 148],
  [SITE_SUPPLIES, 12000, 208, 160],
  [SITE_SUPPLIES, 12000, 214, 440],
  [SITE_SUPPLIES, 12000, 426, 292],
];

/** The Heartland map (see the notes above). The place is what it is: there is no seed in it. */
export function generateHeartland(): GameMap {
  if (!LARGE) throw new Error('Heartland is played on the large ground (src/sim/size.ts)');
  const N = MAP_CELLS;
  const cells = hlCells();
  const heights = unpackHeights(HL_HEIGHTS, MAP_VERTS);
  const type = new Uint8Array(CELL_COUNT);
  for (let c = 0; c < CELL_COUNT; c++) {
    const k = cells[c];
    type[c] = k === HL_RIVER || k === HL_POND ? T_WATER : k === HL_WOOD ? T_FOREST : T_OPEN;
  }
  for (const c of HL_FORD) type[c] = T_FORD;

  // Ground kept clear of trees and houses: the bases and a square round every flag.
  const clear = new Uint8Array(CELL_COUNT);
  const keep = (cx: number, cy: number, r: number) => {
    for (let y = cy - r; y <= cy + r; y++) {
      for (let x = cx - r; x <= cx + r; x++) {
        if (x < 0 || y < 0 || x >= N || y >= N) continue;
        if ((x - cx) * (x - cx) + (y - cy) * (y - cy) > r * r) continue;
        const c = y * N + x;
        clear[c] = 1;
        if (type[c] === T_FOREST) type[c] = T_OPEN;
      }
    }
  };
  for (const [bx, by] of BASES) keep(bx, by, BASE_CLEAR);

  // A flag stands on the nearest open spot to its place: a square, a yard, a crossroads.
  const built = new Uint8Array(CELL_COUNT);
  const B = HL_BUILDINGS;
  for (let k = 0; k < B.length; k += 12) {
    for (let y = B[k + 1]; y < B[k + 1] + B[k + 3]; y++)
      for (let x = B[k]; x < B[k] + B[k + 2]; x++) built[y * N + x] = 1;
  }
  const FLAGS = FLAG_PLAN.map((f) => {
    const c = findCell(f.x, f.y, 24, (x, y) => {
      for (let j = y - 1; j <= y + 1; j++) {
        for (let i = x - 1; i <= x + 1; i++) {
          if (i < 0 || j < 0 || i >= N || j >= N) return false;
          if (built[j * N + i] !== 0 || type[j * N + i] !== T_OPEN) return false;
        }
      }
      return true;
    });
    return c < 0 ? f : { ...f, x: c % N, y: Math.trunc(c / N) };
  });

  const map = newMap(heights, type);
  map.layout = 'heartland';
  for (let c = 0; c < CELL_COUNT; c++) {
    const k = cells[c];
    map.road[c] = k === HL_STREET ? ROAD_STREET : k === HL_TRACK ? ROAD_PAVED : 0;
  }
  // The client draws the roads from the survey itself; this says the map has them.
  map.streets.push(0, 0, 0, 0, 0);
  const shapes = new Int32Array(MAX_STRUCTS * SHAPE);
  map.shapes = shapes;

  const at = (c: number) => (c << CELL_SHIFT) + (CELL_FX >> 1);
  for (const f of FLAGS) addTown(map, at(f.x), at(f.y), fx(f.r), f.name);
  /** The flag a building belongs to: the nearest within 34 cells (270 m), or -1. */
  const flagAt = (x: number, y: number) => {
    let best = -1;
    let bestD = 34 * 34 + 1;
    for (let k = 0; k < FLAGS.length; k++) {
      const d = (x - FLAGS[k].x) ** 2 + (y - FLAGS[k].y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = k;
      }
    }
    return best;
  };
  for (let k = 0; k < HL_BRIDGES.length; k += 10) {
    const [x, y, w, h, deck] = HL_BRIDGES.slice(k, k + 5);
    const s = addStructure(map, S_BRIDGE, x, y, w, h, -1, 1);
    map.sBase[s] = map.sEast[s] = deck << 5;
    for (let q = 0; q < 5; q++) shapes[s * SHAPE + q] = HL_BRIDGES[k + 5 + q];
  }
  for (let k = 0; k < B.length; k += 12) {
    const x = B[k];
    const y = B[k + 1];
    const w = B[k + 2];
    const h = B[k + 3];
    if (clear[y * N + x] !== 0) continue;
    const s = addStructure(
      map,
      S_BUILDING,
      x,
      y,
      w,
      h,
      flagAt(x + (w >> 1), y + (h >> 1)),
      B[k + 9],
    );
    if (s < 0) break;
    map.sStyle[s] = B[k + 10];
    // On a slope the ground floor is let into the hill half way.
    let hi = map.sBase[s];
    for (let j = y; j <= y + h; j++)
      for (let i = x; i <= x + w; i++)
        if (heights[j * MAP_VERTS + i] > hi) hi = heights[j * MAP_VERTS + i];
    map.sBase[s] += (hi - map.sBase[s]) >> 1;
    for (let q = 0; q < 5; q++) shapes[s * SHAPE + q] = B[k + 4 + q];
    shapes[s * SHAPE + 5] = B[k + 11];
  }
  finishMap(map);

  for (let side = 0; side < 2; side++) {
    const [bx, by] = BASES[side];
    const c = findCell(bx, by, 20, (x, y) => canPlace(map, x, y, START_PLOT, START_PLOT));
    if (c >= 0) {
      map.startX[side] = c % N;
      map.startY[side] = Math.trunc(c / N);
    }
  }
  for (const [kind, stock, x, y] of sitePlan()) addSite(map, kind, stock, at(x), at(y));

  // The ways across, for the computer: the bridges and the ford, each with where an army
  // forms up on the south and the north bank, and the places at its two ends.
  const lane = (
    mx: number,
    my: number,
    s: readonly [number, number, number],
    n: readonly [number, number, number],
  ): Lane => ({
    x: at(mx),
    y: at(my),
    bankX: [at(s[0]), at(n[0])],
    bankY: [at(s[1]), at(n[1])],
    town: [s[2], n[2]],
  });
  map.lanes = [
    lane(265, 281, [243, 322, 2], [282, 240, 3]),
    lane(229, 257, [200, 288, 0], [240, 226, 3]),
    lane(116, 158, [120, 196, 4], [122, 130, 5]),
    lane(413, 377, [352, 408, 8], [430, 330, -1]),
    lane(457, 475, [420, 452, 8], [478, 470, 9]),
  ];
  return map;
}
