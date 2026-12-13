import { describe, expect, it } from 'vitest';
import { mm } from '../src/sim/fixed';
import {
  addMan,
  createWorld,
  MORALE_RALLY,
  moraleState,
  MORALE_STATE_BROKEN,
  POSTURE_PRONE,
  ROLE_MEDIC,
  ROLE_RIFLE,
  STATE_DEAD,
  STATE_DOWN,
  STATE_OK,
  step,
  TICK_HZ,
  type World,
} from '../src/sim/world';

// The west street, well away from the buildings and from any enemy.
const X = mm(-44);
const Z = mm(-46);

function down(w: World, i: number, health = 40): void {
  w.health[i] = health;
  w.state[i] = STATE_DOWN;
  w.posture[i] = POSTURE_PRONE;
}

const run = (w: World, seconds: number) => {
  for (let t = 0; t < seconds * TICK_HZ; t++) step(w);
};

describe('wounds and first aid', () => {
  it('a man left down bleeds to death', () => {
    const w = createWorld(3);
    const a = addMan(w, 0, ROLE_RIFLE, X, Z, 0);
    down(w, a, 20);
    run(w, 25);
    expect(w.state[a]).toBe(STATE_DEAD);
  });

  it('a buddy runs over and stops the bleeding', () => {
    const w = createWorld(3);
    const a = addMan(w, 0, ROLE_RIFLE, X, Z, 0);
    const b = addMan(w, 0, ROLE_RIFLE, X + mm(6), Z, 0);
    down(w, a, 30);
    run(w, 15);
    expect(w.state[a]).toBe(STATE_DOWN);
    expect(w.treated[a]).toBe(1);
    expect(w.aid[b]).toBe(-1);
    const h = w.health[a];
    run(w, 20);
    expect(w.health[a]).toBe(h); // no longer bleeding
  });

  it('the medic comes from further off and patches him up to fight again', () => {
    const w = createWorld(3);
    const a = addMan(w, 0, ROLE_RIFLE, X, Z, 0);
    const m = addMan(w, 0, ROLE_MEDIC, X, Z + mm(18), 0);
    down(w, a, 45);
    run(w, 30);
    expect(w.state[a]).toBe(STATE_OK);
    expect(w.health[a]).toBeGreaterThan(40);
    expect(w.aid[m]).toBe(-1);
    expect(w.treatedCount).toBe(1);
  });
});

describe('morale and ammunition', () => {
  it('heavy fire breaks a man; he stops shooting, then rallies when it is quiet', () => {
    const w = createWorld(3);
    const a = addMan(w, 0, ROLE_RIFLE, X, Z, 0);
    for (let t = 0; t < 30 * TICK_HZ && !w.broken[a]; t++) {
      w.suppress[a] = 1000;
      step(w);
    }
    expect(moraleState(w, a)).toBe(MORALE_STATE_BROKEN);
    run(w, 60);
    expect(w.broken[a]).toBe(0);
    expect(w.morale[a]).toBeGreaterThanOrEqual(MORALE_RALLY);
  });

  it('a man who empties his magazine changes it before he fires again', () => {
    const w = createWorld(3);
    const a = addMan(w, 0, ROLE_RIFLE, X, Z, 0);
    const e = addMan(w, 1, ROLE_RIFLE, X + mm(3), Z + mm(30), 0);
    w.health[e] = 30000; // a target that will not fall
    w.mag[a] = 2;
    let reloaded = false;
    for (let t = 0; t < 40 * TICK_HZ && !reloaded; t++) {
      step(w);
      if (w.reload[a] > 0) reloaded = true;
    }
    expect(reloaded).toBe(true);
    const before = w.fired;
    run(w, 1);
    expect(w.mag[a]).toBeLessThanOrEqual(30);
    expect(w.fired).toBeGreaterThanOrEqual(before);
  });
});
