// What a battle has done to the town so far, in the fewest numbers: the picture of a battle that is
// gone on with is made by letting it all happen again at once, unseen and unheard.
import type { Building, Event } from '../sim/front/war';

export type Row = number[];
/** what the war says that leaves something behind */
const KINDS = ['hole', 'fell', 'lost', 'begun', 'built', 'blast'] as const;
export const LASTS: ReadonlySet<string> = new Set(KINDS);

/** Null for what leaves nothing. */
export function row(e: Event): Row | null {
  if (e.t === 'hole') return [0, e.house, ...e.at, ...e.n, e.r, e.soot];
  if (e.t === 'fell') return [1, e.house];
  if (e.t === 'lost' || e.t === 'begun' || e.t === 'built') return [KINDS.indexOf(e.t), e.b.id];
  // Smaller ones leave no crater.
  if (e.t === 'blast' && e.r > 700) return [5, ...e.at, e.r];
  return null;
}

/** Holes in houses that have come down since are not needed any more. */
export function shorter(l: readonly Row[]): Row[] {
  const down = new Set(l.filter((r) => r[0] === 1).map((r) => r[1]));
  return l.filter((r) => r[0] !== 0 || !down.has(r[1]));
}

export function event(r: unknown, buildings: readonly Building[]): Event | null {
  if (!Array.isArray(r) || !r.every(Number.isSafeInteger)) return null;
  const [k, a, b, c, d, e, f, g] = r as number[];
  const t = KINDS[k];
  if (t === 'hole' && r.length === 9)
    return { t, house: a, at: [b, c, d], n: [e, f], r: g, soot: (r as number[])[8] };
  if (t === 'fell') return { t, house: a };
  if (t === 'blast' && r.length === 5) return { t, at: [a, b, c], r: d };
  if (t === 'lost' || t === 'begun' || t === 'built')
    return buildings[a] ? { t, b: buildings[a] } : null;
  return null;
}
