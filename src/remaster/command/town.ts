// A place as The Velna's drawing code reads one: hills, land, roads and houses in metres, x east,
// z south, y up. There it comes from a survey of a real town; here it is made from the battlefield
// the game is played on (world.ts), with the origin in the middle of the map.

export interface TownFile {
  land: number[][];
  roads: number[][];
  rails: number[][];
  river: number[][];
  ponds: number[][];
  pitches: number[][];
  squares: number[][];
  trees: number[];
  /** outlines paved from edge to edge: the pavements of the streets */
  paved: number[][];
  /** what certain buildings are, by their number in `buildings`, and how high in metres: see looks.ts */
  landmarks?: [building: number, make: string, height?: number][];
  /** where the streets are furnished: a point in metres, and how far round it */
  heart?: [x: number, z: number, r: number];
}

export const HOUSE = 1;
export const TOWNHOUSE = 2;
export const FLATS = 3;
export const HALL = 4;
export const BARN = 5;
export const CHURCH = 6;
export const CIVIC = 7;
export const GARAGES = 8;
export const SHED = 9;

export interface House {
  id: number;
  x: number;
  z: number;
  /** half the length and half the width, and the way the long side runs */
  hl: number;
  hw: number;
  c: number;
  s: number;
  floors: number;
  floorH: number;
  style: number;
  /** bit 0, 1: the end at - and + is joined to the next piece */
  ends: number;
  base: number;
  /** eaves above the base */
  h: number;
  /** ridge above the eaves */
  roof: number;
  seed: number;
}

export interface Bridge {
  x: number;
  z: number;
  hl: number;
  hw: number;
  c: number;
  s: number;
  deck: number;
}

/** the height of still water */
export const WATER = -0.4 / 0.36;
/** the half side of the fine grids round the origin, and their cell */
export const NEAR = 1424;
export const GRID = 2;
export const GN = (2 * NEAR) / GRID;

/** the lattice the hills are drawn from: corners to a side, and metres from one to the next */
export const VERTS = 385;
export const STEP = 4 / 0.36;
export const WIDE = (VERTS - 1) * STEP;

/** land kinds in the survey */
export const LAND = {
  river: 0,
  pond: 1,
  street: 2,
  track: 3,
  yard: 4,
  field: 5,
  meadow: 6,
  wood: 7,
  works: 8,
  park: 9,
  rail: 10,
  grove: 11,
} as const;

export interface Town {
  file: TownFile;
  /** the middle of the hills */
  mid: { x: number; z: number };
  heights: Float32Array;
  far: Float32Array;
  farSide: number;
  /** the bare ground, bridges left out */
  ground(x: number, z: number): number;
  /** what a man or a vehicle stands on */
  height(x: number, z: number): number;
  /** the kind of land, -1 outside */
  kind(x: number, z: number): number;
  /** the points of a row of the file, from number `from` on, as x, z pairs */
  line(r: readonly number[], from?: number): number[];
  houses: House[];
  bridges: Bridge[];
  onBridge(x: number, z: number, more?: number): Bridge | null;
  /** which house stands on each cell of the fine grid, -1 none */
  house: Int16Array;
  houseAt(x: number, z: number): number;
}
