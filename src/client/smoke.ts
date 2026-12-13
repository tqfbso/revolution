// Smoke screens and planted charges, drawn from the simulation's state each tick. A smoke
// cloud is a cluster of soft grey puffs that swell to the cloud's radius and drift a
// little; a charge is a small dark pack on the wall until it goes off.
import * as THREE from 'three/webgpu';
import type { Snapshot } from '../worker/protocol';

const PUFFS = 22;
const MAX_CLOUDS = 12;
const MAX_CHARGES = 16;
const THING_CHARGE = 3;

export interface SmokeView {
  group: THREE.Group;
  update(snap: Snapshot | null, now: number): void;
}

export function createSmokeView(): SmokeView {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardNodeMaterial({
    color: 0xc9c7c0,
    roughness: 1,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  const puffs = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(1, 2),
    mat,
    PUFFS * MAX_CLOUDS,
  );
  puffs.count = 0;
  puffs.frustumCulled = false;
  puffs.castShadow = true; // a thick screen darkens what is behind it
  group.add(puffs);
  const charges = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.28, 0.2, 0.12),
    new THREE.MeshStandardNodeMaterial({ color: 0x3b3a2c, roughness: 0.8 }),
    MAX_CHARGES,
  );
  charges.count = 0;
  charges.frustumCulled = false;
  group.add(charges);

  // Fixed offsets per puff: a flattened heap, wider than tall.
  const off: number[] = [];
  let seed = 7;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let k = 0; k < PUFFS; k++) {
    const a = rnd() * Math.PI * 2;
    const d = Math.sqrt(rnd());
    off.push(
      Math.cos(a) * d * 0.75,
      (rnd() - 0.35) * 0.55,
      Math.sin(a) * d * 0.75,
      0.35 + rnd() * 0.3,
    );
  }
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();

  return {
    group,
    update(snap, now) {
      if (!snap) return;
      const clouds = Math.min(MAX_CLOUDS, snap.smoke.length / 4);
      const drift = now / 1000;
      for (let c = 0; c < clouds; c++) {
        const [x, y, z, r] = snap.smoke.subarray(c * 4, c * 4 + 4);
        for (let k = 0; k < PUFFS; k++) {
          const o = k * 4;
          const wob = Math.sin(drift * 0.4 + k) * 0.08 * r;
          p.set(x + off[o] * r + wob, y + off[o + 1] * r, z + off[o + 2] * r - wob);
          s.setScalar(Math.max(0.05, off[o + 3] * r));
          puffs.setMatrixAt(c * PUFFS + k, m.compose(p, q, s));
        }
      }
      puffs.count = clouds * PUFFS;
      puffs.instanceMatrix.needsUpdate = true;

      let n = 0;
      for (let k = 0; k < snap.things.length && n < MAX_CHARGES; k += 5) {
        if (snap.things[k] !== THING_CHARGE) continue;
        p.set(snap.things[k + 1], snap.things[k + 2] - 0.4, snap.things[k + 3]);
        s.set(1, 1, 1);
        charges.setMatrixAt(n++, m.compose(p, q, s));
      }
      charges.count = n;
      charges.instanceMatrix.needsUpdate = true;
    },
  };
}
