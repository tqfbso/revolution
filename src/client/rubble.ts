// Rubble heaps where walls and floors came down: the simulation keeps a height per 1 m cell
// of ground; here each cell is drawn as a few broken chunks, and new rubble rises into place
// over a second while the debris from the collapse is still falling.
import * as THREE from 'three/webgpu';
import { color, positionWorld, vec2 } from 'three/tsl';
import type { Block } from '../sim/block';
import type { Damage } from '../sim/pieces';
import { noise } from './noisetex';

const CHUNKS = 3; // per cell
const RISE_MS = 1400;

export interface RubbleView {
  mesh: THREE.InstancedMesh;
  update(dmg: Damage): void;
  tick(now: number): void;
}

/** A small fixed hash, so each cell's chunks look the same on every machine and every frame. */
function rand(i: number, k: number): number {
  let h = (i * 374761393 + k * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function createRubbleView(block: Block): RubbleView {
  const nx = Math.trunc((block.maxX - block.minX) / 1000);
  const nz = Math.trunc((block.maxZ - block.minZ) / 1000);
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.97, metalness: 0 });
  const n = noise(
    vec2(positionWorld.x.add(positionWorld.y), positionWorld.z.add(positionWorld.y)).mul(1.7),
  )
    .mul(0.18)
    .add(1);
  mat.colorNode = color(0x8a8378).mul(n);
  const geo = new THREE.DodecahedronGeometry(0.62, 0);
  const capacity = nx * nz * CHUNKS;
  const mesh = new THREE.InstancedMesh(geo, mat, capacity);
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
  mesh.count = 0;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.name = 'rubble';
  const shown = new Float32Array(nx * nz); // metres, as drawn
  const from = new Float32Array(nx * nz);
  const target = new Float32Array(nx * nz);
  let since = 0;
  let animating = false;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const p = new THREE.Vector3();
  const sc = new THREE.Vector3();
  const tint = new THREE.Color();

  const write = () => {
    let k = 0;
    for (let i = 0; i < shown.length; i++) {
      const h = shown[i];
      if (h <= 0.01) continue;
      const cx = block.minX / 1000 + (i % nx) + 0.5;
      const cz = block.minZ / 1000 + Math.trunc(i / nx) + 0.5;
      for (let c = 0; c < CHUNKS; c++) {
        const s = 0.75 + rand(i, c * 7) * 0.7;
        p.set(
          cx + (rand(i, c * 7 + 1) - 0.5) * 0.9,
          h * (0.45 + 0.25 * c) - 0.15,
          cz + (rand(i, c * 7 + 2) - 0.5) * 0.9,
        );
        e.set(rand(i, c * 7 + 3) * 6.3, rand(i, c * 7 + 4) * 6.3, rand(i, c * 7 + 5) * 6.3);
        sc.set(s, Math.max(0.15, h) * (0.9 + rand(i, c * 7 + 6) * 0.5), s);
        m.compose(p, q.setFromEuler(e), sc);
        mesh.setMatrixAt(k, m);
        const g = 0.85 + rand(i, c * 7 + 8) * 0.3;
        mesh.setColorAt(k, tint.setRGB(g, g * 0.98, g * 0.95));
        k++;
      }
    }
    mesh.count = k;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  };

  return {
    mesh,
    update(dmg) {
      from.set(shown);
      for (let i = 0; i < target.length; i++) target[i] = dmg.rubble[i] / 1000;
      since = performance.now();
      animating = true;
    },
    tick(now) {
      if (!animating) return;
      const t = Math.min(1, (now - since) / RISE_MS);
      const ease = t * t * (3 - 2 * t);
      for (let i = 0; i < shown.length; i++) shown[i] = from[i] + (target[i] - from[i]) * ease;
      write();
      if (t >= 1) animating = false;
    },
  };
}
