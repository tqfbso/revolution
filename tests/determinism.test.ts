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
        "every": "35bd648a",
        "fired": 24,
        "hits": 9,
        "marks": [
          "194482a5",
          "bb134730",
          "0d970fc6",
          "8e553b17",
          "7f85378f",
          "c58f2402",
          "962a9b0c",
          "85613062",
          "134fbc4d",
          "f47dd911",
        ],
      }
    `);
  });
});
