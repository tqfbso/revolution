// The ground a company battle is fought on, in whole numbers: what each 2 m cell is, the houses,
// and the named places. It is worked out once from the town's survey (tools/command/field.ts)
// and shipped, so every machine starts from the same numbers.

export const N = 720;
/** a cell's side, and the far corner of the map, in mm */
export const CELL = 2000;
export const HALF = (N * CELL) / 2;
export const HOUSE_WORDS = 12;

/** Columns of a row in `houses`. `c` and `s` are the long side's direction in units of 1/16384. */
export const H = {
  x: 0,
  z: 1,
  hl: 2,
  hw: 3,
  c: 4,
  s: 5,
  floors: 6,
  floorH: 7,
  base: 8,
  h: 9,
  roof: 10,
  style: 11,
} as const;

export interface Field {
  /** what a man stands on, in cm, bridges included */
  height: Int16Array;
  /** the house on a cell, or -1 */
  house: Int16Array;
  /** time to cross a cell, 0 where nothing can; roads are quickest */
  foot: Uint8Array;
  tracks: Uint8Array;
  /** how much a man lying or kneeling here is hidden, 0 to 100 */
  cover: Uint8Array;
  /** 1 where trees stand close enough to hide in; null for a place without this */
  wood: Uint8Array | null;
  houses: Int32Array;
}

/** The layout of the shipped file, once unpacked. */
export function openField(b: ArrayBuffer): Field {
  const n = N * N;
  let at = 0;
  const take = <T>(
    C: { new (b: ArrayBuffer, o: number, l: number): T; BYTES_PER_ELEMENT: number },
    l: number,
  ): T => {
    const v = new C(b, at, l);
    at += l * C.BYTES_PER_ELEMENT;
    return v;
  };
  const rows = take(Int32Array, 1)[0];
  return {
    houses: take(Int32Array, rows * HOUSE_WORDS),
    height: take(Int16Array, n),
    house: take(Int16Array, n),
    foot: take(Uint8Array, n),
    tracks: take(Uint8Array, n),
    cover: take(Uint8Array, n),
    wood: at < b.byteLength ? take(Uint8Array, n) : null,
  };
}

export const cellOf = (x: number, z: number): number => {
  let i = Math.floor((x + HALF) / CELL);
  let j = Math.floor((z + HALF) / CELL);
  i = i < 0 ? 0 : i >= N ? N - 1 : i;
  j = j < 0 ? 0 : j >= N ? N - 1 : j;
  return j * N + i;
};
/** the middle of a cell */
export const cellX = (k: number): number => (k % N) * CELL + CELL / 2 - HALF;
export const cellZ = (k: number): number => Math.floor(k / N) * CELL + CELL / 2 - HALF;
