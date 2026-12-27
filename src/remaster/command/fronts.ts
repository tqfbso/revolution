// The face of a house: how wide its windows are and how they are spaced, what frames them, what its
// ground floor is dressed in and its second colour. From where the player looks a wall is mostly
// its pattern of windows, so this is what tells one house from the next. A face travels to the
// surface shader as two whole numbers on every corner of a wall, next to its kind and its skin.
import * as THREE from 'three/webgpu';

export interface Front {
  /** steps of the lists and rules below */
  bay: number;
  half: number;
  sill: number;
  high: number;
  /** 0 two casements under a light, 1 one sheet, 2 three sashes, 3 small panes */
  panes: number;
  /** two windows close together in each bay */
  pair: number;
  /** 0 all alike, 1 every other one narrow, 2 some missing and some narrow, 3 the middle ones wide */
  rhythm: number;
  trim: number;
  low: number;
  /** a colour of SECOND */
  second: number;
  /** 0 white, 1 brown, 2 near black, 3 green */
  frame: number;
  shutters: number;
}

/** what is round the windows and along the wall */
export const TRIMS = {
  none: 0,
  band: 1,
  hood: 2, // a moulded hood over each window, a course at each floor
  corner: 3, // corner stones
  pilaster: 4, // flat pillars between the bays
  carved: 5, // a wide frame in the second colour, of wood
  lintel: 6, // only a brick arch over each
} as const;
/** what the ground floor is dressed in */
export const LOWS = {
  none: 0,
  painted: 1, // in the second colour
  grooved: 2, // courses of mock stone
  stone: 3, // rough stone to the sills
  brick: 4,
  wainscot: 5, // the second colour to the sills
  boards: 6, // the floors above it in boards of the second colour
} as const;

const SILLS = [0.1, 0.4, 0.65, 0.85, 1.05, 1.35, 1.9, 1];
const HIGHS = [0.55, 0.85, 1.15, 1.4, 1.65, 1.9, 2.2, 3];

export const bayOf = (f: Front) => 1.5 + 0.15 * f.bay;
export const halfOf = (f: Front) => 0.28 + 0.1 * f.half;
export const sillOf = (f: Front) => SILLS[f.sill];
export const topOfWindow = (f: Front) => SILLS[f.sill] + HIGHS[f.high];

export const SECOND = [
  0xb5ae9b, 0x57554f, 0x6d3a2c, 0x33483a, 0x35495a, 0x4a3324, 0xa67c3c, 0x8b8a86, 0x7a4e3d,
  0x5d6b4c, 0x96573a, 0x2c2e30, 0x74808a, 0x8f7a56, 0x4c2a24, 0xc2beb3,
];

/** The same in numbers a shader can take apart: see `read` in houses.ts. */
export const packWindows = (f: Front) =>
  f.bay +
  32 * (f.half + 16 * (f.sill + 8 * (f.high + 8 * (f.panes + 4 * (f.pair + 2 * f.rhythm)))));
export const packDress = (f: Front) =>
  f.trim + 8 * (f.low + 8 * (f.second + 16 * (f.frame + 4 * f.shutters)));
export { HIGHS, SILLS };

/** Width of a bay, half of a window, its sill and its height in metres, to the nearest step. */
export function windows(
  bay: number,
  half: number,
  sill: number,
  high: number,
  more: Partial<Front> = {},
): Front {
  const nearest = (l: readonly number[], v: number) =>
    l.reduce((b, x, i) => (Math.abs(x - v) < Math.abs(l[b] - v) ? i : b), 0);
  return {
    bay: Math.max(0, Math.min(31, Math.round((bay - 1.5) / 0.15))),
    half: Math.max(0, Math.min(15, Math.round((half - 0.28) / 0.1))),
    sill: nearest(SILLS, sill),
    high: nearest(HIGHS, high),
    panes: 0,
    pair: 0,
    rhythm: 0,
    trim: 0,
    low: 0,
    second: 0,
    frame: 0,
    shutters: 0,
    ...more,
  };
}

/** Keeps the windows under the ceiling. */
export function fitted(f: Front, floorH: number): Front {
  const out = { ...f };
  while (out.high > 0 && topOfWindow(out) > floorH - 0.28) out.high--;
  return out;
}

type Kind = readonly [weight: number, front: Front];

/** Old houses in town. */
export const TOWN: readonly Kind[] = [
  [1.1, windows(1.95, 0.4, 0.65, 1.7)],
  [1.2, windows(2.4, 0.5, 0.85, 1.65)],
  [1, windows(3.3, 0.42, 0.85, 1.65, { pair: 1 })],
  [0.9, windows(3.45, 0.98, 0.85, 1.4, { panes: 2 })],
  [0.9, windows(2.7, 0.6, 0.4, 2.2)],
  [0.9, windows(2.25, 0.34, 1.05, 0.85, { rhythm: 2 })],
  [0.7, windows(4.2, 1.38, 1.05, 1.15, { panes: 2 })],
  [0.8, windows(2.7, 0.6, 0.65, 1.65, { rhythm: 1 })],
  [0.8, windows(2.55, 0.5, 0.65, 1.65, { rhythm: 3 })],
];
/** Where people live, further out. */
export const HOME: readonly Kind[] = [
  [1.1, windows(2.7, 0.4, 0.85, 1.15, { rhythm: 2 })],
  [1, windows(4.2, 1.18, 0.85, 1.4, { panes: 2 })],
  [1, windows(3.75, 0.48, 0.85, 1.4, { pair: 1 })],
  [1, windows(3.0, 0.58, 0.85, 1.4)],
  [0.8, windows(3.6, 0.38, 0.65, 1.65, { rhythm: 1 })],
  [0.7, windows(5.1, 0.88, 0.85, 1.4, { panes: 1, rhythm: 2 })],
];
export const MODERN: readonly Kind[] = [
  [1, windows(3.3, 0.48, 0.1, 2.2, { panes: 1, rhythm: 2, frame: 2 })],
  [1, windows(5.4, 1.68, 0.4, 1.9, { panes: 2, frame: 2 })],
  [1, windows(4.05, 1.28, 1.35, 0.85, { panes: 1, frame: 2, rhythm: 2 })],
];

/** How unlike two colours are to the eye, roughly 0 to 1. */
export function apart(a: number, b: number): number {
  const p = new THREE.Color(a);
  const q = new THREE.Color(b);
  const l = (c: THREE.Color) => Math.cbrt(c.r * 0.3 + c.g * 0.6 + c.b * 0.1);
  const u = (c: THREE.Color) => Math.cbrt(c.r) - Math.cbrt(c.g);
  const v = (c: THREE.Color) => Math.cbrt(c.g) - Math.cbrt(c.b);
  return Math.min(1, Math.hypot(l(p) - l(q), 2.2 * (u(p) - u(q)), 1.6 * (v(p) - v(q))) * 3);
}

/** How unlike the faces of two houses are, 0 to 1. */
export function unlike(a: Front, b: Front): number {
  const size =
    Math.min(1, Math.abs(bayOf(a) - bayOf(b)) / 1.4) * 0.3 +
    Math.min(1, Math.abs(halfOf(a) - halfOf(b)) / 0.45) * 0.3;
  const same = (k: keyof Front) => (a[k] === b[k] ? 0 : 1);
  return (
    size + 0.12 * same('pair') + 0.1 * same('trim') + 0.12 * same('low') + 0.06 * same('frame')
  );
}
