// Keeps the picture smooth: draws the battle a little coarser when the graphics card runs out of
// time, and finer again when there is room. It goes by what the card itself needed for a frame, so
// a slow second in the rules never costs sharpness, and it works out beforehand what a finer
// picture would cost instead of trying it and falling back in front of the player.

/** ms of a card's time per frame, of the 16.7 there are at 60 pictures a second */
const FULL = 14;
const GOAL = 12;
const LOW = 10;
/** how much of a frame grows with the number of pixels; the rest is shadows and corners */
const BY_PIXELS = 0.75;
const WINDOW = 500;
/** the most it gets finer at once: too little to see happen */
const RISE = 0.04;

export interface Steady {
  /** Once per frame: the time, ms since the last frame, and the ms the graphics card took for the
   * latest one it finished, or null where it does not say. */
  frame(now: number, interval: number, card: number | null): void;
}

/** The share of the full size, along one side, at which a frame should take `goal`. */
export function shareFor(share: number, took: number, goal: number): number {
  const spare = (goal / took - 1 + BY_PIXELS) / BY_PIXELS;
  return share * Math.sqrt(Math.max(0.05, spare));
}

export function steady(
  get: () => number,
  set: (share: number) => void,
  { least = 0.6, hidden = () => document.hidden } = {},
): Steady {
  let cards: number[] = [];
  let gaps: number[] = [];
  let from = 0;
  /** ms to leave alone a size that just holds, before trying a finer one */
  let patience = 15000;
  let moved = -Infinity;
  let tried = -Infinity;
  /** windows in a row that were too slow */
  let slow = 0;
  const middle = (a: number[]) => a.sort((x, y) => x - y)[a.length >> 1];
  const go = (k: number, now: number) => {
    const to = Math.min(1, Math.max(least, Math.round(k * 100) / 100));
    if (to === get()) return false;
    set(to);
    moved = now;
    return true;
  };
  return {
    frame(now, interval, card) {
      if (hidden() || interval > 1000) {
        cards = [];
        gaps = [];
        from = now;
        return;
      }
      gaps.push(interval);
      if (card !== null) cards.push(card);
      if (now - from < WINDOW || gaps.length < 6) return;
      const gap = middle(gaps);
      // The mean, because the shadows are not drawn on every frame. Without the slowest, which is
      // some other program's doing.
      cards.sort((a, b) => a - b).pop();
      const took = cards.length
        ? cards.reduce((a, b) => a + b, 0) / cards.length
        : // No word from the card: go by the frames that come.
          gap > 20
          ? gap
          : GOAL;
      cards = [];
      gaps = [];
      from = now;
      const share = get();
      slow = took > FULL ? slow + 1 : 0;
      // One slow half second is a shell, two are a trend; far too slow needs no second look.
      if (slow > 1 || took > 1.5 * FULL) {
        if (now - tried < 4000) patience = Math.min(120000, patience * 2);
        go(Math.min(share - 0.02, shareFor(share, took, GOAL)), now);
        slow = 0;
      } else if (share < 1 && took < LOW && now - moved > 1000)
        go(Math.min(share + RISE, Math.max(share + 0.01, shareFor(share, took, GOAL))), now);
      else if (share < 1 && took <= GOAL && now - moved > patience) {
        // A card that is not pressed slows itself down, and then seems fuller than it is.
        if (go(share + RISE, now)) tried = now;
      }
    },
  };
}
