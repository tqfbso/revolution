// The block as a 3D grid of 0.5 m voxels holding a material each. Sight and bullets march
// through it, so cover, windows and walls behave exactly as the pieces are drawn.
import { MAT_AIR, RESIST, type Piece } from './pieces';

export const VOX = 500; // mm

export interface Voxels {
  minX: number;
  minZ: number;
  nx: number;
  ny: number;
  nz: number;
  mat: Uint8Array;
}

export function createVoxels(
  minX: number,
  minZ: number,
  maxX: number,
  maxZ: number,
  height: number,
): Voxels {
  const nx = Math.trunc((maxX - minX) / VOX);
  const nz = Math.trunc((maxZ - minZ) / VOX);
  const ny = Math.trunc(height / VOX);
  return { minX, minZ, nx, ny, nz, mat: new Uint8Array(nx * ny * nz) };
}

/** Index of the voxel holding a point, or -1 outside the grid. */
export function voxelAt(v: Voxels, x: number, y: number, z: number): number {
  const i = Math.floor((x - v.minX) / VOX);
  const j = Math.floor(y / VOX);
  const k = Math.floor((z - v.minZ) / VOX);
  if (i < 0 || j < 0 || k < 0 || i >= v.nx || j >= v.ny || k >= v.nz) return -1;
  return (j * v.nz + k) * v.nx + i;
}

/**
 * Voxels whose centre lies inside the piece take its material (the stronger wins on a shared
 * voxel). A piece thinner than a voxel on some axis fills the one voxel holding its middle
 * on that axis, so every wall is exactly one voxel thick wherever it falls on the grid.
 */
export function stampPiece(v: Voxels, p: Piece, mat = p.mat): void {
  const span = (a: number, b: number, n: number): [number, number] => {
    let i0 = Math.ceil((a - VOX / 2) / VOX);
    let i1 = Math.ceil((b - VOX / 2) / VOX) - 1;
    if (i1 < i0) i0 = i1 = Math.floor((a + b) / 2 / VOX);
    return [Math.max(0, i0), Math.min(n - 1, i1)];
  };
  const [i0, i1] = span(p.x0 - v.minX, p.x1 - v.minX, v.nx);
  const [j0, j1] = span(p.y0, p.y1, v.ny);
  const [k0, k1] = span(p.z0 - v.minZ, p.z1 - v.minZ, v.nz);
  for (let j = j0; j <= j1; j++)
    for (let k = k0; k <= k1; k++)
      for (let i = i0; i <= i1; i++) {
        const idx = (j * v.nz + k) * v.nx + i;
        if (mat === MAT_AIR || RESIST[mat] >= RESIST[v.mat[idx]]) v.mat[idx] = mat;
      }
}

export const RAY_STEP = 250; // mm per march step: half a voxel
export const DIR_ONE = 4096; // unit direction scale

/**
 * March a ray from (sx, sy, sz) along the unit direction (ux, uy, uz) / DIR_ONE for up to
 * `length` mm. Each step inside a solid voxel costs that material's resistance. Returns the
 * distance (mm) at which the energy ran out, or `length` if it got through. Energy 0 means
 * any solid voxel stops it (sight). The start voxel is ignored (the shooter's own cover).
 */
export function march(
  v: Voxels,
  sx: number,
  sy: number,
  sz: number,
  ux: number,
  uy: number,
  uz: number,
  length: number,
  energy: number,
): number {
  const steps = Math.trunc(length / RAY_STEP);
  const start = voxelAt(v, sx, sy, sz);
  let e = energy;
  for (let k = 1; k <= steps; k++) {
    const d = k * RAY_STEP;
    const x = sx + Math.trunc((ux * d) / DIR_ONE);
    const y = sy + Math.trunc((uy * d) / DIR_ONE);
    const z = sz + Math.trunc((uz * d) / DIR_ONE);
    if (y < 0) return d; // into the ground
    const idx = voxelAt(v, x, y, z);
    if (idx < 0) return length;
    if (idx === start) continue;
    const m = v.mat[idx];
    if (m === MAT_AIR) continue;
    e -= RESIST[m];
    if (e <= 0) return d;
  }
  return length;
}
