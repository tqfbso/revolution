// How large the battlefield of this game is (Heartland). Every table of the simulation is
// sized by the map when its module loads, and a page or a worker only ever plays one battle
// (the menu loads the page again), so the size is settled once, here, before anything else:
// the small ground of the first Revolution (1,024 units) or the large one (2,048 units,
// four times the area) of the maps in LARGE_MAPS.
//
// It is read from where the code runs: the address of the page, the name the page gave its
// worker, or, in tests and tools, a flag set before the simulation is imported.

/** Maps played on the large ground. */
export const LARGE_MAPS: readonly string[] = ['heartland'];
declare const __HEARTLAND__: boolean;
/** This build is Revolution: Heartland (see vite.config.ts) and not the first game. */
export const HEARTLAND = typeof __HEARTLAND__ === 'boolean' && __HEARTLAND__;
/** The map played when an address names none. */
export const DEFAULT_MAP = HEARTLAND ? 'heartland' : 'city';
/** What the page calls a worker that is to simulate the large ground. */
export const LARGE_WORKER = 'sim-large';

/** Metres to the unit of the map, for whatever is read out to the player. */
export const metres = (units: number): number => Math.round(units * (LARGE ? 2 : 1));

interface Where {
  __largeGround?: boolean;
  name?: unknown;
  document?: unknown;
  location?: { search?: string };
}

function readLarge(): boolean {
  const here = globalThis as Where;
  if (typeof here.__largeGround === 'boolean') return here.__largeGround;
  if (here.document !== undefined) {
    const params = new URLSearchParams(here.location?.search ?? '');
    // Said outright, when a page had to be loaded again for its size (main.ts).
    const ground = params.get('ground');
    if (ground !== null) return ground === 'large';
    // The operations of the campaign are fought on the maps of the first game.
    if (params.has('chapter')) return false;
    return LARGE_MAPS.includes(params.get('map') ?? DEFAULT_MAP);
  }
  return here.name === LARGE_WORKER;
}

/** True on the large ground: a real place at true scale, and fighting to match it. */
export const LARGE = readLarge();
/** Cells along a side of the map, as a power of two: a cell is `y << ROW_SHIFT | x`. */
export const ROW_SHIFT = LARGE ? 9 : 8;
