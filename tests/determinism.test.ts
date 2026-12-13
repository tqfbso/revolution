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
        "every": "4ad6191d",
        "fired": 11,
        "hits": 7,
        "marks": [
          "5c1b77bd",
          "0786eaaa",
          "417b0ffe",
          "b7bc885a",
          "2b6481fa",
          "42276ab5",
          "6e078524",
          "85c9c184",
          "30d51d99",
          "8d671c6d",
        ],
      }
    `);
  });
});
