import { describe, expect, it } from 'vitest';
import { iatan2, icos, isin, isqrt, TRIG_ONE, TURN } from '../src/sim/fixed';

describe('fixed-point maths', () => {
  it('isqrt is exact', () => {
    for (const n of [0, 1, 2, 3, 4, 15, 16, 17, 999999, 1e12, 2 ** 52 - 1]) {
      const r = isqrt(n);
      expect(r * r <= n && (r + 1) * (r + 1) > n).toBe(true);
    }
  });

  it('isin and icos stay within 0.1% of the true values', () => {
    for (let a = 0; a < TURN; a += 97) {
      const rad = (a / TURN) * Math.PI * 2;
      expect(Math.abs(isin(a) / TRIG_ONE - Math.sin(rad))).toBeLessThan(1e-3);
      expect(Math.abs(icos(a) / TRIG_ONE - Math.cos(rad))).toBeLessThan(1e-3);
    }
  });

  it('iatan2 inverts the table to within a few units', () => {
    for (let a = 0; a < TURN; a += 331) {
      const back = iatan2(isin(a) * 1000, icos(a) * 1000);
      const d = Math.min(Math.abs(back - a), TURN - Math.abs(back - a));
      expect(d).toBeLessThan(8);
    }
  });
});
