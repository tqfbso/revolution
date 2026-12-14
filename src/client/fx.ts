// Blast effects: a brief flash of light and a cloud of dust that rolls out low and settles,
// a few darker puffs of soot at the seat of the blast, and a puff of dust where each wall
// or floor comes down. Muted and short: dust, not fireballs. All of it is soft particles
// from one shared pool (particles.ts), which the smoke screens draw from too.
import * as THREE from 'three/webgpu';
import { createParticles, outward, type Particles } from './particles';

export interface Fx {
  group: THREE.Group;
  particles: Particles;
  blast(x: number, y: number, z: number, r: number): void;
  dust(x: number, y: number, z: number, size: number): void;
  tick(now: number): void;
}

export function createFx(): Fx {
  const group = new THREE.Group();
  const particles = createParticles();
  group.add(particles.object);
  // One light, always present, only its intensity changes (no recompiles).
  const flash = new THREE.PointLight(0xffd2a0, 0, 60, 2);
  group.add(flash);
  let flashAt = -1e9;
  let last = performance.now();
  let seed = 1;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };

  return {
    group,
    particles,
    blast(x, y, z, r) {
      flash.position.set(x, y + 0.5, z);
      flash.intensity = 4000;
      flashAt = performance.now();
      // the dust wave: fast, low, wide, then it hangs
      for (let i = 0; i < 26; i++) {
        const [vx, vy, vz] = outward(rnd, 3 + r * 2.5);
        particles.emit({
          x: x + vx * 0.05,
          y: y + 0.3 + rnd() * 0.8,
          z: z + vz * 0.05,
          vx,
          vy,
          vz,
          size0: r * 0.5,
          size1: r * (1.4 + rnd() * 0.8),
          life: 6 + rnd() * 4,
          alpha: 0.5 + rnd() * 0.2,
          dust: 0.85,
          fadeIn: 0.05,
        });
      }
      // soot at the seat of the blast, rising
      for (let i = 0; i < 8; i++)
        particles.emit({
          x: x + (rnd() - 0.5) * r * 0.5,
          y: y + 0.5 + rnd(),
          z: z + (rnd() - 0.5) * r * 0.5,
          vy: 1 + rnd() * 1.5,
          size0: r * 0.3,
          size1: r * (0.9 + rnd() * 0.5),
          life: 4 + rnd() * 3,
          alpha: 0.55,
          dust: 0.3,
          dark: 0.55,
          fadeIn: 0.08,
        });
    },
    dust(x, y, z, size) {
      for (let i = 0; i < 4; i++) {
        const [vx, vy, vz] = outward(rnd, 0.8 + size * 0.4);
        particles.emit({
          x: x + (rnd() - 0.5) * size,
          y: y + rnd() * size * 0.4,
          z: z + (rnd() - 0.5) * size,
          vx,
          vy: vy - 0.3,
          vz,
          size0: size * 0.5,
          size1: size * (1.2 + rnd() * 0.6),
          life: 4 + rnd() * 3,
          alpha: 0.45,
          dust: 0.9,
          fadeIn: 0.1,
        });
      }
    },
    tick(now) {
      const f = (now - flashAt) / 220;
      flash.intensity = f < 1 ? 4000 * (1 - f) * (1 - f) : 0;
      particles.tick((now - last) / 1000);
      last = now;
    },
  };
}
