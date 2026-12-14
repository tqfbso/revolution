// Multi-storey navigation: a 1 m grid per level (ground, each floor, each roof), linked
// within a level by 8-way moves and between levels by stair portals. Searched with A*
// in integers, so every machine finds the same route.
import { BAY, STOREY, type Block } from './block';
import { MM } from './fixed';
import { KIND_RUBBLE, PART_GONE, type Damage, type Piece } from './pieces';

export const CELL = MM; // 1 m
export const LEVELS = 6; // ground plus five storeys or roofs

/** A body standing on a level fills this band above the floor; anything solid in it blocks. */
const BAND_LO = 200;
const BAND_HI = 1700;

export interface Nav {
  minX: number;
  minZ: number;
  nx: number;
  nz: number;
  /** 1 if a man can stand there, by node index */
  walk: Uint8Array;
  /** stair portals: node index to node index, both ways */
  portalFrom: Int32Array;
  portalTo: Int32Array;
  /** per node: index into portal lists of its first portal, -1 if none */
  portalOf: Int32Array;
  // A* scratch, reused
  g: Int32Array;
  came: Int32Array;
  seen: Uint32Array;
  shut: Uint32Array;
  stamp: number;
  /** nodes the last search expanded, for the per-tick budget */
  expanded: number;
  heap: Int32Array;
  heapF: Int32Array;
}

export function nodeIndex(n: Nav, level: number, ix: number, iz: number): number {
  return (level * n.nz + iz) * n.nx + ix;
}

export function nodeOf(n: Nav, x: number, z: number, level: number): number {
  const ix = Math.floor((x - n.minX) / CELL);
  const iz = Math.floor((z - n.minZ) / CELL);
  if (ix < 0 || iz < 0 || ix >= n.nx || iz >= n.nz || level < 0 || level >= LEVELS) return -1;
  return nodeIndex(n, level, ix, iz);
}

/** Centre of a node in mm: [x, y, z]. */
export function nodeCentre(n: Nav, node: number): [number, number, number] {
  const ix = node % n.nx;
  const iz = Math.trunc(node / n.nx) % n.nz;
  const level = Math.trunc(node / (n.nx * n.nz));
  return [n.minX + ix * CELL + CELL / 2, level * STOREY, n.minZ + iz * CELL + CELL / 2];
}

export function nodeLevel(n: Nav, node: number): number {
  return Math.trunc(node / (n.nx * n.nz));
}

export function buildNav(block: Block, pieces: Piece[]): Nav {
  const nx = Math.trunc((block.maxX - block.minX) / CELL);
  const nz = Math.trunc((block.maxZ - block.minZ) / CELL);
  const size = nx * nz * LEVELS;
  const n: Nav = {
    minX: block.minX,
    minZ: block.minZ,
    nx,
    nz,
    walk: new Uint8Array(size),
    portalFrom: new Int32Array(0),
    portalTo: new Int32Array(0),
    portalOf: new Int32Array(size).fill(-1),
    g: new Int32Array(size),
    came: new Int32Array(size),
    seen: new Uint32Array(size),
    shut: new Uint32Array(size),
    stamp: 0,
    expanded: 0,
    heap: new Int32Array(size),
    heapF: new Int32Array(size),
  };
  refreshNav(n, block, pieces, undefined, 0, nx - 1, 0, nz - 1);
  return n;
}

/** Rubble lower than this is climbed over; higher blocks the cell. */
export const RUBBLE_CLIMB = 1300;

/**
 * Recompute which cells are walkable in a rectangle of cells (inclusive), on every level,
 * from the pieces as they now stand, then relink the stair portals. Used once for the whole
 * map and again for the area around anything that is destroyed.
 */
export function refreshNav(
  n: Nav,
  block: Block,
  pieces: Piece[],
  dmg: Damage | undefined,
  i0: number,
  i1: number,
  k0: number,
  k1: number,
): void {
  i0 = Math.max(0, i0);
  k0 = Math.max(0, k0);
  i1 = Math.min(n.nx - 1, i1);
  k1 = Math.min(n.nz - 1, k1);
  const x0 = n.minX + i0 * CELL;
  const z0 = n.minZ + k0 * CELL;
  const x1 = n.minX + (i1 + 1) * CELL;
  const z1 = n.minZ + (k1 + 1) * CELL;
  // Floors: the ground everywhere, then each standing slab cell at its level.
  for (let level = 0; level < LEVELS; level++)
    for (let k = k0; k <= k1; k++)
      for (let i = i0; i <= i1; i++) n.walk[nodeIndex(n, level, i, k)] = level === 0 ? 1 : 0;
  block.slabs.forEach((s, idx) => {
    if (s.stair || s.floor === 0 || s.floor >= LEVELS) return;
    if (dmg && dmg.slab[idx] === PART_GONE) return;
    if (s.x1 <= x0 || s.x0 >= x1 || s.z1 <= z0 || s.z0 >= z1) return;
    for (let x = Math.max(s.x0, x0); x < Math.min(s.x1, x1); x += CELL)
      for (let z = Math.max(s.z0, z0); z < Math.min(s.z1, z1); z += CELL) {
        const node = nodeOf(n, x, z, s.floor);
        if (node >= 0) n.walk[node] = 1;
      }
  });
  // Anything solid in the body band of a level blocks the cells it overlaps; rubble only
  // where the heap is too high to climb.
  for (const p of pieces) {
    if (p.x1 <= x0 || p.x0 >= x1 || p.z1 <= z0 || p.z0 >= z1) continue;
    for (let level = 0; level < LEVELS; level++) {
      const lo = level * STOREY + BAND_LO;
      const hi = level * STOREY + BAND_HI;
      if (p.y1 <= lo || p.y0 >= hi) continue;
      if (p.kind === KIND_RUBBLE && p.y1 - level * STOREY <= RUBBLE_CLIMB) continue;
      const a0 = Math.max(i0, Math.floor((p.x0 - n.minX) / CELL));
      const a1 = Math.min(i1, Math.ceil((p.x1 - n.minX) / CELL) - 1);
      const b0 = Math.max(k0, Math.floor((p.z0 - n.minZ) / CELL));
      const b1 = Math.min(k1, Math.ceil((p.z1 - n.minZ) / CELL) - 1);
      for (let k = b0; k <= b1; k++)
        for (let i = a0; i <= a1; i++) n.walk[nodeIndex(n, level, i, k)] = 0;
    }
  }
  linkStairs(n, block);
}

/** Stair portals: from the cell before the foot of each flight to the cell past its top. */
function linkStairs(n: Nav, block: Block): void {
  for (let i = 0; i < n.portalFrom.length; i++) n.portalOf[n.portalFrom[i]] = -1;
  const from: number[] = [];
  const to: number[] = [];
  for (const b of block.buildings) {
    const x = b.x0 + b.stairI * BAY + 1500;
    const zFoot = b.z0 + b.stairJ * BAY - 500;
    const zTop = b.z0 + (b.stairJ + 1) * BAY + 500;
    for (let f = 0; f < b.floors && f + 1 < LEVELS; f++) {
      const a = nodeOf(n, x, zFoot, f);
      const c = nodeOf(n, x, zTop, f + 1);
      if (a < 0 || c < 0 || !n.walk[a] || !n.walk[c]) continue;
      from.push(a, c);
      to.push(c, a);
    }
  }
  n.portalFrom = Int32Array.from(from);
  n.portalTo = Int32Array.from(to);
  for (let i = from.length - 1; i >= 0; i--) n.portalOf[from[i]] = i;
}

const DX = [1, -1, 0, 0, 1, 1, -1, -1];
const DZ = [0, 0, 1, -1, 1, -1, 1, -1];
const COST = [10, 10, 10, 10, 14, 14, 14, 14];
const PORTAL_COST = 60;

function heuristic(n: Nav, a: number, b: number): number {
  const plane = n.nx * n.nz;
  // octile distance on the grid plus a toll per level
  const ax = a % n.nx;
  const az = Math.trunc(a / n.nx) % n.nz;
  const bx = b % n.nx;
  const bz = Math.trunc(b / n.nx) % n.nz;
  const dx = Math.abs(ax - bx);
  const dz = Math.abs(az - bz);
  const dl = Math.abs(Math.trunc(a / plane) - Math.trunc(b / plane));
  // weighted by 5/4: a slightly longer route found with far fewer nodes searched
  return Math.trunc(((10 * (dx + dz) - 6 * Math.min(dx, dz) + dl * 30) * 5) / 4);
}

/**
 * A* from start to goal. Writes the route (excluding start, including goal) into `out` and
 * returns its length, or -1 if there is none within `maxExpand` nodes. Ties are broken by
 * node index, so the route is the same on every machine.
 */
export function findPath(
  n: Nav,
  start: number,
  goal: number,
  out: Int32Array,
  maxExpand = 30000,
): number {
  if (start < 0 || goal < 0 || !n.walk[goal]) return -1;
  if (start === goal) return 0;
  n.stamp = (n.stamp + 1) >>> 0;
  if (n.stamp === 0) {
    n.seen.fill(0);
    n.shut.fill(0);
    n.stamp = 1;
  }
  const st = n.stamp;
  const heap = n.heap;
  const hf = n.heapF;
  let size = 0;
  const push = (node: number, f: number) => {
    let i = size++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (hf[p] < f || (hf[p] === f && heap[p] < node)) break;
      heap[i] = heap[p];
      hf[i] = hf[p];
      i = p;
    }
    heap[i] = node;
    hf[i] = f;
  };
  const pop = (): number => {
    const top = heap[0];
    size--;
    const node = heap[size];
    const f = hf[size];
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= size) break;
      if (c + 1 < size && (hf[c + 1] < hf[c] || (hf[c + 1] === hf[c] && heap[c + 1] < heap[c])))
        c++;
      if (f < hf[c] || (f === hf[c] && node < heap[c])) break;
      heap[i] = heap[c];
      hf[i] = hf[c];
      i = c;
    }
    heap[i] = node;
    hf[i] = f;
    return top;
  };
  n.g[start] = 0;
  n.seen[start] = st;
  n.came[start] = -1;
  push(start, heuristic(n, start, goal));
  let expanded = 0;
  n.expanded = 0;
  while (size > 0) {
    const cur = pop();
    if (n.shut[cur] === st) continue;
    if (cur === goal) break;
    n.shut[cur] = st;
    n.expanded = ++expanded;
    if (expanded > maxExpand) return -1;
    const gc = n.g[cur];
    const ix = cur % n.nx;
    const iz = Math.trunc(cur / n.nx) % n.nz;
    const base = cur - (iz * n.nx + ix);
    for (let d = 0; d < 8; d++) {
      const jx = ix + DX[d];
      const jz = iz + DZ[d];
      if (jx < 0 || jz < 0 || jx >= n.nx || jz >= n.nz) continue;
      const nb = base + jz * n.nx + jx;
      if (!n.walk[nb]) continue;
      if (d >= 4 && (!n.walk[base + iz * n.nx + jx] || !n.walk[base + jz * n.nx + ix])) continue; // no corner cutting
      const g = gc + COST[d];
      if (n.seen[nb] === st && g >= n.g[nb]) continue;
      n.seen[nb] = st;
      n.g[nb] = g;
      n.came[nb] = cur;
      push(nb, g + heuristic(n, nb, goal));
    }
    for (
      let p = n.portalOf[cur];
      p >= 0 && p < n.portalFrom.length && n.portalFrom[p] === cur;
      p++
    ) {
      const nb = n.portalTo[p];
      const g = gc + PORTAL_COST;
      if (n.seen[nb] === st && g >= n.g[nb]) continue;
      n.seen[nb] = st;
      n.g[nb] = g;
      n.came[nb] = cur;
      push(nb, g + heuristic(n, nb, goal));
    }
  }
  if (n.seen[goal] !== st) return -1;
  let len = 0;
  for (let c = goal; c !== start; c = n.came[c]) len++;
  if (len > out.length) return -1;
  let i = len;
  for (let c = goal; c !== start; c = n.came[c]) out[--i] = c;
  return len;
}

/** Whether a man walks straight from one node centre to another on the same level: every
 * point along the line every 25 cm, and 30 cm either side of it in x and z, stands on
 * walkable ground. Integer only, so every machine agrees. */
export function clearWalk(n: Nav, a: number, b: number): boolean {
  const [ax, , az] = nodeCentre(n, a);
  const [bx, , bz] = nodeCentre(n, b);
  const level = nodeLevel(n, a);
  if (nodeLevel(n, b) !== level) return false;
  const dx = bx - ax;
  const dz = bz - az;
  const steps = Math.trunc(Math.max(Math.abs(dx), Math.abs(dz)) / 250) + 1;
  for (let k = 0; k <= steps; k++) {
    const x = ax + Math.trunc((dx * k) / steps);
    const z = az + Math.trunc((dz * k) / steps);
    for (let o = 0; o < 5; o++) {
      const ox = o === 1 ? 300 : o === 2 ? -300 : 0;
      const oz = o === 3 ? 300 : o === 4 ? -300 : 0;
      const c = nodeOf(n, x + ox, z + oz, level);
      if (c < 0 || !n.walk[c]) return false;
    }
  }
  return true;
}

/** Straighten a grid path in place (string pulling): from each corner, skip ahead to the
 * farthest node in a clear straight line on the same level, looking at most STRAIGHT_AHEAD
 * nodes on (a long straight run just keeps a corner every so often, in line). Stairs stay as
 * they are. Returns the new length. */
const STRAIGHT_AHEAD = 16;

export function straighten(n: Nav, start: number, path: Int32Array, len: number): number {
  let anchor = start;
  let i = 0;
  let out = 0;
  while (i < len) {
    let j = i;
    while (
      j + 1 < len &&
      j + 1 - i < STRAIGHT_AHEAD &&
      nodeLevel(n, path[j + 1]) === nodeLevel(n, anchor) &&
      nodeLevel(n, path[j]) === nodeLevel(n, anchor) &&
      clearWalk(n, anchor, path[j + 1])
    )
      j++;
    path[out++] = path[j];
    anchor = path[j];
    i = j + 1;
  }
  return out;
}

/** The nearest walkable node to a point on a level, searching outwards in rings. */
export function nearestWalkable(n: Nav, x: number, z: number, level: number, radius = 6): number {
  const c = nodeOf(n, x, z, level);
  if (c >= 0 && n.walk[c]) return c;
  for (let r = 1; r <= radius; r++)
    for (let dz = -r; dz <= r; dz++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
        const m = nodeOf(n, x + dx * CELL, z + dz * CELL, level);
        if (m >= 0 && n.walk[m]) return m;
      }
  return -1;
}
