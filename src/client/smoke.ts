// Smoke screens and planted charges, drawn from the simulation's state each tick. A smoke
// cloud keeps itself topped up with soft particles (particles.ts) spread through the
// cloud's radius, each one swelling, drifting on the breeze and fading as new ones roll in;
// when the simulation's cloud thins out, the last of them drift away. A charge is a small
// dark pack on the wall until it goes off.
import * as THREE from 'three/webgpu';
import type { Snapshot } from '../worker/protocol';
import type { Particles } from './particles';

const MAX_CLOUDS = 12;
/** sprites alive in a cloud at once, and how long each lives */
const PER_CLOUD = 48;
const LIFE = 7;
const MAX_CHARGES = 16;
const THING_CHARGE = 3;

export interface SmokeView {
  group: THREE.Group;
  update(snap: Snapshot | null, now: number): void;
}

export function createSmokeView(particles: Particles): SmokeView {
  const group = new THREE.Group();
  const charges = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.28, 0.2, 0.12),
    new THREE.MeshStandardNodeMaterial({ color: 0x3b3a2c, roughness: 0.8 }),
    MAX_CHARGES,
  );
  charges.count = 0;
  charges.frustumCulled = false;
  group.add(charges);

  let seed = 7;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  // Fractional sprites owed to each cloud, so emission is smooth at any frame rate.
  const owed = new Float32Array(MAX_CLOUDS);
  let last = 0;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();

  return {
    group,
    update(snap, now) {
      if (!snap) return;
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
      last = now;
      const clouds = Math.min(MAX_CLOUDS, snap.smoke.length / 4);
      for (let c = 0; c < clouds; c++) {
        const [x, y, z, r] = snap.smoke.subarray(c * 4, c * 4 + 4);
        if (r <= 0.05) continue;
        owed[c] += (PER_CLOUD / LIFE) * dt;
        for (; owed[c] >= 1; owed[c]--) {
          const a = rnd() * Math.PI * 2;
          const d = Math.sqrt(rnd()) * r * 0.8;
          particles.emit({
            x: x + Math.cos(a) * d,
            y: y + rnd() * r * 0.55,
            z: z + Math.sin(a) * d,
            vx: (rnd() - 0.5) * 0.3,
            vy: 0.05 + rnd() * 0.1,
            vz: (rnd() - 0.5) * 0.3,
            size0: r * 0.55,
            size1: r * (0.9 + rnd() * 0.4),
            life: LIFE * (0.8 + rnd() * 0.4),
            alpha: 0.6,
            fadeIn: 1.2,
          });
        }
      }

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
