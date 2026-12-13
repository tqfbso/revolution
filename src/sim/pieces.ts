// The block as solid boxes in integer millimetres: every wall pier, sill, lintel, slab cell,
// stair step, parapet and solid prop. Voxels, navigation and the renderer all come from this
// list, so what a man can see and shoot through is exactly what is drawn.
import {
  BAY,
  PANEL_DOOR,
  PANEL_OPEN,
  PANEL_SOLID,
  PANEL_WINDOW,
  PARAPET,
  PROP_BARRIER,
  PROP_BENCH,
  PROP_BIN,
  PROP_CAR,
  PROP_CRATE,
  PROP_SANDBAG,
  SLAB,
  STOREY,
  WALL,
  type Block,
  type Panel,
} from './block';

// Materials: how much a bullet loses crossing one voxel of it, and what it is drawn as.
export const MAT_AIR = 0;
export const MAT_BRICK = 1; // exterior walls, parapets
export const MAT_PLASTER = 2; // interior partitions
export const MAT_CONCRETE = 3; // slabs, stairs, roofs
export const MAT_METAL = 4; // car bodies
export const MAT_WOOD = 5; // crates, benches
export const MAT_SAND = 6; // sandbags
export const MAT_PLASTIC = 7; // bins, barriers are concrete-filled: see below
export const MAT_RUBBLE = 8; // broken masonry and concrete from collapses
export const MAT_COUNT = 9;

/** Bullet energy lost per voxel crossed (a rifle round starts with 6, a machine gun 8). */
export const RESIST = [0, 4, 2, 6, 2, 1, 7, 1, 5];

/** State of a structural part (panel or slab). */
export const PART_INTACT = 0;
export const PART_HOLED = 1; // a breach blown through: a man-sized hole, still load-bearing
export const PART_GONE = 2;

export const KIND_EXTERIOR = 0;
export const KIND_INTERIOR = 1;
export const KIND_SLAB = 2;
export const KIND_ROOF = 3;
export const KIND_STAIR = 4;
export const KIND_PARAPET = 5;
export const KIND_PROP = 6;
export const KIND_RUBBLE = 7;

export interface Piece {
  x0: number;
  y0: number;
  z0: number;
  x1: number;
  y1: number;
  z1: number;
  mat: number;
  kind: number;
  /** structural part: panel index for walls, slab index for slabs, prop index for props */
  part: number;
  building: number;
}

/** The boxes that make one wall panel, with its openings (or its breach, once holed). */
export function panelPieces(p: Panel, part: number, out: Piece[], state = PART_INTACT): void {
  if (state === PART_GONE) return;
  const t = WALL / 2;
  const alongX = p.az === p.bz;
  const a = alongX ? Math.min(p.ax, p.bx) : Math.min(p.az, p.bz);
  const b = alongX ? Math.max(p.ax, p.bx) : Math.max(p.az, p.bz);
  const c = alongX ? p.az : p.ax;
  const mat = p.side < 0 ? MAT_PLASTER : MAT_BRICK;
  const kind = p.side < 0 ? KIND_INTERIOR : KIND_EXTERIOR;
  const push = (u0: number, u1: number, y0: number, y1: number) => {
    if (u1 <= u0 || y1 <= y0) return;
    out.push(
      alongX
        ? { x0: u0, x1: u1, y0, y1, z0: c - t, z1: c + t, mat, kind, part, building: p.building }
        : { x0: c - t, x1: c + t, y0, y1, z0: u0, z1: u1, mat, kind, part, building: p.building },
    );
  };
  const y0 = p.y0;
  const y1 = p.y1 - SLAB;
  if (state === PART_HOLED) {
    // A breach from the floor up: what was a window becomes a 1.6 m gap, anything else 1.4 m.
    const pier = Math.trunc((b - a - (p.kind === PANEL_WINDOW ? 1600 : 1400)) / 2);
    push(a, a + pier, y0, y0 + 2200);
    push(b - pier, b, y0, y0 + 2200);
    push(a, b, y0 + 2200, y1);
  } else if (p.kind === PANEL_SOLID) {
    push(a, b, y0, y1);
  } else if (p.kind === PANEL_WINDOW) {
    const pier = Math.trunc((b - a - 1600) / 2);
    push(a, b, y0, y0 + 900); // sill wall
    push(a, b, y0 + 2200, y1); // lintel
    push(a, a + pier, y0 + 900, y0 + 2200);
    push(b - pier, b, y0 + 900, y0 + 2200);
  } else if (p.kind === PANEL_DOOR || p.kind === PANEL_OPEN) {
    const pier = Math.trunc((b - a - 1100) / 2);
    push(a, a + pier, y0, y0 + 2200);
    push(b - pier, b, y0, y0 + 2200);
    push(a, b, y0 + 2200, y1);
  }
}

/** Solid footprint of a prop for cover and sight, centred, before rotation: [sx, sy, sz, mat]. */
export const PROP_SOLID: Record<number, [number, number, number, number]> = {
  [PROP_CAR]: [4200, 1450, 1800, MAT_METAL],
  [PROP_BIN]: [1200, 1100, 800, MAT_PLASTIC],
  [PROP_BARRIER]: [1500, 800, 500, MAT_CONCRETE],
  [PROP_CRATE]: [800, 800, 800, MAT_WOOD],
  [PROP_SANDBAG]: [1100, 450, 500, MAT_SAND],
  [PROP_BENCH]: [1800, 500, 500, MAT_WOOD],
};

/** Part states and rubble that change the block from how it was built. */
export interface Damage {
  panel: Uint8Array;
  slab: Uint8Array;
  /** rubble height (mm) on the ground per 1 m cell, from the map corner, row by row */
  rubble: Int16Array;
  rubbleNx: number;
}

export function blockPieces(block: Block, dmg?: Damage): Piece[] {
  const out: Piece[] = [];
  block.panels.forEach((p, i) => panelPieces(p, i, out, dmg ? dmg.panel[i] : PART_INTACT));
  block.slabs.forEach((s, i) => {
    if (s.stair) return;
    if (dmg && dmg.slab[i] === PART_GONE) return;
    const roof = s.floor === block.buildings[s.building].floors;
    const y0 = s.floor === 0 ? 0 : s.y - SLAB;
    const y1 = s.floor === 0 ? 120 : s.y;
    out.push({
      x0: s.x0,
      x1: s.x1,
      y0,
      y1,
      z0: s.z0,
      z1: s.z1,
      mat: MAT_CONCRETE,
      kind: roof ? KIND_ROOF : KIND_SLAB,
      part: i,
      building: s.building,
    });
  });
  // Stair flights: flight f rests on the landing at the top, the slab cell past the stair
  // opening on floor f + 1, and goes when that landing does.
  const landing = new Map<string, number>();
  block.slabs.forEach((s, i) => landing.set(`${s.building}:${s.floor}:${s.i}:${s.j}`, i));
  for (const bld of block.buildings) {
    const sx0 = bld.x0 + bld.stairI * BAY + 300;
    const sz0 = bld.z0 + bld.stairJ * BAY;
    for (let f = 0; f < bld.floors; f++) {
      const land = landing.get(`${bld.id}:${f + 1}:${bld.stairI}:${bld.stairJ + 1}`) ?? -1;
      if (dmg && land >= 0 && dmg.slab[land] === PART_GONE) continue;
      const base = f * STOREY;
      for (let k = 0; k < 16; k++) {
        const rise = Math.trunc((STOREY * (k + 1)) / 16);
        out.push({
          x0: sx0,
          x1: sx0 + 1200,
          y0: base + rise - 190,
          y1: base + rise,
          z0: sz0 + Math.trunc((k * BAY) / 16),
          z1: sz0 + Math.trunc(((k + 1) * BAY) / 16),
          mat: MAT_CONCRETE,
          kind: KIND_STAIR,
          part: land,
          building: bld.id,
        });
      }
    }
  }
  // Roof parapets, one per top-storey wall panel, so they fall with the wall under them.
  block.panels.forEach((p, i) => {
    if (p.side < 0 || p.floor !== block.buildings[p.building].floors - 1) return;
    if (dmg && dmg.panel[i] === PART_GONE) return;
    const box = parapetBox(p);
    out.push({ ...box, mat: MAT_BRICK, kind: KIND_PARAPET, part: i, building: p.building });
  });
  block.props.forEach((p, i) => {
    const solid = PROP_SOLID[p.kind];
    if (!solid) return;
    const [sx, sy, sz, mat] = solid;
    // Props sit on a quarter-turn grid for the simulation: wider axis follows the heading.
    const q = Math.trunc(((p.heading + 8192) % 65536) / 16384) % 2;
    const hx = Math.trunc((q === 0 ? sx : sz) / 2);
    const hz = Math.trunc((q === 0 ? sz : sx) / 2);
    out.push({
      x0: p.x - hx,
      x1: p.x + hx,
      y0: 0,
      y1: sy,
      z0: p.z - hz,
      z1: p.z + hz,
      mat,
      kind: KIND_PROP,
      part: i,
      building: -1,
    });
  });
  if (dmg) {
    // Rubble on the ground: a column per 1 m cell, as high as the heap there.
    const n = dmg.rubbleNx;
    for (let k = 0; k < dmg.rubble.length; k++) {
      const h = dmg.rubble[k];
      if (h <= 0) continue;
      const x0 = block.minX + (k % n) * 1000;
      const z0 = block.minZ + Math.trunc(k / n) * 1000;
      out.push({
        x0,
        x1: x0 + 1000,
        y0: 0,
        y1: h,
        z0,
        z1: z0 + 1000,
        mat: MAT_RUBBLE,
        kind: KIND_RUBBLE,
        part: k,
        building: -1,
      });
    }
  }
  return out;
}

export interface BoxMm {
  x0: number;
  y0: number;
  z0: number;
  x1: number;
  y1: number;
  z1: number;
}

/** The parapet on top of a top-storey exterior panel. */
export function parapetBox(p: Panel): BoxMm {
  const t = WALL / 2;
  const y0 = p.y1;
  const y1 = p.y1 + PARAPET;
  if (p.az === p.bz) {
    const a = Math.min(p.ax, p.bx);
    const b = Math.max(p.ax, p.bx);
    return { x0: a, x1: b, y0, y1, z0: p.az - t, z1: p.az + t };
  }
  const a = Math.min(p.az, p.bz);
  const b = Math.max(p.az, p.bz);
  return { x0: p.ax - t, x1: p.ax + t, y0, y1, z0: a, z1: b };
}
