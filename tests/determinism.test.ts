import { describe, expect, it } from 'vitest';
import { play } from '../tools/golden';

describe('determinism', () => {
  it('the same seed gives the same game', () => {
    expect(play(7, 2)).toEqual(play(7, 2));
  });

  it('different seeds give different games', () => {
    expect(play(7, 1)).not.toEqual(play(8, 1));
  });

  it('matches the pinned golden hashes', () => {
    // If this changes on purpose, update it in the same pull request and say why.
    expect(play(7, 3)).toMatchInlineSnapshot(`
      [
        "7cc07673",
        "d5189ef8",
        "31048376",
      ]
    `);
  });
});
