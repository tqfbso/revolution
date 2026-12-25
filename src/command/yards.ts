// Draws what plots.ts sets out round the houses: fences, hedges, woodpiles, washing, benches. Each
// sort is one list filled with the ones in view, like the trees. What a vehicle drives over, or a
// shell throws down, lies flat from then on; what a building of ours needs the ground of is gone.
import * as THREE from 'three/webgpu';
import {
  attribute,
  float,
  Fn,
  mix,
  normalLocal,
  normalWorldGeometry,
  positionLocal,
  positionWorld,
  varying,
  vec2,
  vec3,
} from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { fbm } from '../client/noisetex';
import { Crowd } from './crowd';
import { block, tinted } from './ground';
import type { Plots } from './plots';
import { type Town } from './town';
import { snowed } from './weather';

const PATCH = 70;
/** how far from the eye the small things are drawn, through a 30 degree lens; fences go on */
const SMALL = 330;
const FAR = 760;

const W = 0xffffff; // takes the colour of its copy
const box = (...a: Parameters<typeof block>) => block(...a).toNonIndexed();
/** One flat sheet, seen from both sides. */
const sheet = (
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  turn: number,
  col: number,
) => {
  const g = new THREE.PlaneGeometry(w, h);
  g.deleteAttribute('uv');
  g.rotateY(turn);
  g.translate(x, y, z);
  return tinted(g.toNonIndexed(), col);
};
const drum = (x: number, y: number, z: number, r: number, h: number, n: number, col: number) => {
  const g = new THREE.CylinderGeometry(r, r, h, n);
  g.deleteAttribute('uv');
  g.translate(x, y, z);
  return tinted(g.toNonIndexed(), col);
};
const SIDE = Math.PI / 2;

/** Two metres of fence run along z; everything stands on the ground at the origin. */
function shapes(): Record<string, THREE.BufferGeometry> {
  const all: Record<string, THREE.BufferGeometry[]> = {
    picket: [
      ...Array.from({ length: 9 }, (_, i) =>
        sheet(0, 0.5 + (i % 3) * 0.02, -0.89 + i * 0.222, 0.13, 1.1, SIDE, W),
      ),
      sheet(0.03, 0.3, 0, 2.02, 0.09, SIDE, 0xb0b0b0),
      sheet(0.03, 0.82, 0, 2.02, 0.09, SIDE, 0xb0b0b0),
      box(0.06, 0.4, 0.95, 0.1, 1.5, 0.1, 0xa0a0a0),
    ],
    boards: [
      ...Array.from({ length: 5 }, (_, i) =>
        box(
          0,
          0.72 + (i % 2) * 0.05,
          -0.8 + i * 0.4,
          0.05,
          1.75,
          0.385,
          [W, 0xd8d8d8, 0xeeeeee][i % 3],
        ),
      ),
      box(0.05, 0.7, 0.98, 0.12, 1.9, 0.12, 0xa8a8a8),
    ],
    wall: [
      box(0, 0.35, 0, 0.26, 1.7, 2.02, W),
      box(0, 1.24, 0, 0.38, 0.1, 2.02, 0x8a6a5a),
      box(0, 0.45, 0.92, 0.4, 1.9, 0.36, 0xe0e0e0),
    ],
    hedge: [box(0, 0.45, -0.5, 0.72, 1.5, 1.04, W), box(0.05, 0.5, 0.5, 0.8, 1.55, 1.04, 0xe0e0e0)],
    mesh: [
      sheet(0, 1.18, 0, 2.02, 0.05, SIDE, W),
      sheet(0, 0.85, 0, 2.02, 0.025, SIDE, W),
      sheet(0, 0.5, 0, 2.02, 0.025, SIDE, W),
      ...Array.from({ length: 5 }, (_, i) => sheet(0, 0.68, -0.8 + i * 0.4, 0.025, 1.05, SIDE, W)),
      box(0, 0.05, 0, 0.16, 0.4, 2.02, 0x9a9892),
      box(0, 0.6, 0.97, 0.07, 1.4, 0.07, 0xc0c0c0),
    ],
    panels: [
      box(0, 0.45, 0, 0.07, 1.7, 1.9, W),
      box(0, 1.34, 0, 0.12, 0.08, 1.9, 0xe8e8e8),
      box(0, 0.45, 0.98, 0.17, 1.95, 0.17, 0xd0d0d0),
    ],
    sheets: [
      ...Array.from({ length: 6 }, (_, i) =>
        sheet(
          i & 1 ? 0.03 : -0.03,
          0.8,
          -0.83 + i * 0.335,
          0.35,
          1.75,
          SIDE + (i & 1 ? 0.18 : -0.18),
          W,
        ),
      ),
      box(0.06, 0.7, 0.98, 0.08, 1.9, 0.08, 0x909090),
    ],
    greenhouse: [
      box(0, 0.75, 0, 2.3, 1.5, 3.8, 0x7f8a88),
      box(0, 1.72, 0, 1.5, 0.45, 3.8, 0x939d9b),
      ...[-1.9, -0.63, 0.63, 1.9].map((z) => box(0, 0.95, z, 2.36, 1.9, 0.07, 0xb9bab5)),
    ],
    woodpile: [
      ...[0.18, 0.5, 0.82].map((y, i) =>
        box(0, y, 0, 0.7 - i * 0.03, 0.3, 2.3 - i * 0.12, [0x7a5f43, 0x8a6e4f, 0x6b523a][i]),
      ),
      box(0, 1.04, 0, 0.95, 0.05, 2.4, 0x5a5550),
    ],
    laundry: [
      box(0, 1, -1.8, 0.08, 2.1, 0.08, 0x6a6258),
      box(0, 1, 1.8, 0.08, 2.1, 0.08, 0x6a6258),
      sheet(0, 1.95, 0, 3.6, 0.02, SIDE, 0x808080),
      sheet(0, 1.45, -1.05, 1, 1, SIDE, W),
      sheet(0, 1.6, 0, 0.55, 0.7, SIDE, 0xb9b6ac),
      sheet(0, 1.42, 0.95, 0.95, 1.05, SIDE, 0xc8c4ba),
    ],
    doghouse: [box(0, 0.35, 0, 0.8, 0.8, 1, W), box(0, 0.8, 0, 1, 0.1, 1.2, 0x5a4a42)],
    barrel: [drum(0, 0.42, 0, 0.3, 0.9, 8, W)],
    well: [
      drum(0, 0.4, 0, 0.62, 0.9, 10, 0x807a6e),
      box(0.6, 1, 0, 0.1, 2.1, 0.1, 0x5b4a38),
      box(-0.6, 1, 0, 0.1, 2.1, 0.1, 0x5b4a38),
      box(0, 2.05, 0, 1.7, 0.1, 1.3, 0x6e4636),
    ],
    swing: [
      ...[-1.2, 1.2].flatMap((z) => [
        sheet(0.35, 1, z, 0.09, 2.2, 0, W),
        sheet(-0.35, 1, z, 0.09, 2.2, 0, W),
      ]),
      box(0, 2.1, 0, 0.08, 0.08, 2.5, W),
      box(0, 0.5, -0.45, 0.25, 0.05, 0.5, 0x6e4636),
      box(0.12, 0.55, 0.5, 0.25, 0.05, 0.5, 0x6e4636),
    ],
    table: [
      box(0, 0.72, 0, 0.8, 0.06, 1.7, 0x7a6850),
      box(0, 0.35, 0, 0.5, 0.7, 0.1, 0x5f5140),
      box(0.68, 0.44, 0, 0.28, 0.05, 1.7, 0x7a6850),
      box(-0.68, 0.44, 0, 0.28, 0.05, 1.7, 0x7a6850),
    ],
    trailer: [
      box(0, 0.75, 0, 1.5, 0.5, 2.4, W),
      box(0, 1.02, 0, 1.36, 0.1, 2.2, 0x4c463e),
      box(0.8, 0.32, 0, 0.18, 0.62, 0.62, 0x26262a),
      box(-0.8, 0.32, 0, 0.18, 0.62, 0.62, 0x26262a),
      box(0, 0.5, 1.7, 0.08, 0.08, 1.1, 0x4a4c4c),
    ],
    hive: [box(0, 0.5, 0, 0.5, 0.75, 0.5, W), box(0, 0.92, 0, 0.6, 0.08, 0.6, 0x7a7c78)],
    bin: [box(0, 0.5, 0, 0.58, 1, 0.6, W), box(0, 1.03, 0, 0.64, 0.08, 0.66, 0xb0b0b0)],
    hut: [
      box(0, 0.95, 0, 1.9, 1.9, 2.4, W),
      box(0, 1.95, 0, 2.3, 0.12, 2.8, 0x5c5a56),
      box(0.97, 0.85, 0.4, 0.05, 1.6, 0.75, 0x7a7a7a),
    ],
    stall: [
      ...[-1.4, 1.4].flatMap((z) => [
        box(0.8, 1.05, z, 0.07, 2.1, 0.07, 0x6a6258),
        box(-0.8, 1.05, z, 0.07, 2.1, 0.07, 0x6a6258),
      ]),
      box(0.35, 0.5, 0, 0.8, 0.9, 2.7, 0x7a6850),
      box(0.45, 2.18, 0, 1.3, 0.09, 3.3, W),
      box(-0.6, 2.28, 0, 1.1, 0.09, 3.3, 0xe4e4e4),
    ],
    column: [
      drum(0, 0.15, 0, 3, 0.4, 8, 0x8b867b),
      drum(0, 0.5, 0, 2.1, 0.4, 8, 0x958f83),
      box(0, 1.5, 0, 1.5, 1.8, 1.5, 0x8d877b),
      drum(0, 4.4, 0, 0.42, 4.4, 8, 0x9a9488),
      box(0, 6.7, 0, 1, 0.3, 1, 0x8d877b),
      box(0, 7.5, 0, 0.55, 1.5, 0.45, 0x55605a),
    ],
    bench: [
      box(0, 0.44, 0, 0.45, 0.06, 1.8, 0x74593c),
      box(-0.2, 0.75, 0, 0.05, 0.3, 1.8, 0x74593c),
      box(0, 0.2, 0.7, 0.42, 0.45, 0.1, 0x7f7c74),
      box(0, 0.2, -0.7, 0.42, 0.45, 0.1, 0x7f7c74),
    ],
  };
  return Object.fromEntries(Object.entries(all).map(([k, l]) => [k, mergeGeometries(l)]));
}

const FENCES = new Set([
  'picket',
  'boards',
  'wall',
  'hedge',
  'mesh',
  'panels',
  'sheets',
  'hut',
  'stall',
  'column',
]);

export interface Yards {
  group: THREE.Group;
  step(camera: THREE.PerspectiveCamera): void;
  /** Takes away whatever stands where `on` says so, within r of a point. */
  cut(x: number, z: number, r: number, on: (x: number, z: number) => boolean): void;
  /** Lays flat whatever stands within r of a point. */
  crush(x: number, z: number, r: number): void;
}

/** What a copy carries: its place and colour, then the way it is turned, its length and how far it
 * has been laid over. */
function material(slots: THREE.Node<'vec4'>[]): THREE.Material {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.92, side: THREE.DoubleSide });
  const [a, b] = slots;
  const tint = vec3(a.w.div(65536).floor(), a.w.div(256).floor().mod(256), a.w.mod(256)).div(255);
  // The colours come as the eye sees them; the light works with their squares, near enough.
  const own = varying(attribute<'vec3'>('color', 'vec3').mul(tint.mul(tint)));
  m.colorNode = Fn(() => {
    const q = positionWorld;
    const streak = fbm(vec2(q.x.add(q.z).mul(1.7), q.y.mul(0.35)));
    const grime = fbm(q.xz.mul(1.4).add(q.y.mul(1.1)));
    return own
      .mul(streak.mul(0.2).add(0.95))
      .mul(grime.mul(0.24).add(1))
      .mul(normalWorldGeometry.y.clamp(0, 1).mul(0.12).add(0.94));
  })();
  m.positionNode = Fn(() => {
    const spin = (v: THREE.Node<'vec3'>) =>
      vec3(v.x.mul(b.x).add(v.z.mul(b.y)), v.y, v.z.mul(b.x).sub(v.x.mul(b.y)));
    normalLocal.assign(spin(normalLocal));
    const p = positionLocal;
    const flat = b.w;
    const over = vec3(
      p.x.add(p.y.mul(flat)),
      mix(p.y, p.y.mul(0.04).add(p.x.mul(0.4)).add(0.07), flat),
      p.z.mul(b.z),
    );
    return spin(over).add(a.xyz);
  })();
  snowed(m, float(0.9));
  return m;
}

export function yards(town: Town, plots: Plots): Yards {
  const group = new THREE.Group();
  const geos = shapes();
  interface Patch {
    x: number;
    z: number;
    data: Float32Array;
  }
  const lists = new Map<string, Map<string, number[]>>();
  const c = new THREE.Color();
  for (const t of plots.things) {
    let byPatch = lists.get(t.kind);
    if (!byPatch) lists.set(t.kind, (byPatch = new Map()));
    const key = `${Math.floor(t.x / PATCH)},${Math.floor(t.z / PATCH)}`;
    let l = byPatch.get(key);
    if (!l) byPatch.set(key, (l = []));
    l.push(
      t.x,
      town.ground(t.x, t.z),
      t.z,
      c.set(t.tint).getHex(),
      Math.cos(t.a),
      Math.sin(t.a),
      t.long,
      0,
    );
  }
  const kinds: { patches: Patch[]; reach: number; crowd: Crowd }[] = [];
  /** by squares of 4 m: which numbers belong to what stands there */
  const CELL = 4;
  const by = new Map<number, [Float32Array, number][]>();
  const spot = (x: number, z: number) =>
    Math.floor(x / CELL) + 4096 + (Math.floor(z / CELL) + 4096) * 8192;
  for (const [kind, byPatch] of lists) {
    let n = 0;
    const patches = [...byPatch].map(([key, l]) => {
      const [i, j] = key.split(',').map(Number);
      const data = new Float32Array(l);
      for (let k = 0; k < data.length; k += 8) {
        const s = spot(data[k], data[k + 2]);
        const list = by.get(s);
        if (list) list.push([data, k]);
        else by.set(s, [[data, k]]);
      }
      n += l.length / 8;
      return { x: (i + 0.5) * PATCH, z: (j + 0.5) * PATCH, data };
    });
    const crowd = new Crowd(geos[kind], material, n, 2);
    crowd.mesh.castShadow = crowd.mesh.receiveShadow = true;
    group.add(crowd.mesh);
    kinds.push({ patches, reach: FENCES.has(kind) ? FAR : SMALL, crowd });
  }
  const was = new THREE.Matrix4();
  const lens = new THREE.Matrix4().makeScale(0, 0, 0);
  const frustum = new THREE.Frustum();
  const ball = new THREE.Sphere();
  const mat = new THREE.Matrix4();
  const each = (x: number, z: number, r: number, f: (d: Float32Array, k: number) => void) => {
    for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++)
      for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++)
        for (const [d, k] of by.get(i + 4096 + (j + 4096) * 8192) ?? [])
          if ((d[k] - x) ** 2 + (d[k + 2] - z) ** 2 < r * r) f(d, k);
  };
  let stale = true;
  return {
    group,
    cut(x, z, r, on) {
      each(x, z, r + 2, (d, k) => {
        if (!on(d[k], d[k + 2])) return;
        d[k + 1] = -500;
        stale = true;
      });
    },
    crush(x, z, r) {
      each(x, z, r, (d, k) => {
        if (d[k + 7]) return;
        d[k + 7] = 1;
        stale = true;
      });
    },
    step(camera) {
      if (!stale && camera.matrixWorld.equals(was) && camera.projectionMatrix.equals(lens)) return;
      stale = false;
      was.copy(camera.matrixWorld);
      lens.copy(camera.projectionMatrix);
      const zoom = Math.tan((camera.fov * Math.PI) / 360) / Math.tan(Math.PI / 12);
      const e = camera.position;
      frustum.setFromProjectionMatrix(
        mat.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
        THREE.WebGPUCoordinateSystem,
      );
      for (const { patches, reach, crowd } of kinds) {
        crowd.begin();
        for (const p of patches) {
          if (Math.hypot(p.x - e.x, e.y - town.ground(p.x, p.z), p.z - e.z) * zoom > reach)
            continue;
          ball.center.set(p.x, town.ground(p.x, p.z), p.z);
          ball.radius = PATCH * 0.72 + 4;
          if (frustum.intersectsSphere(ball)) crowd.add(p.data);
        }
        crowd.end();
      }
    },
  };
}
