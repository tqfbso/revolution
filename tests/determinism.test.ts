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
        "dead": 4,
        "every": "ec35a037",
        "fired": 32,
        "hits": 9,
        "marks": [
          "5c1dad72",
          "9e67ac5a",
          "885cc32c",
          "ca2c2c20",
          "426e064a",
          "0c660f06",
          "400540b1",
          "d50d8e2d",
          "45808d9e",
          "864dc9c2",
        ],
      }
    `);
  });
});
