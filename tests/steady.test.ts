import { describe, expect, it } from 'vitest';
import { shareFor, steady } from '../src/command/steady';

/** Plays a card that needs `fixed` ms plus `full` ms at the full size; both may change in time. */
function play(seconds: number, cost: (t: number, share: number) => number, start = 1) {
  let share = start;
  const log: { t: number; share: number }[] = [];
  const s = steady(
    () => share,
    (k) => {
      share = k;
      log.push({ t, share });
    },
    { hidden: () => false },
  );
  let t = 0;
  let late = 0;
  let n = 0;
  for (; t < seconds * 1000; n++) {
    const c = cost(t / 1000, share);
    // Shadows on every other frame.
    const card = c * (n % 2 ? 0.8 : 1.2);
    const gap = Math.max(16.7, c);
    if (c > 16.7) late++;
    t += gap;
    s.frame(t, gap, card);
  }
  return { share, log, late };
}

describe('the size of the picture', () => {
  it('stays full on a card with room', () => {
    expect(play(120, () => 8).log).toEqual([]);
  });

  it('finds a size that holds within two seconds, and stays near it', () => {
    const r = play(300, (_, k) => 4 + 18 * k * k);
    expect(r.late).toBeLessThan(120);
    expect(4 + 18 * r.share ** 2).toBeLessThan(14);
    expect(4 + 18 * r.share ** 2).toBeGreaterThan(9);
    const late = r.log.filter((l) => l.t > 10000).map((l) => l.share);
    expect(Math.max(...late) - Math.min(...late)).toBeLessThanOrEqual(0.09);
    // Trying a finer size gets rarer.
    expect(late.length).toBeLessThan(16);
  });

  it('comes back to full size after a heavy minute', () => {
    const r = play(180, (t, k) => (t > 20 && t < 80 ? 30 : 9) * (0.3 + 0.7 * k * k));
    expect(r.share).toBe(1);
  });

  it('climbs in steps too small to see', () => {
    const r = play(60, (_, k) => 9 * (0.3 + 0.7 * k * k), 0.6);
    expect(r.share).toBe(1);
    r.log.reduce((was, l) => {
      expect(l.share - was).toBeLessThanOrEqual(0.0401);
      return l.share;
    }, 0.6);
  });

  it('goes no lower than the least', () => {
    expect(play(20, () => 80).share).toBe(0.6);
  });

  it('works out the size for a time', () => {
    expect(shareFor(1, 12, 12)).toBeCloseTo(1);
    expect(shareFor(1, 20, 12)).toBeLessThan(0.75);
  });
});
