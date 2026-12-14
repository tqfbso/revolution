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
        "dead": 8,
        "every": "6ceeb3de",
        "fired": 156,
        "hits": 13,
        "marks": [
          "f7a6d849",
          "09018336",
          "eca28349",
          "0a83cb12",
          "e43ab6c1",
          "e4e1da54",
          "de73b560",
          "d051f357",
          "bcbb01ca",
          "1bfe6a76",
        ],
      }
    `);
  });
});
