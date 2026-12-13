// Blast effects: a brief flash of light and a cloud of dust that rolls out and settles, and
// a puff of dust where each wall or floor comes down. Muted and short: dust, not fireballs.
import * as THREE from 'three/webgpu';

interface Puff {
  mesh: THREE.Mesh;
  born: number;
  life: number;
  grow: number;
  rise: number;
  alpha: number;
}

const MAX_PUFFS = 90;

export interface Fx {
  group: THREE.Group;
  blast(x: number, y: number, z: number, r: number): void;
  dust(x: number, y: number, z: number, size: number): void;
  tick(now: number): void;
}

export function createFx(): Fx {
  const group = new THREE.Group();
  const geo = new THREE.IcosahedronGeometry(1, 2);
  const puffs: Puff[] = [];
  const flash = new THREE.PointLight(0xffd2a0, 0, 60, 2);
  group.add(flash);
  let flashAt = -1e9;
  let seed = 1;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };

  const add = (x: number, y: number, z: number, size: number, life: number, alpha: number) => {
    if (puffs.length >= MAX_PUFFS) {
      const old = puffs.shift()!;
      group.remove(old.mesh);
      (old.mesh.material as THREE.Material).dispose();
    }
    const mat = new THREE.MeshStandardNodeMaterial({
      color: 0xb8ad98,
      roughness: 1,
      transparent: true,
      opacity: alpha,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.scale.setScalar(size * 0.4);
    mesh.castShadow = false;
    group.add(mesh);
    puffs.push({ mesh, born: performance.now(), life, grow: size, rise: 0.4 + rnd() * 0.6, alpha });
  };

  return {
    group,
    blast(x, y, z, r) {
      flash.position.set(x, y + 0.5, z);
      flash.intensity = 4000;
      flashAt = performance.now();
      for (let i = 0; i < 10; i++) {
        const a = rnd() * Math.PI * 2;
        const d = rnd() * r * 0.6;
        add(
          x + Math.cos(a) * d,
          y + rnd() * 1.5,
          z + Math.sin(a) * d,
          r * (0.35 + rnd() * 0.3),
          5000,
          0.55,
        );
      }
    },
    dust(x, y, z, size) {
      add(x, y, z, size, 4000 + rnd() * 2000, 0.4);
    },
    tick(now) {
      const f = (now - flashAt) / 220;
      flash.intensity = f < 1 ? 4000 * (1 - f) * (1 - f) : 0;
      for (let i = puffs.length - 1; i >= 0; i--) {
        const p = puffs[i];
        const t = (now - p.born) / p.life;
        if (t >= 1) {
          group.remove(p.mesh);
          (p.mesh.material as THREE.Material).dispose();
          puffs.splice(i, 1);
          continue;
        }
        p.mesh.scale.setScalar(p.grow * (0.4 + 0.6 * Math.sqrt(t)));
        p.mesh.position.y += p.rise * 0.016 * (1 - t);
        (p.mesh.material as THREE.MeshStandardNodeMaterial).opacity = p.alpha * (1 - t) * (1 - t);
      }
    },
  };
}
