import { describe, expect, it } from 'vitest';
import { CMD_ATTACK_STRUCTURE, CMD_SPAWN, type Command } from '../src/sim/commands';
import { fx } from '../src/sim/fixed';
import {
  DAMAGED_PCT,
  GUTTED_PCT,
  MAP_CELLS,
  S_BUILDING,
  STAGE_GUTTED,
  addStructure,
  addTown,
  flatMap,
  refreshPassability,
} from '../src/sim/map';
import { SCAR_CELLS, SCAR_SIDE, scarAt } from '../src/sim/scars';
import { sectionsStanding, settleSections } from '../src/sim/sections';
import { stageOf, step } from '../src/sim/sim';
import { sectionsFell } from '../src/sim/urban';
import { KIND_INFANTRY, KIND_TANK } from '../src/sim/units';
import { WORK_RUBBLE } from '../src/sim/works';
import { EV_SECTION, createWorld, hashWorld, type World } from '../src/sim/world';

/** A block of 4 by 4 cells on cells (126..129, 124..127): x 504..520, y 496..512. */
function world(floors = 6): World {
  const m = flatMap();
  addTown(m, fx(512), fx(500), fx(30), 'Test');
  addStructure(m, S_BUILDING, 126, 124, 4, 4, 0, floors);
  refreshPassability(m);
  return createWorld(1, m);
}
const spawn = (kind: number, x: number, y: number, team = 0): Command => ({
  type: CMD_SPAWN,
  count: 1,
  team,
  kind,
  x: fx(x),
  y: fx(y),
  radius: fx(1),
  wander: false,
});
const loss = (w: World, ix: number, iy: number): number => w.sLoss[iy * SCAR_SIDE + ix];
const total = (w: World): number => {
  let n = 0;
  for (let c = 0; c < SCAR_CELLS; c++) n += w.sLoss[c];
  return n;
};
/** Health at `pct` of the way from damaged (0) to gutted (100). */
function hpAt(w: World, pct: number): number {
  const max = w.map.sMaxHp[0];
  const top = (DAMAGED_PCT * max) / 100;
  const low = (GUTTED_PCT * max) / 100;
  return Math.floor(top - ((top - low) * pct) / 100);
}
const rubble = (w: World, x: number, y: number): boolean =>
  w.wKind[y * MAP_CELLS + x] === WORK_RUBBLE;

describe('buildings come down part by part (Revolution II)', () => {
  it('stands whole until it is damaged, and is all down to the ground floor when gutted', () => {
    const w = world();
    w.sHp[0] = hpAt(w, -5);
    expect(settleSections(w, 0)).toBe(0);
    expect(total(w)).toBe(0);
    w.sHp[0] = hpAt(w, 101);
    settleSections(w, 0);
    expect(total(w)).toBe(16 * 6);
    expect(sectionsStanding(w, 0)).toBe(0);
  });

  it('takes the corner that was hit first and leaves the far corner standing', () => {
    const w = world();
    // The south-east corner is shelled.
    scarAt(w, 0, fx(519), fx(511), 5000);
    scarAt(w, 0, fx(515), fx(511), 1500);
    let fellFirst = -1;
    for (let pct = 2; pct <= 60 && fellFirst < 0; pct += 2) {
      w.sHp[0] = hpAt(w, pct);
      const fell = settleSections(w, 0);
      if (fell !== 0) fellFirst = fell;
    }
    expect(fellFirst).toBe(1 << (3 * SCAR_SIDE + 3));
    expect(loss(w, 3, 3)).toBe(6);
    expect(loss(w, 0, 0)).toBeLessThan(3);
  });

  it('never gives a storey back while the building is only being hit', () => {
    const w = world();
    scarAt(w, 0, fx(505), fx(497), 3000);
    const had = new Uint8Array(SCAR_CELLS);
    let fallen = 0;
    for (let pct = 0; pct <= 100; pct++) {
      w.sHp[0] = hpAt(w, pct);
      const fell = settleSections(w, 0);
      // A part falls once.
      expect(fell & fallen).toBe(0);
      fallen |= fell;
      for (let c = 0; c < SCAR_CELLS; c++) {
        expect(w.sLoss[c]).toBeGreaterThanOrEqual(had[c]);
        had[c] = w.sLoss[c];
      }
      // A different hit elsewhere on the way moves nothing that is already down.
      if (pct === 40) scarAt(w, 0, fx(519), fx(511), 60000);
    }
    expect(fallen).toBe(0xffff);
  });

  it('lets a broken part with nothing standing beside it follow', () => {
    const w = world();
    // Everything round the north-west corner is down, and the corner itself is broken.
    w.sLoss[0] = 2;
    w.sLoss[1] = 6;
    w.sLoss[SCAR_SIDE] = 6;
    w.sHp[0] = hpAt(w, 20);
    // 14 storeys are down already and 20% owes 19: the hand-out goes on, and then the corner.
    const fell = settleSections(w, 0);
    expect(fell & 1).toBe(1);
    expect(loss(w, 0, 0)).toBe(6);
  });

  it('stands its parts up again as it is mended', () => {
    const w = world();
    scarAt(w, 0, fx(519), fx(511), 5000);
    w.sHp[0] = hpAt(w, 60);
    settleSections(w, 0);
    const down = total(w);
    w.sHp[0] = hpAt(w, 20);
    settleSections(w, 0, true);
    expect(total(w)).toBeLessThan(down);
    w.sHp[0] = w.map.sMaxHp[0];
    settleSections(w, 0, true);
    expect(total(w)).toBe(0);
  });

  it('drops a fallen part into the street on its own side only', () => {
    // Many times over, for the chance in it: the east street takes rubble, the west none.
    let east = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const m = flatMap();
      addTown(m, fx(512), fx(500), fx(30), 'Test');
      addStructure(m, S_BUILDING, 126, 124, 4, 4, 0, 6);
      refreshPassability(m);
      const w = createWorld(seed, m);
      // The whole east column of parts falls.
      let bits = 0;
      for (let iy = 0; iy < 4; iy++) bits |= 1 << (iy * SCAR_SIDE + 3);
      sectionsFell(w, 0, bits);
      for (let y = 123; y <= 128; y++) {
        if (rubble(w, 130, y)) east++;
        expect(rubble(w, 125, y)).toBe(false);
      }
      let said = 0;
      for (let e = 0; e < w.events.length; e += 3) if (w.events[e] === EV_SECTION) said++;
      expect(said).toBe(4);
    }
    // 35 in a hundred of 4 cells, 20 times: 28 expected.
    expect(east).toBeGreaterThan(12);
    expect(east).toBeLessThan(48);
  });

  it('hurts the squad in the street under it, and no one on the other side', () => {
    const w = world();
    // Cell (130, 126) is east of the block, cell (125, 126) west: world x 520..524, 500..504.
    step(w, [spawn(KIND_INFANTRY, 522, 506), spawn(KIND_INFANTRY, 502, 506)]);
    const a = w.hp[0];
    const b = w.hp[1];
    let bits = 0;
    for (let iy = 0; iy < 4; iy++) bits |= 1 << (iy * SCAR_SIDE + 3);
    sectionsFell(w, 0, bits);
    expect(w.hp[0]).toBe(a - (a >> 2));
    expect(w.hp[1]).toBe(b);
  });

  it('leaves a house of one or two storeys out of the street', () => {
    const w = world(2);
    sectionsFell(w, 0, 0xffff);
    for (let y = 123; y <= 128; y++) {
      for (let x = 125; x <= 130; x++) expect(rubble(w, x, y)).toBe(false);
    }
  });

  it('comes down under fire where the tank hits it, the same on every run', () => {
    const run = (): World => {
      const w = world();
      // East of the block.
      step(w, [spawn(KIND_TANK, 545, 504)]);
      step(w, [{ type: CMD_ATTACK_STRUCTURE, units: [0], structure: 0 }]);
      for (let t = 0; t < 4000 && stageOf(w, 0) < STAGE_GUTTED; t++) {
        step(w, []);
        if (total(w) >= 30) break;
      }
      return w;
    };
    const w = run();
    expect(total(w)).toBeGreaterThanOrEqual(30);
    let east = 0;
    let west = 0;
    for (let iy = 0; iy < 4; iy++) {
      east += loss(w, 3, iy) + loss(w, 2, iy);
      west += loss(w, 0, iy) + loss(w, 1, iy);
    }
    expect(east).toBeGreaterThan(2 * west);
    expect(hashWorld(run())).toBe(hashWorld(w));
    // The lost storeys are part of the state every machine must agree on.
    const h = hashWorld(w);
    w.sLoss[5]++;
    expect(hashWorld(w)).not.toBe(h);
  });
});
