import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { Crowd, Edge } from '../src/remaster/command/crowd';

describe('many copies of one model in the remaster', () => {
  it('sends only the copies in use to the graphics card, and once', () => {
    const c = new Crowd(new THREE.PlaneGeometry(), () => new THREE.MeshBasicMaterial(), 4000, 4);
    c.begin();
    for (let i = 0; i < 3; i++) c.next();
    c.end();
    const { buffer } = c as unknown as { buffer: THREE.InstancedInterleavedBuffer };
    // Marked as dynamic, three sends all four thousand again for every mesh and every pass.
    expect(buffer.usage).toBe(THREE.StaticDrawUsage);
    expect(buffer.updateRanges).toEqual([{ start: 0, count: 3 * 16 }]);
  });

  it('draws fewer in full where many stand close by, and all of them again when they are gone', () => {
    const e = new Edge(130, 10, 40);
    const settle = (n: number) => {
      for (let k = 0; k < 90; k++) {
        for (let i = 0; i < n; i++) e.see(i * 2);
        e.settle();
      }
    };
    settle(9);
    expect(e.at).toBe(130);
    settle(60);
    expect(e.at).toBeCloseTo(40, 1);
    settle(0);
    expect(e.at).toBeCloseTo(130, 1);
  });
});
