import { describe, expect, it } from 'vitest';
import { play } from '../tools/golden';

describe('determinism', () => {
  it('the same seed gives the same game, tick for tick', () => {
    expect(play(7, 2)).toEqual(play(7, 2));
  });

  it('different seeds give different games', () => {
    expect(play(7, 6).every).not.toEqual(play(8, 6).every);
  });

  it('matches the pinned golden game', () => {
    // If this changes on purpose, update it in the same pull request and say why.
    expect(play(7, 10)).toMatchInlineSnapshot(`
      {
        "dead": 6,
        "every": "bc1579eb",
        "fired": 11,
        "hits": 7,
        "marks": [
          "0298a12d",
          "82354cda",
          "19d1766e",
          "0bf34a4a",
          "3b1bb9ea",
          "5a0676d5",
          "a8515174",
          "b01cfed4",
          "79ef4079",
          "4466f58d",
        ],
      }
    `);
  });
});
