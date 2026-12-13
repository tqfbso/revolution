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
        "every": "786564ff",
        "fired": 146,
        "hits": 14,
        "marks": [
          "f7a6d849",
          "faea0a04",
          "ef557fea",
          "b9244986",
          "dafda001",
          "1aa269d8",
          "61145214",
          "ade7881f",
          "86b3d08e",
          "e724879a",
        ],
      }
    `);
  });
});
