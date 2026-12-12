import test from 'node:test';
import assert from 'node:assert/strict';
import { District, inside } from './district.js';

function advance(g, seconds) {
  for (let i = 0; i < seconds * 30; i++) g.tick(1 / 30);
}
test('the initial deployment creates contact in all three sectors', () => {
  const game = new District();
  advance(game, 3.5);
  assert.ok(game.contacts >= 6);
  assert.ok(game.squads.every((s) => s.fighting));
});
test('vacant sites cannot award a contact-free win', () => {
  const game = new District();
  game.squads = [];
  game.nextReserve = Infinity;
  game.sites.forEach((p) => {
    p.owner = 0;
    p.value = 1;
  });
  advance(game, 181);
  assert.deepEqual(game.score, [0, 0]);
  assert.equal(game.winner, 2);
});
test('reinforcing a building buys time for evacuees at a real supply cost', () => {
  const a = new District(),
    b = new District();
  assert.equal(b.stabilise(b.houses[0]), true);
  assert.equal(b.cash[0], 15);
  assert.equal(b.stabilise(b.houses[0]), false);
  advance(a, 12);
  advance(b, 12);
  assert.ok(a.houses[0].fallen);
  assert.ok(!b.houses[0].fallen);
  assert.equal(a.stabilise(a.houses[0]), false);
  advance(a, 14);
  advance(b, 14);
  assert.equal(a.saved + a.lost, 20);
  assert.equal(b.saved, 20);
  assert.ok(b.saved > a.saved);
});
test('eviction, persistent rubble and rerouting share one world state', () => {
  const g = new District(),
    s = g.squads[0],
    h = g.houses[2];
  g.order(s, h.door, 2);
  advance(g, 3.6);
  assert.equal(s.inside, h.id);
  const before = s.hp;
  g.damage(h, 100);
  assert.equal(s.inside, -1);
  assert.ok(s.hp < before);
  assert.ok(!inside(s, g.rubble[0]));
  assert.ok(s.path.length);
  assert.ok(g.streets.path(g.sites[0], h.door).every((p) => !inside(p, g.rubble[0])));
  g.damage(h, 100);
  assert.equal(g.rubble.length, 1);
});
test('reserves require supply and cap at five living squads', () => {
  const g = new District();
  assert.equal(g.deploy(), undefined);
  g.cash[0] = 200;
  assert.ok(g.deploy());
  assert.ok(g.deploy());
  assert.equal(g.deploy(), undefined);
  assert.equal(g.cash[0], 90);
});
test('player decisions can reverse an unattended defeat, then the result freezes', () => {
  const a = new District(),
    b = new District();
  advance(a, 180);
  for (let i = 0; i < 60 && b.winner === -1; i++) {
    const reserve = b.deploy();
    for (const s of b.squads) {
      if (s.side || !s.hp || s.retreat) continue;
      if (s === reserve || (!s.path.length && !s.fighting)) b.order(s, b.sites[s.rank % 3]);
    }
    advance(b, 3);
  }
  assert.equal(a.winner, 1);
  assert.equal(b.winner, 0);
  const time = b.time;
  advance(b, 4);
  assert.equal(b.time, time);
});
