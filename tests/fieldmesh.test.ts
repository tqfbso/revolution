import { expect, it } from 'vitest';
import { figure, issueUniforms, unpack, uniforms } from '../src/client/fieldmesh';
import vehicle from '../src/client/utility.mesh?raw';
import { Soldiers } from '../src/client/soldiers';
import type { Batch } from '../src/client/batch';

it('decodes the complete indexed Blender geometry', async () => {
  const man = await figure();
  expect(Object.keys(man).sort()).toEqual(['fore', 'head', 'shin', 'thigh', 'torso', 'upper']);
  const truck = await unpack(vehicle);
  expect(Object.keys(truck).length).toBeGreaterThan(0);
  for (const geo of [...Object.values(man), ...Object.values(truck)]) {
    const count = geo.attributes.position.count;
    expect(count).toBeGreaterThan(100);
    expect(geo.index!.array.every((i) => i < count)).toBe(true);
    expect(geo.index!.count % 3).toBe(0);
    for (const attribute of Object.values(geo.attributes)) {
      expect(attribute.count).toBe(count);
      expect(attribute.array.every(Number.isFinite)).toBe(true);
    }
  }
});
it('switches a live rig between close and normal detail without duplicating the body', async () => {
  await issueUniforms();
  const counts: number[] = [];
  const s = new Soldiers((geo) => {
    const detailed = geo.index?.count === uniforms!.torso.index?.count;
    return {
      n: 0,
      frame() {
        counts.push(detailed ? 1 : 0);
      },
    } as unknown as Batch;
  });
  for (const on of [true, false, true]) {
    counts.length = 0;
    s.closeUp(on);
    s.man(0, 10, 2, -5, 0.6, 0.8, 0, 0, 1, 0, 0, 0.02, 1, 1, 1, 0);
    expect(counts.length).toBe(11);
    expect(counts.filter(Boolean).length).toBe(Number(on));
  }
});
