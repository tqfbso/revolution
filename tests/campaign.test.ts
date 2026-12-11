import { expect, test } from 'vitest';
import { ControlRace, chapters, chapterLink, priority } from '../src/sim/campaign';
import { matchFromParams } from '../src/client/setup';
import { generateMap } from '../src/sim/map';

test('each chapter opens on a playable two-army map', () => {
  chapters.forEach((ch, i) => {
    const match = matchFromParams(new URLSearchParams(chapterLink(i)));
    expect(match.map).toBe(ch.map);
    expect(match.armies).toHaveLength(2);
    const count = generateMap(match.seed, match.map).townCount;
    expect(count).toBeGreaterThan(2);
    if (i === 0) expect(count).toBe(9);
  });
});
test('control ignores neutral flags and rotates after the full period', () => {
  const race = new ControlRace(1);
  const flags = Uint8Array.of(0, 255, 1);
  expect(priority(1, 89, 3)).toBe(2);
  race.advance(90, flags, 3);
  expect(race.score).toEqual([1, 4]);
  race.advance(91, flags, 3);
  expect(race.score).toEqual([5, 5]);
});
test('ties go to overtime and the first result sticks', () => {
  const race = new ControlRace(0);
  race.score = [599, 599];
  race.advance(1, Uint8Array.of(0, 1), 2);
  expect(race.winner).toBe(-1);
  race.advance(2, Uint8Array.of(1, 1), 2);
  expect(race.winner).toBe(1);
  race.advance(3, Uint8Array.of(0, 0), 2);
  expect(race.score).toEqual([600, 602]);
});
