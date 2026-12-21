// The look of the Heartland map: a real countryside drawn from the survey behind it
// (heartland-view.ts). Two pictures and a map of distances are made at start-up:
//
//   tint   what grows where: the colour of every field, meadow, lawn and yard
//   sort   how it grows: which way the rows run, and rows of what (nearest-sampled)
//   ways   how far each point is from the edge of a road, so that a road drawn from it has
//          an edge as sharp from ten paces as from a kilometre, whatever way it runs
//
// and the ground material (terrain.ts hands over to `heartlandGround`) lays them on the
// relief. Also here: the relief itself in squares that thin out with distance, the country
// beyond the map as far as the horizon, and the ponds.
import * as THREE from 'three/webgpu';
import {
  attribute,
  cameraViewMatrix,
  color,
  cos,
  dot,
  float,
  floor,
  fract,
  fwidth,
  mix,
  normalWorld,
  positionView,
  positionWorld,
  sin,
  smoothstep,
  step,
  texture,
  time,
  vec2,
  vec3,
} from 'three/tsl';
import {
  HL_RAIL,
  HL_STREET,
  HL_WOOD,
  HS_CHURCH,
  HS_CIVIC,
  HS_FLATS,
  HS_HOUSE,
  SHAPE,
  hlCells,
  unpackHeights,
  unrle,
} from '../sim/heartland';
import {
  MAP_CELLS,
  MAP_SIZE,
  START_PLOT,
  S_BUILDING,
  T_OPEN,
  T_WATER,
  type GameMap,
} from '../sim/map';
import type { Fog } from './fog';
import {
  HV_FAR_HEIGHTS,
  HV_FAR_KINDS,
  HV_FAR_SIDE,
  HV_LAND,
  HV_PITCHES,
  HV_PONDS,
  HV_RAILS,
  HV_ROADS,
  HV_SHEDS,
  HV_SQUARES,
  HV_STREAMS,
  HV_TREES,
} from './heartland-view';
import {
  P_BALE,
  P_BUSH,
  P_CAR,
  P_CRATES,
  P_FENCE,
  P_HEDGE,
  P_HESCO,
  P_LAMP,
  P_MAST,
  P_POLE,
  P_SHED,
  P_TENT,
  P_TREE,
  P_VAN,
  type Prop,
} from './land';
import type { Look } from './look';
import { weathered, weatheredRoughness } from './weather';

const CELL = MAP_SIZE / MAP_CELLS;
const VERTS = MAP_CELLS + 1;
/** Texels a side of the pictures of the land and of the map of distances to a road. */
const TINT = 2048;
const WAYS = 4096;
/** One unit of distance in the bytes of `ways`: 128 is the edge, more is on the road. */
const STEP = 28;

// How a piece of land grows (the green channel of `sort`, times SORT_STEP).
const G_WILD = 0;
const G_GRAIN = 1;
const G_STUBBLE = 2;
const G_PLOUGH = 3;
const G_ROWS = 4;
const G_MOWN = 5;
const G_LAWN = 6;
const G_HARD = 7;
const SORT_STEP = 32;

function hash(x: number, y: number, seed = 0): number {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(seed, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

/** What a field can carry in the last week of July: colours, how it grows, how much it hides the soil. */
const CROPS: readonly (readonly [number[], number])[] = [
  // Ripe grain.
  [[0xb29a55, 0xa89350, 0xbba562], G_GRAIN],
  // Maize and beet.
  [[0x4d6a2c, 0x567030, 0x476329], G_ROWS],
  // Stubble.
  [[0xbdac74, 0xb3a26b, 0xc4b57e], G_STUBBLE],
  // Rape cut early, clover, green manure.
  [[0x66733e, 0x717a46, 0x5e6e3c], G_MOWN],
  // Turned over already.
  [[0x6b5641, 0x73604a, 0x614e3b], G_PLOUGH],
  // Barley, paler than the wheat.
  [[0xc2b27a, 0xb8a66a, 0xada05e], G_GRAIN],
];

/** Fill a polygon (x, z pairs in units) of a `size` texel picture of the map: even-odd, no blending. */
function fill(
  size: number,
  pts: ArrayLike<number>,
  from: number,
  scale: number,
  span: (a: number, b: number) => void,
): void {
  const k = (size / MAP_SIZE) * scale;
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = from + 1; i < pts.length; i += 2) {
    lo = Math.min(lo, pts[i] * k);
    hi = Math.max(hi, pts[i] * k);
  }
  const y0 = Math.max(0, Math.ceil(lo - 0.5));
  const y1 = Math.min(size - 1, Math.floor(hi - 0.5));
  const xs: number[] = [];
  for (let y = y0; y <= y1; y++) {
    const at = y + 0.5;
    xs.length = 0;
    for (let i = from; i < pts.length; i += 2) {
      const j = i + 2 < pts.length ? i + 2 : from;
      const ay = pts[i + 1] * k;
      const by = pts[j + 1] * k;
      if (ay <= at === by <= at) continue;
      const ax = pts[i] * k;
      xs.push(ax + ((at - ay) / (by - ay)) * (pts[j] * k - ax));
    }
    xs.sort((a, b) => a - b);
    for (let q = 0; q + 1 < xs.length; q += 2) {
      const a = Math.max(0, Math.ceil(xs[q] - 0.5));
      const b = Math.min(size, Math.floor(xs[q + 1] - 0.5) + 1);
      if (b > a) span(y * size + a, y * size + b);
    }
  }
}

/** The four corners of a rectangle turned by `a`, as x, z pairs. */
function turned(x: number, z: number, l: number, w: number, a: number): number[] {
  const c = Math.cos(a) / 2;
  const s = Math.sin(a) / 2;
  return [
    [1, 1],
    [1, -1],
    [-1, -1],
    [-1, 1],
  ].flatMap(([i, j]) => [x + i * l * c - j * w * s, z + i * l * s + j * w * c]);
}

/** How a structure stands (map.shapes): its middle, length, width and the turn of its long side. */
export function standing(
  map: GameMap,
  s: number,
): { x: number; z: number; l: number; w: number; turn: number; ends: number } | null {
  const q = map.shapes;
  if (!q || q[s * SHAPE + 2] === 0) return null;
  const k = s * SHAPE;
  return {
    x: q[k] / 8,
    z: q[k + 1] / 8,
    l: q[k + 2] / 8,
    w: q[k + 3] / 8,
    turn: (q[k + 4] / 1024) * Math.PI,
    ends: q[k + 5],
  };
}

/** The painted land, and the small things that stand on it (see clutter.ts). */
export class HeartlandLand {
  readonly props: Prop[] = [];
  readonly tint: THREE.DataTexture;
  readonly sort: THREE.DataTexture;
  readonly ways: THREE.DataTexture;
  private readonly tintPx = new Uint8Array(TINT * TINT * 4);
  private readonly sortPx = new Uint8Array(TINT * TINT * 2);
  private readonly waysPx = new Uint8Array(WAYS * WAYS * 4);
  /** Cells with a building within two cells of them: the town, where streets have pavements. */
  private readonly town = new Uint8Array(MAP_CELLS * MAP_CELLS);

  constructor(private readonly map: GameMap) {
    this.findTown();
    this.paintLand();
    this.paintPlots();
    this.paintRoads();
    this.dress();
    const tex = (
      px: Uint8Array,
      size: number,
      format: THREE.PixelFormat,
      smooth: boolean,
    ): THREE.DataTexture => {
      const t = new THREE.DataTexture(px, size, size, format);
      t.magFilter = smooth ? THREE.LinearFilter : THREE.NearestFilter;
      t.minFilter = smooth ? THREE.LinearMipmapLinearFilter : THREE.NearestFilter;
      t.generateMipmaps = smooth;
      if (smooth) t.anisotropy = 4;
      t.needsUpdate = true;
      return t;
    };
    this.tint = tex(this.tintPx, TINT, THREE.RGBAFormat, true);
    this.tint.colorSpace = THREE.SRGBColorSpace;
    this.sort = tex(this.sortPx, TINT, THREE.RGFormat, false);
    this.ways = tex(this.waysPx, WAYS, THREE.RGBAFormat, true);
  }

  private cellAt(x: number, z: number): number {
    const i = Math.min(MAP_CELLS - 1, Math.max(0, Math.floor(x / CELL)));
    const j = Math.min(MAP_CELLS - 1, Math.max(0, Math.floor(z / CELL)));
    return j * MAP_CELLS + i;
  }

  private findTown(): void {
    const map = this.map;
    for (let s = 0; s < map.structCount; s++) {
      if (map.sKind[s] !== S_BUILDING) continue;
      for (let j = map.sY[s] - 2; j < map.sY[s] + map.sH[s] + 2; j++) {
        for (let i = map.sX[s] - 2; i < map.sX[s] + map.sW[s] + 2; i++) {
          if (i >= 0 && j >= 0 && i < MAP_CELLS && j < MAP_CELLS) {
            const c = j * MAP_CELLS + i;
            if (this.town[c] < 255) this.town[c]++;
          }
        }
      }
    }
  }

  /** Colour, cover (0..1) and growth of a polygon given in units times `1 / scale`. */
  private paint(
    pts: ArrayLike<number>,
    from: number,
    scale: number,
    hex: number,
    cover: number,
    growth: number,
    turn: number,
  ): void {
    const px = this.tintPx;
    const sp = this.sortPx;
    const r = (hex >> 16) & 255;
    const g = (hex >> 8) & 255;
    const b = hex & 255;
    const a = Math.round(cover * 255);
    const t = Math.round((turn / Math.PI) * 255) & 255;
    const kind = growth * SORT_STEP + SORT_STEP / 2;
    fill(TINT, pts, from, scale, (lo, hi) => {
      for (let q = lo; q < hi; q++) {
        px[4 * q] = r;
        px[4 * q + 1] = g;
        px[4 * q + 2] = b;
        px[4 * q + 3] = a;
        sp[2 * q] = t;
        sp[2 * q + 1] = kind;
      }
    });
  }

  private paintLand(): void {
    // Unpainted ground is wild grass: a cover of nothing, in a colour that blends at an edge.
    const px = this.tintPx;
    for (let q = 0; q < px.length; q += 4) {
      px[q] = 0x62;
      px[q + 1] = 0x70;
      px[q + 2] = 0x3c;
      this.sortPx[q / 2 + 1] = SORT_STEP / 2;
    }
    const pick = (list: number[], k: number) => list[Math.floor(hash(k, 5, 17) * list.length)];
    HV_LAND.forEach((f, k) => {
      const [kind, variant, turn64] = f;
      const turn = (turn64 / 64) * Math.PI;
      if (kind === 5) {
        const [colours, growth] = CROPS[variant] ?? CROPS[0];
        this.paint(f, 3, 0.25, pick(colours, k), 0.94, growth, turn);
      } else if (kind === 6) {
        const mown = hash(k, 3, 9) < 0.35;
        const c = pick([0x6c7446, 0x646f42, 0x787c50], k);
        this.paint(f, 3, 0.25, c, mown ? 0.7 : 0.3, mown ? G_MOWN : G_WILD, turn);
      } else if (kind === 7) this.paint(f, 3, 0.25, 0x3a3d24, 0.75, G_WILD, 0);
      else if (kind === 4) this.paint(f, 3, 0.25, 0x6b7147, 0.5, G_LAWN, turn);
      else if (kind === 8) this.paint(f, 3, 0.25, 0x6f6d66, 0.92, G_HARD, turn);
      else if (kind === 9) this.paint(f, 3, 0.25, 0x5b6a3e, 0.6, G_LAWN, turn);
    });
    for (const p of HV_SQUARES) this.paint(p, 0, 0.25, 0x7d7c79, 0.95, G_HARD, 0);
    // The floor of every wood, cell by cell, so that it follows the trees and not the survey.
    const cells = hlCells();
    const per = TINT / MAP_CELLS;
    for (let c = 0; c < cells.length; c++) {
      if (cells[c] !== HL_WOOD && cells[c] !== HL_RAIL) continue;
      const wood = cells[c] === HL_WOOD;
      const x = (c % MAP_CELLS) * per;
      const y = Math.floor(c / MAP_CELLS) * per;
      for (let j = y; j < y + per; j++) {
        for (let i = x; i < x + per; i++) {
          const q = j * TINT + i;
          px[4 * q] = wood ? 0x39 : 0x77;
          px[4 * q + 1] = wood ? 0x3c : 0x6f;
          px[4 * q + 2] = wood ? 0x24 : 0x62;
          px[4 * q + 3] = wood ? 200 : 170;
          this.sortPx[2 * q + 1] = SORT_STEP / 2 + (wood ? 0 : G_HARD * SORT_STEP);
        }
      }
    }
    for (const p of HV_PITCHES) {
      const clay = hash(p[0], p[1], 3) < 0.4 && p.length <= 10;
      this.paint(
        p,
        0,
        0.25,
        clay ? 0x83695a : 0x587040,
        clay ? 0.75 : 0.9,
        clay ? G_HARD : G_MOWN,
        0,
      );
    }
  }

  /** Round every house its garden: grass, beds, gravel, a drive; round every block its lawn. */
  private paintPlots(): void {
    const map = this.map;
    for (let s = 0; s < map.structCount; s++) {
      if (map.sKind[s] !== S_BUILDING) continue;
      const f = standing(map, s);
      if (!f) continue;
      const style = map.sStyle[s];
      const h = (k: number) => hash(s, k, 71);
      if (style === HS_HOUSE) {
        const l = f.l + 7 + 8 * h(1);
        const w = f.w + 8 + 10 * h(2);
        const c = [0x5b6a3c, 0x656f42, 0x52633a, 0x6f7348][Math.floor(h(3) * 4)];
        this.paint(turned(f.x, f.z, l, w, f.turn), 0, 1, c, 0.72, G_LAWN, f.turn);
        // A bed of vegetables at the back, now and then.
        if (h(4) < 0.45) {
          const o = (f.w + 5) * (h(5) < 0.5 ? 1 : -1) * 0.75;
          const x = f.x - Math.sin(f.turn) * o;
          const z = f.z + Math.cos(f.turn) * o;
          this.paint(turned(x, z, f.l * 0.7, 3, f.turn), 0, 1, 0x5e4d38, 0.9, G_ROWS, f.turn);
        }
      } else if (style === HS_FLATS || style === HS_CIVIC || style === HS_CHURCH) {
        const pts = turned(f.x, f.z, f.l + 12, f.w + 14, f.turn);
        this.paint(pts, 0, 1, 0x5e6b3e, 0.5, G_LAWN, f.turn);
      } else {
        const pts = turned(f.x, f.z, f.l + 5, f.w + 6, f.turn);
        this.paint(pts, 0, 1, 0x837b6c, 0.8, G_HARD, f.turn);
      }
    }
    // The foot of every wall is a strip of paving, dark with damp.
    for (let s = 0; s < map.structCount; s++) {
      if (map.sKind[s] !== S_BUILDING) continue;
      const f = standing(map, s);
      if (!f) continue;
      this.paint(turned(f.x, f.z, f.l + 1.8, f.w + 1.8, f.turn), 0, 1, 0x55524a, 0.9, G_HARD, 0);
    }
    for (let side = 0; side < 2; side++) {
      const x = (map.startX[side] + START_PLOT / 2) * CELL;
      const z = (map.startY[side] + START_PLOT / 2) * CELL;
      const ring: number[] = [];
      for (let k = 0; k < 28; k++) {
        const r = 33 + 9 * hash(k, side, 5);
        ring.push(
          x + r * Math.cos((k / 28) * 2 * Math.PI),
          z + r * Math.sin((k / 28) * 2 * Math.PI),
        );
      }
      this.paint(ring, 0, 1, 0x7a6c55, 0.85, G_HARD, 0);
    }
  }

  /** Raise channel `ch` of the road map to the distance inside a band of half width `half`. */
  private band(
    ch: number,
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    half: number,
    scale = STEP,
    zero = 128,
  ): void {
    const reach = half + zero / scale;
    const k = WAYS / MAP_SIZE;
    const len = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.max(1, Math.ceil(len / 14));
    const px = this.waysPx;
    const ux = len > 0 ? (x1 - x0) / len : 1;
    const uz = len > 0 ? (z1 - z0) / len : 0;
    for (let p = 0; p < n; p++) {
      const ax = x0 + ((x1 - x0) * p) / n;
      const az = z0 + ((z1 - z0) * p) / n;
      const l = len / n;
      const bx = ax + ux * l;
      const bz = az + uz * l;
      const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - reach) * k));
      const i1 = Math.min(WAYS - 1, Math.ceil((Math.max(ax, bx) + reach) * k));
      const j0 = Math.max(0, Math.floor((Math.min(az, bz) - reach) * k));
      const j1 = Math.min(WAYS - 1, Math.ceil((Math.max(az, bz) + reach) * k));
      for (let j = j0; j <= j1; j++) {
        const dz = (j + 0.5) / k - az;
        for (let i = i0; i <= i1; i++) {
          const dx = (i + 0.5) / k - ax;
          let t = dx * ux + dz * uz;
          t = t < 0 ? 0 : t > l ? l : t;
          const ex = dx - ux * t;
          const ez = dz - uz * t;
          const d = half - Math.sqrt(ex * ex + ez * ez);
          const v = zero + d * scale;
          if (v <= 0) continue;
          const q = 4 * (j * WAYS + i) + ch;
          if (v > px[q]) px[q] = v > 255 ? 255 : v;
        }
      }
    }
  }

  /**
   * Roads: red asphalt, green the pavement beside it (or the verge), blue gravel and dirt,
   * alpha the line down the middle of the wider roads.
   */
  private paintRoads(): void {
    const each = (
      r: readonly number[],
      from: number,
      f: (a: number, b: number, c: number, d: number) => void,
    ) => {
      for (let i = from; i + 3 < r.length; i += 2)
        f(r[i] / 4, r[i + 1] / 4, r[i + 2] / 4, r[i + 3] / 4);
    };
    for (const r of HV_ROADS) {
      const [cls, width10] = r;
      const half = width10 / 20;
      each(r, 2, (a, b, c, d) => {
        if (cls <= 3) {
          this.band(0, a, b, c, d, half);
          const mid = this.town[this.cellAt((a + c) / 2, (b + d) / 2)];
          this.band(1, a, b, c, d, half + (cls <= 2 && mid > 0 ? 1.0 : 0.35));
          if (cls <= 1) this.band(3, a, b, c, d, 0, 120, 255);
        } else if (cls === 5 && this.town[this.cellAt((a + c) / 2, (b + d) / 2)] > 0) {
          this.band(1, a, b, c, d, half);
        } else this.band(2, a, b, c, d, half);
      });
    }
  }

  /** A stream does not show here: it runs in a pipe under a street, a yard or a house. */
  piped(x: number, z: number): boolean {
    const c = this.cellAt(x, z);
    if (this.town[c] > 0 || this.map.type[c] === T_WATER) return true;
    const i = Math.floor((x / MAP_SIZE) * WAYS);
    const j = Math.floor((z / MAP_SIZE) * WAYS);
    const q = 4 * (Math.min(WAYS - 1, j) * WAYS + Math.min(WAYS - 1, i));
    return Math.max(this.waysPx[q], this.waysPx[q + 1], this.waysPx[q + 2]) > 124;
  }

  private free(x: number, z: number): boolean {
    if (x < 4 || z < 4 || x >= MAP_SIZE - 4 || z >= MAP_SIZE - 4) return false;
    const c = this.cellAt(x, z);
    if (this.map.type[c] !== T_OPEN || this.map.structAt[c] >= 0) return false;
    // Off the roads and off the verge.
    const i = Math.floor((x / MAP_SIZE) * WAYS);
    const j = Math.floor((z / MAP_SIZE) * WAYS);
    const q = 4 * (j * WAYS + i);
    const px = this.waysPx;
    return px[q] < 118 && px[q + 1] < 118 && px[q + 2] < 122;
  }

  private put(kind: number, x: number, z: number, rot: number, scale: number): void {
    this.props.push({ kind, x, z, rot, scale });
  }

  /** The things that stand about: garden trees, hedges, lamps, poles, cars, bales, the camps. */
  private dress(): void {
    const map = this.map;
    for (let k = 0; k + 1 < HV_TREES.length; k += 2) {
      const x = HV_TREES[k] / 4;
      const z = HV_TREES[k + 1] / 4;
      if (this.free(x, z)) this.put(P_TREE, x, z, hash(k, 1) * 6, 0.9 + 0.5 * hash(k, 2));
    }
    const cells = hlCells();
    for (let s = 0; s < map.structCount; s++) {
      if (map.sKind[s] !== S_BUILDING) continue;
      const f = standing(map, s);
      if (!f) continue;
      const style = map.sStyle[s];
      const h = (k: number) => hash(s, k, 133);
      const local = (u: number, v: number): [number, number] => [
        f.x + Math.cos(f.turn) * u - Math.sin(f.turn) * v,
        f.z + Math.sin(f.turn) * u + Math.cos(f.turn) * v,
      ];
      const green =
        style === HS_HOUSE || style === HS_FLATS || style === HS_CIVIC || style === HS_CHURCH;
      const n = green ? 1 + Math.floor(h(1) * 3.4) : h(2) < 0.25 ? 1 : 0;
      for (let q = 0; q < n; q++) {
        const u = (h(10 + q) - 0.5) * (f.l + 9);
        const v = (f.w / 2 + 2.4 + 4 * h(20 + q)) * (h(30 + q) < 0.5 ? -1 : 1);
        const [x, z] = local(u, v);
        if (!this.free(x, z)) continue;
        if (h(40 + q) < 0.6) this.put(P_TREE, x, z, h(50 + q) * 6, 0.45 + 0.5 * h(60 + q));
        else this.put(P_BUSH, x, z, h(50 + q) * 6, 0.9 + 0.6 * h(60 + q));
      }
      if (style === HS_HOUSE) {
        // A hedge or a fence along one side of the garden, and a car in the drive.
        const side = h(70) < 0.5 ? -1 : 1;
        const fence = h(71) < 0.5;
        const v = side * (f.w / 2 + 4.2);
        for (let u = -f.l / 2 - 2; u <= f.l / 2 + 2; u += fence ? 2.9 : 2.2) {
          const [x, z] = local(u, v);
          if (this.free(x, z)) this.put(fence ? P_FENCE : P_HEDGE, x, z, -f.turn, fence ? 1 : 0.8);
        }
        if (h(72) < 0.4) {
          const [x, z] = local(f.l / 2 + 2.2, (h(73) - 0.5) * f.w);
          if (this.free(x, z)) this.put(P_CAR, x, z, -f.turn + (h(74) - 0.5) * 0.3, 0.62);
        }
      } else if (style === HS_FLATS) {
        for (let u = -f.l / 2; u < f.l / 2; u += 2) {
          if (hash(s, Math.floor(u), 9) < 0.45) continue;
          const [x, z] = local(u, f.w / 2 + 5);
          if (this.free(x, z)) this.put(P_CAR, x, z, -f.turn + Math.PI / 2, 0.62);
        }
      }
    }
    // Along the roads: lamps in the town, poles in the country, cars at the kerb.
    HV_ROADS.forEach((r, k) => {
      const [cls, width10] = r;
      if (cls === 5) return;
      const half = width10 / 20;
      let run = 3 + 9 * hash(k, 3);
      for (let i = 2; i + 3 < r.length; i += 2) {
        const ax = r[i] / 4;
        const az = r[i + 1] / 4;
        const len = Math.hypot(r[i + 2] / 4 - ax, r[i + 3] / 4 - az);
        if (len === 0) continue;
        const ux = (r[i + 2] / 4 - ax) / len;
        const uz = (r[i + 3] / 4 - az) / len;
        while (run < len) {
          const x = ax + ux * run;
          const z = az + uz * run;
          const c = this.cellAt(x, z);
          const town = this.town[c] > 0;
          const h = hash(Math.round(x * 3), Math.round(z * 3), 5);
          const off = (d: number): [number, number] => [x - uz * d, z + ux * d];
          if (town && cls <= 3) {
            const [lx, lz] = off(half + 0.75);
            if (map.type[this.cellAt(lx, lz)] === T_OPEN)
              this.put(P_LAMP, lx, lz, Math.atan2(uz, -ux) + Math.PI / 2, 0.8);
            if (h < 0.5 && cls >= 2) {
              const [cx, cz] = off(-(half - 0.5));
              if (cells[this.cellAt(cx, cz)] === HL_STREET)
                this.put(
                  h < 0.42 ? P_CAR : P_VAN,
                  cx + ux * 3,
                  cz + uz * 3,
                  -Math.atan2(uz, ux),
                  0.6,
                );
            }
          } else if (!town && cls <= 4) {
            const [px, pz] = off(half + 1.6);
            if (cls === 1 || (cls === 2 && k % 3 === 0)) {
              if (map.type[this.cellAt(px, pz)] === T_OPEN)
                this.put(P_POLE, px, pz, -Math.atan2(uz, ux), 0.95);
            } else if (h < 0.55) {
              // Fruit trees along a country road, as everywhere in Bohemia.
              const [tx, tz] = off((half + 1.8) * (h < 0.28 ? 1 : -1));
              if (map.type[this.cellAt(tx, tz)] === T_OPEN && map.structAt[this.cellAt(tx, tz)] < 0)
                this.put(P_TREE, tx, tz, h * 40, 0.6 + 0.35 * h);
            }
          }
          run += town ? 13 : 15;
        }
        run -= len;
      }
    });
    // Bales on the stubble, bushes along the edges of fields, a hay stack.
    HV_LAND.forEach((f, k) => {
      if (f[0] !== 5 && f[0] !== 6) return;
      let x0 = Infinity;
      let x1 = -Infinity;
      let z0 = Infinity;
      let z1 = -Infinity;
      for (let i = 3; i < f.length; i += 2) {
        x0 = Math.min(x0, f[i] / 4);
        x1 = Math.max(x1, f[i] / 4);
        z0 = Math.min(z0, f[i + 1] / 4);
        z1 = Math.max(z1, f[i + 1] / 4);
      }
      if (f[0] === 5 && f[1] === 2) {
        const turn = (f[2] / 64) * Math.PI;
        const n = Math.min(60, ((x1 - x0) * (z1 - z0)) / 700);
        for (let q = 0; q < n; q++) {
          const x = x0 + (x1 - x0) * hash(k, q, 31);
          const z = z0 + (z1 - z0) * hash(k, q, 32);
          const i = Math.floor((z / MAP_SIZE) * TINT) * TINT + Math.floor((x / MAP_SIZE) * TINT);
          if (this.free(x, z) && this.sortPx[2 * i + 1] >> 5 === G_STUBBLE)
            this.put(P_BALE, x, z, -turn, 0.85);
        }
      }
      // One boundary in three has a hedge that was never pulled up.
      for (let i = 3; i < f.length; i += 2) {
        const j = i + 2 < f.length ? i + 2 : 3;
        if (hash(f[i] + f[j], f[i + 1] + f[j + 1], 77) > 0.3) continue;
        const ax = f[i] / 4;
        const az = f[i + 1] / 4;
        const len = Math.hypot(f[j] / 4 - ax, f[j + 1] / 4 - az);
        if (len < 24) continue;
        for (let t = 0; t < len; t += 5 + 9 * hash(Math.round(ax + t), k, 78)) {
          const w = hash(Math.round(t), k, 79);
          const x = ax + ((f[j] / 4 - ax) * t) / len + (w - 0.5) * 2;
          const z = az + ((f[j + 1] / 4 - az) * t) / len + (w - 0.5) * 2;
          if (this.free(x, z))
            this.put(w < 0.22 ? P_TREE : P_BUSH, x, z, w * 60, w < 0.22 ? 0.8 + w : 1 + w * 1.3);
        }
      }
    });
    // Loose trees in the belts and scraps of wood too thin to stop a vehicle.
    for (let c = 0; c < cells.length; c++) {
      if (cells[c] !== 11 || map.type[c] !== T_OPEN) continue;
      const h = hash(c, 1, 91);
      if (h > 0.62) continue;
      const x = ((c % MAP_CELLS) + 0.15 + 0.7 * hash(c, 2, 91)) * CELL;
      const z = (Math.floor(c / MAP_CELLS) + 0.15 + 0.7 * hash(c, 3, 91)) * CELL;
      if (this.free(x, z)) this.put(h < 0.45 ? P_TREE : P_BUSH, x, z, h * 50, 0.85 + 0.9 * h);
    }
    this.camps();
    for (let k = 0; k + 3 < HV_SHEDS.length; k += 5) {
      const x = HV_SHEDS[k] / 4;
      const z = HV_SHEDS[k + 1] / 4;
      if (this.map.type[this.cellAt(x, z)] !== T_OPEN) continue;
      const size = Math.sqrt(HV_SHEDS[k + 2] * HV_SHEDS[k + 3]) / 4;
      const turn = (HV_SHEDS[k + 4] / 1024) * Math.PI;
      this.put(P_SHED, x, z, -turn, Math.min(1.6, Math.max(0.7, size / 2.1)));
    }
  }

  /** The two bases: tents, stores and a mast behind a ring of barriers, before the first building. */
  private camps(): void {
    const map = this.map;
    for (let side = 0; side < 2; side++) {
      if (map.startX[side] < 0) continue;
      const x = (map.startX[side] + START_PLOT / 2) * CELL;
      const z = (map.startY[side] + START_PLOT / 2) * CELL;
      const dir = x < MAP_SIZE / 2 ? 1 : -1;
      for (let k = 0; k < 5; k++)
        this.put(P_TENT, x - dir * (15 + 6 * (k % 2)), z - 14 + 7 * k, 0, 0.8);
      this.put(P_MAST, x - dir * 12, z + 12, 0, 1);
      for (let k = 0; k < 4; k++) this.put(P_CRATES, x - dir * 12, z - 18 - 3.5 * k, k, 0.8);
      for (let k = 0; k < 22; k++) {
        const a = (k / 22) * Math.PI * 2;
        if (k % 6 === 2) continue;
        this.put(P_HESCO, x + 34 * Math.cos(a), z + 34 * Math.sin(a), -a + Math.PI / 2, 1);
      }
    }
  }
}

// ------------------------------------------------------------------ the relief

/** Cells a side of one square of relief. */
const TILE = 32;
const TILES = MAP_CELLS / TILE;

/** Triangles of a square of relief at `step` cells to the quad; its rim always keeps every vertex. */
function tileIndex(ci: number, cj: number, stride: number): Uint32Array {
  const out: number[] = [];
  const at = (i: number, j: number) => (cj * TILE + j) * VERTS + ci * TILE + i;
  for (let j = 0; j < TILE; j += stride) {
    for (let i = 0; i < TILE; i += stride) {
      const i1 = i + stride;
      const j1 = j + stride;
      const rim = stride > 1 && (i === 0 || j === 0 || i1 === TILE || j1 === TILE);
      if (!rim) {
        out.push(at(i, j), at(i, j1), at(i1, j), at(i1, j), at(i, j1), at(i1, j1));
        continue;
      }
      // A fan round the middle vertex of the quad: every vertex along the rim of the square,
      // only the corners inside it, so that squares of any fineness meet without a crack.
      const m = stride >> 1;
      const loop: number[] = [];
      const side = (ai: number, aj: number, di: number, dj: number, outer: boolean) => {
        for (let q = 0; q < stride; q += outer ? 1 : stride)
          loop.push(at(ai + di * q, aj + dj * q));
      };
      side(i, j, 0, 1, i === 0);
      side(i, j1, 1, 0, j1 === TILE);
      side(i1, j1, 0, -1, i1 === TILE);
      side(i1, j, -1, 0, j === 0);
      const mid = at(i + m, j + m);
      for (let q = 0; q < loop.length; q++) out.push(mid, loop[q], loop[(q + 1) % loop.length]);
    }
  }
  return new Uint32Array(out);
}

/** The relief as squares, each drawn as finely as its distance deserves. */
export class Relief {
  readonly group = new THREE.Group();
  private readonly tiles: { x: number; z: number; r: number; levels: THREE.Mesh[]; now: number }[] =
    [];

  constructor(
    heights: Float32Array,
    wet: Float32Array,
    material: THREE.Material,
    shadows: boolean,
  ) {
    const n = VERTS * VERTS;
    const pos = new Float32Array(n * 3);
    const nor = new Float32Array(n * 3);
    for (let j = 0; j < VERTS; j++) {
      for (let i = 0; i < VERTS; i++) {
        const k = j * VERTS + i;
        pos[3 * k] = i * CELL;
        pos[3 * k + 1] = heights[k];
        pos[3 * k + 2] = j * CELL;
        const w = heights[i > 0 ? k - 1 : k];
        const e = heights[i < VERTS - 1 ? k + 1 : k];
        const u = heights[j > 0 ? k - VERTS : k];
        const d = heights[j < VERTS - 1 ? k + VERTS : k];
        const nx = (w - e) / (2 * CELL);
        const nz = (u - d) / (2 * CELL);
        const l = 1 / Math.sqrt(nx * nx + nz * nz + 1);
        nor[3 * k] = nx * l;
        nor[3 * k + 1] = l;
        nor[3 * k + 2] = nz * l;
      }
    }
    const position = new THREE.BufferAttribute(pos, 3);
    const normal = new THREE.BufferAttribute(nor, 3);
    const shore = new THREE.BufferAttribute(wet, 1);
    for (let cj = 0; cj < TILES; cj++) {
      for (let ci = 0; ci < TILES; ci++) {
        let lo = Infinity;
        let hi = -Infinity;
        for (let j = 0; j <= TILE; j += 2) {
          for (let i = 0; i <= TILE; i += 2) {
            const h = heights[(cj * TILE + j) * VERTS + ci * TILE + i];
            lo = Math.min(lo, h);
            hi = Math.max(hi, h);
          }
        }
        const half = (TILE * CELL) / 2;
        const x = ci * TILE * CELL + half;
        const z = cj * TILE * CELL + half;
        const ball = new THREE.Sphere(
          new THREE.Vector3(x, (lo + hi) / 2, z),
          Math.hypot(half, half, (hi - lo) / 2 + 1),
        );
        const levels = [1, 2, 4, 8].map((stride, k) => {
          const g = new THREE.BufferGeometry();
          g.setAttribute('position', position);
          g.setAttribute('normal', normal);
          g.setAttribute('shore', shore);
          g.setIndex(new THREE.BufferAttribute(tileIndex(ci, cj, stride), 1));
          g.boundingSphere = ball;
          const mesh = new THREE.Mesh(g, material);
          mesh.matrixAutoUpdate = false;
          mesh.receiveShadow = shadows;
          mesh.visible = k === 3;
          this.group.add(mesh);
          return mesh;
        });
        this.tiles.push({ x, z, r: half, levels, now: 3 });
      }
    }
  }

  /** The camera is at (x, y, z). */
  detail(x: number, y: number, z: number): void {
    for (const t of this.tiles) {
      const d = Math.hypot(
        Math.max(0, Math.abs(t.x - x) - t.r),
        y,
        Math.max(0, Math.abs(t.z - z) - t.r),
      );
      const slack = 1.06;
      const want = d < 420 ? 0 : d < 760 ? 1 : d < 1500 ? 2 : 3;
      if (want === t.now) continue;
      // Stay put while just across a line, so nothing flickers.
      const back = d / slack;
      const was = back < 420 ? 0 : back < 760 ? 1 : back < 1500 ? 2 : 3;
      if (want > t.now && was === t.now) continue;
      t.levels[t.now].visible = false;
      t.levels[want].visible = true;
      t.now = want;
    }
  }
}

// ------------------------------------------------------------------ the material

type F = THREE.Node<'float'>;
type V3 = THREE.Node<'vec3'>;

/** The ground of the map: grass and crops, roads, wet banks, and what the battle does to it. */
export function heartlandGround(
  land: HeartlandLand,
  wearTexture: THREE.Texture,
  look: Look,
  fog: Fog,
): THREE.Material {
  const shade = fog.shade();
  const xz = positionWorld.xz;
  const where = xz.div(MAP_SIZE);
  const tex = look.tex;
  const depth = positionView.z.negate();
  const near = float(1).sub(smoothstep(120, 330, depth));
  const mid = float(1).sub(smoothstep(500, 1100, depth));
  const noise = (scale: number, off = 0) => texture(tex.noise, xz.div(scale).add(off));
  const G = texture(tex.grass, xz.div(6.5));
  const D = texture(tex.dirt, xz.div(8.5));
  const P = texture(tex.paved, xz.div(5.5));
  const macro = noise(380);
  const patch = noise(61, 0.3);
  const fine = noise(13, 0.7);
  // A field ends where the plough turned, not along a ruler.
  const wobble = vec2(fine.r.sub(0.5), fine.g.sub(0.5)).mul(2.2 / MAP_SIZE);
  const tint = texture(land.tint, where.add(wobble));
  const sort = texture(land.sort, where.add(wobble));
  const kind = floor(sort.g.mul(255 / SORT_STEP));
  const is = (k: number): F => step(k - 0.5, kind).mul(step(kind, k + 0.5));
  const a = sort.r.mul(Math.PI);
  // Across the rows, in units.
  const across = dot(xz, vec2(sin(a).negate(), cos(a))).add(fine.b.mul(0.5));
  /** A wave across the rows of period `p`, flattened out before it could shimmer. */
  const wave = (p: number, sharp = 0.5): F => {
    const u = across.div(p);
    const tri = fract(u).sub(0.5).abs().mul(2);
    const flat = smoothstep(0.22, 0.6, fwidth(u));
    return mix(smoothstep(float(0.5 - sharp / 2), float(0.5 + sharp / 2), tri), float(0.5), flat);
  };
  // The wheel marks of the sprayer: two lines every twelve metres or so.
  const tram = (() => {
    const u = across.div(11);
    const t = fract(u).mul(11);
    const w = float(0.24).max(fwidth(across).mul(0.6));
    const line = (at: number) => float(1).sub(smoothstep(w.mul(0.6), w.mul(1.4), t.sub(at).abs()));
    return line(4.6)
      .max(line(5.9))
      .mul(float(1).sub(smoothstep(0.5, 1.6, fwidth(across))));
  })();

  // Wild grass, first as in the rest of the game but drier, for the height of summer.
  const lush = smoothstep(0.35, 0.68, macro.r.mul(0.6).add(patch.g.mul(0.4)));
  const wild = mix(vec3(0.235, 0.215, 0.118), vec3(0.118, 0.142, 0.062), lush)
    .mul(patch.r.mul(0.42).add(0.78))
    .mul(mix(float(1), G.b.mul(0.95).add(0.52), mid))
    .mul(fine.r.mul(0.32).add(0.84));

  // What was sown or laid out there. Every crop is streaked by the lie of the soil.
  const soil = vec3(0.13, 0.092, 0.058);
  const streak = macro.b.mul(0.5).add(patch.b.mul(0.5)).sub(0.5);
  const base: V3 = tint.rgb.mul(streak.mul(0.55).add(1)).mul(fine.g.mul(0.24).add(0.88));
  const grain = base.mul(wave(0.62).mul(0.2).add(0.9)).mul(float(1).sub(tram.mul(0.34)));
  const stubble = base.mul(wave(1.1).mul(0.24).add(0.88)).mul(wave(9, 0.3).mul(0.12).add(0.94));
  const plough = base.mul(wave(1.25).mul(0.5).add(0.72));
  const rows = mix(soil, base, wave(1.5).mul(0.72).add(0.28)).mul(float(1).sub(tram.mul(0.3)));
  const lawn = base.mul(
    mix(vec3(1.22, 1.08, 0.92), vec3(0.8, 0.88, 0.78), smoothstep(0.3, 0.68, noise(29, 0.4).g)),
  );
  const mown = base.mul(wave(7, 0.16).mul(0.2).add(0.9));
  const hard = base.mul(P.b.mul(0.5).add(0.74));
  const crop = base
    .mul(is(G_WILD))
    .add(lawn.mul(is(G_LAWN)))
    .add(grain.mul(is(G_GRAIN)))
    .add(stubble.mul(is(G_STUBBLE)))
    .add(plough.mul(is(G_PLOUGH)))
    .add(rows.mul(is(G_ROWS)))
    .add(mown.mul(is(G_MOWN)))
    .add(hard.mul(is(G_HARD)));
  const grown = crop.mul(mix(float(1), G.b.mul(0.7).add(0.65), mid.mul(float(1).sub(is(G_HARD)))));
  const cover = tint.a.mul(patch.a.mul(0.12).add(0.94)).min(1);
  let ground: V3 = mix(wild, grown, cover);

  // Banks: earth where the ground nears the water, wet at the edge of it.
  const shore = attribute('shore', 'float');
  const bank = smoothstep(0.38, 0.62, shore.add(D.b.sub(0.5).mul(0.5)));
  const earth = color(0x6b5c47).mul(D.b.mul(0.9).add(0.55));
  ground = mix(ground, earth.mul(mix(float(1), float(0.5), smoothstep(0.7, 1, shore))), bank);
  // Steep ground shows its bones.
  const steep = smoothstep(0.78, 0.6, normalWorld.y).mul(0.5);
  ground = mix(ground, earth, steep.mul(D.b.add(0.3).min(1)));

  // The roads, by how far a point is from their edge.
  const way = texture(land.ways, where);
  const dist = (v: F): F => v.mul(255).sub(128).div(STEP);
  const soft = fwidth(xz.x).max(fwidth(xz.y)).mul(0.6).max(0.04);
  const inside = (d: F, ragged: number): F => {
    const e = d.add(fine.a.sub(0.5).mul(ragged));
    return smoothstep(soft.negate(), soft, e);
  };
  const dTar = dist(way.r);
  const dSide = dist(way.g);
  const dDirt = dist(way.b);
  // (No road lies in the river: the survey's run on over the bridges.)
  const dry = float(1).sub(smoothstep(0.55, 0.85, shore));
  const onTar = inside(dTar, 0.1).mul(dry);
  const onSide = inside(dSide, 0.12).mul(dry);
  const onDirt = inside(dDirt, 0.7)
    .mul(smoothstep(0.1, 0.4, way.b))
    .mul(dry);
  // A dirt road: two worn ruts with the grass still between them.
  const rut = smoothstep(0.1, 0.42, dDirt).mul(0.35).add(0.65);
  const dirt = color(0x93826a).mul(D.b.mul(0.7).add(0.62)).mul(rut);
  const verge = color(0x7c7c79).mul(P.b.mul(0.5).add(0.74));
  const age = patch.g.mul(0.5).add(macro.g.mul(0.5));
  const tar = mix(vec3(0.07, 0.074, 0.082), vec3(0.132, 0.137, 0.145), age)
    .mul(P.b.mul(0.42).add(0.8))
    // Lighter where the tyres run, dark in the gutter.
    .mul(smoothstep(0, 0.55, dTar).mul(0.28).add(0.78));
  // Paint: a broken line down the middle, a solid one along each edge.
  const width = fwidth(xz.x).max(fwidth(xz.y));
  const half = float(0.075).max(width.mul(0.55));
  const fromMid = float(1)
    .sub(way.a)
    .mul(255 / 120);
  const dash = step(0.42, fract(dot(xz, vec2(0.7071, 0.6)).div(4.4)));
  const lineMid = float(1)
    .sub(smoothstep(half.mul(0.6), half.mul(1.5), fromMid))
    .mul(dash)
    .mul(step(0.5, way.a));
  const lineEdge = float(1)
    .sub(smoothstep(half.mul(0.5), half.mul(1.3), dTar.sub(0.3).abs()))
    .mul(step(0.02, way.a));
  const paint = lineMid
    .max(lineEdge)
    .mul(float(1).sub(smoothstep(0.5, 1.4, width)))
    .mul(0.72);
  ground = mix(ground, dirt, onDirt.mul(0.92));
  ground = mix(ground, verge, onSide);
  ground = mix(ground, mix(tar, vec3(0.62, 0.61, 0.56), paint), onTar);
  const paved = onTar.max(onSide);

  // What the battle has churned up lies on top of everything, roads included.
  const wear = texture(wearTexture, where).r;
  const breakUp = D.b.add(float(1).sub(G.b)).mul(0.5);
  const worn = smoothstep(0.38, 0.62, wear.mul(1.1).clamp(0, 1).add(breakUp.sub(0.5).mul(0.6)));
  const mud = color(0x574c3d).mul(D.b.mul(0.9).add(0.5));
  const albedo = mix(ground, mud, worn);

  const bump = mix(mix(G, D, bank.max(onDirt).max(worn).max(is(G_PLOUGH))), P, paved);
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
  m.colorNode = weathered(albedo, worn.max(paved)).mul(shade);
  m.roughnessNode = weatheredRoughness(bump.a.sub(shore.mul(bank).mul(0.25)).clamp(0.3, 1));
  const tilt = bump.xy.mul(2).sub(1);
  const n = normalWorld.add(vec3(tilt.x, 0, tilt.y).mul(near.mul(0.75).add(0.1))).normalize();
  m.normalNode = cameraViewMatrix.transformDirection(n);
  return m;
}

/** The same ground for the low setting: the painted colours and the roads, plainly lit. */
export function heartlandGroundLow(
  land: HeartlandLand,
  wearTexture: THREE.Texture,
  fog: Fog,
): THREE.Material {
  const where = positionWorld.xz.div(MAP_SIZE);
  const tint = texture(land.tint, where);
  const way = texture(land.ways, where);
  const m = new THREE.MeshLambertNodeMaterial();
  let c: V3 = mix(color(0x6b7644), tint.rgb, tint.a);
  c = mix(c, color(0x6b5c47), smoothstep(0.4, 0.7, attribute('shore', 'float')));
  c = mix(c, color(0x93826a), smoothstep(0.47, 0.53, way.b));
  c = mix(c, color(0x8d887c), smoothstep(0.47, 0.53, way.g));
  c = mix(c, color(0x55565a), smoothstep(0.47, 0.53, way.r));
  c = mix(c, color(0x574c3d), texture(wearTexture, where).r);
  m.colorNode = weathered(c).mul(fog.shade());
  return m;
}

// ------------------------------------------------------------------ beyond the map

/** Side of the square of country round the map, in units. */
const FAR = 9000;

/** The country beyond the edges of the map, out to the hills on the horizon. */
export function farCountry(heights: Float32Array, look: Look, fog: Fog): THREE.Mesh {
  const n = HV_FAR_SIDE;
  const raw = unpackHeights(HV_FAR_HEIGHTS, n);
  const kinds = unrle(HV_FAR_KINDS, new Uint8Array(n * n));
  const at = (i: number) => (i / (n - 1) - 0.5) * FAR + MAP_SIZE / 2;
  const pos: number[] = [];
  const col: number[] = [];
  const index: number[] = [];
  const palette = [0x6f7a45, 0xa39a5e, 0x71803f, 0x33431f, 0x8b8478, 0x40565a].map(
    (h) => new THREE.Color(h),
  );
  const c = new THREE.Color();
  const id = new Int32Array(n * n);
  // Inside the map there is nothing to draw; the vertices along its edge sit a little under
  // the rim, so that the two never show a gap.
  const edge = (v: number) => Math.min(MAP_SIZE, Math.max(0, v));
  const inMap = (x: number, z: number) => x > 0 && z > 0 && x < MAP_SIZE && z < MAP_SIZE;
  const rim = (x: number, z: number) => {
    const i = Math.min(VERTS - 1, Math.round(x / CELL));
    const j = Math.min(VERTS - 1, Math.round(z / CELL));
    return heights[j * VERTS + i];
  };
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = at(i);
      const z = at(j);
      const k = j * n + i;
      id[k] = pos.length / 3;
      const kind = kinds[k];
      let h = raw[k] / 1024;
      if (kind === 3) h += 7;
      c.copy(palette[Math.min(kind, 5)]);
      if (kind === 1) c.lerp(palette[hash(i, j, 3) < 0.5 ? 2 : 4], hash(i >> 1, j >> 1, 5) * 0.7);
      c.multiplyScalar(0.9 + 0.2 * hash(i, j, 9));
      pos.push(x, h, z);
      col.push(c.r, c.g, c.b);
    }
  }
  const inner: number[] = [];
  for (let j = 0; j + 1 < n; j++) {
    for (let i = 0; i + 1 < n; i++) {
      const x0 = at(i);
      const x1 = at(i + 1);
      const z0 = at(j);
      const z1 = at(j + 1);
      const corners = [inMap(x0, z0), inMap(x1, z0), inMap(x0, z1), inMap(x1, z1)];
      if (corners.every(Boolean)) continue;
      const a = id[j * n + i];
      const q = [a, id[(j + 1) * n + i], a + 1, id[(j + 1) * n + i + 1]];
      if (corners.some(Boolean)) {
        inner.push(i, j);
        continue;
      }
      // (Counter-clockwise seen from above.)
      index.push(q[0], q[1], q[2], q[2], q[1], q[3]);
    }
  }
  // The quads the edge of the map runs through are cut into strips that end on it.
  for (let k = 0; k < inner.length; k += 2) {
    const [i, j] = [inner[k], inner[k + 1]];
    const xs = [at(i), at(i + 1)];
    const zs = [at(j), at(j + 1)];
    const cutX = [...new Set([xs[0], edge(xs[0]), edge(xs[1]), xs[1]])]
      .filter((v) => v >= xs[0] && v <= xs[1])
      .sort((p, q) => p - q);
    const cutZ = [...new Set([zs[0], edge(zs[0]), edge(zs[1]), zs[1]])]
      .filter((v) => v >= zs[0] && v <= zs[1])
      .sort((p, q) => p - q);
    const colour = id[j * n + i] * 3;
    for (let u = 0; u + 1 < cutX.length; u++) {
      for (let v = 0; v + 1 < cutZ.length; v++) {
        const mx = (cutX[u] + cutX[u + 1]) / 2;
        const mz = (cutZ[v] + cutZ[v + 1]) / 2;
        if (inMap(mx, mz)) continue;
        // Finer along the edge, where the relief of the map is fine too.
        const nx = Math.max(1, Math.ceil((cutX[u + 1] - cutX[u]) / 8));
        const nz = Math.max(1, Math.ceil((cutZ[v + 1] - cutZ[v]) / 8));
        const first = pos.length / 3;
        for (let b = 0; b <= nz; b++) {
          for (let a = 0; a <= nx; a++) {
            const x = cutX[u] + ((cutX[u + 1] - cutX[u]) * a) / nx;
            const z = cutZ[v] + ((cutZ[v + 1] - cutZ[v]) * b) / nz;
            const fx = (x - xs[0]) / (xs[1] - xs[0]);
            const fz = (z - zs[0]) / (zs[1] - zs[0]);
            const h = (p: number, q: number) => pos[3 * id[(j + q) * n + i + p] + 1];
            const far =
              (h(0, 0) * (1 - fx) + h(1, 0) * fx) * (1 - fz) +
              (h(0, 1) * (1 - fx) + h(1, 1) * fx) * fz;
            const on = x >= 0 && z >= 0 && x <= MAP_SIZE && z <= MAP_SIZE;
            pos.push(x, on ? rim(x, z) - 0.02 : far, z);
            col.push(col[colour], col[colour + 1], col[colour + 2]);
          }
        }
        for (let b = 0; b < nz; b++) {
          for (let a = 0; a < nx; a++) {
            const p = first + b * (nx + 1) + a;
            index.push(p, p + nx + 1, p + 1, p + 1, p + nx + 1, p + nx + 2);
          }
        }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  const m = new THREE.MeshLambertNodeMaterial();
  const xz = positionWorld.xz;
  const p = texture(look.tex.noise, xz.div(520))
    .r.mul(0.35)
    .add(texture(look.tex.noise, xz.div(90)).g.mul(0.35));
  m.colorNode = weathered(attribute('color', 'vec3').mul(p.add(0.62)))
    .mul(fog.enabled ? 0.67 : 1)
    .mul(fog.cloud());
  const mesh = new THREE.Mesh(g, m);
  mesh.matrixAutoUpdate = false;
  mesh.frustumCulled = false;
  return mesh;
}

/** The stretches of a stream (x, z in quarter units) that run in the open, not in a pipe. */
function open(line: readonly number[], covered: (x: number, z: number) => boolean): number[][] {
  const out: number[][] = [];
  let run: number[] = [];
  for (let i = 0; i + 3 < line.length; i += 2) {
    const len = Math.hypot(line[i + 2] - line[i], line[i + 3] - line[i + 1]) / 4;
    const n = Math.max(1, Math.ceil(len / 2.5));
    for (let q = 0; q < n; q++) {
      const x = line[i] + ((line[i + 2] - line[i]) * q) / n;
      const z = line[i + 1] + ((line[i + 3] - line[i + 1]) * q) / n;
      if (covered(x / 4, z / 4)) {
        if (run.length > 6) out.push(run);
        run = [];
      } else run.push(x, z);
    }
  }
  if (run.length > 6) out.push(run);
  return out;
}

/** Ponds and the streams between them: still water, each at its own height. */
export function ponds(
  heightAt: (x: number, z: number) => number,
  covered: (x: number, z: number) => boolean,
  look: Look,
  fog: Fog,
): THREE.Group {
  const group = new THREE.Group();
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0, transparent: true });
  const xz = positionWorld.xz;
  const r = texture(look.tex.water, xz.div(11).add(vec2(time.mul(0.006), time.mul(0.004))));
  const tilt = r.xy.sub(0.5);
  const sky = look.night ? color(0x1a2535) : color(0x8fa2ab);
  m.colorNode = mix(color(0x2c3a32), sky, r.b.mul(0.35).add(0.12)).mul(fog.shade());
  m.opacityNode = float(0.93);
  m.roughnessNode = float(0.08);
  m.normalNode = cameraViewMatrix.transformDirection(
    vec3(tilt.x.mul(0.18), 1, tilt.y.mul(0.18)).normalize(),
  );
  const shapes: THREE.BufferGeometry[] = [];
  for (const p of HV_PONDS) {
    const outline: THREE.Vector2[] = [];
    for (let i = 1; i + 1 < p.length; i += 2)
      outline.push(new THREE.Vector2(p[i] / 4, p[i + 1] / 4));
    const tris = THREE.ShapeUtils.triangulateShape(outline, []);
    const pos = new Float32Array(outline.length * 3);
    outline.forEach((q, i) => pos.set([q.x, p[0] / 32, q.y], 3 * i));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    // Whichever way the outline runs, the water faces up.
    const up = (t: number[]) => {
      const [a, b, c] = t.map((i) => outline[i]);
      return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) < 0 ? t : [t[0], t[2], t[1]];
    };
    g.setIndex(tris.flatMap(up));
    shapes.push(g);
  }
  // Streams: a ribbon laid on the ground, a hand's breadth over it.
  for (const s of HV_STREAMS.flatMap((line) => open(line, covered))) {
    const pts: number[] = [];
    for (let i = 0; i + 3 < s.length; i += 2) {
      const len = Math.hypot(s[i + 2] - s[i], s[i + 3] - s[i + 1]) / 4;
      const n = Math.max(1, Math.ceil(len / 3));
      for (let q = 0; q < n; q++)
        pts.push(
          (s[i] + ((s[i + 2] - s[i]) * q) / n) / 4,
          (s[i + 1] + ((s[i + 3] - s[i + 1]) * q) / n) / 4,
        );
    }
    pts.push(s[s.length - 2] / 4, s[s.length - 1] / 4);
    if (pts.length < 4) continue;
    const pos: number[] = [];
    const index: number[] = [];
    for (let i = 0; i + 1 < pts.length; i += 2) {
      const a = Math.max(0, i - 2);
      const b = Math.min(pts.length - 2, i + 2);
      const dx = pts[b] - pts[a];
      const dz = pts[b + 1] - pts[a + 1];
      const l = Math.hypot(dx, dz) || 1;
      const w = 0.45 + 0.25 * hash(i, s[0], 3);
      const y =
        Math.max(
          heightAt(pts[i] - (dz / l) * w, pts[i + 1] + (dx / l) * w),
          heightAt(pts[i] + (dz / l) * w, pts[i + 1] - (dx / l) * w),
        ) + 0.07;
      pos.push(pts[i] - (dz / l) * w, y, pts[i + 1] + (dx / l) * w);
      pos.push(pts[i] + (dz / l) * w, y, pts[i + 1] - (dx / l) * w);
      if (i > 0) {
        const v = i;
        index.push(v - 2, v, v - 1, v - 1, v, v + 1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(index);
    shapes.push(g);
  }
  for (const g of shapes) {
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, m);
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
  }
  return group;
}

/** The railway: a bed of ballast with the two rails on it, draped over the ground. */
export function railway(
  heightAt: (x: number, z: number) => number,
  look: Look,
  fog: Fog,
): THREE.Mesh {
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const index: number[] = [];
  const strip = (pts: number[], o: number, w: number, lift: number, hex: number) => {
    const c = new THREE.Color(hex);
    const first = pos.length / 3;
    for (let i = 0; i + 1 < pts.length; i += 2) {
      const a = Math.max(0, i - 2);
      const b = Math.min(pts.length - 2, i + 2);
      const dx = pts[b] - pts[a];
      const dz = pts[b + 1] - pts[a + 1];
      const l = Math.hypot(dx, dz) || 1;
      for (const k of [o - w, o + w]) {
        const x = pts[i] - (dz / l) * k;
        const z = pts[i + 1] + (dx / l) * k;
        pos.push(x, heightAt(pts[i], pts[i + 1]) + lift, z);
        nor.push(0, 1, 0);
        const v = 0.86 + 0.28 * hash(i, Math.round(k * 9), 7);
        col.push(c.r * v, c.g * v, c.b * v);
      }
      if (i > 0) {
        const v = first + i;
        index.push(v - 2, v - 1, v, v - 1, v + 1, v);
      }
    }
  };
  for (const s of HV_RAILS) {
    const pts: number[] = [];
    for (let i = 0; i + 3 < s.length; i += 2) {
      const len = Math.hypot(s[i + 2] - s[i], s[i + 3] - s[i + 1]) / 4;
      const n = Math.max(1, Math.ceil(len / 2.5));
      for (let q = 0; q < n; q++)
        pts.push(
          (s[i] + ((s[i + 2] - s[i]) * q) / n) / 4,
          (s[i + 1] + ((s[i + 3] - s[i + 1]) * q) / n) / 4,
        );
    }
    pts.push(s[s.length - 2] / 4, s[s.length - 1] / 4);
    strip(pts, 0, 1.25, 0.14, 0x6f675c);
    strip(pts, 0, 0.62, 0.17, 0x4b4238);
    strip(pts, -0.38, 0.05, 0.24, 0xa39c92);
    strip(pts, 0.38, 0.05, 0.24, 0xa39c92);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(index);
  const m = new THREE.MeshLambertNodeMaterial({ side: THREE.DoubleSide });
  const grit = texture(look.tex.noise, positionWorld.xz.div(1.7)).a.mul(0.6).add(0.7);
  m.colorNode = weathered(attribute('color', 'vec3').mul(grit)).mul(fog.shade());
  const mesh = new THREE.Mesh(g, m);
  mesh.matrixAutoUpdate = false;
  mesh.receiveShadow = look.shadows;
  return mesh;
}

// ------------------------------------------------------------------ the woods

/** Cells a side of one batch of forest. */
const STAND = 32;
/** Nearer than this a wood is drawn tree by tree, further off as one crown to the cell. */
const TREES_WITHIN = 330;

/** A crown for the far view: a few faces, wide enough to close the canopy over its cell. */
function farCrown(spiky: boolean): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const c = new THREE.Color(spiky ? 0x37492d : 0x3f4e29);
  const n = 6;
  // Rings from the skirt up: radius, height, how light.
  const rings = spiky
    ? [
        [2.7, 1.6, 0.52],
        [1.7, 5.2, 0.92],
        [0.2, 9.0, 1.12],
      ]
    : [
        [2.4, 2.0, 0.5],
        [3.0, 4.6, 0.86],
        [1.5, 7.2, 1.1],
        [0.1, 7.7, 1.14],
      ];
  const at = (k: number, a: number) => {
    const [r, y] = rings[k];
    const wob = 1 + 0.16 * Math.sin(a * 5.3 + k * 2.1);
    const t = ((a + (k % 2) * 0.5) / n) * Math.PI * 2;
    return [Math.cos(t) * r * wob, y, Math.sin(t) * r * wob] as const;
  };
  const add = (k: number, a: number) => {
    const p = at(k, a);
    pos.push(...p);
    const v = new THREE.Vector3(p[0], (p[1] - 4) * 0.9, p[2]).normalize();
    v.y += 0.6;
    v.normalize();
    nor.push(v.x, v.y, v.z);
    const s = rings[k][2];
    col.push(c.r * s, c.g * s, c.b * s);
  };
  for (let k = 0; k + 1 < rings.length; k++) {
    for (let a = 0; a < n; a++) {
      add(k, a);
      add(k + 1, a);
      add(k, a + 1);
      if (k + 2 < rings.length) {
        add(k, a + 1);
        add(k + 1, a);
        add(k + 1, a + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

/** Every wood on the map, felled cell by cell as engineers and shells clear it. */
export class Woods {
  readonly group = new THREE.Group();
  private readonly stands: {
    x: number;
    z: number;
    near: THREE.InstancedMesh;
    far: THREE.InstancedMesh;
    leafy: boolean;
    state: number;
  }[] = [];
  /** Per forest cell: which stand it is in and its place there, from 1 (0 = no trees). */
  private readonly standOf = new Uint16Array(MAP_CELLS * MAP_CELLS);
  private readonly placeOf = new Uint16Array(MAP_CELLS * MAP_CELLS);

  constructor(
    map: GameMap,
    heightAt: (x: number, z: number) => number,
    private readonly shapes: {
      spruce: THREE.BufferGeometry;
      leafy: THREE.BufferGeometry;
      fine: THREE.BufferGeometry;
    },
    material: THREE.Material,
    forest: number,
    look: Look,
  ) {
    const far = [farCrown(true), farCrown(false)];
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const p = new THREE.Vector3();
    const s = new THREE.Vector3();
    // Woods here are planted in blocks: spruce and pine, with oak and birch between and
    // along every edge and stream.
    const patch = (i: number, j: number) => {
      const f = (a: number, b: number, k: number) => hash(a, b, k);
      const cell = (size: number, seed: number) => {
        const u = i / size;
        const v = j / size;
        const iu = Math.floor(u);
        const iv = Math.floor(v);
        const su = (u - iu) * (u - iu) * (3 - 2 * (u - iu));
        const sv = (v - iv) * (v - iv) * (3 - 2 * (v - iv));
        const a = f(iu, iv, seed) * (1 - su) + f(iu + 1, iv, seed) * su;
        const b = f(iu, iv + 1, seed) * (1 - su) + f(iu + 1, iv + 1, seed) * su;
        return a * (1 - sv) + b * sv;
      };
      return cell(22, 41) * 0.7 + cell(7, 43) * 0.3;
    };
    const isEdge = (i: number, j: number) => {
      for (const [di, dj] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const a = i + di;
        const b = j + dj;
        if (
          a >= 0 &&
          b >= 0 &&
          a < MAP_CELLS &&
          b < MAP_CELLS &&
          map.type[b * MAP_CELLS + a] !== forest
        )
          return true;
      }
      return false;
    };
    for (let cj = 0; cj < MAP_CELLS; cj += STAND) {
      for (let ci = 0; ci < MAP_CELLS; ci += STAND) {
        const cells: number[][] = [[], []];
        for (let j = cj; j < cj + STAND; j++) {
          for (let i = ci; i < ci + STAND; i++) {
            const c = j * MAP_CELLS + i;
            if (map.type[c] !== forest) continue;
            const v = patch(i, j) + (hash(i, j, 7) - 0.5) * 0.16 + (isEdge(i, j) ? 0.16 : 0);
            cells[v > 0.53 ? 1 : 0].push(c);
          }
        }
        for (let kind = 0; kind < 2; kind++) {
          const list = cells[kind];
          if (list.length === 0) continue;
          const near = new THREE.InstancedMesh(
            kind ? shapes.leafy : shapes.spruce,
            material,
            list.length * 2,
          );
          const wide = new THREE.InstancedMesh(far[kind], material, list.length);
          list.forEach((c, at) => {
            this.standOf[c] = this.stands.length + 1;
            this.placeOf[c] = at;
            const i = c % MAP_CELLS;
            const j = (c - i) / MAP_CELLS;
            const age = 0.82 + 0.4 * hash(i >> 4, j >> 4, 19);
            for (let k = 0; k < 2; k++) {
              const x = (i + (k ? 0.55 : 0.05) + 0.4 * hash(c, k, 11)) * CELL;
              const z = (j + 0.05 + 0.9 * hash(c, k, 29)) * CELL;
              const w = (0.74 + 0.42 * hash(c, k, 47)) * age;
              p.set(x, heightAt(x, z) - 0.05, z);
              q.setFromAxisAngle(up, hash(c, k, 61) * Math.PI * 2);
              s.set(w, w * (0.92 + 0.28 * hash(c, k, 83)), w);
              near.setMatrixAt(2 * at + k, m.compose(p, q, s));
            }
            const x = (i + 0.3 + 0.4 * hash(c, 5, 11)) * CELL;
            const z = (j + 0.3 + 0.4 * hash(c, 5, 29)) * CELL;
            const w = (0.84 + 0.26 * hash(c, 5, 47)) * age;
            p.set(x, heightAt(x, z) - 0.05, z);
            q.setFromAxisAngle(up, hash(c, 5, 61) * Math.PI * 2);
            s.set(w, w * (0.85 + 0.3 * hash(c, 5, 83)), w);
            wide.setMatrixAt(at, m.compose(p, q, s));
          });
          for (const mesh of [near, wide]) {
            mesh.computeBoundingSphere();
            mesh.matrixAutoUpdate = false;
            mesh.receiveShadow = look.shadows && look.rich;
          }
          near.castShadow = look.shadows;
          near.visible = false;
          this.group.add(near, wide);
          const half = (STAND * CELL) / 2;
          const at = { x: ci * CELL + half, z: cj * CELL + half };
          this.stands.push({ ...at, near, far: wide, leafy: kind === 1, state: 0 });
        }
      }
    }
  }

  fell(cell: number): void {
    const k = this.standOf[cell];
    if (k === 0) return;
    this.standOf[cell] = 0;
    const s = this.stands[k - 1];
    const none = new THREE.Matrix4().makeScale(0, 0, 0);
    const at = this.placeOf[cell];
    s.near.setMatrixAt(2 * at, none);
    s.near.setMatrixAt(2 * at + 1, none);
    s.far.setMatrixAt(at, none);
    s.near.instanceMatrix.needsUpdate = true;
    s.far.instanceMatrix.needsUpdate = true;
  }

  /** The camera is at (x, y, z). State 0 = far crowns, 1 = trees, 2 = trees with round crowns. */
  detail(x: number, y: number, z: number, round: boolean): void {
    const half = (STAND * CELL) / 2;
    for (const s of this.stands) {
      const d = Math.hypot(
        Math.max(0, Math.abs(s.x - x) - half),
        y,
        Math.max(0, Math.abs(s.z - z) - half),
      );
      const near = s.state === 0 ? d < TREES_WITHIN : d < TREES_WITHIN * 1.08;
      const state = !near ? 0 : round && s.leafy && d < (s.state === 2 ? 140 : 120) ? 2 : 1;
      if (state === s.state) continue;
      s.state = state;
      s.near.visible = state > 0;
      s.far.visible = state === 0;
      if (s.leafy) s.near.geometry = state === 2 ? this.shapes.fine : this.shapes.leafy;
    }
  }
}
