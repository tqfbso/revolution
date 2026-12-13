// FNV-1a over 32-bit words. Used for the per-tick state hash compared between machines.

export const FNV_OFFSET = 0x811c9dc5;

export function hashInt(h: number, v: number): number {
  // Mix the four bytes of the low 32 bits of v.
  const x = v | 0;
  h = Math.imul(h ^ (x & 0xff), 0x01000193);
  h = Math.imul(h ^ ((x >>> 8) & 0xff), 0x01000193);
  h = Math.imul(h ^ ((x >>> 16) & 0xff), 0x01000193);
  h = Math.imul(h ^ (x >>> 24), 0x01000193);
  return h >>> 0;
}

/** Hash a value that may exceed 32 bits (positions in mm are below 2^31 anyway). */
export function hashNum(h: number, v: number): number {
  return hashInt(hashInt(h, v), Math.floor(v / 4294967296));
}

export function hashArray(h: number, a: ArrayLike<number>, n = a.length): number {
  for (let i = 0; i < n; i++) h = hashNum(h, a[i]);
  return h;
}
