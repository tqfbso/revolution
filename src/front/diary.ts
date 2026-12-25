// How the battle ran, half minute by half minute, kept from the first second of play. A click on
// the small grey numbers in the corner copies it, so a slow match can be told apart afterwards:
// the graphics card, the script, or a machine that slowed itself down because it got hot.

const EVERY = 30000;
/** ms between two pictures from which one sees a hitch */
const LATE = 34;

interface Row {
  frames: number;
  span: number;
  late: number;
  worst: number;
  card: number;
  cards: number;
  script: number;
  slowest: number;
  share: number;
  units: number;
}
const empty = (): Row => ({
  frames: 0,
  span: 0,
  late: 0,
  worst: 0,
  card: 0,
  cards: 0,
  script: 0,
  slowest: 0,
  share: 0,
  units: 0,
});

export interface Diary {
  /** Once per frame, in ms: since the last frame, the script's part, the graphics card's part if it
   * is known; the share of the full size, and how many soldiers and vehicles there are. */
  frame(gap: number, script: number, card: number | null, share: number, units: number): void;
  /** `head` says on what machine. */
  text(head: string): string;
}

export function diary(): Diary {
  const rows: Row[] = [];
  let now = empty();
  return {
    frame(gap, script, card, share, units) {
      // The window was away: that is nobody's fault.
      if (gap > 1000) return;
      now.frames++;
      now.span += gap;
      now.worst = Math.max(now.worst, gap);
      if (gap > LATE) now.late++;
      if (card !== null) {
        now.card += card;
        now.cards++;
      }
      now.script += script;
      now.slowest = Math.max(now.slowest, script);
      now.share += share;
      now.units = units;
      if (now.span < EVERY) return;
      rows.push(now);
      now = empty();
    },
    text(head) {
      const all = now.frames > 30 ? [...rows, now] : rows;
      let at = 0;
      const lines = all.map((r) => {
        at += r.span;
        const cells = [
          `${Math.floor(at / 60000)}:${String(Math.floor(at / 1000) % 60).padStart(2, '0')}`,
          Math.round((1000 * r.frames) / r.span),
          r.late,
          Math.round(r.worst),
          r.cards ? (r.card / r.cards).toFixed(1) : '-',
          (r.script / r.frames).toFixed(1),
          Math.round(r.slowest),
          `${Math.round((100 * r.share) / r.frames)}%`,
          r.units,
        ];
        return cells.map((c) => String(c).padStart(7)).join('');
      });
      const names = ['time', 'fps', 'late', 'worst', 'card', 'script', 'peak', 'size', 'units'];
      return [head, names.map((n) => n.padStart(7)).join(''), ...lines].join('\n');
    },
  };
}
