// What grows here in late November: bare limes and poplars by the river, fruit trees in the
// yards, spruce on the hills, dead grass along the edges.
import * as THREE from 'three/webgpu';
import {
  attribute,
  color,
  float,
  Fn,
  mix,
  normalLocal,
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
import { Crowd } from './crowd';
import { model, picture } from './models';
import type { Plots } from './plots';
import { LEAF, leafy, spray } from './leaves';
import { LAND, NEAR, WATER, WIDE, type Town } from './town';
import { season, snow } from './weather';
import { cell, type Ways } from './ways';

type F = THREE.Node<'float'>;

/** Trees this near the eye are drawn in full, as seen through a 30 degree lens. */
const FULL = 130;
/** and past this the woods are plain cones */
const PLAIN = 420;
/** how far their shadows matter */
const SHADE = 460;
/** and dead grass is a few pixels at most */
const BLADES = 260;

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
  plots: Plots,
): Promise<{
  group: THREE.Group;
  step(camera: THREE.PerspectiveCamera): void;
  /** Clears whatever grows where `on` says so, within r of a point. */
  cut(x: number, z: number, r: number, on: (x: number, z: number) => boolean): void;
}> {
  const [geos, twigs] = await Promise.all([model('trees'), picture('twigs', true)]);
  const leaf = spray();
  if (!season.snow) for (const [name, geo] of geos) geos.set(name, leafy(geo, name));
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

  const T = town.line(town.file.trees);
  for (let k = 0; k + 1 < T.length; k += 2) {
    plant(rnd() < 0.6 ? 'lime' : 'birch', T[k], T[k + 1], 0.9);
  }
  // Woods and copses.
  const { x: mx, z: mz } = town.mid;
  for (let z = mz - WIDE / 2; z < mz + WIDE / 2; z += 10.5)
    for (let x = mx - WIDE / 2; x < mx + WIDE / 2; x += 10.5) {
      const px = x + (rnd() - 0.5) * 9;
      const pz = z + (rnd() - 0.5) * 9;
      const k = town.kind(px, pz);
      if (k === LAND.wood) {
        if (rnd() < 0.88)
          plant(rnd() < 0.72 ? 'spruce' : rnd() < 0.6 ? 'birch' : 'lime', px, pz, 0.95, 1);
      } else if (k === LAND.grove) {
        if (rnd() < 0.72)
          plant(rnd() < 0.35 ? 'birch' : rnd() < 0.8 ? 'lime' : 'poplar', px, pz, 0.8, 1);
        for (let i = 0; i < 2; i++)
          plant('bush', px + rnd() * 8 - 4, pz + rnd() * 8 - 4, 1 + rnd() * 0.5, 1);
        // Where a man can hide in it, it looks it.
        if (season.snow)
          for (let i = 0; i < 2; i++)
            plant(rnd() < 0.7 ? 'bush' : 'spruce', px + rnd() * 9 - 4, pz + rnd() * 9 - 4, 0.75, 1);
      } else if (k === LAND.park && rnd() < 0.1) plant(rnd() < 0.7 ? 'lime' : 'birch', px, pz, 1);
      else if (k === LAND.meadow && rnd() < 0.03)
        plant(rnd() < 0.4 ? 'birch' : 'bush', px, pz, 0.9);
    }
  // Yards: some bushes and a tree or two behind each house, and what the plots have themselves.
  for (const h of town.houses) {
    if (h.style !== 1 && h.style !== 2) continue;
    for (let i = 0; i < 2; i++) {
      const s = rnd() < 0.5 ? -1 : 1;
      const l = (rnd() - 0.5) * 2 * (h.hl + 3);
      const o = s * (h.hw + 3.5 + rnd() * 7);
      const x = h.x + l * h.c - o * h.s;
      const z = h.z + l * h.s + o * h.c;
      const r = rnd();
      if (r < 0.14) plant('fruit', x, z, 1, 2);
      else if (r < 0.5) plant('bush', x, z, 1, 1.5);
      else if (r < 0.55) plant('birch', x, z, 0.8, 3);
      else if (r < 0.585) plant('spruce', x, z, 0.6, 3);
    }
  }
  for (const [kind, x, z, size] of plots.trees) plant(kind, x, z, size, 1);
  // The banks.
  for (let z = -NEAR; z < NEAR && town.file.river.length; z += 5)
    for (let x = -NEAR; x < NEAR; x += 5) {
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
  const look = (slots: THREE.Node<'vec4'>[]) => {
    const m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.95 });
    const part = varying(attribute<'float'>('_part', 'float'));
    const card = smoothstep(0.5, 0.6, part).mul(smoothstep(2.6, 2.5, part)) as F;
    const needle = smoothstep(1.5, 1.6, part).mul(smoothstep(2.6, 2.5, part)) as F;
    const birch = smoothstep(2.5, 2.6, part).mul(smoothstep(3.6, 3.5, part)) as F;
    const plain = smoothstep(3.5, 3.6, part).mul(smoothstep(4.6, 4.5, part)) as F;
    const leaves = smoothstep(4.5, 4.6, part) as F;
    const pic = texture(twigs, uv());
    const spread = texture(leaf, uv());
    // Each tree has turned as far as it has: most are still a dull green.
    const turned = varying(
      slots[0].x.mul(12.9898).add(slots[0].z.mul(78.233)).sin().mul(437.5).fract(),
    );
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
      const green = mix(color(0x3b4526), color(0x525a33), turned.mul(7.3).fract());
      const gone = mix(color(0x7a6a35), color(0x6e4a2a), turned.mul(5.1).fract());
      const hangs = mix(green, gone, smoothstep(0.62, 0.9, turned).mul(0.8))
        .mul(spread.r.mul(1.1).add(0.35))
        .mul(part.sub(LEAF).mul(0.85).add(0.32));
      const bare = mix(mix(mix(c, t, card), dark, plain), hangs, leaves);
      if (!season.snow) return bare;
      // On the needles by the handful, on twigs a dusting, and on whatever else looks up.
      const n = fbm(q.xz.mul(1.3).add(q.y.mul(1.9)));
      const lies = smoothstep(-0.35, 0.3, n).mul(
        needle.mul(0.8).add(plain.mul(0.62)).add(card.sub(needle).max(0).mul(0.42)),
      );
      return mix(bare, snow(n), lies);
    })();
    m.opacityNode = mix(
      mix(float(1), pic.a.mul(mix(float(0.62), float(1), needle)), card),
      spread.a.mul(1.15),
      leaves,
    );
    m.alphaTest = samples > 1 ? 0.12 : 0.4;
    m.alphaToCoverage = true;
    // Bare twigs throw almost no shadow; only what is nearly solid in the picture does.
    m.maskShadowNode = leaves
      .greaterThan(0.5)
      .select(spread.a.greaterThan(0.5), card.lessThan(0.5).or(pic.a.greaterThan(0.72)));
    m.normalNode = Fn(() => {
      const n = normalWorldGeometry;
      return transformNormalToView(mix(n, vec3(0.1, 1, 0.1), card.mul(0.75)).normalize());
    })();
    m.positionNode = Fn(() => {
      const p = stood(slots);
      const sway = time
        .mul(1.1)
        .add(slots[0].x.mul(1.7).add(slots[0].z))
        .sin()
        .mul(positionLocal.y.max(0).pow(1.5))
        .mul(0.0011);
      return p.add(vec3(sway, 0, sway.mul(0.6)));
    })();
    return m;
  };

  // Every kind of tree is a few long lists, filled each frame with the ones in view. One object
  // for each patch of ground cost more to hand to the graphics card than the trees to draw.
  interface Patch {
    x: number;
    z: number;
    data: Float32Array;
    full: boolean;
  }
  const stands: {
    patches: Patch[];
    size: number;
    reach: number;
    near: Crowd;
    /** the plain ones, those whose shadow matters and the rest */
    shady: Crowd | null;
    far: Crowd | null;
  }[] = [];
  for (const [name, l] of spots) {
    const geo = geos.get(name);
    if (!geo) throw new Error(`no tree called ${name}`);
    const wood = name === 'spruce_far';
    const rough = wood ? cones(geo) : geos.get(`${name}_far`);
    const size = wood ? 300 : name.endsWith('_far') ? 900 : 90;
    const patches = sorted(l, size).map((p) => ({ ...p, full: false }));
    const make = (g: THREE.BufferGeometry, cast: boolean, max = l.length / 5) => {
      const c = new Crowd(g, look, max, 2);
      c.mesh.castShadow = cast;
      c.mesh.receiveShadow = true;
      group.add(c.mesh);
      return c;
    };
    stands.push({
      patches,
      size,
      reach: wood ? PLAIN + 150 : FULL + 45,
      near: make(geo, !name.endsWith('_far')),
      shady: rough && !wood ? make(rough, true) : null,
      far: rough ? make(rough, false) : null,
    });
  }
  const grass = tufts(town, w, rnd);
  group.add(grass.crowd.mesh);
  const frustum = new THREE.Frustum();
  const ball = new THREE.Sphere();
  const was = new THREE.Matrix4();
  const lens = new THREE.Matrix4().makeScale(0, 0, 0);
  const mat = new THREE.Matrix4();
  return {
    group,
    cut(x, z, r, on) {
      for (const p of [...stands.flatMap((t) => t.patches), ...grass.patches]) {
        if (Math.abs(p.x - x) > r + 450 || Math.abs(p.z - z) > r + 450) continue;
        for (let i = 0; i < p.data.length; i += 8)
          if (on(p.data[i], p.data[i + 2])) p.data[i + 3] = 0;
      }
      lens.makeScale(0, 0, 0);
    },
    step(camera) {
      // While the eye rests there is nothing to choose again.
      if (camera.matrixWorld.equals(was) && camera.projectionMatrix.equals(lens)) return;
      was.copy(camera.matrixWorld);
      lens.copy(camera.projectionMatrix);
      const zoom = Math.tan((camera.fov * Math.PI) / 360) / Math.tan(Math.PI / 12);
      const e = camera.position;
      frustum.setFromProjectionMatrix(
        mat.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
        THREE.WebGPUCoordinateSystem,
      );
      const seen = (x: number, z: number, r: number) => {
        ball.center.set(x, 8, z);
        ball.radius = r;
        return frustum.intersectsSphere(ball);
      };
      for (const t of stands) {
        t.near.begin();
        t.shady?.begin();
        t.far?.begin();
        for (const c of t.patches) {
          const d = Math.hypot(c.x - e.x, e.y, c.z - e.z) * zoom;
          // A little slack, so that one on the edge does not flicker between the two.
          c.full = !t.far || d < (c.full ? t.reach + 13 : t.reach);
          const shade = d < SHADE && t.size < 100;
          // One just out of sight may still throw its shadow into the picture.
          if (!seen(c.x, c.z, t.size * 0.71 + (shade ? 45 : 18))) continue;
          ((c.full ? t.near : shade ? t.shady : t.far) ?? t.near).add(c.data);
        }
        t.near.end();
        t.shady?.end();
        t.far?.end();
      }
      grass.crowd.begin();
      for (const c of grass.patches)
        if (Math.hypot(c.x - e.x, e.y, c.z - e.z) * zoom < BLADES && seen(c.x, c.z, 45))
          grass.crowd.add(c.data);
      grass.crowd.end();
    },
  };
}

/** Where a plant stands: slot 0 is its place and size, slot 1 the way it is turned. */
function stood(slots: THREE.Node<'vec4'>[]) {
  const [a, b] = slots;
  const spin = (v: THREE.Node<'vec3'>) =>
    vec3(v.x.mul(b.x).add(v.z.mul(b.y)), v.y, v.z.mul(b.x).sub(v.x.mul(b.y)));
  normalLocal.assign(spin(normalLocal));
  return spin(positionLocal).mul(a.w).add(a.xyz);
}

/** Plants (x, y, z, turn, size) by the square of ground they stand on, as `stood` reads them. */
function sorted(l: readonly number[], size: number) {
  const parts = new Map<string, number[]>();
  for (let i = 0; i < l.length; i += 5) {
    const key = `${Math.floor(l[i] / size)},${Math.floor(l[i + 2] / size)}`;
    let p = parts.get(key);
    if (!p) parts.set(key, (p = []));
    p.push(l[i], l[i + 1], l[i + 2], l[i + 4], Math.cos(l[i + 3]), Math.sin(l[i + 3]), 0, 0);
  }
  return [...parts].map(([key, p]) => {
    const [i, j] = key.split(',').map(Number);
    return { x: (i + 0.5) * size, z: (j + 0.5) * size, data: new Float32Array(p) };
  });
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
function tufts(town: Town, w: Ways, rnd: () => number) {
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
  const look = (slots: THREE.Node<'vec4'>[]) => {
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
    m.positionNode = Fn(() => stood(slots))();
    return m;
  };
  const spots: number[] = [];
  const most = season.snow ? 120000 : 420000;
  for (let i = 0; i < most && spots.length < 260000 * 5; i++) {
    const x = (rnd() - 0.5) * 2 * NEAR;
    const z = (rnd() - 0.5) * 2 * NEAR;
    const k = town.kind(x, z);
    if (k === LAND.field || k === LAND.street || k === LAND.works || k === LAND.river) continue;
    const c = cell(x, z);
    if (w.road[c] || town.house[c] >= 0) continue;
    const y = town.ground(x, z);
    if (y < WATER + 0.25 || town.onBridge(x, z)) continue;
    if (k === LAND.yard && rnd() < 0.6) continue;
    spots.push(x, y, z, rnd() * 6.28, 0.7 + rnd() * 1.1);
  }
  // Only those near the eye are drawn.
  const crowd = new Crowd(g, look, 40000, 2);
  crowd.mesh.receiveShadow = true;
  crowd.mesh.name = 'tufts';
  return { crowd, patches: sorted(spots, 50) };
}
