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
        "dead": 11,
        "every": "a922f21f",
        "fired": 155,
        "hits": 18,
        "marks": [
          "f7a6d849",
          "dc77cb96",
          "04d1ab69",
          "f395726d",
          "b9538d0e",
          "6935737b",
          "e221965f",
          "24705528",
          "a0c92e95",
          "410ca139",
        ],
      }
    `);
  });
});
