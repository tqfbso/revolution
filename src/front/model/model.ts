// The miniature of the town on the first and the last sheet. A plain picture stands there at once;
// the thread that can turn it (view.worker.ts) takes its place as soon as it has drawn.
import type { MapKey } from '../../sim/front/places';
import brodnaHeight from './brodna/height.webp';
import brodnaShadow from './brodna/shadow.webp';
import brodna from './brodna/town.webp';
import straznaHeight from './strazna/height.webp';
import straznaShadow from './strazna/shadow.webp';
import strazna from './strazna/town.webp';

/** of each map: the picture, its heights, its shadow, and what it is for those who cannot see it */
const PICTURES: Record<MapKey, [string, string, string, string]> = {
  brodna: [brodna, brodnaHeight, brodnaShadow, 'A miniature of the town and its bridge'],
  strazna: [strazna, straznaHeight, straznaShadow, 'A miniature of a castle hill in the snow'],
};
/** where the flags of whoever won stand */
const FLAGS: Record<MapKey, [number, number, number][]> = {
  brodna: [
    [111, 9, -115],
    [-53, 29, -166],
    [122, 14, -46],
    [38, 3.5, -128],
    [-44, 4, -52],
  ],
  // The block is another's, but the picture was taken from the same place over it.
  strazna: [
    [28, 51, -17],
    [-7, 43, -81],
    [-62, 34, -12],
    [98, 14, -120],
    [60, 14, 20],
  ],
};

export interface Stage {
  w: number;
  h: number;
  ratio: number;
  /** where the picture stands on the sheet: left, top, width, height */
  box: [number, number, number, number];
}
export type Say =
  | {
      k: 'begin';
      canvas: OffscreenCanvas;
      stage: Stage;
      files: string[];
      flags: [number, number, number] | null;
      spots: [number, number, number][];
      still: boolean;
    }
  | { k: 'size'; stage: Stage }
  | { k: 'lean'; x: number }
  | { k: 'dive' };

/** `flags`: planted all over the town in this colour, red green blue from 0 to 1. */
export function model(
  sheet: HTMLElement,
  map: MapKey,
  flags: [number, number, number] | null = null,
) {
  const [town, height, shadow, alt] = PICTURES[map];
  const at = document.createElement('div');
  at.className = 'model';
  at.innerHTML = `<img class="shade" src="${shadow}" alt=""><img src="${town}" alt="${alt}">`;
  sheet.prepend(at);
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let worker: Worker | null = null;
  const canvas = document.createElement('canvas');
  const say = (m: Say, give: Transferable[] = []) => worker?.postMessage(m, give);
  const stage = (): Stage => {
    const r = at.getBoundingClientRect();
    return {
      w: innerWidth,
      h: innerHeight,
      ratio: devicePixelRatio,
      box: [r.left, r.top, r.width, r.height],
    };
  };
  const size = () => say({ k: 'size', stage: stage() });
  const lean = (e: PointerEvent) => say({ k: 'lean', x: (e.clientX / innerWidth) * 2 - 1 });
  try {
    const off = canvas.transferControlToOffscreen();
    worker = new Worker(new URL('./view.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      // Without it the picture stays, which is all that is lost.
      if (e.data === 'drawn') at.classList.add('live');
      else console.warn('model:', e.data);
    };
    sheet.prepend(canvas);
    const files = [town, height, shadow].map((f) => new URL(f, location.href).href);
    say({ k: 'begin', canvas: off, stage: stage(), files, flags, spots: FLAGS[map], still }, [off]);
    addEventListener('resize', size);
    if (!still) addEventListener('pointermove', lean);
  } catch {
    worker = null;
  }
  return {
    /** flies into the town */
    dive: () => say({ k: 'dive' }),
    stop() {
      worker?.terminate();
      worker = null;
      removeEventListener('resize', size);
      removeEventListener('pointermove', lean);
    },
  };
}
