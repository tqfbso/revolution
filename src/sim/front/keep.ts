// Writes a war down as text and reads it back: whatever hangs together, however it hangs together.
// Soldiers point at each other, at groups, at buildings; each is written once and found again by
// its number. What is read may be old, or come from another browser, so nothing in it is trusted
// to be more than whole numbers, short words and lists of them.

/** Raise it when a battle saved before can no longer go on: a field that means something else, a
 * kind that is gone. A new field with a sensible start needs nothing: see `complete`. */
export const SAVED = 1;

/** Lists of millions of numbers, left out of the text. Only tests hand them on. */
export type Heap = Int32Array | Uint8Array;
export interface Text {
  /** the names of the fields of each sort of thing */
  s: string[][];
  /** every thing: its sort, then its fields in that order */
  o: unknown[][];
}
const LIST = -1;
const MAP = -2;
const SET = -3;
const HEAP = -4;

/** `swap` may put something else in the place of a thing before it is written. */
export function write(root: object, swap: (o: object) => object, heaps?: Heap[]): Text {
  const s: string[][] = [];
  const o: unknown[][] = [];
  const sorts = new Map<string, number>();
  const seen = new Map<object, number>();
  const queue: object[] = [];
  const put = (v: unknown): unknown => {
    if (typeof v === 'number') {
      if (!Number.isSafeInteger(v)) throw new Error(`not a whole number: ${v}`);
      return v;
    }
    if (v === undefined) return [];
    if (typeof v !== 'object' || v === null) return v;
    let i = seen.get(v);
    if (i === undefined) {
      seen.set(v, (i = queue.length));
      queue.push(swap(v));
    }
    return [i];
  };
  put(root);
  for (let i = 0; i < queue.length; i++) {
    const v = queue[i];
    if (Array.isArray(v)) {
      const l: unknown[] = [LIST];
      // Not forEach: gaps count.
      for (let k = 0; k < v.length; k++) l.push(put(v[k]));
      o.push(l);
    } else if (v instanceof Map) {
      const l: unknown[] = [MAP];
      for (const [k, x] of v) l.push(put(k), put(x));
      o.push(l);
    } else if (v instanceof Set) o.push([SET, ...[...v].map(put)]);
    else if (v instanceof Int32Array || v instanceof Uint8Array) {
      if (!heaps) throw new Error('too much to write down');
      o.push([HEAP, heaps.length]);
      heaps.push(v.slice());
    } else {
      const keys = Object.keys(v);
      const name = keys.join();
      let k = sorts.get(name);
      if (k === undefined) {
        sorts.set(name, (k = s.length));
        s.push(keys);
      }
      const l: unknown[] = [k];
      for (const key of keys) l.push(put((v as Record<string, unknown>)[key]));
      o.push(l);
    }
  }
  return { s, o };
}

const bad = (why: string) => new Error(`cannot be read: ${why}`);
const NAME = /^[a-zA-Z]\w{0,20}$/;
/** the words of the rules: kinds, tasks, what is said about a place; nothing a page could run */
const WORD = /^[\w:-]{0,40}$/;

export function read(text: unknown, heaps: readonly Heap[] = []): unknown {
  const { s, o } = (text ?? {}) as Text;
  if (!Array.isArray(s) || !Array.isArray(o) || !o.length) throw bad('no battle');
  for (const keys of s)
    if (
      !Array.isArray(keys) ||
      !keys.every((k) => typeof k === 'string' && NAME.test(k) && k !== 'constructor')
    )
      throw bad('names');
  const made = o.map((l) => {
    if (!Array.isArray(l)) throw bad('things');
    const k = l[0];
    if (k === LIST) return [];
    if (k === MAP) return new Map<unknown, unknown>();
    if (k === SET) return new Set<unknown>();
    if (k === HEAP) {
      const h = heaps[l[1] as number];
      if (!h) throw bad('heaps');
      return h.slice();
    }
    if (typeof k !== 'number' || !s[k] || s[k].length !== l.length - 1) throw bad('sorts');
    return {};
  });
  const get = (v: unknown): unknown => {
    if (typeof v === 'number') {
      if (!Number.isSafeInteger(v)) throw bad('numbers');
      return v;
    }
    if (v === null || typeof v === 'boolean') return v;
    if (typeof v === 'string') {
      if (!WORD.test(v)) throw bad('words');
      return v;
    }
    if (!Array.isArray(v)) throw bad('values');
    if (!v.length) return undefined;
    const t = made[v[0] as number];
    if (!t) throw bad('links');
    return t;
  };
  o.forEach((l, i) => {
    const t = made[i];
    if (Array.isArray(t)) for (let k = 1; k < l.length; k++) t.push(get(l[k]));
    else if (t instanceof Map)
      for (let k = 1; k < l.length; k += 2) t.set(get(l[k]), get(l[k + 1]));
    else if (t instanceof Set) for (let k = 1; k < l.length; k++) t.add(get(l[k]));
    else if (l[0] !== HEAP)
      s[l[0] as number].forEach((key, k) => ((t as Record<string, unknown>)[key] = get(l[k + 1])));
  });
  return made[0];
}

/** What came into the rules after a battle was saved starts as it does for somebody new. */
export function complete<T extends object>(list: readonly T[], fresh: T) {
  const keys = Object.keys(fresh) as (keyof T)[];
  for (const o of list)
    for (const k of keys)
      if (o[k] === undefined && (typeof fresh[k] !== 'object' || fresh[k] === null))
        o[k] = fresh[k];
}

/** Puts what was kept into the place of what is there, for lists others hold on to. */
export function refill<T>(list: T[], from: readonly T[]) {
  list.length = 0;
  for (const v of from) list.push(v);
}

type Row = { readonly length: number; [k: number]: number };
/** What a row began as: one number all along, another row, or worked out. */
export type Was = number | Row | ((k: number) => number);
const began = (was: Was) =>
  typeof was === 'function' ? was : typeof was === 'number' ? () => was : (k: number) => was[k];

/** The next place from k on where a row is not what it was. Millions of places are looked at while
 * the battle is played, and hardly any has changed: so no call for each of them. */
function next(now: Row, was: Was, k: number): number {
  const n = now.length;
  if (typeof was === 'number') while (k < n && now[k] === was) k++;
  else if (typeof was === 'function') while (k < n && now[k] === was(k)) k++;
  else while (k < n && now[k] === was[k]) k++;
  return k;
}

/** Where a long row of numbers differs from what it began as: gap, how many, value, and so on. */
export function changes(now: Row, was: Was): number[] {
  const out: number[] = [];
  const old = began(was);
  let end = 0;
  for (let k = next(now, was, 0); k < now.length; k = next(now, was, k + 1)) {
    const v = now[k];
    const from = k;
    while (k + 1 < now.length && now[k + 1] === v && old(k + 1) !== v) k++;
    out.push(from - end, k + 1 - from, v);
    end = k + 1;
  }
  return out;
}
export function change(row: Row, was: Was, by: readonly number[]) {
  const old = began(was);
  for (let k = 0; k < row.length; k++) row[k] = old(k);
  let k = 0;
  for (let i = 0; i + 2 < by.length; i += 3) {
    k += by[i];
    if (k < 0 || by[i + 1] < 0 || k + by[i + 1] > row.length) throw bad('rows');
    for (let n = by[i + 1]; n > 0; n--) row[k++] = by[i + 2];
  }
}
