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
        "dead": 12,
        "every": "e260bcdd",
        "fired": 163,
        "hits": 14,
        "marks": [
          "eb08cee9",
          "57073d33",
          "13654214",
          "958b199b",
          "37cb7254",
          "54c652a9",
          "b88952bd",
          "fcdff486",
          "243e20f3",
          "72f605b7",
        ],
      }
    `);
  });
});
