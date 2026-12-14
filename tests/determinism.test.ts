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
        "dead": 9,
        "every": "791c9d3f",
        "fired": 170,
        "hits": 20,
        "marks": [
          "f7a6d849",
          "b716170a",
          "e4086d5f",
          "7d4ec76f",
          "1d662374",
          "fdd7017d",
          "073b26a1",
          "9ae9cb7e",
          "b1a44467",
          "cbad9c5b",
        ],
      }
    `);
  });
});
