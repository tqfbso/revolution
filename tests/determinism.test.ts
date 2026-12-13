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
        "every": "94795c80",
        "fired": 32,
        "hits": 9,
        "marks": [
          "ecfd728d",
          "87a2193a",
          "595fd28e",
          "64192b2a",
          "d2394bec",
          "7f85fbe0",
          "6354ba1f",
          "5c34a903",
          "ac979bd8",
          "8a15bd64",
        ],
      }
    `);
  });
});
