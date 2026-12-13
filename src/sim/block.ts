// The city block of the M1 slice as structure: buildings made of wall panels, slabs and
// stairs, laid out on a 3 m bay grid. The simulation (navigation, sight, destruction) and
// the renderer both build from this one description, so the fight and the picture agree.
// All lengths are integer millimetres; y is up.
import { mm } from './fixed';
import { nextInt, seedRng } from './rng';

export const BAY = mm(3); // panel width and slab cell size
export const STOREY = mm(3); // floor to floor
export const WALL = mm(0.3); // wall thickness
export const SLAB = mm(0.25); // slab thickness
export const PARAPET = mm(0.9);

export const PANEL_SOLID = 0;
export const PANEL_WINDOW = 1;
export const PANEL_DOOR = 2;
export const PANEL_OPEN = 3; // a doorway with no door leaf, for interior walls

export const SIDE_N = 0; // facing -z
export const SIDE_E = 1; // facing +x
export const SIDE_S = 2; // facing +z
export const SIDE_W = 3; // facing -x

export interface Building {
  id: number;
  /** footprint, outer faces of the walls */
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  floors: number;
  /** slab cell (bay grid) that holds the stair on every floor */
  stairI: number;
  stairJ: number;
}

/** One wall panel: a bay wide, a storey high. The unit of cover, sight and destruction. */
export interface Panel {
  building: number;
  floor: number;
  kind: number;
  /** exterior side, or -1 for an interior partition */
  side: number;
  /** wall centreline segment, axis-aligned */
  ax: number;
  az: number;
  bx: number;
  bz: number;
  y0: number;
  y1: number;
}

/** One slab cell: a bay square, at the floor of a storey (floor = floors means the roof). */
export interface Slab {
  building: number;
  floor: number;
  i: number;
  j: number;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  y: number; // top surface
  stair: boolean; // the stair opening: no slab here above the ground floor
}

export interface Prop {
  kind: number;
  x: number;
  z: number;
  heading: number; // 1/65536 turn
}

export const PROP_CAR = 0;
export const PROP_LAMP = 1;
export const PROP_BIN = 2;
export const PROP_BARRIER = 3;
export const PROP_CRATE = 4;
export const PROP_SANDBAG = 5;
export const PROP_TREE = 6;
export const PROP_BENCH = 7;
export const PROP_RUBBLE = 8;
export const PROP_KINDS = 9;

export interface Block {
  /** map bounds */
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
  buildings: Building[];
  panels: Panel[];
  slabs: Slab[];
  props: Prop[];
  /** roads and pavements, rectangles: [x0, z0, x1, z1, kind 0 road 1 pavement 2 courtyard] */
  ground: number[][];
}

// Footprints in bays relative to the block's corner at (-30 m, -30 m).
const LAYOUT: [number, number, number, number, number][] = [
  // i0, j0, i1, j1 (exclusive), floors
  [0, 0, 7, 4, 4], // A: corner block on the two streets
  [7, 0, 13, 4, 3], // B: north terrace
  [13, 0, 20, 6, 5], // C: tall corner block
  [0, 4, 4, 13, 3], // D: west wing
  [16, 6, 20, 13, 2], // E: shops on the east side
  [4, 16, 16, 20, 4], // F: south block across the courtyard
];
const ORIGIN = mm(-30);

export function createBlock(seed = 1): Block {
  const rng = new Uint32Array(1);
  seedRng(rng, seed);
  const b: Block = {
    minX: mm(-60),
    minZ: mm(-60),
    maxX: mm(60),
    maxZ: mm(60),
    buildings: [],
    panels: [],
    slabs: [],
    props: [],
    ground: [],
  };
  // Streets on the north (z < -33) and west (x < -33), pavements against the block.
  b.ground.push([mm(-60), mm(-48), mm(60), mm(-36), 0]);
  b.ground.push([mm(-48), mm(-60), mm(-36), mm(60), 0]);
  b.ground.push([mm(-60), mm(-36), mm(60), mm(-30), 1]);
  b.ground.push([mm(-36), mm(-30), mm(-30), mm(60), 1]);
  b.ground.push([mm(-30), mm(-30), mm(30), mm(30), 2]);

  LAYOUT.forEach(([i0, j0, i1, j1, floors], id) => {
    const x0 = ORIGIN + i0 * BAY;
    const z0 = ORIGIN + j0 * BAY;
    const x1 = ORIGIN + i1 * BAY;
    const z1 = ORIGIN + j1 * BAY;
    const nx = i1 - i0;
    const nz = j1 - j0;
    const stairI = nx - 2;
    const stairJ = nz - 2;
    b.buildings.push({ id, x0, z0, x1, z1, floors, stairI, stairJ });
    const h = WALL / 2;
    for (let f = 0; f < floors; f++) {
      const y0 = f * STOREY;
      const y1 = y0 + STOREY;
      // Exterior walls, centreline inset by half a wall.
      const sides: [number, number, number, number, number, number][] = [
        [SIDE_N, x0, z0 + h, BAY, 0, nx],
        [SIDE_S, x0, z1 - h, BAY, 0, nx],
        [SIDE_W, x0 + h, z0, 0, BAY, nz],
        [SIDE_E, x1 - h, z0, 0, BAY, nz],
      ];
      for (const [side, sx, sz, dx, dz, n] of sides) {
        const doorAt = f === 0 ? doorBay(id, side, n) : -1;
        for (let k = 0; k < n; k++) {
          let kind = PANEL_WINDOW;
          if (k === doorAt) kind = PANEL_DOOR;
          else if (k === 0 || k === n - 1)
            kind = PANEL_SOLID; // corners carry the load
          else if (f === 0 && nextInt(rng, 4) === 0) kind = PANEL_SOLID;
          else if (f > 0 && nextInt(rng, 6) === 0) kind = PANEL_SOLID;
          b.panels.push({
            building: id,
            floor: f,
            kind,
            side,
            ax: sx + k * dx,
            az: sz + k * dz,
            bx: sx + (k + 1) * dx,
            bz: sz + (k + 1) * dz,
            y0,
            y1,
          });
        }
      }
      // One interior partition across the long axis, with an open doorway, making rooms.
      if (nx >= nz) {
        const cx = x0 + Math.floor(nx / 2) * BAY;
        for (let k = 0; k < nz; k++)
          b.panels.push({
            building: id,
            floor: f,
            kind: k === 1 ? PANEL_OPEN : PANEL_SOLID,
            side: -1,
            ax: cx,
            az: k === 0 ? z0 + WALL : z0 + k * BAY,
            bx: cx,
            bz: k === nz - 1 ? z1 - WALL : z0 + (k + 1) * BAY,
            y0,
            y1,
          });
      } else {
        const cz = z0 + Math.floor(nz / 2) * BAY;
        for (let k = 0; k < nx; k++)
          b.panels.push({
            building: id,
            floor: f,
            kind: k === 1 ? PANEL_OPEN : PANEL_SOLID,
            side: -1,
            ax: k === 0 ? x0 + WALL : x0 + k * BAY,
            az: cz,
            bx: k === nx - 1 ? x1 - WALL : x0 + (k + 1) * BAY,
            bz: cz,
            y0,
            y1,
          });
      }
    }
    // Slabs: one per bay cell per level, ground floor to roof.
    for (let f = 0; f <= floors; f++)
      for (let i = 0; i < nx; i++)
        for (let j = 0; j < nz; j++)
          b.slabs.push({
            building: id,
            floor: f,
            i,
            j,
            x0: x0 + i * BAY,
            z0: z0 + j * BAY,
            x1: x0 + (i + 1) * BAY,
            z1: z0 + (j + 1) * BAY,
            y: f * STOREY,
            stair: f > 0 && i === stairI && j === stairJ, // open to the roof: a hatch
          });
  });

  // Props: cars along the streets, lamps on the pavement, cover and clutter in the yard.
  const add = (kind: number, x: number, z: number, heading: number) =>
    b.props.push({ kind, x, z, heading });
  for (let k = 0; k < 6; k++) add(PROP_CAR, mm(-25 + k * 9 + nextInt(rng, 3)), mm(-38.2), 0);
  for (let k = 0; k < 4; k++) add(PROP_CAR, mm(-38.2), mm(-20 + k * 11 + nextInt(rng, 3)), 16384);
  add(PROP_CAR, mm(-42), mm(-44), 6000); // a wreck across the junction
  for (let k = 0; k < 12; k++) add(PROP_LAMP, mm(-57 + k * 10), mm(-34.5), 0);
  for (let k = 0; k < 9; k++) add(PROP_LAMP, mm(-34.5), mm(-25 + k * 10), 0);
  for (let k = 0; k < 40; k++)
    add(PROP_BIN, mm(-58 + nextInt(rng, 116)), mm(-31 - nextInt(rng, 4)), nextInt(rng, 65536));
  for (let k = 0; k < 16; k++) add(PROP_BARRIER, mm(-47 + k * 1.6), mm(-47), 0);
  for (let k = 0; k < 60; k++)
    add(PROP_CRATE, mm(-5 + nextInt(rng, 25)), mm(-2 + nextInt(rng, 16)), nextInt(rng, 65536));
  for (let k = 0; k < 24; k++) add(PROP_SANDBAG, mm(-6 + k * 1.1), mm(14), 0);
  for (let k = 0; k < 8; k++) add(PROP_TREE, mm(-55 + k * 15), mm(-52), 0);
  for (let k = 0; k < 6; k++) add(PROP_TREE, mm(-52), mm(-40 + k * 18), 0);
  for (let k = 0; k < 6; k++) add(PROP_BENCH, mm(-2 + k * 3), mm(8), 0);
  // Rubble and debris on the streets.
  for (let k = 0; k < 70; k++)
    add(PROP_RUBBLE, mm(-58 + nextInt(rng, 116)), mm(-47 + nextInt(rng, 11)), nextInt(rng, 65536));
  for (let k = 0; k < 50; k++)
    add(PROP_RUBBLE, mm(-47 + nextInt(rng, 11)), mm(-30 + nextInt(rng, 88)), nextInt(rng, 65536));
  return b;
}

/** Which exterior bay of a side has the street or yard door, or -1. */
function doorBay(id: number, side: number, n: number): number {
  if (n < 3) return -1;
  const key = (id * 4 + side) % 5;
  if (key === 3) return -1;
  return 1 + ((id + side) % (n - 2));
}
