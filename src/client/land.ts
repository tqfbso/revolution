// What people did to the land before the war: fields, hedges, roads, yards. Drawn once at
// start-up, from the sim's map, into two textures the ground material lays over the grass,
// plus a list of small things (hedges, bales, fences, poles) for `Clutter` to stand on it.
// All of it is cosmetic (decision 071): nothing here blocks a unit, hides one or slows one.
import * as THREE from 'three/webgpu';
import { HK_CROSSINGS, HK_MTR, HK_PATHS, HK_ROADS, HK_STOPS, HK_TREES } from '../sim/kowloon-data';
import {
  HK_BUILT,
  HK_EARTH,
  HK_PATH,
  HK_PAVE,
  HK_PITCH,
  HK_POOL,
  HK_ROAD,
  hkCells,
} from '../sim/kowloon';
import {
  MAP_CELLS,
  MAP_SIZE,
  S_BUILDING,
  START_PLOT,
  T_CLIFF,
  T_FOREST,
  T_OPEN,
  type GameMap,
} from '../sim/map';

const CELL = MAP_SIZE / MAP_CELLS;
const VERTS = MAP_CELLS + 1;

export const P_BUSH = 0;
export const P_HEDGE = 1;
export const P_BALE = 2;
export const P_ROCK = 3;
export const P_FENCE = 4;
export const P_POLE = 5;
export const P_LAMP = 6;
export const P_TUFT = 7;
export const P_SHED = 8;
export const P_SHELTER = 9;
export const P_STACK = 10;
export const P_CAR = 11;
export const P_VAN = 12;
export const P_BIN = 13;
export const P_TREE = 14;
/** Hong Kong's street furniture (Kowloon): a length of kerbside railing, a red taxi, a
 * double-decker bus, a green minibus, the glass kiosk over an MTR stair, a palm. */
export const P_RAIL = 15;
export const P_TAXI = 16;
export const P_BUS = 17;
export const P_MINIBUS = 18;
export const P_MTR = 19;
export const P_PALM = 20;
/** A base camp (Revolution II): a ridge tent, a length of earth-filled barrier, a pile of
 * crates and drums under a sheet, a radio mast. */
export const P_TENT = 21;
export const P_HESCO = 22;
export const P_CRATES = 23;
export const P_MAST = 24;
export const P_KINDS = 25;

/** One small thing standing on the land. */
export interface Prop {
  kind: number;
  x: number;
  z: number;
  rot: number;
  scale: number;
}

function hash(x: number, y: number, seed = 0): number {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(seed, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

function valueNoise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = hash(xi, yi, seed);
  const b = hash(xi + 1, yi, seed);
  const c = hash(xi, yi + 1, seed);
  const d = hash(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** A colour `t` of the way from `a` to `b`. */
function mixHex(a: number, b: number, t: number): number {
  const m = (sh: number) =>
    Math.round(((a >> sh) & 255) + (((b >> sh) & 255) - ((a >> sh) & 255)) * t);
  return (m(16) << 16) | (m(8) << 8) | m(0);
}

const rgba = (hex: number, a: number) =>
  `rgba(${(hex >> 16) & 255},${(hex >> 8) & 255},${hex & 255},${a})`;

interface FieldKind {
  base: number;
  stripe: number;
  /** Distance between rows in metres, and how wide the stripe is drawn. */
  period: number;
  width: number;
  cover: number;
}

/** Crops as they look from the air in late summer, kept dull: nothing here should shout. */
const FIELDS: readonly FieldKind[] = [
  // Stubble after the harvest.
  { base: 0x9c8f58, stripe: 0x857a49, period: 2.4, width: 0.9, cover: 0.86 },
  // A green crop in rows on bare soil.
  { base: 0x5c4c38, stripe: 0x4d6a34, period: 2.0, width: 1.1, cover: 0.88 },
  // Ploughed.
  { base: 0x574839, stripe: 0x43372c, period: 1.6, width: 0.6, cover: 0.92 },
  // A hay meadow, mown in wide swathes.
  { base: 0x6f8240, stripe: 0x5d7436, period: 7, width: 3.5, cover: 0.7 },
  // Standing grain.
  { base: 0xa39a4e, stripe: 0x978d44, period: 3.0, width: 1.2, cover: 0.84 },
  // Pasture, grazed short.
  { base: 0x587a3a, stripe: 0x587a3a, period: 0, width: 0, cover: 0.55 },
];
const F_STUBBLE = 0;
const F_PASTURE = 5;

export class Land {
  readonly fields: THREE.DataTexture;
  readonly marks: THREE.DataTexture;
  readonly props: Prop[] = [];
  private readonly fieldCanvas: HTMLCanvasElement;
  private readonly markCanvas: HTMLCanvasElement;
  private readonly fc: CanvasRenderingContext2D;
  private readonly mc: CanvasRenderingContext2D;
  private readonly heights: Float32Array;
  /** Cells something already stands on or runs through: no field, no clutter. */
  private readonly taken = new Uint8Array(MAP_CELLS * MAP_CELLS);

  constructor(
    private readonly map: GameMap,
    heights: Float32Array,
    markSize: number,
  ) {
    this.heights = heights;
    const canvas = (size: number) => {
      const c = document.createElement('canvas');
      c.width = c.height = size;
      const ctx = c.getContext('2d', { willReadFrequently: true })!;
      ctx.scale(size / MAP_SIZE, size / MAP_SIZE);
      return [c, ctx] as const;
    };
    [this.fieldCanvas, this.fc] = canvas(1024);
    [this.markCanvas, this.mc] = canvas(markSize);
    this.fields = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    this.marks = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    this.reserve();
    this.occlusion();
    if (map.layout === 'kowloon') this.kowloon();
    else if (map.streets.length > 0) this.city();
    else this.towns();
  }

  /** A cell is free for a field or a prop: open, level, and nothing planned on it. */
  private free(x: number, z: number): boolean {
    const i = Math.floor(x / CELL);
    const j = Math.floor(z / CELL);
    if (i < 2 || j < 2 || i >= MAP_CELLS - 2 || j >= MAP_CELLS - 2) return false;
    const c = j * MAP_CELLS + i;
    if (this.map.type[c] !== T_OPEN || this.taken[c] !== 0) return false;
    const h = this.heights;
    const k = j * VERTS + i;
    const lo = Math.min(h[k], h[k + 1], h[k + VERTS], h[k + VERTS + 1]);
    const hi = Math.max(h[k], h[k + 1], h[k + VERTS], h[k + VERTS + 1]);
    return hi - lo < 0.9;
  }

  private take(x: number, z: number, r: number): void {
    const i0 = Math.max(0, Math.floor((x - r) / CELL));
    const i1 = Math.min(MAP_CELLS - 1, Math.floor((x + r) / CELL));
    const j0 = Math.max(0, Math.floor((z - r) / CELL));
    const j1 = Math.min(MAP_CELLS - 1, Math.floor((z + r) / CELL));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) this.taken[j * MAP_CELLS + i] = 1;
  }

  /** Keep fields away from the towns, the two bases and the resource sites. */
  private reserve(): void {
    const map = this.map;
    for (let t = 0; t < map.townCount; t++) {
      this.take(map.townX[t] / 1024, map.townY[t] / 1024, map.townR[t] / 1024 + 14);
    }
    for (let side = 0; side < map.startX.length; side++) {
      if (map.startX[side] < 0) continue;
      const c = (START_PLOT * CELL) / 2;
      this.take(map.startX[side] * CELL + c, map.startY[side] * CELL + c, 56);
    }
    for (let k = 0; k < map.siteCount; k++) this.take(map.siteX[k] / 1024, map.siteY[k] / 1024, 14);
    for (let s = 0; s < map.structCount; s++) {
      this.take(
        (map.sX[s] + map.sW[s] / 2) * CELL,
        (map.sY[s] + map.sH[s] / 2) * CELL,
        (Math.max(map.sW[s], map.sH[s]) * CELL) / 2 + 3,
      );
    }
  }

  /** Soft darkness where the sky is shut out: at the foot of walls and under the trees. */
  private occlusion(): void {
    const map = this.map;
    const ctx = this.mc;
    const px = this.markCanvas.width / MAP_SIZE;
    ctx.fillStyle = 'rgba(0,0,0,0.045)';
    for (let j = 0; j < MAP_CELLS; j++) {
      for (let i = 0; i < MAP_CELLS; i++) {
        if (map.type[j * MAP_CELLS + i] !== T_FOREST) continue;
        ctx.beginPath();
        ctx.arc((i + 0.5) * CELL, (j + 0.5) * CELL, 3.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.75)';
    ctx.shadowBlur = 2.6 * px;
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    for (let s = 0; s < map.structCount; s++) {
      if (map.sKind[s] !== S_BUILDING) continue;
      ctx.fillRect(map.sX[s] * CELL, map.sY[s] * CELL, map.sW[s] * CELL, map.sH[s] * CELL);
    }
    ctx.restore();
  }

  /**
   * The city map: every street as pavements, kerbs and a carriageway, the squares and
   * forecourts paved, and the things that stand along a street.
   */
  private city(): void {
    const map = this.map;
    const ctx = this.mc;
    const px = this.markCanvas.width / MAP_SIZE;
    const st = map.streets;
    // Paved ground first: squares, forecourts, and the pavement under every street.
    for (let j = 0; j < MAP_CELLS; j++) {
      for (let i = 0; i < MAP_CELLS; i++) {
        const r = map.road[j * MAP_CELLS + i];
        if (r === 0) continue;
        this.taken[j * MAP_CELLS + i] = 1;
        // One paving, a shade lighter or darker in broad patches (the slabs themselves are
        // drawn by the ground material, far finer than this picture could hold them).
        const v = valueNoise(i / 9, j / 9, 91);
        ctx.fillStyle = rgba(mixHex(0x7e7c75, 0x8f8d85, v), 0.97);
        ctx.fillRect(i * CELL - 0.05, j * CELL - 0.05, CELL + 0.1, CELL + 0.1);
      }
    }
    this.forecourts();
    // Round each building: a pavement apron in town, a yard with its fence outside it.
    for (let s = 0; s < map.structCount; s++) {
      if (map.sKind[s] !== S_BUILDING) continue;
      const x0 = map.sX[s] * CELL;
      const z0 = map.sY[s] * CELL;
      const w = map.sW[s] * CELL;
      const d = map.sH[s] * CELL;
      if (map.sTown[s] >= 0) {
        ctx.fillStyle = rgba(hash(s, 9, 3) < 0.5 ? 0x7d7b73 : 0x86847b, 0.9);
        ctx.fillRect(x0 - 1.6, z0 - 1.6, w + 3.2, d + 3.2);
      } else {
        const m = 2.2 + 2.2 * hash(s, 7, 3);
        ctx.save();
        ctx.shadowColor = rgba(0x6b6253, 0.9);
        ctx.shadowBlur = 2 * px;
        ctx.fillStyle = rgba(hash(s, 9, 3) < 0.5 ? 0x6f6657 : 0x7b7567, 0.78);
        ctx.fillRect(x0 - m, z0 - m, w + 2 * m, d + 2 * m);
        ctx.restore();
        this.yard(s, x0 - m, z0 - m, w + 2 * m, d + 2 * m, z0 + d + 20);
      }
    }
    // Carriageways, all of them before any line, so that crossings come out clean.
    const each = (
      f: (x0: number, z0: number, x1: number, z1: number, main: boolean, k: number) => void,
    ) => {
      for (let k = 0; k + 4 < st.length; k += 5) {
        const x0 = (Math.min(st[k], st[k + 2]) + 0.5) * CELL;
        const z0 = (Math.min(st[k + 1], st[k + 3]) + 0.5) * CELL;
        const x1 = (Math.max(st[k], st[k + 2]) + 0.5) * CELL;
        const z1 = (Math.max(st[k + 1], st[k + 3]) + 0.5) * CELL;
        f(x0, z0, x1, z1, st[k + 4] !== 0, k);
      }
    };
    const half = (main: boolean) => (main ? 4.3 : 3.5);
    // Kerbs: a line of pale stone round every carriageway, and the gutter inside it.
    each((x0, z0, x1, z1, main) => {
      const h = half(main);
      ctx.fillStyle = rgba(0xa3a199, 1);
      ctx.fillRect(x0 - h - 0.4, z0 - h - 0.4, x1 - x0 + 2 * h + 0.8, z1 - z0 + 2 * h + 0.8);
    });
    each((x0, z0, x1, z1, main) => {
      const h = half(main);
      ctx.fillStyle = rgba(0x2f2f33, 1);
      ctx.fillRect(x0 - h, z0 - h, x1 - x0 + 2 * h, z1 - z0 + 2 * h);
    });
    // The asphalt itself: each street its own age, paler in the middle of each lane where
    // tyres polish it, darker along the gutters.
    each((x0, z0, x1, z1, main, k) => {
      const along = x1 - x0 >= z1 - z0;
      const h = half(main) - 0.22;
      const age = hash(k, 3, 61);
      const base = mixHex(main ? 0x3d3e43 : 0x45464a, main ? 0x4c4d51 : 0x57575a, age);
      const g = along
        ? ctx.createLinearGradient(0, z0 - h, 0, z0 + h)
        : ctx.createLinearGradient(x0 - h, 0, x0 + h, 0);
      const worn = mixHex(base, 0x6a6a6c, 0.28);
      const dark = mixHex(base, 0x1e1e22, 0.3);
      g.addColorStop(0, rgba(dark, 1));
      g.addColorStop(0.1, rgba(base, 1));
      g.addColorStop(0.27, rgba(worn, 1));
      g.addColorStop(0.46, rgba(base, 1));
      g.addColorStop(0.5, rgba(mixHex(base, dark, 0.5), 1));
      g.addColorStop(0.54, rgba(base, 1));
      g.addColorStop(0.73, rgba(worn, 1));
      g.addColorStop(0.9, rgba(base, 1));
      g.addColorStop(1, rgba(dark, 1));
      ctx.fillStyle = g;
      ctx.fillRect(x0 - h, z0 - h, x1 - x0 + 2 * h, z1 - z0 + 2 * h);
    });
    // Where streets meet the lanes stop: one plain, well-worn square of asphalt.
    const crossings: number[] = [];
    for (let a = 0; a + 4 < st.length; a += 5) {
      const ax0 = Math.min(st[a], st[a + 2]);
      const ax1 = Math.max(st[a], st[a + 2]);
      const az0 = Math.min(st[a + 1], st[a + 3]);
      const az1 = Math.max(st[a + 1], st[a + 3]);
      if (ax1 - ax0 < az1 - az0) continue;
      for (let b = 0; b + 4 < st.length; b += 5) {
        const bx0 = Math.min(st[b], st[b + 2]);
        const bx1 = Math.max(st[b], st[b + 2]);
        const bz0 = Math.min(st[b + 1], st[b + 3]);
        const bz1 = Math.max(st[b + 1], st[b + 3]);
        if (bx1 - bx0 >= bz1 - bz0) continue;
        // `a` runs east-west at az0, `b` north-south at bx0.
        if (bx0 < ax0 || bx0 > ax1 || az0 < bz0 || az0 > bz1) continue;
        const ha = half(st[a + 4] !== 0);
        const hb = half(st[b + 4] !== 0);
        const x = (bx0 + 0.5) * CELL;
        const z = (az0 + 0.5) * CELL;
        ctx.fillStyle = rgba(0x47484c, 1);
        ctx.fillRect(x - hb + 0.2, z - ha + 0.2, 2 * hb - 0.4, 2 * ha - 0.4);
        // Which arms there are: a street that only ends here has none beyond.
        crossings.push(
          x,
          z,
          ha,
          hb,
          bx0 > ax0 ? 1 : 0,
          bx0 < ax1 ? 1 : 0,
          az0 > bz0 ? 1 : 0,
          az0 < bz1 ? 1 : 0,
        );
      }
    }
    each((x0, z0, x1, z1, main, k) => {
      const along = x1 - x0 >= z1 - z0;
      const len = along ? x1 - x0 : z1 - z0;
      const h = half(main);
      const rect = (t: number, o: number, a: number, b: number) => {
        if (along) ctx.fillRect(x0 + t, z0 + o, a, b);
        else ctx.fillRect(x0 + o, z0 + t, b, a);
      };
      // Patches and old repairs, each with the dark line of tar round it.
      for (let q = 0; q < len / 22; q++) {
        const t = hash(k, q, 21) * len;
        const o = (hash(k, q, 22) - 0.5) * 2 * (h - 1.6);
        const a = 1.5 + 5 * hash(k, q, 24);
        const b = 0.9 + 1.8 * hash(k, q, 25);
        ctx.fillStyle = rgba(0x232326, 0.9);
        rect(t - 0.12, o - 0.12, a + 0.24, b + 0.24);
        ctx.fillStyle = rgba(hash(k, q, 23) < 0.6 ? 0x36363a : 0x5a5a5d, 0.95);
        rect(t, o, a, b);
      }
      // Seams where the road was laid in lengths, and the trench of a pipe now and then.
      for (
        let t = 18 + 20 * hash(k, 1, 31), q = 0;
        t < len - 6;
        t += 24 + 30 * hash(k, q, 32), q++
      ) {
        ctx.fillStyle = rgba(0x242427, 0.7);
        rect(t, -h + 0.3, 0.16, 2 * h - 0.6);
      }
      // Manhole covers and the drains in the gutter.
      for (let t = 12, q = 0; t < len - 8; t += 31, q++) {
        const o = (hash(k, q, 51) - 0.5) * (h - 1.5);
        const mx = along ? x0 + t + 6 * hash(k, q, 52) : x0 + o;
        const mz = along ? z0 + o : z0 + t + 6 * hash(k, q, 52);
        ctx.fillStyle = rgba(0x202023, 1);
        ctx.beginPath();
        ctx.arc(mx, mz, 0.42, 0, 2 * Math.PI);
        ctx.fill();
        ctx.fillStyle = rgba(0x4e4a44, 1);
        ctx.beginPath();
        ctx.arc(mx, mz, 0.27, 0, 2 * Math.PI);
        ctx.fill();
        ctx.fillStyle = rgba(0x1b1b1d, 1);
        rect(t + 9, (q % 2 === 0 ? -1 : 1) * (h - 0.45) - 0.2, 0.7, 0.4);
      }
      // Lines: a broken one down the middle of every street, solid ones along the edges of
      // a main street, and bays marked at the kerb of a side street.
      const paint = rgba(0xd6d3c4, 0.86);
      if (len > 14) {
        ctx.strokeStyle = paint;
        ctx.lineWidth = main ? 0.3 : 0.26;
        ctx.setLineDash(main ? [3, 4.5] : [1.6, 4.4]);
        ctx.beginPath();
        ctx.moveTo(x0, z0);
        ctx.lineTo(x1, z1);
        ctx.stroke();
        ctx.setLineDash([]);
        if (main) {
          ctx.fillStyle = rgba(0xd6d3c4, 0.7);
          rect(0, -h + 0.75, len, 0.24);
          rect(0, h - 0.99, len, 0.24);
        } else {
          ctx.fillStyle = rgba(0xd6d3c4, 0.55);
          const side = hash(k, 7, 71) < 0.5 ? -1 : 1;
          for (let t = 10; t < len - 12; t += 5.6) {
            rect(t, side > 0 ? h - 2.3 : -h + 0.3, 0.22, 2.0);
          }
        }
      }
      // What stands along it: lamps on both pavements, cars at the kerb, bins, a shelter.
      const put = (kind: number, t: number, o: number, rot: number) => {
        const x = along ? x0 + t : x0 + o;
        const z = along ? z0 + o : z0 + t;
        // Not where another street comes in.
        const c = Math.floor(z / CELL) * MAP_CELLS + Math.floor(x / CELL);
        const far = along
          ? map.road[Math.floor((z0 + Math.sign(o) * 10) / CELL) * MAP_CELLS + Math.floor(x / CELL)]
          : map.road[
              Math.floor(z / CELL) * MAP_CELLS + Math.floor((x0 + Math.sign(o) * 10) / CELL)
            ];
        if (map.road[c] === 0 || far === 1 || map.structAt[c] >= 0) return;
        this.props.push({ kind, x, z, rot: along ? rot : rot + Math.PI / 2, scale: 1 });
      };
      for (let t = 9, n = 0; t < len - 6; t += 26, n++) {
        const side = (n + k / 5) % 2 === 0 ? -1 : 1;
        put(P_LAMP, t, side * (h + 1.0), side > 0 ? Math.PI : 0);
      }
      for (let t = 14, n = 0; t < len - 10; t += 7.5, n++) {
        const r = hash(k, n, 41);
        if (r > (main ? 0.1 : 0.2)) continue;
        const side = hash(k, n, 42) < 0.5 ? -1 : 1;
        put(
          hash(k, n, 43) < 0.75 ? P_CAR : P_VAN,
          t,
          side * (h - 1.15),
          side > 0 ? Math.PI / 2 : -Math.PI / 2,
        );
      }
      for (let t = 20, n = 0; t < len - 10; t += 34, n++) {
        const side = hash(k, n, 45) < 0.5 ? -1 : 1;
        put(P_BIN, t + hash(k, n, 46) * 12, side * (h + 1.5), 0);
      }
      if (main) {
        for (let t = 60, n = 0; t < len - 30; t += 170, n++) {
          const side = n % 2 === 0 ? -1 : 1;
          put(P_SHELTER, t, side * (h + 1.5), side > 0 ? Math.PI : 0);
        }
      }
    });
    // Over the lines: each crossing swept clean, then a zebra and a stop line on every arm.
    for (let q = 0; q < crossings.length; q += 8) {
      const [x, z, ha, hb] = crossings.slice(q, q + 4);
      ctx.fillStyle = rgba(0x47484c, 1);
      ctx.fillRect(x - hb + 0.25, z - ha - 0.1, 2 * hb - 0.5, 2 * ha + 0.2);
      ctx.fillRect(x - hb - 0.1, z - ha + 0.25, 2 * hb + 0.2, 2 * ha - 0.5);
      const paint = rgba(0xc9c6b8, 0.7);
      for (let arm = 0; arm < 4; arm++) {
        if (crossings[q + 4 + arm] === 0) continue;
        // West, east (on the east-west street), north, south (on the other).
        const ew = arm < 2;
        const sign = arm % 2 === 0 ? -1 : 1;
        const wide = (ew ? ha : hb) - 0.5;
        const from = (ew ? hb : ha) + 1.2;
        ctx.fillStyle = rgba(0x47484c, 1);
        if (ew)
          ctx.fillRect(x + sign * from - (sign < 0 ? 4.4 : 0), z - wide - 0.2, 4.4, 2 * wide + 0.4);
        else
          ctx.fillRect(x - wide - 0.2, z + sign * from - (sign < 0 ? 4.4 : 0), 2 * wide + 0.4, 4.4);
        ctx.fillStyle = paint;
        for (let o = -wide + 0.2; o < wide - 0.4; o += 1.1) {
          if (ew) ctx.fillRect(x + sign * from - (sign < 0 ? 2.4 : 0), z + o, 2.4, 0.45);
          else ctx.fillRect(x + o, z + sign * from - (sign < 0 ? 2.4 : 0), 0.45, 2.4);
        }
        // The stop line, on the side of the lane that drives toward the crossing.
        const stop = from + 3.6;
        if (ew) ctx.fillRect(x + sign * stop, sign < 0 ? z + 0.2 : z - wide, 0.34, wide - 0.2);
        else ctx.fillRect(sign < 0 ? x - wide : x + 0.2, z + sign * stop, wide - 0.2, 0.34);
      }
    }
  }

  /**
   * Kowloon: the real streets, drawn from their lines (see kowloon-data.ts) rather than
   * from cells. Pavements of grey slabs from wall to wall, the carriageways at their widths
   * with lane lines and yellow kerb lines, zebra crossings where the map has them, the
   * park's paths as curves through its lawns, the pools tiled. Along the main roads: the
   * railings that keep people off the carriageway, lamps, palms; taxis, buses and minibuses
   * in the lanes; shelters at the bus stops and kiosks over the MTR stairs.
   */
  private kowloon(): void {
    const map = this.map;
    const ctx = this.mc;
    const cells = hkCells();
    // The ground: pavement wherever the city is paved, plazas a shade lighter.
    for (let j = 0; j < MAP_CELLS; j++) {
      for (let i = 0; i < MAP_CELLS; i++) {
        const c = j * MAP_CELLS + i;
        const k = cells[c];
        const x = i * CELL;
        const z = j * CELL;
        if (k === HK_PAVE || k === HK_BUILT || k === HK_ROAD) {
          this.taken[c] = 1;
          const v = hash(i, j, 91);
          ctx.fillStyle = rgba(v < 0.33 ? 0x9a978e : v < 0.66 ? 0x948f86 : 0x9f9b92, 0.97);
          ctx.fillRect(x - 0.05, z - 0.05, CELL + 0.1, CELL + 0.1);
          // Slabs.
          ctx.fillStyle = rgba(0x7e7a72, 0.35);
          for (let q = 1; q < 4; q++) {
            ctx.fillRect(x + q, z, 0.06, CELL);
            ctx.fillRect(x, z + q, CELL, 0.06);
          }
        } else if (k === HK_PATH) {
          // The lawn the path runs over; the path itself is drawn below, as a line.
          this.taken[c] = 1;
        } else if (k === HK_EARTH) {
          ctx.fillStyle = rgba(hash(i, j, 93) < 0.5 ? 0x7a6a55 : 0x84735c, 0.92);
          ctx.fillRect(x - 0.05, z - 0.05, CELL + 0.1, CELL + 0.1);
        } else if (k === HK_PITCH) {
          this.taken[c] = 1;
          ctx.fillStyle = rgba(j % 2 === 0 ? 0x4f7a3a : 0x587f40, 0.9);
          ctx.fillRect(x - 0.05, z - 0.05, CELL + 0.1, CELL + 0.1);
        } else if (k === HK_POOL) {
          // Pale blue tiles under the water, a white deck round the pool.
          ctx.fillStyle = rgba(0x5fb7c4, 1);
          ctx.fillRect(x - 0.05, z - 0.05, CELL + 0.1, CELL + 0.1);
          ctx.fillStyle = rgba(0x3f8f9e, 0.8);
          ctx.fillRect(x + 1.9, z, 0.2, CELL);
          for (const [di, dj] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ]) {
            const n = (j + dj) * MAP_CELLS + i + di;
            if (cells[n] === HK_POOL) continue;
            ctx.fillStyle = rgba(0xd9d6cc, 1);
            ctx.fillRect(
              x + (di > 0 ? CELL : di < 0 ? -1.4 : 0),
              z + (dj > 0 ? CELL : dj < 0 ? -1.4 : 0),
              di === 0 ? CELL : 1.4,
              dj === 0 ? CELL : 1.4,
            );
          }
        }
      }
    }
    // Round each building, a strip of pavement a shade darker where the wall meets it.
    for (let s = 0; s < map.structCount; s++) {
      if (map.sKind[s] !== S_BUILDING) continue;
      ctx.fillStyle = rgba(0x75716a, 0.55);
      ctx.fillRect(
        map.sX[s] * CELL - 0.6,
        map.sY[s] * CELL - 0.6,
        map.sW[s] * CELL + 1.2,
        map.sH[s] * CELL + 1.2,
      );
    }
    const line = (r: readonly number[], f: (x: number, z: number, n: number) => void) => {
      for (let n = 3; n + 1 < r.length; n += 2) f(r[n] / 10, r[n + 1] / 10, (n - 3) >> 1);
    };
    const stroke = (r: readonly number[], width: number, style: string, dash: number[] = []) => {
      ctx.strokeStyle = style;
      ctx.lineWidth = width;
      ctx.setLineDash(dash);
      ctx.lineCap = dash.length > 0 ? 'butt' : 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      line(r, (x, z, n) => (n === 0 ? ctx.moveTo(x, z) : ctx.lineTo(x, z)));
      ctx.stroke();
      ctx.setLineDash([]);
    };
    /** A line `off` metres to the left of the road's own line, segment by segment. */
    const offset = (
      r: readonly number[],
      off: number,
      width: number,
      style: string,
      dash: number[] = [],
    ) => {
      ctx.strokeStyle = style;
      ctx.lineWidth = width;
      ctx.setLineDash(dash);
      ctx.lineCap = 'butt';
      for (let n = 3; n + 3 < r.length; n += 2) {
        const ax = r[n] / 10;
        const az = r[n + 1] / 10;
        const bx = r[n + 2] / 10;
        const bz = r[n + 3] / 10;
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 0.5) continue;
        const nx = -(bz - az) / len;
        const nz = (bx - ax) / len;
        ctx.beginPath();
        ctx.moveTo(ax + nx * off, az + nz * off);
        ctx.lineTo(bx + nx * off, bz + nz * off);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    };
    // The park's paths: a gravel edge, then the paving.
    for (const p of HK_PATHS) stroke(p, p[0] / 10 + 0.6, rgba(0x8a8270, 0.7));
    for (const p of HK_PATHS) {
      stroke(p, p[0] / 10, rgba(p[1] === 1 ? 0xa6a196 : 0xb3aa94, 0.95));
      if (p[1] === 1) stroke(p, p[0] / 10, rgba(0x6f6a60, 0.6), [0.12, 0.35]);
    }
    // The carriageways: kerbs, then asphalt, all of them before any line on them.
    for (const r of HK_ROADS) stroke(r, r[0] / 10 + 0.7, rgba(0x6f6c66, 1));
    for (const r of HK_ROADS) stroke(r, r[0] / 10, rgba(r[1] & 1 ? 0x3f4043 : 0x46474a, 1));
    for (let k = 0; k < HK_ROADS.length; k++) {
      const r = HK_ROADS[k];
      const w = r[0] / 10;
      const lanes = r[2];
      const oneway = (r[1] & 2) !== 0;
      // Patches and old repairs.
      line(r, (x, z, n) => {
        if (hash(k, n, 21) > 0.5) return;
        ctx.fillStyle = rgba(hash(k, n, 23) < 0.5 ? 0x333437 : 0x55565a, 0.7);
        const a = 1.2 + 3 * hash(k, n, 24);
        ctx.fillRect(
          x - a / 2 + (hash(k, n, 22) - 0.5) * w * 0.5,
          z - 0.6,
          a,
          0.8 + hash(k, n, 25),
        );
      });
      // Yellow lines along the kerbs (no stopping), on the busy roads.
      if (r[1] & 1) {
        offset(r, w / 2 - 0.35, 0.14, rgba(0xc8a53a, 0.85));
        offset(r, -w / 2 + 0.35, 0.14, rgba(0xc8a53a, 0.85));
      }
      // Lanes: broken white lines between lanes going the same way, a double line where a
      // two-way road changes direction.
      if (oneway) {
        for (let q = 1; q < lanes; q++) {
          offset(r, -w / 2 + (w * q) / lanes, 0.13, rgba(0xd8d6cc, 0.8), [2.2, 3.3]);
        }
      } else if (w > 4) {
        offset(r, 0.18, 0.1, rgba(0xd8d6cc, 0.8));
        offset(r, -0.18, 0.1, rgba(0xd8d6cc, 0.8));
      }
    }
    // Crossings: white bars across the carriageway, studs either side.
    for (let k = 0; k + 3 < HK_CROSSINGS.length; k += 4) {
      const ax = HK_CROSSINGS[k] / 10;
      const az = HK_CROSSINGS[k + 1] / 10;
      const bx = HK_CROSSINGS[k + 2] / 10;
      const bz = HK_CROSSINGS[k + 3] / 10;
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 2 || len > 40) continue;
      ctx.strokeStyle = rgba(0xdcdad0, 0.85);
      ctx.lineWidth = 2.6;
      ctx.setLineDash([0.5, 0.55]);
      ctx.lineCap = 'butt';
      ctx.beginPath();
      ctx.moveTo(ax, az);
      ctx.lineTo(bx, bz);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // What stands along the roads.
    const cellOf = (x: number, z: number) =>
      x < 0 || z < 0 || x >= MAP_SIZE || z >= MAP_SIZE
        ? -1
        : Math.floor(z / CELL) * MAP_CELLS + Math.floor(x / CELL);
    const onPavement = (x: number, z: number) => {
      const c = cellOf(x, z);
      return c >= 0 && cells[c] === HK_PAVE && map.structAt[c] < 0;
    };
    const onRoad = (x: number, z: number) => {
      const c = cellOf(x, z);
      return c >= 0 && cells[c] === HK_ROAD;
    };
    for (let k = 0; k < HK_ROADS.length; k++) {
      const r = HK_ROADS[k];
      const w = r[0] / 10;
      const main = (r[1] & 1) !== 0;
      const oneway = (r[1] & 2) !== 0;
      const lanes = r[2];
      let carry = hash(k, 0, 51) * 12;
      for (let n = 3; n + 3 < r.length; n += 2) {
        const ax = r[n] / 10;
        const az = r[n + 1] / 10;
        const bx = r[n + 2] / 10;
        const bz = r[n + 3] / 10;
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 0.5) continue;
        const ux = (bx - ax) / len;
        const uz = (bz - az) / len;
        const nx = -uz;
        const nz = ux;
        const rot = Math.atan2(-uz, ux);
        for (let t = carry; t < len; t += 3) {
          const x = ax + ux * t;
          const z = az + uz * t;
          const step = Math.round((t - carry) / 3) + n * 7;
          for (const side of [-1, 1]) {
            const ox = x + nx * side * (w / 2 + 0.55);
            const oz = z + nz * side * (w / 2 + 0.55);
            // Railings along the busy roads, broken where something comes in.
            if (main && onPavement(ox, oz) && !onRoad(ox + nx * side * 3, oz + nz * side * 3)) {
              this.props.push({ kind: P_RAIL, x: ox, z: oz, rot, scale: 1 });
            }
            // Lamps every 27 m, one side then the other.
            if (step % 9 === (side > 0 ? 0 : 4) && w > 4) {
              const lx = x + nx * side * (w / 2 + 1.3);
              const lz = z + nz * side * (w / 2 + 1.3);
              if (onPavement(lx, lz))
                this.props.push({
                  kind: P_LAMP,
                  x: lx,
                  z: lz,
                  rot: Math.atan2(-side * nx, -side * nz),
                  scale: 1.25,
                });
            }
          }
          // The traffic: a vehicle in a lane here and there.
          if (step % 3 === 0 && hash(k, step, 61) < (main ? 0.42 : 0.22)) {
            const lane = Math.floor(hash(k, step, 62) * lanes);
            const off = -w / 2 + ((lane + 0.5) * w) / lanes;
            const vx = x + nx * off;
            const vz = z + nz * off;
            const back = !oneway && off > 0;
            const roll = hash(k, step, 63);
            const kind =
              roll < 0.42
                ? P_TAXI
                : roll < 0.58 && main
                  ? P_BUS
                  : roll < 0.68
                    ? P_MINIBUS
                    : roll < 0.9
                      ? P_CAR
                      : P_VAN;
            if (onRoad(vx, vz))
              this.props.push({ kind, x: vx, z: vz, rot: rot + (back ? Math.PI : 0), scale: 1 });
          }
        }
        carry = (((carry - len) % 3) + 3) % 3;
      }
    }
    // Trees the map knows of, on the pavements and in the gardens.
    for (let k = 0; k + 1 < HK_TREES.length; k += 2) {
      const x = HK_TREES[k] / 10;
      const z = HK_TREES[k + 1] / 10;
      const c = cellOf(x, z);
      if (c < 0 || map.structAt[c] >= 0 || cells[c] === HK_ROAD) continue;
      this.props.push({ kind: P_TREE, x, z, rot: k, scale: 1.1 + 0.5 * hash(k, 1, 71) });
    }
    // Shelters at the bus stops, turned to the nearest carriageway.
    const facing = (x: number, z: number): number | null => {
      for (let d = 1; d <= 8; d++) {
        for (let q = 0; q < 8; q++) {
          const a = (q * Math.PI) / 4;
          if (onRoad(x + Math.cos(a) * d, z + Math.sin(a) * d)) return a;
        }
      }
      return null;
    };
    for (let k = 0; k + 1 < HK_STOPS.length; k += 2) {
      const x = HK_STOPS[k] / 10;
      const z = HK_STOPS[k + 1] / 10;
      if (!onPavement(x, z)) continue;
      const a = facing(x, z);
      if (a === null) continue;
      // The shelter's open side (+z) faces the road.
      this.props.push({ kind: P_SHELTER, x, z, rot: Math.PI / 2 - a, scale: 1 });
    }
    for (let k = 0; k + 1 < HK_MTR.length; k += 2) {
      const x = HK_MTR[k] / 10;
      const z = HK_MTR[k + 1] / 10;
      if (!onPavement(x, z)) continue;
      const a = facing(x, z);
      this.props.push({ kind: P_MTR, x, z, rot: a === null ? 0 : Math.PI / 2 - a, scale: 1 });
    }
    // Palms along the waterfront promenades.
    for (let j = 2; j < MAP_CELLS - 2; j += 2) {
      for (let i = 2; i < MAP_CELLS - 2; i += 2) {
        const c = j * MAP_CELLS + i;
        if (cells[c] !== HK_PAVE || map.structAt[c] >= 0) continue;
        let sea = false;
        for (let d = 1; d <= 2 && !sea; d++) {
          sea =
            cells[c + d] === 0 ||
            cells[c - d] === 0 ||
            cells[c + d * MAP_CELLS] === 0 ||
            cells[c - d * MAP_CELLS] === 0;
        }
        if (sea && hash(i, j, 81) < 0.5)
          this.props.push({
            kind: P_PALM,
            x: (i + 0.5) * CELL,
            z: (j + 0.5) * CELL,
            rot: hash(i, j, 82) * 6.3,
            scale: 0.9 + 0.3 * hash(i, j, 83),
          });
      }
    }
  }

  /**
   * The paved ground between the streets and the houses of the city is not one bare slab:
   * car parks with their bays, small gardens with trees, earth yards, squares of paving in
   * two tones. Drawn and dressed only; a tank drives through all of it.
   */
  private forecourts(): void {
    const map = this.map;
    const ctx = this.mc;
    const st = map.streets;
    // Cells a street and its pavements run over.
    const street = new Uint8Array(MAP_CELLS * MAP_CELLS);
    for (let k = 0; k + 4 < st.length; k += 5) {
      const i0 = Math.min(st[k], st[k + 2]) - 1;
      const i1 = Math.max(st[k], st[k + 2]) + 1;
      const j0 = Math.min(st[k + 1], st[k + 3]) - 1;
      const j1 = Math.max(st[k + 1], st[k + 3]) + 1;
      for (let j = Math.max(0, j0); j <= Math.min(MAP_CELLS - 1, j1); j++) {
        for (let i = Math.max(0, i0); i <= Math.min(MAP_CELLS - 1, i1); i++)
          street[j * MAP_CELLS + i] = 1;
      }
    }
    // Keep the flags and the resource sites clear.
    for (let t = 0; t < map.townCount; t++) {
      const i = Math.floor(map.townX[t] / 1024 / CELL);
      const j = Math.floor(map.townY[t] / 1024 / CELL);
      for (let dj = -2; dj <= 2; dj++)
        for (let di = -2; di <= 2; di++) street[(j + dj) * MAP_CELLS + i + di] = 1;
    }
    for (let k = 0; k < map.siteCount; k++) {
      const i = Math.floor(map.siteX[k] / 1024 / CELL);
      const j = Math.floor(map.siteY[k] / 1024 / CELL);
      for (let dj = -3; dj <= 3; dj++)
        for (let di = -3; di <= 3; di++) street[(j + dj) * MAP_CELLS + i + di] = 1;
    }
    const open = (i: number, j: number): boolean => {
      if (i < 2 || j < 2 || i >= MAP_CELLS - 2 || j >= MAP_CELLS - 2) return false;
      const c = j * MAP_CELLS + i;
      return map.road[c] !== 0 && map.structAt[c] < 0 && street[c] === 0 && map.type[c] === T_OPEN;
    };
    for (let j = 2; j < MAP_CELLS - 2; j++) {
      for (let i = 2; i < MAP_CELLS - 2; i++) {
        if (!open(i, j)) continue;
        // The biggest clear rectangle from here, up to six cells a side.
        let w = 1;
        while (w < 6 && open(i + w, j)) w++;
        let d = 1;
        grow: while (d < 6) {
          for (let q = 0; q < w; q++) if (!open(i + q, j + d)) break grow;
          d++;
        }
        for (let b = 0; b < d; b++)
          for (let a = 0; a < w; a++) street[(j + b) * MAP_CELLS + i + a] = 1;
        if (w < 2 || d < 2) continue;
        const x = i * CELL + 0.7;
        const z = j * CELL + 0.7;
        const ww = w * CELL - 1.4;
        const dd = d * CELL - 1.4;
        const r = hash(i, j, 131);
        const along = ww >= dd;
        const len = along ? ww : dd;
        const deep = along ? dd : ww;
        const P = (al: number, ac: number): [number, number] =>
          along ? [x + al, z + ac] : [x + ac, z + al];
        const rect = (al: number, ac: number, a: number, b: number): void => {
          const [px0, pz0] = P(al, ac);
          if (along) ctx.fillRect(px0, pz0, a, b);
          else ctx.fillRect(px0, pz0, b, a);
        };
        if (r < 0.34) {
          // A car park: tarmac, bays marked out, half of them taken.
          ctx.fillStyle = rgba(0x4c4c50, 0.95);
          rect(0, 0, len, deep);
          const rows = deep >= 12 ? 2 : 1;
          const n = Math.floor(len / 2.7);
          for (let row = 0; row < rows; row++) {
            const ac0 = row === 0 ? 0.3 : deep - 4.9;
            ctx.fillStyle = rgba(0xc9c6b6, 0.7);
            for (let b = 0; b <= n; b++) rect((b / n) * len - 0.09, ac0, 0.18, 4.6);
            for (let b = 0; b < n; b++) {
              if (hash(i * 7 + b, j * 5 + row, 133) > 0.5) continue;
              const [cx, cz] = P(((b + 0.5) / n) * len, ac0 + 2.3);
              this.props.push({
                kind: hash(i + b, j + row, 135) < 0.8 ? P_CAR : P_VAN,
                x: cx,
                z: cz,
                rot: (along ? Math.PI / 2 : 0) + (hash(i + b, j, 137) < 0.5 ? Math.PI : 0),
                scale: 0.94,
              });
            }
          }
        } else if (r < 0.64) {
          // A garden: a kerb, grass, a path across, trees and bushes.
          ctx.fillStyle = rgba(0x66645d, 0.95);
          rect(0, 0, len, deep);
          ctx.fillStyle = rgba(hash(i, j, 139) < 0.5 ? 0x55683a : 0x5f6c40, 0.95);
          rect(0.5, 0.5, len - 1, deep - 1);
          ctx.fillStyle = rgba(0x8f8a78, 0.9);
          rect(len * (0.3 + 0.4 * hash(i, j, 141)), 0.5, 1.3, deep - 1);
          const trees = Math.max(1, Math.round((len * deep) / 55));
          for (let t = 0; t < trees; t++) {
            const [tx, tz] = P(
              1.5 + hash(i + t, j, 143) * (len - 3),
              1.5 + hash(i, j + t, 145) * (deep - 3),
            );
            this.props.push({
              kind: P_TREE,
              x: tx,
              z: tz,
              rot: t * 2.4,
              scale: 0.8 + 0.5 * hash(i + t, j + t, 147),
            });
          }
          for (let t = 0; t < trees + 1; t++) {
            const [tx, tz] = P(
              1 + hash(i + t, j, 149) * (len - 2),
              1 + hash(i, j + t, 151) * (deep - 2),
            );
            this.props.push({
              kind: P_BUSH,
              x: tx,
              z: tz,
              rot: t,
              scale: 0.7 + 0.5 * hash(i + t, j, 153),
            });
          }
          if (hash(i, j, 155) < 0.6) {
            for (let t = 1.5; t < len - 1; t += 2.6) {
              const [hx, hz] = P(t, 0.9);
              this.props.push({
                kind: P_HEDGE,
                x: hx,
                z: hz,
                rot: along ? 0 : Math.PI / 2,
                scale: 0.8,
              });
            }
          }
        } else if (r < 0.8) {
          // A yard of trodden earth behind a fence, a shed in the corner.
          ctx.fillStyle = rgba(hash(i, j, 157) < 0.5 ? 0x6f6657 : 0x7b7567, 0.85);
          ctx.fillRect(x, z, ww, dd);
          this.yard(i * 131 + j, x, z, ww, dd, z + dd + 20);
        } else {
          // A paved square: slabs in two tones, a tree in each corner.
          for (let b = 0; b * 2 < dd; b++) {
            for (let a = 0; a * 2 < ww; a++) {
              ctx.fillStyle = rgba((a + b) % 2 === 0 ? 0x8e8b81 : 0x85827a, 0.9);
              ctx.fillRect(x + a * 2, z + b * 2, Math.min(2, ww - a * 2), Math.min(2, dd - b * 2));
            }
          }
          for (const [qa, qb] of [
            [1.4, 1.4],
            [ww - 1.4, 1.4],
            [1.4, dd - 1.4],
            [ww - 1.4, dd - 1.4],
          ]) {
            if (hash(i + qa, j + qb, 159) < 0.3) continue;
            this.props.push({ kind: P_TREE, x: x + qa, z: z + qb, rot: qa + qb, scale: 0.9 });
          }
        }
      }
    }
  }

  /** The main street of each settlement, the yards of its houses and what stands in them. */
  private towns(): void {
    const map = this.map;
    const ctx = this.mc;
    const px = this.markCanvas.width / MAP_SIZE;
    for (let t = 0; t < map.townCount; t++) {
      const tx = map.townX[t] / 1024;
      const tz = map.townY[t] / 1024;
      const half = map.townR[t] / 1024 + 12;
      // Yards: trodden earth and gravel round each house, a path to its door.
      for (let s = 0; s < map.structCount; s++) {
        if (map.sKind[s] !== S_BUILDING || map.sTown[s] !== t) continue;
        const x0 = map.sX[s] * CELL;
        const z0 = map.sY[s] * CELL;
        const w = map.sW[s] * CELL;
        const d = map.sH[s] * CELL;
        const m = 2.2 + 2.2 * hash(s, 7, 3);
        ctx.save();
        ctx.shadowColor = rgba(0x6b6253, 0.9);
        ctx.shadowBlur = 2 * px;
        ctx.fillStyle = rgba(hash(s, 9, 3) < 0.5 ? 0x6f6657 : 0x7b7567, 0.78);
        ctx.fillRect(x0 - m, z0 - m, w + 2 * m, d + 2 * m);
        ctx.restore();
        // The door is in the middle of the south face.
        const doorX = x0 + w / 2;
        const south = z0 + d;
        ctx.strokeStyle = rgba(0x8a8676, 0.9);
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(doorX, south);
        ctx.lineTo(doorX, south < tz ? Math.max(south, tz - 6) : south + m + 1.5);
        ctx.stroke();
        this.yard(s, x0 - m, z0 - m, w + 2 * m, d + 2 * m, tz);
      }
      // The street: pavements, kerbs, a carriageway with a broken centre line.
      const x0 = tx - half - 10;
      const x1 = tx + half + 10;
      const stops = (hex: number, a: number) => {
        const g = ctx.createLinearGradient(x0, 0, x1, 0);
        g.addColorStop(0, rgba(hex, 0));
        g.addColorStop(0.07, rgba(hex, a));
        g.addColorStop(0.93, rgba(hex, a));
        g.addColorStop(1, rgba(hex, 0));
        return g;
      };
      ctx.fillStyle = stops(0x8b897f, 0.95);
      ctx.fillRect(x0, tz - 6.6, x1 - x0, 13.2);
      ctx.fillStyle = stops(0x6a6861, 1);
      ctx.fillRect(x0, tz - 4.7, x1 - x0, 9.4);
      ctx.fillStyle = stops(0x45454a, 1);
      ctx.fillRect(x0, tz - 4.4, x1 - x0, 8.8);
      // Patches and old repairs.
      for (let k = 0; k < 14; k++) {
        const pxm = x0 + 12 + hash(t, k, 21) * (x1 - x0 - 24);
        const pz = tz - 3.6 + hash(t, k, 22) * 6;
        ctx.fillStyle = rgba(hash(t, k, 23) < 0.5 ? 0x3a3a3e : 0x515156, 0.8);
        ctx.fillRect(pxm, pz, 1.5 + 4 * hash(t, k, 24), 0.8 + 1.6 * hash(t, k, 25));
      }
      ctx.strokeStyle = rgba(0xbdb9a6, 0.75);
      ctx.lineWidth = 0.28;
      ctx.setLineDash([2.2, 3.4]);
      ctx.beginPath();
      ctx.moveTo(x0 + 14, tz);
      ctx.lineTo(x1 - 14, tz);
      ctx.stroke();
      ctx.setLineDash([]);
      // A crossing or two.
      for (const cxm of [tx - half * 0.45, tx + half * 0.5]) {
        ctx.fillStyle = rgba(0xc4c1b2, 0.7);
        for (let k = 0; k < 6; k++) ctx.fillRect(cxm, tz - 4 + k * 1.4, 2.4, 0.7);
      }
      // Lamps along both pavements, a bus shelter, poles carrying the line out of town.
      for (let x = x0 + 18; x < x1 - 14; x += 22) {
        const side = Math.round((x - x0) / 22) % 2 === 0 ? -1 : 1;
        this.props.push({
          kind: P_LAMP,
          x,
          z: tz + side * 5.6,
          rot: side > 0 ? Math.PI : 0,
          scale: 1,
        });
      }
      this.props.push({
        kind: P_SHELTER,
        x: tx + (hash(t, 1, 31) - 0.5) * half,
        z: tz - 5.9,
        rot: 0,
        scale: 1,
      });
      this.take(tx, tz, 0);
    }
  }

  /** A fence round three sides of a yard, a shed or a wood stack in a corner. */
  private yard(s: number, x: number, z: number, w: number, d: number, streetZ: number): void {
    const open = z + d / 2 < streetZ ? 1 : -1;
    const r = hash(s, 11, 5);
    if (r < 0.7) {
      const run = (ax: number, az: number, bx: number, bz: number) => {
        const len = Math.hypot(bx - ax, bz - az);
        const n = Math.max(1, Math.round(len / 3));
        const rot = Math.atan2(-(bz - az), bx - ax);
        for (let k = 0; k < n; k++) {
          const f = (k + 0.5) / n;
          this.props.push({
            kind: P_FENCE,
            x: ax + (bx - ax) * f,
            z: az + (bz - az) * f,
            rot,
            scale: len / n / 3,
          });
        }
      };
      // The side that faces the street stays open.
      const back = open > 0 ? z : z + d;
      run(x, back, x + w, back);
      run(x, z, x, z + d);
      run(x + w, z, x + w, z + d);
    }
    const cornerX = x + (hash(s, 13, 5) < 0.5 ? 1.3 : w - 1.3);
    const cornerZ = open > 0 ? z + 1.3 : z + d - 1.3;
    const what = hash(s, 15, 5);
    if (what < 0.45) {
      this.props.push({ kind: P_SHED, x: cornerX, z: cornerZ, rot: 0, scale: 0.9 + 0.3 * what });
    } else if (what < 0.75) {
      this.props.push({ kind: P_STACK, x: cornerX, z: cornerZ, rot: what * 9, scale: 1 });
    }
    if (hash(s, 17, 5) < 0.6) {
      this.props.push({
        kind: P_BUSH,
        x: x + w * hash(s, 19, 5),
        z: open > 0 ? z + 0.8 : z + d - 0.8,
        rot: what * 20,
        scale: 0.7 + 0.5 * hash(s, 21, 5),
      });
    }
  }

  /** A dirt road along a line of (x, z) pairs: gravel, two ruts, a grass strip between them. */
  road(pts: number[]): void {
    const ctx = this.mc;
    const px = this.markCanvas.width / MAP_SIZE;
    const stroke = (width: number, style: string, blur = 0, dash: number[] = []) => {
      ctx.save();
      if (blur > 0) {
        ctx.shadowColor = style;
        ctx.shadowBlur = blur * px;
      }
      ctx.strokeStyle = style;
      ctx.lineWidth = width;
      ctx.lineJoin = ctx.lineCap = 'round';
      ctx.setLineDash(dash);
      ctx.beginPath();
      ctx.moveTo(pts[0], pts[1]);
      for (let k = 2; k + 1 < pts.length; k += 2) ctx.lineTo(pts[k], pts[k + 1]);
      ctx.stroke();
      ctx.restore();
    };
    stroke(3.6, rgba(0x7d7462, 0.62), 1.2);
    stroke(2.6, rgba(0x8d8470, 0.8));
    stroke(0.7, rgba(0x6f7a48, 0.45), 0, [5, 3, 9, 4]);
    for (let k = 0; k + 1 < pts.length; k += 2) this.take(pts[k], pts[k + 1], 3);
    // Poles along one side, every forty metres or so.
    let run = 20;
    for (let k = 0; k + 3 < pts.length; k += 2) {
      const dx = pts[k + 2] - pts[k];
      const dz = pts[k + 3] - pts[k + 1];
      const len = Math.hypot(dx, dz);
      run += len;
      if (run < 42 || len < 0.01) continue;
      run = 0;
      const x = pts[k] - (dz / len) * 4.2;
      const z = pts[k + 1] + (dx / len) * 4.2;
      if (this.free(x, z)) {
        this.props.push({ kind: P_POLE, x, z, rot: Math.atan2(-dz, dx), scale: 1 });
      }
    }
  }

  /**
   * Fields: blocks on a grid turned to suit the map, each cut into strips. Only where the
   * ground is open and level and noise says the land is farmed; the rest stays rough grass.
   */
  private layFields(): void {
    const theta = this.map.lanes.length > 0 ? Math.PI / 4 : 0.14;
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);
    const mid = MAP_SIZE / 2;
    const world = (u: number, v: number): [number, number] => [
      mid + u * cos - v * sin,
      mid + u * sin + v * cos,
    ];
    const BU = 84;
    const BV = 54;
    const n = Math.ceil((MAP_SIZE * 0.75) / BV);
    // Every corner and a grid of points inside must be free ground.
    const clear = (u0: number, v0: number, w: number, d: number) => {
      for (let a = 0; a <= w + 0.01; a += Math.min(4, w)) {
        for (let b = 0; b <= d + 0.01; b += Math.min(4, d)) {
          const [x, z] = world(u0 + a, v0 + b);
          if (!this.free(x, z)) return false;
        }
      }
      return true;
    };
    for (let bv = -n; bv < n; bv++) {
      for (let bu = -n; bu < n; bu++) {
        const [cx, cz] = world((bu + 0.5) * BU, (bv + 0.5) * BV);
        if (cx < 0 || cz < 0 || cx > MAP_SIZE || cz > MAP_SIZE) continue;
        const farmed = valueNoise(cx / 230, cz / 230, 77) + 0.25 * valueNoise(cx / 90, cz / 90, 78);
        if (farmed < 0.42) continue;
        const strips = 1 + Math.floor(hash(bu, bv, 41) * 2.4);
        const alongU = hash(bu, bv, 43) < 0.6;
        for (let k = 0; k < strips; k++) {
          const seed = bu * 4 + k;
          if (hash(seed, bv, 45) < 0.1) continue;
          let u0 = bu * BU + (alongU ? 0 : (k * BU) / strips) + 1.6;
          let v0 = bv * BV + (alongU ? (k * BV) / strips : 0) + 1.6;
          let w = (alongU ? BU : BU / strips) - 3.2;
          let d = (alongU ? BV / strips : BV) - 3.2;
          if (!clear(u0, v0, w, d)) {
            // Something is in the way: the half of the plot that is clear is still a field.
            const longU = w >= d;
            const hw = longU ? w / 2 - 1 : w;
            const hd = longU ? d : d / 2 - 1;
            if (clear(u0, v0, hw, hd)) {
              w = hw;
              d = hd;
            } else if (clear(longU ? u0 + w / 2 + 1 : u0, longU ? v0 : v0 + d / 2 + 1, hw, hd)) {
              if (longU) u0 += w / 2 + 1;
              else v0 += d / 2 + 1;
              w = hw;
              d = hd;
            } else continue;
          }
          const kind = Math.floor(hash(seed, bv, 47) * FIELDS.length);
          this.field(kind, u0, v0, w, d, theta, world, hash(seed, bv, 49));
        }
      }
    }
  }

  private field(
    kind: number,
    u0: number,
    v0: number,
    w: number,
    d: number,
    theta: number,
    world: (u: number, v: number) => [number, number],
    r: number,
  ): void {
    const ctx = this.fc;
    const f = FIELDS[kind];
    const [ox, oz] = world(u0, v0);
    ctx.save();
    ctx.translate(ox, oz);
    ctx.rotate(theta);
    ctx.beginPath();
    ctx.rect(0, 0, w, d);
    ctx.clip();
    ctx.fillStyle = rgba(f.base, f.cover);
    ctx.fillRect(0, 0, w, d);
    if (f.period > 0) {
      // Rows run the long way, as a tractor would drive them.
      const long = w >= d;
      ctx.strokeStyle = rgba(f.stripe, Math.min(1, f.cover + 0.08));
      ctx.lineWidth = f.width;
      ctx.beginPath();
      for (let p = f.period * 0.5; p < (long ? d : w); p += f.period) {
        if (long) {
          ctx.moveTo(0, p);
          ctx.lineTo(w, p);
        } else {
          ctx.moveTo(p, 0);
          ctx.lineTo(p, d);
        }
      }
      ctx.stroke();
      // The headland: a turn of the plough across both ends.
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = rgba(f.stripe, f.cover * 0.6);
      ctx.strokeRect(1.2, 1.2, w - 2.4, d - 2.4);
    }
    ctx.restore();

    // What stands on it and round it.
    const edge = (a: [number, number], b: [number, number], what: number, step: number) => {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const count = Math.max(1, Math.round(len / step));
      const rot = Math.atan2(-(b[1] - a[1]), b[0] - a[0]);
      for (let k = 0; k < count; k++) {
        const t = (k + 0.5) / count;
        // Gaps: a gate, a stretch that died.
        if (hash(Math.round(a[0] + k * 7), Math.round(a[1]), 53) < 0.14) continue;
        this.props.push({
          kind: what,
          x: a[0] + (b[0] - a[0]) * t,
          z: a[1] + (b[1] - a[1]) * t,
          rot: rot + (what === P_HEDGE ? (hash(k, Math.round(a[0]), 55) - 0.5) * 0.3 : 0),
          scale: what === P_HEDGE ? 0.85 + 0.4 * hash(k, Math.round(a[1]), 57) : len / count / step,
        });
      }
    };
    const c00 = world(u0 - 0.8, v0 - 0.8);
    const c10 = world(u0 + w + 0.8, v0 - 0.8);
    const c01 = world(u0 - 0.8, v0 + d + 0.8);
    const c11 = world(u0 + w + 0.8, v0 + d + 0.8);
    if (kind === F_PASTURE) {
      edge(c00, c10, P_FENCE, 3);
      edge(c10, c11, P_FENCE, 3);
      edge(c01, c11, P_FENCE, 3);
      edge(c00, c01, P_FENCE, 3);
    } else {
      if (r < 0.42) edge(c00, c10, P_HEDGE, 2.6);
      if (r > 0.3 && r < 0.62) edge(c00, c01, P_HEDGE, 2.6);
    }
    if (kind === F_STUBBLE) {
      const bales = 4 + Math.floor(r * 9);
      for (let k = 0; k < bales; k++) {
        const [x, z] = world(
          u0 + 4 + hash(k, Math.round(u0), 61) * (w - 8),
          v0 + 4 + hash(k, Math.round(v0), 63) * (d - 8),
        );
        this.props.push({ kind: P_BALE, x, z, rot: theta + (w >= d ? 0 : Math.PI / 2), scale: 1 });
      }
    }
  }

  /** Bushes at the edge of the woods, rocks under the cliffs, tufts in the rough grass. */
  private scatter(): void {
    const map = this.map;
    const type = (i: number, j: number) =>
      i < 0 || j < 0 || i >= MAP_CELLS || j >= MAP_CELLS ? T_OPEN : map.type[j * MAP_CELLS + i];
    for (let j = 2; j < MAP_CELLS - 2; j++) {
      for (let i = 2; i < MAP_CELLS - 2; i++) {
        const c = j * MAP_CELLS + i;
        if (map.type[c] !== T_OPEN || map.structAt[c] >= 0) continue;
        let forest = 0;
        let cliff = 0;
        for (let dj = -1; dj <= 1; dj++) {
          for (let di = -1; di <= 1; di++) {
            const t = type(i + di, j + dj);
            if (t === T_FOREST) forest++;
            else if (t === T_CLIFF) cliff++;
          }
        }
        const r = hash(i, j, 71);
        const x = (i + hash(i, j, 73)) * CELL;
        const z = (j + hash(i, j, 75)) * CELL;
        if (forest > 0 && r < 0.3) {
          this.props.push({ kind: P_BUSH, x, z, rot: r * 40, scale: 0.7 + 0.9 * hash(i, j, 77) });
        } else if (cliff > 0 && r < 0.4) {
          this.props.push({ kind: P_ROCK, x, z, rot: r * 40, scale: 0.5 + 1.3 * hash(i, j, 77) });
        } else if (this.taken[c] === 0) {
          // Rough grass: tufts in drifts, the odd bush or stone.
          const drift = valueNoise(x / 55, z / 55, 81);
          if (r < 0.012) {
            this.props.push({
              kind: P_BUSH,
              x,
              z,
              rot: r * 900,
              scale: 0.6 + 0.7 * hash(i, j, 77),
            });
          } else if (r < 0.02) {
            this.props.push({
              kind: P_ROCK,
              x,
              z,
              rot: r * 900,
              scale: 0.35 + 0.5 * hash(i, j, 77),
            });
          } else if (drift > 0.5 && r < 0.02 + (drift - 0.5) * 1.5) {
            this.props.push({ kind: P_TUFT, x, z, rot: r * 90, scale: 0.7 + 0.8 * hash(i, j, 77) });
            const x2 = (i + hash(i, j, 83)) * CELL;
            const z2 = (j + hash(i, j, 85)) * CELL;
            this.props.push({
              kind: P_TUFT,
              x: x2,
              z: z2,
              rot: r * 50,
              scale: 0.6 + 0.7 * hash(i, j, 79),
            });
          }
        }
      }
    }
  }

  /**
   * Revolution II: each army's start is a camp, not a shed in a meadow. The ground round
   * the headquarters is trodden to bare earth with wheel ruts across it, a concrete landing
   * pad lies to one side, and behind it all (the side away from the middle of the map, where
   * no column forms up) stand a row of tents, stores, a mast and an earth-filled wall.
   * Cosmetic like every prop: what is built on is cleared, and units pass through.
   */
  private camps(): void {
    const map = this.map;
    if (map.layout === 'kowloon') return;
    const fc = this.fc;
    const mc = this.mc;
    for (let side = 0; side < map.startX.length; side++) {
      if (map.startX[side] < 0) continue;
      const half = (START_PLOT * CELL) / 2;
      const cx = map.startX[side] * CELL + half;
      const cz = map.startY[side] * CELL + half;
      // Toward the middle of the map along the nearer axis: that side stays open.
      const tx = MAP_SIZE / 2 - cx;
      const tz = MAP_SIZE / 2 - cz;
      const fx = Math.abs(tx) >= Math.abs(tz) ? Math.sign(tx) || 1 : 0;
      const fz = fx === 0 ? Math.sign(tz) || 1 : 0;
      // Across the camp, at right angles to that.
      const sx = -fz;
      const sz = fx;
      const at = (f: number, s: number): [number, number] => [
        cx + fx * f + sx * s,
        cz + fz * f + sz * s,
      ];
      const open = (x: number, z: number): boolean => {
        const i = Math.floor(x / CELL);
        const j = Math.floor(z / CELL);
        if (i < 1 || j < 1 || i >= MAP_CELLS - 1 || j >= MAP_CELLS - 1) return false;
        const c = j * MAP_CELLS + i;
        return map.type[c] === T_OPEN && map.structAt[c] < 0;
      };
      // Bare earth: one broad patch and smaller ones running into the grass.
      const earth = (x: number, z: number, r: number, a: number) => {
        const g = fc.createRadialGradient(x, z, r * 0.25, x, z, r);
        g.addColorStop(0, rgba(0x7b6d56, a));
        g.addColorStop(0.7, rgba(0x7e7058, a * 0.7));
        g.addColorStop(1, rgba(0x7e7058, 0));
        fc.fillStyle = g;
        fc.fillRect(x - r, z - r, 2 * r, 2 * r);
      };
      earth(...at(4, 0), 30, 0.82);
      for (let k = 0; k < 9; k++) {
        const [x, z] = at(-26 + 62 * hash(side, k, 301), -34 + 68 * hash(side, k, 303));
        earth(x, z, 8 + 9 * hash(side, k, 305), 0.75);
      }
      // Wheel ruts: pairs of dark lines that swing out through the open side.
      mc.save();
      mc.lineCap = 'round';
      for (let k = 0; k < 7; k++) {
        const s0 = -22 + 44 * hash(side, k, 311);
        const s1 = s0 * 0.4 + (hash(side, k, 313) - 0.5) * 30;
        const a = at(-8 + 16 * hash(side, k, 315), s0);
        const b = at(30, (s0 + s1) / 2 + (hash(side, k, 317) - 0.5) * 18);
        const c = at(62 + 14 * hash(side, k, 319), s1);
        for (const off of [-0.42, 0.42]) {
          mc.strokeStyle = rgba(0x3f372c, 0.36);
          mc.lineWidth = 0.24;
          mc.beginPath();
          mc.moveTo(a[0] + sx * off, a[1] + sz * off);
          mc.quadraticCurveTo(b[0] + sx * off, b[1] + sz * off, c[0] + sx * off, c[1] + sz * off);
          mc.stroke();
        }
      }
      // The hardstand: a concrete apron with bays painted for parked vehicles.
      const [hx, hz] = at(6, 24 * (hash(side, 1, 321) < 0.5 ? -1 : 1));
      if (open(hx, hz)) {
        const P = 4.6;
        mc.fillStyle = rgba(0x55524b, 0.9);
        mc.fillRect(hx - P - 0.2, hz - P - 0.2, 2 * P + 0.4, 2 * P + 0.4);
        mc.fillStyle = rgba(0xaaa8a0, 0.96);
        mc.fillRect(hx - P, hz - P, 2 * P, 2 * P);
        mc.strokeStyle = rgba(0x8f8d86, 0.9);
        mc.lineWidth = 0.09;
        for (const o of [-P / 3, P / 3]) {
          mc.beginPath();
          mc.moveTo(hx + o, hz - P);
          mc.lineTo(hx + o, hz + P);
          mc.moveTo(hx - P, hz + o);
          mc.lineTo(hx + P, hz + o);
          mc.stroke();
        }
        // Bay lines for parked vehicles, and a worn edge line down each side.
        mc.strokeStyle = rgba(0xd8d4c2, 0.6);
        mc.lineWidth = 0.14;
        mc.beginPath();
        for (let k = -2; k <= 2; k++) {
          const o = k * 1.7;
          mc.moveTo(hx + sx * o - fx * P * 0.8, hz + sz * o - fz * P * 0.8);
          mc.lineTo(hx + sx * o - fx * P * 0.1, hz + sz * o - fz * P * 0.1);
        }
        mc.moveTo(hx - sx * 3.4 + fx * P * 0.8, hz - sz * 3.4 + fz * P * 0.8);
        mc.lineTo(hx + sx * 3.4 + fx * P * 0.8, hz + sz * 3.4 + fz * P * 0.8);
        mc.stroke();
        // Oil where engines have stood.
        for (let k = 0; k < 4; k++) {
          const ox = hx + sx * (k - 1.5) * 1.7 - fx * P * 0.45;
          const oz = hz + sz * (k - 1.5) * 1.7 - fz * P * 0.45;
          const r = 0.45 + 0.3 * hash(side, k, 323);
          const g = mc.createRadialGradient(ox, oz, 0, ox, oz, r);
          g.addColorStop(0, rgba(0x2b2924, 0.4));
          g.addColorStop(1, rgba(0x2b2924, 0));
          mc.fillStyle = g;
          mc.fillRect(ox - r, oz - r, 2 * r, 2 * r);
        }
      }
      mc.restore();
      const along = Math.atan2(-sz, sx);
      const put = (kind: number, f: number, s: number, rot: number, scale = 1) => {
        const [x, z] = at(f, s);
        if (open(x, z)) this.props.push({ kind, x, z, rot, scale });
      };
      // The wall behind, and a third of the way up each flank; a gate left in the middle.
      // (The world is drawn small: a truck is two and a half units long. Props are modelled
      // in metres and set down at the scale of the vehicles.)
      const R = 44;
      const K = 0.45;
      const step = 3 * K;
      for (let s = -R; s <= R; s += step) {
        if (Math.abs(s) < 3.5 || hash(side, Math.round(s * 8) + 99, 331) < 0.05) continue;
        put(P_HESCO, -R, s, along, K);
      }
      for (const flank of [-1, 1]) {
        for (let f = -R + 0.95; f < -R + 26; f += step) {
          if (hash(side, Math.round(f * 8) + 7 * flank, 333) < 0.05) continue;
          put(P_HESCO, f, flank * R, along + Math.PI / 2, K);
        }
      }
      // Tents in two rows inside the wall, stores by them, the mast by the headquarters.
      for (let k = -4; k <= 4; k++) {
        if (k === 0) continue;
        const s = k * 4.6 + (k > 0 ? 2 : -2);
        const size = 0.4 + 0.05 * hash(side, k, 335);
        put(P_TENT, -R + 4, s, along + Math.PI / 2, size);
        if (Math.abs(k) % 2 === 1) put(P_TENT, -R + 9, s, along + Math.PI / 2, size);
        else put(P_CRATES, -R + 8.6, s, hash(side, k, 337) * 6, 0.42);
      }
      put(P_CRATES, -R + 3, 40, 1.1, 0.45);
      put(P_CRATES, -R + 3, -40, 2.3, 0.45);
      put(P_CRATES, 3, hash(side, 1, 321) < 0.5 ? -19 : 19, 0.3, 0.42);
      put(P_MAST, -9, 8 * (hash(side, 2, 339) < 0.5 ? -1 : 1), 0.4, 0.55);
    }
  }

  /** Call once the roads are in: lays the fields in what is left and makes the textures. */
  finish(): void {
    this.layFields();
    this.camps();
    // Field cells are taken too, so no tuft grows in the wheat: mark them from the canvas.
    const fsize = this.fieldCanvas.width;
    const fpx = this.fc.getImageData(0, 0, fsize, fsize);
    const k = fsize / MAP_CELLS;
    for (let j = 0; j < MAP_CELLS; j++) {
      for (let i = 0; i < MAP_CELLS; i++) {
        const a = fpx.data[4 * (Math.floor((j + 0.5) * k) * fsize + Math.floor((i + 0.5) * k)) + 3];
        if (a > 40) this.taken[j * MAP_CELLS + i] = 1;
      }
    }
    this.scatter();
    const upload = (
      target: THREE.DataTexture,
      canvas: HTMLCanvasElement,
      data: ImageData,
      blank: number,
    ) => {
      // An empty texel still needs a colour: filtering blends toward it at every edge.
      const d = data.data;
      for (let q = 0; q < d.length; q += 4) {
        if (d[q + 3] !== 0) continue;
        d[q] = (blank >> 16) & 255;
        d[q + 1] = (blank >> 8) & 255;
        d[q + 2] = blank & 255;
      }
      target.image = {
        data: new Uint8Array(data.data.buffer),
        width: canvas.width,
        height: canvas.height,
      };
      target.format = THREE.RGBAFormat;
      target.colorSpace = THREE.SRGBColorSpace;
      target.magFilter = THREE.LinearFilter;
      target.minFilter = THREE.LinearMipmapLinearFilter;
      target.generateMipmaps = true;
      target.anisotropy = 4;
      target.needsUpdate = true;
    };
    upload(this.fields, this.fieldCanvas, fpx, 0x6f7a48);
    const msize = this.markCanvas.width;
    upload(this.marks, this.markCanvas, this.mc.getImageData(0, 0, msize, msize), 0x4a4740);
  }
}
