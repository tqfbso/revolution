// The miniature of the town on the first and the last sheet. A plain picture stands there at once;
// the thread that can turn it (view.worker.ts) takes its place as soon as it has drawn.
import height from './height.webp';
import shadow from './shadow.webp';
import town from './town.webp';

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
      still: boolean;
    }
  | { k: 'size'; stage: Stage }
  | { k: 'lean'; x: number }
  | { k: 'dive' };

/** `flags`: planted all over the town in this colour, red green blue from 0 to 1. */
export function model(sheet: HTMLElement, flags: [number, number, number] | null = null) {
  const at = document.createElement('div');
  at.className = 'model';
  at.innerHTML = `<img class="shade" src="${shadow}" alt=""><img src="${town}" alt="A miniature of the town and its bridge">`;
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
    say({ k: 'begin', canvas: off, stage: stage(), files, flags, still }, [off]);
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
