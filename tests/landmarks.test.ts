import { expect, it } from 'vitest';
import { Landmark, sites } from '../src/client/landmarks';
import { Debris } from '../src/client/debris';
import { generateMap, S_BUILDING } from '../src/sim/map';

it('finds three distinct existing buildings for every campaign layout', () => {
  for (const [layout, seed] of [
    ['city', 17],
    ['euro', 41],
    ['kowloon', 7],
  ] as const) {
    const map = generateMap(seed, layout);
    const chosen = sites(map);
    expect([...chosen.values()].sort()).toEqual([0, 1, 2]);
    for (const id of chosen.keys()) expect(map.sKind[id]).toBe(S_BUILDING);
  }
});
it.each([0, 1, 2])('model %i can lose one section, fall completely and rewind', (kind) => {
  const model = new Landmark(kind);
  const light = new Landmark(kind, 24, 18, model.height, true);
  expect(light.islands.length).toBeLessThan(model.islands.length);
  const positions = () => model.geometry.attributes.position.array.slice() as Float32Array;
  const initial = positions();
  model.damage(1, { gx: 2, gz: 1, loss: [0, 3], hit: [0, 1] }, 4, 0, false);
  model.sample(4);
  const partial = positions();
  expect(partial.some((v, i) => v !== initial[i])).toBe(true);
  expect(model.islands.filter((p) => p.center.x < -4).every((p) => p.start === Infinity)).toBe(
    true,
  );
  model.damage(2, null, 4, 0, true);
  model.update(0);
  expect(positions().every((v, i) => v === partial[i])).toBe(true);
  model.sample(10);
  const end = positions();
  expect(
    end.every((x, i) => Number.isFinite(x) && (i % 3 !== 1 || (x >= 0 && x < model.roof))),
  ).toBe(true);
  model.sample(0);
  expect(positions().every((v, i) => Math.abs(v - initial[i]) < 1e-5)).toBe(true);
  model.sample(10);
  expect(positions().every((v, i) => v === end[i])).toBe(true);
});
it('limits debris, settles on raised terrain, then frees all slots', () => {
  const debris = new Debris(
    8,
    () => 3,
    () => {},
  );
  debris.burst(1, 12, 0, 0, 0, 90);
  debris.update(6);
  expect(debris.mesh.count).toBe(8);
  for (let i = 0; i < 8; i++)
    expect(debris.mesh.instanceMatrix.array[16 * i + 13]).toBeCloseTo(
      3 + debris.mesh.instanceMatrix.array[16 * i + 5],
    );
  debris.update(13);
  expect(debris.mesh.count).toBe(0);
});

it('releases both clock faces when the central pier fails', () => {
  const model = new Landmark(0);
  model.damage(1, { gx: 2, gz: 2, loss: [0, 0, 0, 1], hit: [0, 0, 0, 0] }, 3, 0, false);
  const clock = model.islands.filter((p) => p.center.y > 11);
  expect(clock.length).toBeGreaterThan(30);
  expect(clock.every((p) => Number.isFinite(p.start))).toBe(true);
});
