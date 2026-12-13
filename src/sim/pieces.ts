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
export const MAT_COUNT = 8;

/** Bullet energy lost per voxel crossed (a rifle round starts with 6, a machine gun 8). */
export const RESIST = [0, 4, 2, 6, 2, 1, 7, 1];

export const KIND_EXTERIOR = 0;
export const KIND_INTERIOR = 1;
export const KIND_SLAB = 2;
export const KIND_ROOF = 3;
export const KIND_STAIR = 4;
export const KIND_PARAPET = 5;
export const KIND_PROP = 6;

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

/** The boxes that make one wall panel, with its openings. */
export function panelPieces(p: Panel, part: number, out: Piece[]): void {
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
  if (p.kind === PANEL_SOLID) {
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

export function blockPieces(block: Block): Piece[] {
  const out: Piece[] = [];
  block.panels.forEach((p, i) => panelPieces(p, i, out));
  block.slabs.forEach((s, i) => {
    if (s.stair) return;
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
  for (const bld of block.buildings) {
    const sx0 = bld.x0 + bld.stairI * BAY + 300;
    const sz0 = bld.z0 + bld.stairJ * BAY;
    for (let f = 0; f < bld.floors; f++) {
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
          part: -1,
          building: bld.id,
        });
      }
    }
    const y = bld.floors * STOREY;
    const par = (x0: number, z0: number, x1: number, z1: number) =>
      out.push({
        x0,
        x1,
        y0: y,
        y1: y + PARAPET,
        z0,
        z1,
        mat: MAT_BRICK,
        kind: KIND_PARAPET,
        part: -1,
        building: bld.id,
      });
    par(bld.x0, bld.z0, bld.x1, bld.z0 + WALL);
    par(bld.x0, bld.z1 - WALL, bld.x1, bld.z1);
    par(bld.x0, bld.z0, bld.x0 + WALL, bld.z1);
    par(bld.x1 - WALL, bld.z0, bld.x1, bld.z1);
  }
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
  return out;
}
