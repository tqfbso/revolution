// What grows here in late November: bare limes and poplars by the river, fruit trees in the
// yards, spruce on the hills, dead grass along the edges.
import * as THREE from 'three/webgpu';
import {
  attribute,
  color,
  float,
  Fn,
  instanceIndex,
  mix,
  normalWorldGeometry,
  positionLocal,
  positionWorld,
  smoothstep,
  texture,
  time,
  transformNormalToView,
  uv,
  varying,
  vec3,
} from 'three/tsl';
import { fbm } from '../client/noisetex';
import { model, picture } from './models';
import { LAND, NEAR, WATER, type Town } from './town';
import { cell, type Ways } from './ways';

type F = THREE.Node<'float'>;

/** Trees this near the eye are drawn in full, as seen through a 30 degree lens. */
const FULL = 130;
/** and past this the woods are plain cones */
const PLAIN = 420;
/** how far their shadows matter */
const SHADE = 460;

function dice(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export async function greenery(
  town: Town,
  w: Ways,
  samples: number,
): Promise<{ group: THREE.Group; step(camera: THREE.PerspectiveCamera): void }> {
  const [geos, twigs] = await Promise.all([model('trees'), picture('twigs', true)]);
  const group = new THREE.Group();
  const spots = new Map<string, number[]>();
  const rnd = dice(7);
  const free = (x: number, z: number, room: number) => {
    if (town.ground(x, z) < WATER + 0.9 || town.onBridge(x, z, 3)) return false;
    if (Math.abs(x) > NEAR - 4 || Math.abs(z) > NEAR - 4) return true;
    for (const [a, b] of [
      [0, 0],
      [room, 0],
      [-room, 0],
      [0, room],
      [0, -room],
    ]) {
      const k = cell(x + a, z + b);
      if (w.road[k] || town.house[k] >= 0) return false;
    }
    return true;
  };
  const plant = (sp: string, x: number, z: number, size = 1, room = 2) => {
    if (!free(x, z, room)) return;
    // Out past where the eye can go they are never seen from close by.
    const near = Math.abs(x) < NEAR + 60 && Math.abs(z) < NEAR + 60;
    const key = near || sp === 'bush' ? sp : `${sp}_far`;
    let l = spots.get(key);
    if (!l) spots.set(key, (l = []));
    l.push(x, town.ground(x, z) - 0.05, z, rnd() * 6.283, size * (0.8 + rnd() * 0.42));
  };

  const T = town.file.trees;
  for (let k = 0; k + 1 < T.length; k += 2) {
    const x = (T[k] / 4 - 1062) * 2;
    const z = (T[k + 1] / 4 - 1112) * 2;
    plant(rnd() < 0.6 ? 'lime' : 'birch', x, z, 0.9);
  }
  // Woods and copses.
  for (let z = -2300; z < 1900; z += 10.5)
    for (let x = -2150; x < 1950; x += 10.5) {
      const px = x + (rnd() - 0.5) * 9;
      const pz = z + (rnd() - 0.5) * 9;
      const k = town.kind(px, pz);
      if (k === LAND.wood) {
        if (rnd() < 0.88)
          plant(rnd() < 0.72 ? 'spruce' : rnd() < 0.6 ? 'birch' : 'lime', px, pz, 0.95, 1);
      } else if (k === LAND.grove) {
        if (rnd() < 0.6)
          plant(rnd() < 0.35 ? 'birch' : rnd() < 0.7 ? 'lime' : 'poplar', px, pz, 0.85, 1);
        else plant('bush', px, pz, 1.1, 1);
      } else if (k === LAND.park && rnd() < 0.1) plant(rnd() < 0.7 ? 'lime' : 'birch', px, pz, 1);
      else if (k === LAND.meadow && rnd() < 0.015) plant('birch', px, pz, 0.9);
    }
  // Yards: a fruit tree or two and some bushes behind each house.
  for (const h of town.houses) {
    if (h.style !== 1 && h.style !== 2) continue;
    for (let i = 0; i < 2; i++) {
      const s = rnd() < 0.5 ? -1 : 1;
      const l = (rnd() - 0.5) * 2 * (h.hl + 3);
      const o = s * (h.hw + 3.5 + rnd() * 7);
      const x = h.x + l * h.c - o * h.s;
      const z = h.z + l * h.s + o * h.c;
      const r = rnd();
      if (r < 0.34) plant('fruit', x, z, 1, 2);
      else if (r < 0.5) plant('bush', x, z, 1, 1.5);
      else if (r < 0.55) plant('birch', x, z, 0.8, 3);
      else if (r < 0.585) plant('spruce', x, z, 0.6, 3);
    }
  }
  // The banks.
  for (let z = -900; z < 900; z += 5)
    for (let x = -900; x < 900; x += 5) {
      const px = x + (rnd() - 0.5) * 5;
      const pz = z + (rnd() - 0.5) * 5;
      const g = town.ground(px, pz);
      if (g < WATER + 0.9 || g > WATER + 4.2) continue;
      const k = town.kind(px, pz);
      if (k === LAND.field || k === LAND.street) continue;
      const wet =
        town.ground(px + 14, pz) < WATER ||
        town.ground(px - 14, pz) < WATER ||
        town.ground(px, pz + 14) < WATER ||
        town.ground(px, pz - 14) < WATER;
      if (!wet) continue;
      const r = rnd();
      if (r < 0.1) plant('poplar', px, pz, 0.8, 3);
      else if (r < 0.2) plant(r < 0.15 ? 'lime' : 'birch', px, pz, 0.8, 3);
      else if (r < 0.4) plant('bush', px, pz, 1.1, 1);
    }

  // ---- how it looks
  const m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.95 });
  const part = varying(attribute<'float'>('_part', 'float'));
  const card = smoothstep(0.5, 0.6, part).mul(smoothstep(2.6, 2.5, part)) as F;
  const needle = smoothstep(1.5, 1.6, part).mul(smoothstep(2.6, 2.5, part)) as F;
  const birch = smoothstep(2.5, 2.6, part).mul(smoothstep(3.6, 3.5, part)) as F;
  const plain = smoothstep(3.5, 3.6, part) as F;
  const pic = texture(twigs, uv());
  m.colorNode = Fn(() => {
    const q = positionWorld;
    const bark = mix(
      color(0x4b443b),
      color(0x5f5a50),
      fbm(vec3(q.x.add(q.z).mul(6), q.y.mul(0.9), 0).xy)
        .mul(0.5)
        .add(0.5),
    );
    const moss = smoothstep(0.1, 0.7, fbm(q.xz.mul(0.7).add(q.y.mul(0.5)))).mul(0.45);
    const white = mix(
      color(0xa19d93),
      color(0x2e2b28),
      smoothstep(0.25, 0.5, fbm(vec3(q.x.add(q.z).mul(1.5), q.y.mul(5), 0).xy)),
    );
    const c = mix(mix(bark, color(0x4f5438), moss), white, birch);
    const t = mix(pic.rgb.mul(vec3(1.05, 1.0, 0.98)), pic.rgb.mul(0.8), needle);
    const dark = mix(
      color(0x20261b),
      color(0x323a28),
      fbm(q.xz.mul(0.4).add(q.y.mul(0.9))).add(0.5),
    );
    return mix(mix(c, t, card), dark, plain);
  })();
  m.opacityNode = mix(float(1), pic.a.mul(mix(float(0.62), float(1), needle)), card);
  m.alphaTest = samples > 1 ? 0.12 : 0.4;
  m.alphaToCoverage = true;
  // Bare twigs throw almost no shadow; only what is nearly solid in the picture does.
  m.maskShadowNode = card.lessThan(0.5).or(pic.a.greaterThan(0.72));
  m.normalNode = Fn(() => {
    const n = normalWorldGeometry;
    return transformNormalToView(mix(n, vec3(0.1, 1, 0.1), card.mul(0.75)).normalize());
  })();
  m.positionNode = Fn(() => {
    const p = positionLocal;
    const sway = time
      .mul(1.1)
      .add(float(instanceIndex).mul(1.7))
      .sin()
      .mul(p.y.max(0).pow(1.5))
      .mul(0.0011);
    return p.add(vec3(sway, 0, sway.mul(0.6)));
  })();

  const mat4 = new THREE.Matrix4();
  const e = new THREE.Euler();
  const qn = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const v = new THREE.Vector3();
  const cells: { near: THREE.Mesh; far: THREE.Mesh; x: number; z: number; full: number }[] = [];
  for (const [name, l] of spots) {
    const geo = geos.get(name);
    if (!geo) throw new Error(`no tree called ${name}`);
    const wood = name === 'spruce_far';
    const rough = wood ? cones(geo) : geos.get(`${name}_far`);
    // Split by place so a view draws only what it can see.
    const parts = new Map<string, number[]>();
    const size = wood ? 300 : name.endsWith('_far') ? 900 : 90;
    for (let i = 0; i < l.length; i += 5) {
      const key = `${Math.floor(l[i] / size)},${Math.floor(l[i + 2] / size)}`;
      let p = parts.get(key);
      if (!p) parts.set(key, (p = []));
      p.push(i);
    }
    for (const [key, p] of parts) {
      const mesh = new THREE.InstancedMesh(geo, m, p.length);
      p.forEach((i, k) => {
        mat4.compose(
          v.set(l[i], l[i + 1], l[i + 2]),
          qn.setFromEuler(e.set(0, l[i + 3], 0)),
          s.setScalar(l[i + 4]),
        );
        mesh.setMatrixAt(k, mat4);
      });
      mesh.computeBoundingSphere();
      mesh.castShadow = !name.endsWith('_far');
      mesh.receiveShadow = true;
      group.add(mesh);
      if (!rough) continue;
      const far = new THREE.InstancedMesh(rough, m, p.length);
      far.instanceMatrix = mesh.instanceMatrix;
      far.computeBoundingSphere();
      far.receiveShadow = true;
      group.add(far);
      const [i, j] = key.split(',').map(Number);
      cells.push({
        near: mesh,
        far,
        x: (i + 0.5) * size,
        z: (j + 0.5) * size,
        full: wood ? PLAIN + 150 : FULL + 45,
      });
    }
  }
  group.add(tufts(town, w, rnd));
  return {
    group,
    step(camera) {
      const zoom = Math.tan((camera.fov * Math.PI) / 360) / Math.tan(Math.PI / 12);
      const e = camera.position;
      for (const c of cells) {
        const d = Math.hypot(c.x - e.x, e.y, c.z - e.z) * zoom;
        // A little slack, so that one on the edge does not flicker between the two.
        const full = d < (c.near.visible ? c.full + 13 : c.full);
        c.near.visible = full;
        c.far.visible = !full;
        c.far.castShadow = d < SHADE && c.full < PLAIN;
      }
    },
  };
}

/** A spruce seen from half a kilometre: three cones as big as the real thing. */
function cones(like: THREE.BufferGeometry): THREE.BufferGeometry {
  like.computeBoundingBox();
  const { max } = like.boundingBox!;
  const pos: number[] = [];
  const nor: number[] = [];
  const wide = Math.min(max.x, max.z) * 0.86;
  for (const [y0, y1, w] of [
    [0.1, 0.55, 1],
    [0.36, 0.8, 0.7],
    [0.62, 1, 0.42],
  ])
    for (let i = 0; i < 6; i++) {
      const at = (k: number) => [
        Math.sin((k / 6) * 6.2832) * w * wide,
        Math.cos((k / 6) * 6.2832) * w * wide,
      ];
      const [ax, az] = at(i);
      const [bx, bz] = at(i + 1);
      pos.push(ax, y0 * max.y, az, bx, y0 * max.y, bz, 0, y1 * max.y, 0);
      for (const [x, z] of [
        [ax, az],
        [bx, bz],
        [ax + bx, az + bz],
      ]) {
        const l = Math.hypot(x, z) * 1.2;
        nor.push(x / l, 0.55, z / l);
      }
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  g.setAttribute(
    '_part',
    new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3).fill(4), 1),
  );
  return g;
}

/** Dead grass standing where nobody mows. */
function tufts(town: Town, w: Ways, rnd: () => number): THREE.Object3D {
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i < 9; i++) {
    const a = rnd() * 6.28;
    const r = rnd() * 0.28;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const b = rnd() * 6.28;
    const h = 0.22 + rnd() * 0.42;
    const o = pos.length / 3;
    const lx = Math.cos(b) * 0.16 * h * 2;
    const lz = Math.sin(b) * 0.16 * h * 2;
    const t = 0.022;
    pos.push(
      x - Math.sin(b) * t,
      -0.05,
      z + Math.cos(b) * t,
      x + Math.sin(b) * t,
      -0.05,
      z - Math.cos(b) * t,
      x + lx,
      h,
      z + lz,
    );
    idx.push(o, o + 1, o + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute(
    'normal',
    new THREE.Float32BufferAttribute(
      new Float32Array(pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)),
      3,
    ),
  );
  g.setIndex(idx);
  const m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 1 });
  m.colorNode = Fn(() => {
    const k = varying(attribute<'vec3'>('position', 'vec3')).y;
    const c = mix(
      color(0x625d49),
      color(0x857b60),
      fbm(positionWorld.xz.mul(0.35)).mul(0.6).add(0.5).clamp(0, 1),
    );
    return c.mul(smoothstep(-0.1, 0.45, k).mul(0.7).add(0.4));
  })();
  m.normalNode = transformNormalToView(vec3(0, 1, 0));
  const spots: number[] = [];
  for (let i = 0; i < 90000 && spots.length < 34000 * 3; i++) {
    const x = (rnd() - 0.5) * 800;
    const z = (rnd() - 0.5) * 800 - 40;
    const k = town.kind(x, z);
    if (k === LAND.field || k === LAND.street || k === LAND.works || k === LAND.river) continue;
    const c = cell(x, z);
    if (w.road[c] || town.house[c] >= 0) continue;
    const y = town.ground(x, z);
    if (y < WATER + 0.25 || town.onBridge(x, z)) continue;
    if (k === LAND.yard && rnd() < 0.6) continue;
    spots.push(x, y, z);
  }
  const group = new THREE.Group();
  const by = new Map<string, number[]>();
  for (let i = 0; i < spots.length; i += 3) {
    const key = `${Math.floor(spots[i] / 100)},${Math.floor(spots[i + 2] / 100)}`;
    let p = by.get(key);
    if (!p) by.set(key, (p = []));
    p.push(i);
  }
  const mat = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  for (const p of by.values()) {
    const mesh = new THREE.InstancedMesh(g, m, p.length);
    p.forEach((i, k) => {
      const sz = 0.7 + rnd() * 1.1;
      mat.compose(
        new THREE.Vector3(spots[i], spots[i + 1], spots[i + 2]),
        q.setFromAxisAngle(up, rnd() * 6.28),
        new THREE.Vector3(sz, sz, sz),
      );
      mesh.setMatrixAt(k, mat);
    });
    mesh.computeBoundingSphere();
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  group.name = 'tufts';
  return group;
}
