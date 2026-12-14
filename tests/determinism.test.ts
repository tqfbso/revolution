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
        "dead": 13,
        "every": "0de9147f",
        "fired": 274,
        "hits": 17,
        "marks": [
          "f26cc669",
          "473c77ad",
          "dce97459",
          "9efb5b9d",
          "6bf236de",
          "9a29e4cf",
          "af20d093",
          "e945eb0c",
          "472c7345",
          "d455a0a9",
        ],
      }
    `);
  });
});
