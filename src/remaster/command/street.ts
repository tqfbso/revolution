// What stands along the streets: lamps, garden walls and fences, parked cars. The walls are cover
// and the cars are in the way, so they are set out before the battle is.
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { block, plain, tinted } from './ground';
import { MODELS } from './models';
import { LAND, NEAR, WATER, type Town } from './town';
import { cell, type Ways } from './ways';

interface Spot {
  x: number;
  z: number;
  /** the way it runs */
  a: number;
  kind: number;
}

export interface Street {
  walls: Spot[];
  lamps: Spot[];
  cars: Spot[];
  /** x, z of everything a man can get down behind */
  cover: number[];
}

const HEART: [number, number, number] = [0, 0, 2 * NEAR];
const PAINT = [0x53565a, 0x24282c, 0x77756f, 0x40231f, 0x2a343e, 0x8a8880, 0x343a2c, 0x1a1b1d];

export function layStreet(town: Town, w: Ways): Street {
  const out: Street = { walls: [], lamps: [], cars: [], cover: [] };
  const [hx, hz, reach] = town.file.heart ?? HEART;
  let s0 = 99;
  const rnd = () => {
    s0 = (Math.imul(s0, 1664525) + 1013904223) | 0;
    return (s0 >>> 0) / 4294967296;
  };
  const clear = (x: number, z: number) => {
    const k = cell(x, z);
    return (
      !w.road[k] && town.house[k] < 0 && !town.onBridge(x, z, 5) && town.ground(x, z) > WATER + 1.2
    );
  };
  for (const r of town.file.roads) {
    if (r[0] > 3) continue;
    const half = r[1] / 10;
    const p = town.line(r, 2);
    let left = 0;
    let wall = 0;
    let n = 0;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const len = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]);
      const dx = (p[i + 2] - p[i]) / len;
      const dz = (p[i + 3] - p[i + 1]) / len;
      const a = Math.atan2(dx, dz);
      for (; left < len; left += 3) {
        const x = p[i] + dx * left;
        const z = p[i + 1] + dz * left;
        n++;
        if (Math.hypot(x - hx, z - hz) > reach) continue;
        if (n % 10 === 4 && r[0] < 3) {
          const s = n % 20 === 4 ? 1 : -1;
          const lx = x - dz * s * (half + 0.7);
          const lz = z + dx * s * (half + 0.7);
          if (clear(lx, lz))
            out.lamps.push({ x: lx, z: lz, a: a + (s > 0 ? 0 : Math.PI), kind: 0 });
        }
        if (n % 7 === 0) wall = Math.floor(rnd() * 7);
        for (const s of [-1, 1]) {
          const o = half + 2.5;
          const wx = x - dz * s * o;
          const wz = z + dx * s * o;
          const land = town.kind(wx, wz);
          const kind = (wall + (s > 0 ? 3 : 0)) % 7;
          if (
            r[0] >= 2 &&
            kind < 4 &&
            land === LAND.yard &&
            clear(wx, wz) &&
            clear(wx + dx * 1.6, wz + dz * 1.6) &&
            clear(wx - dx * 1.6, wz - dz * 1.6)
          ) {
            out.walls.push({ x: wx, z: wz, a, kind });
            if (kind !== 2) out.cover.push(wx, wz);
          }
        }
        if (r[0] === 2 && rnd() < 0.055 && w.road[cell(x, z)] === 1) {
          const s = rnd() < 0.5 ? 1 : -1;
          const cx = x - dz * s * (half + 0.1);
          const cz = z + dx * s * (half + 0.1);
          if (
            town.house[cell(cx, cz)] < 0 &&
            !town.onBridge(cx, cz, 14) &&
            out.cars.every((c) => Math.hypot(c.x - cx, c.z - cz) > 6)
          ) {
            out.cars.push({
              x: cx,
              z: cz,
              a: a + (rnd() < 0.5 ? 0 : Math.PI) + (rnd() - 0.5) * 0.12,
              kind: Math.floor(rnd() * 8),
            });
            out.cover.push(cx, cz);
            for (const f of [-1.4, 0, 1.4]) {
              const k = cell(cx + dx * f, cz + dz * f);
              w.foot[k] = w.tracks[k] = 0;
            }
          }
        }
      }
      left -= len;
    }
  }
  return out;
}

/** metres a side of the ground whose fences, lamps and cars are drawn together */
const BLOCK = 240;

export async function drawStreet(town: Town, s: Street): Promise<THREE.Group> {
  const group = new THREE.Group();
  const pose = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const one = new THREE.Vector3(1, 1, 1);
  const at = new THREE.Vector3();
  const many = (
    g: THREE.BufferGeometry,
    m: THREE.Material,
    list: Spot[],
    extra?: THREE.Matrix4,
  ) => {
    // By the block of ground they stand on, so that what is out of sight is not drawn.
    const blocks = new Map<string, Spot[]>();
    for (const p of list) {
      const key = `${Math.floor(p.x / BLOCK)},${Math.floor(p.z / BLOCK)}`;
      const here = blocks.get(key);
      if (here) here.push(p);
      else blocks.set(key, [p]);
    }
    return [...blocks.values()].map((here) => {
      const mesh = new THREE.InstancedMesh(g, m, here.length);
      here.forEach((p, i) => {
        pose.compose(at.set(p.x, town.ground(p.x, p.z), p.z), q.setFromAxisAngle(up, p.a), one);
        mesh.setMatrixAt(i, extra ? pose.multiply(extra) : pose);
      });
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      group.add(mesh);
      return { mesh, here };
    });
  };
  const mat = plain();
  // Pieces three metres long, running along z.
  const stone = mergeGeometries([
    block(0, 0.4, 0, 0.32, 1.5, 3.02, 0x716b5f),
    block(0, 1.18, 0, 0.42, 0.1, 3.02, 0x5c574e),
  ]);
  const plaster = mergeGeometries([
    block(0, 0.5, 0, 0.22, 1.9, 3.02, 0x8b8474),
    block(0, 1.48, 0, 0.34, 0.12, 3.02, 0x5b4238),
    block(0, 0.55, 1.4, 0.36, 2.1, 0.36, 0x827b6c),
  ]);
  const rail: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 15; i++)
    rail.push(block(0, 0.62, -1.4 + i * 0.2, 0.025, 1.05 + (i % 3) * 0.03, 0.09, 0x5a4f40));
  for (const y of [0.32, 0.92]) rail.push(block(0.03, y, 0, 0.04, 0.07, 3.02, 0x4c4336));
  rail.push(block(0.05, 0.45, 1.45, 0.09, 1.4, 0.09, 0x463d31));
  const wire: THREE.BufferGeometry[] = [block(0, 0.1, 0, 0.2, 0.5, 3.02, 0x7e7b73)];
  for (let i = 0; i < 25; i++)
    wire.push(block(0, 0.85, -1.45 + i * 0.12, 0.018, 1.05, 0.018, 0x39443c));
  for (const y of [0.45, 1.32]) wire.push(block(0, y, 0, 0.03, 0.04, 3.02, 0x39443c));
  const kinds = [stone, plaster, mergeGeometries(wire), mergeGeometries(rail)];
  kinds.forEach((g, i) =>
    many(
      g,
      mat,
      s.walls.filter((x) => x.kind === i),
    ),
  );

  const pole = new THREE.CylinderGeometry(0.05, 0.085, 7.4, 7);
  pole.deleteAttribute('uv');
  pole.translate(0, 3.6, 0);
  many(
    mergeGeometries(
      [
        tinted(pole, 0x4c5250),
        block(0.62, 7.3, 0, 1.3, 0.05, 0.05, 0x4c5250),
        block(1.25, 7.27, 0, 0.55, 0.1, 0.2, 0x7d807d),
        block(0, 0.1, 0, 0.26, 0.6, 0.26, 0x3f4442),
      ].map((g) => (g.index ? g.toNonIndexed() : g)) as THREE.BufferGeometry[],
    ),
    mat,
    s.lamps,
  );

  const gltf = await new GLTFLoader()
    .setMeshoptDecoder(MeshoptDecoder)
    .loadAsync(`${MODELS}car.glb`);
  gltf.scene.updateMatrixWorld(true);
  const turn = new THREE.Matrix4().makeRotationY(-Math.PI / 2);
  const tint = new THREE.Color();
  gltf.scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const m = o.material as THREE.MeshStandardMaterial;
    const cars = many(
      o.geometry as THREE.BufferGeometry,
      m,
      s.cars,
      new THREE.Matrix4().multiplyMatrices(turn, o.matrixWorld),
    );
    for (const { mesh, here } of cars) {
      // The body's shadow holds those of the wheels and lamps.
      mesh.castShadow = m.name === 'paint';
      if (m.name === 'paint') here.forEach((c, i) => mesh.setColorAt(i, tint.set(PAINT[c.kind])));
    }
  });
  return group;
}
