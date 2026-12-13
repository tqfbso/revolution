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
        "dead": 1,
        "every": "df190418",
        "fired": 20,
        "hits": 7,
        "marks": [
          "c6f18a05",
          "701a0857",
          "0fd5caf9",
          "9e1576b2",
          "a10c6854",
          "9cf89280",
          "25ab8dde",
          "238dfc9f",
          "7c8eda43",
          "c6b397af",
        ],
      }
    `);
  });
});
