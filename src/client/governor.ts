// Frame-rate governor: when the GPU cannot keep up (a heavy view, or a fanless laptop slowing
// itself down as it warms), draw the scene at a lower resolution until it can, and creep back
// up when there is room. TAAU rebuilds the full-size image either way, so a step down costs
// some sharpness, never the frame rate. It acts on the median of each second, so a single
// hitch does not move it, and not at all when the time goes to JavaScript rather than the GPU.

const WINDOW_MS = 1000;
/** a second whose median frame is slower than this steps the scale down */
const SLOW_MS = 20;
/** a second this fast (60 Hz with a little room) may step it back up */
const FAST_MS = 17.6;
const STEP_DOWN = 0.1;
const STEP_UP = 0.05;
const MIN_SCALE = 0.4;

export interface Governor {
  /** once per frame: the time since the last frame and this tab's JavaScript share of it */
  frame(now: number, intervalMs: number, cpuMs: number): void;
}

export function createGovernor(
  base: number,
  get: () => number,
  set: (s: number) => void,
  /** the smallest scale, and the longest wait (ms) before trying a step up again */
  { min = MIN_SCALE, wait = 120000 } = {},
): Governor {
  const intervals: number[] = [];
  const cpus: number[] = [];
  let windowStart = 0;
  let lastChange = 0;
  let lastRaise = -Infinity;
  /** how long a scale must hold before trying a step up; doubles when a step up fails */
  let patience = 4000;
  const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];

  return {
    frame(now, intervalMs, cpuMs) {
      if (document.hidden || intervalMs > 1000) {
        intervals.length = 0;
        cpus.length = 0;
        windowStart = now;
        return;
      }
      intervals.push(intervalMs);
      cpus.push(cpuMs);
      if (now - windowStart < WINDOW_MS) return;
      const m = median(intervals);
      const c = median(cpus);
      intervals.length = 0;
      cpus.length = 0;
      windowStart = now;
      const scale = get();
      if (m > SLOW_MS && c < 0.6 * m && scale > min + 1e-3 && now - lastChange > 1500) {
        // A step up that made it slow again: wait longer before the next try.
        if (now - lastRaise < 3000) patience = Math.min(wait, patience * 2);
        set(Math.max(min, scale - STEP_DOWN));
        lastChange = now;
      } else if (m < FAST_MS && scale < base - 1e-3 && now - lastChange > patience) {
        set(Math.min(base, scale + STEP_UP));
        lastChange = now;
        lastRaise = now;
      }
    },
  };
}
