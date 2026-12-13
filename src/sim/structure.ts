// Destruction: blasts damage wall panels and slab cells, and what loses its support falls.
// A masonry model kept deliberately simple and fully integer:
// - a wall panel stands on the panel below it (the ground storey stands on the ground);
//   a holed panel still carries load, a gone one does not;
// - a slab cell stands if a wall panel of the storey below runs along one of its edges, or
//   if a neighbouring cell on the same floor does (a slab cantilevers one bay, no further);
// - what falls is gone; a falling slab hits the slab below it, and its mass and the wall's
//   end up as rubble heaped on the ground, which gives cover and, if high, blocks the way.
// Collapse runs in waves, one every few ticks, so a building comes down over a second or
// so instead of in one frame, and every machine sees the same waves on the same ticks.
import { BAY, WALL, type Block } from './block';
import { isqrt } from './fixed';
import { PART_GONE, PART_HOLED, PART_INTACT, type BoxMm, type Damage } from './pieces';
import { nextInt } from './rng';

export const WAVE_TICKS = 4; // ticks between collapse waves
const HP_BRICK = 1000;
const HP_PLASTER = 400;
const HP_SLAB = 1400;
const SLAB_IMPACT = 800; // damage a falling slab does to the one below
const RUBBLE_SLAB = 450; // mm of heap a fallen slab cell leaves over its 3 x 3 m
const RUBBLE_PANEL = 350; // mm a fallen wall panel leaves along a 3 m x 3 m strip
const RUBBLE_MAX = 2800;

export interface Structure extends Damage {
  panelHp: Int16Array;
  slabHp: Int16Array;
  /** the panel directly below each panel, or -1 */
  below: Int32Array;
  /** per slab: the panels of the storey below along its edges (CSR) */
  slabWallAt: Int32Array;
  slabWalls: Int32Array;
  /** per slab: four neighbouring slab cells on the same floor, -1 none */
  slabNbr: Int32Array;
  /** per slab: the cell directly below it, -1 none */
  slabDown: Int32Array;
  /** the world's random stream, for the ragged edges of rubble heaps */
  rng: Uint32Array;
  /** 1 if the part was destroyed or holed and its neighbourhood must be rechecked */
  waveIn: number; // ticks to the next collapse wave, or -1
  /** bumps on every change, so the renderer knows to rebuild and the hash to rehash */
  version: number;
  /** hash of the damage state, and the version it was taken at */
  hash: number;
  hashedVersion: number;
  /** what happened this tick, for the renderer's debris: kind (0 panel, 1 slab), part */
  events: number[];
  /** area changed since the world last refreshed voxels and navigation, in mm; x0 > x1 if none */
  dirty: BoxMm;
}

export function createStructure(block: Block, rng: Uint32Array): Structure {
  const np = block.panels.length;
  const ns = block.slabs.length;
  const rubbleNx = Math.trunc((block.maxX - block.minX) / 1000);
  const rubbleNz = Math.trunc((block.maxZ - block.minZ) / 1000);
  const st: Structure = {
    panel: new Uint8Array(np),
    slab: new Uint8Array(ns),
    rubble: new Int16Array(rubbleNx * rubbleNz),
    rubbleNx,
    panelHp: new Int16Array(np),
    slabHp: new Int16Array(ns),
    below: new Int32Array(np).fill(-1),
    slabWallAt: new Int32Array(ns + 1),
    slabWalls: new Int32Array(0),
    slabNbr: new Int32Array(ns * 4).fill(-1),
    slabDown: new Int32Array(ns).fill(-1),
    rng,
    waveIn: -1,
    version: 0,
    hash: 0,
    hashedVersion: -1,
    events: [],
    dirty: emptyBox(),
  };
  // Panels: hit points by material, and the panel under each one.
  const key = (b: number, f: number, ax: number, az: number, bx: number, bz: number) =>
    `${b}:${f}:${ax}:${az}:${bx}:${bz}`;
  const byKey = new Map<string, number>();
  block.panels.forEach((p, i) => {
    st.panelHp[i] = p.side < 0 ? HP_PLASTER : HP_BRICK;
    byKey.set(key(p.building, p.floor, p.ax, p.az, p.bx, p.bz), i);
  });
  block.panels.forEach((p, i) => {
    if (p.floor === 0) return;
    st.below[i] = byKey.get(key(p.building, p.floor - 1, p.ax, p.az, p.bx, p.bz)) ?? -1;
  });
  // Slabs: hit points, the walls under each edge, and the neighbours.
  const cell = new Map<string, number>();
  block.slabs.forEach((s, i) => {
    st.slabHp[i] = HP_SLAB;
    cell.set(`${s.building}:${s.floor}:${s.i}:${s.j}`, i);
  });
  const walls: number[] = [];
  const byFloor = new Map<string, number[]>();
  block.panels.forEach((p, i) => {
    const k = `${p.building}:${p.floor}`;
    let list = byFloor.get(k);
    if (!list) byFloor.set(k, (list = []));
    list.push(i);
  });
  block.slabs.forEach((s, i) => {
    st.slabWallAt[i] = walls.length;
    const nb = [
      [s.i + 1, s.j],
      [s.i - 1, s.j],
      [s.i, s.j + 1],
      [s.i, s.j - 1],
    ];
    nb.forEach(([a, b], k) => {
      st.slabNbr[i * 4 + k] = cell.get(`${s.building}:${s.floor}:${a}:${b}`) ?? -1;
    });
    st.slabDown[i] = cell.get(`${s.building}:${s.floor - 1}:${s.i}:${s.j}`) ?? -1;
    if (s.floor === 0) return;
    for (const pi of byFloor.get(`${s.building}:${s.floor - 1}`) ?? []) {
      const p = block.panels[pi];
      if (p.az === p.bz) {
        // along x: on the slab's north or south edge, overlapping it by half a bay
        const onEdge = Math.abs(p.az - s.z0) <= WALL || Math.abs(p.az - s.z1) <= WALL;
        const lap = Math.min(s.x1, Math.max(p.ax, p.bx)) - Math.max(s.x0, Math.min(p.ax, p.bx));
        if (onEdge && lap >= BAY / 2) walls.push(pi);
      } else {
        const onEdge = Math.abs(p.ax - s.x0) <= WALL || Math.abs(p.ax - s.x1) <= WALL;
        const lap = Math.min(s.z1, Math.max(p.az, p.bz)) - Math.max(s.z0, Math.min(p.az, p.bz));
        if (onEdge && lap >= BAY / 2) walls.push(pi);
      }
    }
  });
  st.slabWallAt[ns] = walls.length;
  st.slabWalls = Int32Array.from(walls);
  return st;
}

function emptyBox(): BoxMm {
  return { x0: 1e9, y0: 1e9, z0: 1e9, x1: -1e9, y1: -1e9, z1: -1e9 };
}

function grow(b: BoxMm, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) {
  b.x0 = Math.min(b.x0, x0);
  b.y0 = Math.min(b.y0, y0);
  b.z0 = Math.min(b.z0, z0);
  b.x1 = Math.max(b.x1, x1);
  b.y1 = Math.max(b.y1, y1);
  b.z1 = Math.max(b.z1, z1);
}

export function takeDirty(st: Structure): BoxMm | null {
  const d = st.dirty;
  if (d.x0 > d.x1) return null;
  st.dirty = emptyBox();
  return d;
}

/** Bounding box of a panel or slab, in mm. */
function panelBox(block: Block, i: number): BoxMm {
  const p = block.panels[i];
  const t = WALL / 2;
  return {
    x0: Math.min(p.ax, p.bx) - t,
    x1: Math.max(p.ax, p.bx) + t,
    y0: p.y0,
    y1: p.y1,
    z0: Math.min(p.az, p.bz) - t,
    z1: Math.max(p.az, p.bz) + t,
  };
}

function slabBox(block: Block, i: number): BoxMm {
  const s = block.slabs[i];
  return { x0: s.x0, x1: s.x1, y0: s.y - 250, y1: s.y, z0: s.z0, z1: s.z1 };
}

/** Distance in mm from a point to a box (0 inside). */
function distToBox(b: BoxMm, x: number, y: number, z: number): number {
  const dx = x < b.x0 ? b.x0 - x : x > b.x1 ? x - b.x1 : 0;
  const dy = y < b.y0 ? b.y0 - y : y > b.y1 ? y - b.y1 : 0;
  const dz = z < b.z0 ? b.z0 - z : z > b.z1 ? z - b.z1 : 0;
  return isqrt(dx * dx + dy * dy + dz * dz);
}

/** Radius in mm that a charge of `power` (1 to 20, about kilograms of explosive) reaches. */
export function blastRadius(power: number): number {
  return 1500 + power * 350;
}

/**
 * A charge goes off at (x, y, z). Parts within reach take damage falling off with distance;
 * a panel at half its strength is holed, at none it is gone. Returns the radius.
 */
export function blast(
  block: Block,
  st: Structure,
  x: number,
  y: number,
  z: number,
  power: number,
): number {
  const r = blastRadius(power);
  const peak = 500 + power * 160;
  const hit = (hp: Int16Array, state: Uint8Array, i: number, b: BoxMm, kind: number) => {
    if (state[i] === PART_GONE) return;
    const d = distToBox(b, x, y, z);
    if (d >= r) return;
    const dmg = Math.trunc((peak * (r - d)) / r);
    const full = kind === 0 ? (block.panels[i].side < 0 ? HP_PLASTER : HP_BRICK) : HP_SLAB;
    hp[i] = Math.max(0, hp[i] - dmg);
    if (hp[i] === 0) remove(block, st, kind, i);
    else if (kind === 0 && state[i] === PART_INTACT && hp[i] * 2 <= full) {
      state[i] = PART_HOLED;
      st.events.push(0, i, 1);
      grow(st.dirty, b.x0, b.y0, b.z0, b.x1, b.y1, b.z1);
      st.version++;
    }
  };
  for (let i = 0; i < block.panels.length; i++) hit(st.panelHp, st.panel, i, panelBox(block, i), 0);
  for (let i = 0; i < block.slabs.length; i++) {
    if (block.slabs[i].stair || block.slabs[i].floor === 0) continue;
    hit(st.slabHp, st.slab, i, slabBox(block, i), 1);
  }
  if (st.waveIn < 0) st.waveIn = WAVE_TICKS;
  st.version++; // hit points changed even where nothing broke
  return r;
}

/** Take a part out: it falls, leaving rubble, and the structure is rechecked next wave. */
function remove(block: Block, st: Structure, kind: number, i: number): void {
  if (kind === 0) {
    if (st.panel[i] === PART_GONE) return;
    st.panel[i] = PART_GONE;
    st.panelHp[i] = 0;
    const b = panelBox(block, i);
    grow(st.dirty, b.x0, b.y0, b.z0, b.x1, b.y1 + 1000, b.z1); // its parapet too
    // The wall's mass lands in a strip either side of where it stood.
    const p = block.panels[i];
    const cx = (p.ax + p.bx) >> 1;
    const cz = (p.az + p.bz) >> 1;
    const alongX = p.az === p.bz;
    heap(
      block,
      st,
      alongX ? cx - BAY / 2 : cx - 1500,
      alongX ? cz - 1500 : cz - BAY / 2,
      alongX ? BAY : 3000,
      alongX ? 3000 : BAY,
      RUBBLE_PANEL,
    );
  } else {
    if (st.slab[i] === PART_GONE) return;
    st.slab[i] = PART_GONE;
    st.slabHp[i] = 0;
    const s = block.slabs[i];
    grow(st.dirty, s.x0, 0, s.z0, s.x1, s.y + 1000, s.z1);
    // It lands on the next slab down, if one still stands, and may take it with it.
    let landed = false;
    for (let j = st.slabDown[i]; j >= 0 && block.slabs[j].floor >= 1; j = st.slabDown[j]) {
      if (st.slab[j] === PART_GONE || block.slabs[j].stair) continue;
      st.slabHp[j] = Math.max(0, st.slabHp[j] - SLAB_IMPACT);
      landed = st.slabHp[j] > 0;
      break;
    }
    if (!landed) heap(block, st, s.x0, s.z0, BAY, BAY, RUBBLE_SLAB);
  }
  st.events.push(kind, i, 2);
  st.version++;
  if (st.waveIn < 0) st.waveIn = WAVE_TICKS;
}

/** Add rubble over a rectangle (mm), with a ragged edge from the simulation's own rng. */
function heap(
  block: Block,
  st: Structure,
  x: number,
  z: number,
  w: number,
  d: number,
  h: number,
): void {
  const n = st.rubbleNx;
  const nz = st.rubble.length / n;
  const i0 = Math.max(0, Math.floor((x - block.minX) / 1000));
  const i1 = Math.min(n - 1, Math.floor((x + w - 1 - block.minX) / 1000));
  const k0 = Math.max(0, Math.floor((z - block.minZ) / 1000));
  const k1 = Math.min(nz - 1, Math.floor((z + d - 1 - block.minZ) / 1000));
  for (let k = k0; k <= k1; k++)
    for (let i = i0; i <= i1; i++) {
      const edge = i === i0 || i === i1 || k === k0 || k === k1;
      const add = edge ? h >> 1 : h;
      const idx = k * n + i;
      st.rubble[idx] = Math.min(RUBBLE_MAX, st.rubble[idx] + add + nextInt(st.rng, 120));
    }
  grow(
    st.dirty,
    block.minX + i0 * 1000,
    0,
    block.minZ + k0 * 1000,
    block.minX + (i1 + 1) * 1000,
    RUBBLE_MAX,
    block.minZ + (k1 + 1) * 1000,
  );
}

/** Is slab i held up: a standing wall under an edge, or a neighbour that has one? */
function slabHeld(st: Structure, block: Block, i: number): boolean {
  if (block.slabs[i].floor === 0) return true;
  if (direct(st, i)) return true;
  for (let k = 0; k < 4; k++) {
    const j = st.slabNbr[i * 4 + k];
    if (j >= 0 && st.slab[j] !== PART_GONE && !block.slabs[j].stair && direct(st, j)) return true;
  }
  return false;
}

function direct(st: Structure, i: number): boolean {
  for (let k = st.slabWallAt[i]; k < st.slabWallAt[i + 1]; k++)
    if (st.panel[st.slabWalls[k]] !== PART_GONE) return true;
  return false;
}

/**
 * One collapse wave, if one is due this tick: every standing part that has lost its support
 * (or was broken by a falling slab) comes down together. Another wave follows if any did.
 */
export function stepStructure(block: Block, st: Structure): void {
  st.events.length = 0;
  if (st.waveIn < 0) return;
  if (st.waveIn > 0) {
    st.waveIn--;
    return;
  }
  st.waveIn = -1;
  const fallP: number[] = [];
  const fallS: number[] = [];
  for (let i = 0; i < block.panels.length; i++) {
    if (st.panel[i] === PART_GONE) continue;
    const b = st.below[i];
    if (st.panelHp[i] <= 0 || (b >= 0 && st.panel[b] === PART_GONE)) fallP.push(i);
  }
  for (let i = 0; i < block.slabs.length; i++) {
    if (st.slab[i] === PART_GONE || block.slabs[i].stair) continue;
    if (st.slabHp[i] <= 0 || !slabHeld(st, block, i)) fallS.push(i);
  }
  for (const i of fallP) remove(block, st, 0, i);
  for (const i of fallS) remove(block, st, 1, i);
}
