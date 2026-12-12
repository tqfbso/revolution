import { expect, test } from 'vitest';
import { ControlRace, chapters, chapterLink } from '../src/sim/campaign';
import { matchFromParams } from '../src/client/setup';
import { createGame } from '../src/sim/match';
import { TICK_RATE, STAT_KILLS } from '../src/sim/world';
import { type Command } from '../src/sim/commands';

function battle(i: number) {
  const game = createGame(matchFromParams(new URLSearchParams(chapterLink(i))));
  const race = new ControlRace(i),
    w = game.world;
  function run(seconds: number) {
    for (let k = 0; k < seconds * TICK_RATE; k++) {
      const out: Command[] = [];
      race.orders(w, out);
      game.tick(out);
      race.advance(w);
    }
  }
  return { w, race, run };
}
chapters.forEach((ch, i) =>
  test(ch.name + ' opens in contact', () => {
    const { w, race, run } = battle(i);
    expect(ch.route.every((t) => t < w.map.townCount)).toBe(true);
    run(25);
    expect(race.state.contact).toBe(true);
  }),
);
test('five empty flags for 305 seconds cannot win, even after prior fighting', () => {
  const { w, race } = battle(0);
  w.townOwner.fill(0, 0, 5);
  w.stats[STAT_KILLS] = 1;
  for (let k = 1; k <= 305; k++) {
    w.tick = k * TICK_RATE;
    race.advance(w);
  }
  expect(race.state.score).toEqual([0, 0]);
  expect(race.state.winner).toBe(-1);
});
test('reserve budget and cooldown guard against double requests', () => {
  const { race, run } = battle(0);
  race.request(2);
  race.request(1);
  race.request(0);
  run(1);
  expect(race.state.reserve).toBe(11.5);
  expect(race.state.delay).toBe(13);
});
test('the opening punishes inactivity but can be turned around with reserves', () => {
  for (const active of [false, true]) {
    const { race, run, w } = battle(0);
    for (let k = 0; k < 400 && race.state.winner === -1; k++) {
      if (active && race.state.reserve >= 70) race.request(1);
      run(1);
    }
    expect(race.state.winner).toBe(active ? 0 : 1);
    expect(w.stats[0]).toBeGreaterThan(0);
    expect(w.stats[4]).toBeGreaterThan(0);
    expect(race.state.history.length).toBeGreaterThanOrEqual(2);
  }
});
test('Kowloon outages stop reserve income without a spare flag', () => {
  const { w, race } = battle(2);
  w.tick = 40 * TICK_RATE;
  race.advance(w);
  expect(race.state.income).toBe(0);
  w.townOwner[0] = 0;
  w.tick += TICK_RATE;
  race.advance(w);
  expect(race.state.income).toBeGreaterThan(0);
});
test('a repeat call in Flood Tide costs more and alternation clears it', () => {
  const { race, run } = battle(1);
  race.request(0);
  run(15);
  const before = race.state.reserve;
  expect(before).toBeLessThan(85);
  race.request(0);
  run(1);
  expect(race.state.delay).toBe(0);
  race.state.reserve = 110;
  race.request(1);
  run(1);
  expect(race.state.reserve).toBeLessThan(43);
});
test('the initial columns leave room to build at headquarters', () => {
  const { run, w } = battle(0);
  run(1);
  for (const team of [0, 1]) expect(w.popCap[team] - w.pop[team]).toBeGreaterThan(40);
});
