// What the armies put up: every building of a kind in one draw, each piece let down into place as
// the work goes on. The models come from art/front.
import * as THREE from 'three/webgpu';
import {
  attribute,
  float,
  Fn,
  If,
  max,
  mix,
  normalLocal,
  normalWorldGeometry,
  positionGeometry,
  positionLocal,
  positionWorld,
  smoothstep,
  texture,
  uv,
  varying,
  vec3,
} from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { fbm } from '../client/noisetex';
import { Crowd, pack } from '../command/crowd';
import { trodden } from '../command/ground';
import { model, MODELS, picture } from '../command/models';
import { season, snow } from '../command/weather';
import { type Armies, type BuildingKind, BUILDS, laid } from './kinds';

type G = THREE.BufferGeometry;

const BUILT = `${MODELS}front/`;
/** near enough for the finest model, metres */
const CLOSE = 120;
/** the cloth of a flag takes the colour of its side */
const CLOTH = 1;

/** A pole and a flag, to say whose it is. */
function flag(h: number): G {
  const parts: G[] = [];
  const add = (g: G, col: number, cloth: number) => {
    const f = g.index ? g.toNonIndexed() : g;
    f.deleteAttribute('uv');
    const n = f.attributes.position.count;
    const c = new THREE.Color(col);
    const color = new Float32Array(n * 3);
    const extra = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      c.toArray(color, i * 3);
      extra[i * 4 + 1] = cloth;
    }
    f.setAttribute('color', new THREE.BufferAttribute(color, 3));
    f.setAttribute('extra', new THREE.BufferAttribute(extra, 4));
    parts.push(f);
  };
  const pole = new THREE.CylinderGeometry(0.04, 0.05, h + 1, 8);
  pole.translate(0, (h - 1) / 2, 0);
  add(pole, 0x3a3f3c, 0);
  const g = new THREE.PlaneGeometry(1.7, 1, 6, 1);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 3) * 0.12);
  g.translate(0.9, h - 0.6, 0);
  add(g, 0x888888, CLOTH);
  return mergeGeometries(parts);
}

/** Level ground for a building of half size 1 by 1, with its slopes: how far out a corner lies
 * beyond the size, in metres, is kept in `extra`. */
function bank(): G {
  const N = 48;
  // out of the size, down
  const rings = [
    [-1.2, 0],
    [0.1, -0.02],
    [1.3, -0.3],
    [3.2, -1.1],
    [6, -3],
  ];
  const pos: number[] = [0, 0, 0];
  const way: number[] = [0, 0, 0, 0];
  const nor: number[] = [0, 1, 0];
  const idx: number[] = [];
  rings.forEach(([out, down], j) => {
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      // A square with its corners rounded off.
      const k = 1 / (c ** 8 + s ** 8) ** (1 / 8);
      const rag =
        j < 1
          ? 0
          : (Math.sin(a * 5 + 1) + Math.sin(a * 11 + 3) * 0.7 + Math.sin(a * 17) * 0.4) * 0.22;
      pos.push(c * k, down, s * k);
      way.push(c * (out + rag), s * (out + rag), 0, 0);
      const up = j < 1 ? 1 : 0.93;
      const flat = Math.sqrt(1 - up * up);
      nor.push(c * flat, up, s * flat);
      const [me, next] = [1 + j * N + i, 1 + j * N + ((i + 1) % N)];
      if (j) idx.push(me - N, next - N, me, next - N, next, me);
      else idx.push(0, next, me);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('extra', new THREE.Float32BufferAttribute(way, 4));
  g.setIndex(idx);
  return g;
}

/** What a house was made of, which is what is left of it. */
export type Stuff = 'stone' | 'concrete' | 'wood' | 'steel';
/** in a heap: a piece in the colour of the walls it came from, or of the roof */
const OF_WALL = 1;
const OF_ROOF = 2;

/** Rubble in a unit square: chunks keep their size while the heap takes the size of the house. */
function heap(seed: number, stuff: Stuff): G {
  let a = seed;
  const rnd = () => {
    a = (Math.imul(a, 1103515245) + 12345) & 0x7fffffff;
    return a / 0x7fffffff;
  };
  const parts: G[] = [];
  const top = (x: number, z: number) =>
    Math.max(0, 1 - Math.max(Math.abs(x), Math.abs(z)) ** 2.2) *
    (0.62 + 0.38 * Math.sin(x * 5 + z * 7 + seed));
  const piece = (g: G, x: number, y: number, z: number, col: number, from = 0) => {
    const f = g.index ? g.toNonIndexed() : g;
    const n = f.attributes.position.count;
    const c = new THREE.Color(col).multiplyScalar(0.8 + rnd() * 0.4);
    const color = new Float32Array(n * 3);
    const extra = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      c.toArray(color, i * 3);
      extra.set([x, y, z, from], i * 4);
    }
    f.deleteAttribute('uv');
    f.setAttribute('color', new THREE.BufferAttribute(color, 3));
    f.setAttribute('extra', new THREE.BufferAttribute(extra, 4));
    parts.push(f);
  };
  // The mound itself.
  const m = new THREE.PlaneGeometry(2.16, 2.16, 14, 14);
  m.rotateX(-Math.PI / 2);
  const p = m.attributes.position;
  const flat = new THREE.BufferGeometry();
  const pos = new Float32Array(p.count * 3);
  flat.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  flat.setIndex(m.index);
  // The mound has no size of its own: all of it is in where its corners are.
  const g = flat.toNonIndexed();
  const at = m.toNonIndexed().attributes.position;
  const count = at.count;
  const color = new Float32Array(count * 3);
  const extra = new Float32Array(count * 4);
  const normal = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const x = at.getX(i);
    const z = at.getZ(i);
    extra.set([x, top(x, z) - 0.05, z, 0], i * 4);
    const e = 0.08;
    const n = new THREE.Vector3(
      (top(x - e, z) - top(x + e, z)) * 1.5,
      1,
      (top(x, z - e) - top(x, z + e)) * 1.5,
    );
    n.normalize().toArray(normal, i * 3);
    new THREE.Color(stuff === 'concrete' ? 0x6a6861 : 0x6b6054)
      .multiplyScalar(0.82 + rnd() * 0.3)
      .toArray(color, i * 3);
  }
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  g.setAttribute('color', new THREE.BufferAttribute(color, 3));
  g.setAttribute('extra', new THREE.BufferAttribute(extra, 4));
  parts.push(g);
  const spin = (b: G) =>
    b
      .rotateX((rnd() - 0.5) * 1.1)
      .rotateY(rnd() * 6.28)
      .rotateZ((rnd() - 0.5) * 1.1);
  const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z);
  /** how much of the heap is chunks of wall, slabs and beams; the rest came off the roof */
  const [chunks, slabs, beams] = {
    stone: [0.5, 0.64, 0.84],
    concrete: [0.42, 0.82, 0.97],
    wood: [0.12, 0.16, 0.8],
    steel: [0.24, 0.32, 0.6],
  }[stuff];
  for (let i = 0; i < 150; i++) {
    const x = (rnd() * 2 - 1) * 1.05;
    const z = (rnd() * 2 - 1) * 1.05;
    const y = top(x, z);
    const r = rnd();
    if (r < chunks) {
      const g = box(0.3 + rnd() * 0.8, 0.2 + rnd() * 0.4, 0.3 + rnd() * 0.5);
      // Broken plaster on one side of a chunk, what is behind it on the other.
      const inner = stuff === 'concrete' ? 0x85827a : 0x7a5140;
      if (rnd() < 0.55) piece(spin(g), x, y, z, 0xffffff, OF_WALL);
      else piece(spin(g), x, y, z, rnd() < 0.7 ? inner : 0x948b7a);
    } else if (r < slabs) {
      const g = box(1.2 + rnd() * 1.6, 0.24, 0.8 + rnd());
      const wall = stuff === 'concrete' && rnd() < 0.5;
      piece(spin(g), x, y, z, wall ? 0xffffff : 0x989282, wall ? OF_WALL : 0);
    } else if (r < beams) {
      if (stuff === 'concrete') {
        // Bent rods that stick up out of the slabs.
        const g = box(0.05, 0.9 + rnd() * 1.3, 0.05).translate(0, 0.5, 0);
        piece(g.rotateX((rnd() - 0.5) * 1.6).rotateY(rnd() * 6), x, y, z, 0x4e3a2e);
      } else if (stuff === 'steel')
        piece(spin(box(0.2, 0.3, 2.4 + rnd() * 3.4)), x, y, z, rnd() < 0.5 ? 0x5a3f33 : 0x4f5456);
      else piece(spin(box(0.16, 0.16, 2 + rnd() * 2.6)), x, y, z, 0x54432f);
    } else piece(spin(box(1.1 + rnd(), 0.08, 1 + rnd())), x, y, z, 0xffffff, OF_ROOF);
  }
  // Here and there a corner still stands.
  if (stuff === 'stone' || stuff === 'concrete')
    for (const [cx, cz] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      if (rnd() < 0.45) continue;
      let high = 1.7 + rnd() * 1.9;
      const thick = stuff === 'concrete' ? 0.2 : 0.38;
      for (const along of [0, 1]) {
        let h = high;
        for (let i = 0; i < 4 && h > 0.7; i++) {
          const g = along ? box(thick, h + 1, 0.75) : box(0.75, h + 1, thick);
          const off = -0.37 - i * 0.74;
          g.translate(along ? 0 : cx * off, h / 2 - 0.5, along ? cz * off : 0);
          piece(g, cx * 0.97, 0, cz * 0.97, 0xffffff, OF_WALL);
          h -= rnd() * 1.1;
        }
        high *= 0.6 + rnd() * 0.5;
      }
    }
  return mergeGeometries(parts);
}

/** the cloth of each army's flag, in the colours the map gives them */
const CLOTHS = [0x8c3b2c, 0x2f5b86, 0xa07a2a, 0x4c7647].map((c) => new THREE.Color(c));

/** Painted earth, stone and cloth; `side` colours the cloth of a flag. */
const skin = (side?: THREE.Node<'float'>) =>
  Fn(() => {
    const base = varying(attribute<'vec3'>('color', 'vec3')).toVar();
    const q = positionWorld;
    if (side) {
      const dyed = varying(attribute<'vec4'>('extra', 'vec4').y);
      let own: THREE.Node<'vec3'> = vec3(CLOTHS[0].r, CLOTHS[0].g, CLOTHS[0].b);
      for (let i = 1; i < CLOTHS.length; i++) {
        const { r, g, b } = CLOTHS[i];
        own = side.greaterThan(i - 0.5).select(vec3(r, g, b), own) as THREE.Node<'vec3'>;
      }
      base.assign(mix(base, own, dyed));
    }
    const grime = fbm(q.xz.mul(0.8).add(q.yy.mul(0.7)));
    const fine = fbm(q.xz.mul(3.1).add(q.yy.mul(2.3)));
    return base.mul(grime.mul(0.22).add(fine.mul(0.12)).add(0.96));
  })();

/** Where one stands: middle, height, and the way its front looks. */
export interface Put {
  kind: BuildingKind | 'sign' | 'pole';
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** work done, harm taken, 0 to 1 */
  done: number;
  hurt: number;
  side: number;
  /** not there yet, only shown where it would go: 1 it may, 2 it may not */
  ghost?: number;
  /** what is left of it */
  ruin?: boolean;
  /** which way the gun in a gun pit looks, turned from its front */
  aim?: number;
}
/** Trodden earth under a building, made level. */
export interface Pad {
  x: number;
  y: number;
  z: number;
  yaw: number;
  hw: number;
  hl: number;
}
export interface Heap {
  x: number;
  y: number;
  z: number;
  c: number;
  s: number;
  hl: number;
  hw: number;
  /** how high it lies when it has settled, and how far it has come, 0 to 1 */
  high: number;
  up: number;
  stuff: Stuff;
  /** colours of the walls and the roof it came from */
  wall: number;
  roof: number;
}

const shade = new THREE.Color();
/** A colour as one number, for the graphics card to take apart again. */
const bytes = (col: number) => {
  shade.set(col);
  const b = (v: number) => Math.round(v * 255);
  return b(shade.r) * 65536 + b(shade.g) * 256 + b(shade.b);
};

const turned = (a: THREE.Node<'vec4'>) => {
  const c = a.w.cos().toVar();
  const s = a.w.sin().toVar();
  return (v: THREE.Node<'vec3'>) =>
    vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s)));
};

export interface Marks {
  bunker: { slot: P3 };
  drones: { pads: P3[] };
  gunpit: { turret: P3; gun: P3; muzzle: P3 };
  mortars: { muzzles: P3[] };
}
type P3 = [number, number, number];

/** What the Rebels have a building of their own for (art/front/village.py). */
const VILLAGE: readonly BuildingKind[] = [
  'command',
  'depot',
  'barracks',
  'motors',
  'forward',
  'bunker',
];

/** Draws the buildings of these armies, and loads no others. */
export async function baseView(armies: Armies = ['regular', 'regular']) {
  const nameOf = (side: number, kind: BuildingKind) =>
    armies[side] === 'rebel' && VILLAGE.includes(kind) ? `rebel_${kind}` : kind;
  const group = new THREE.Group();
  const marks = (await (await fetch(`${BUILT}marks.json`)).json()) as Marks;

  const look =
    (map: THREE.Texture, nor: THREE.Texture | null, gun: P3 | null, ruin: boolean) =>
    (slots: THREE.Node<'vec4'>[]) => {
      const [a, b, t] = slots;
      const m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide });
      const extra = attribute<'vec4'>('extra', 'vec4');
      m.positionNode = Fn(() => {
        const p = positionLocal.toVar();
        const n = normalLocal.toVar();
        // Each piece is let down into its place when its turn in the work comes.
        const k = ruin ? float(1) : smoothstep(extra.z, extra.z.add(0.09), b.x.mul(1.1)).toVar();
        if (gun)
          If(extra.x.sub(1).abs().lessThan(0.5), () => {
            const c = t.x.cos().toVar();
            const s = t.x.sin().toVar();
            const swing = (v: THREE.Node<'vec3'>) =>
              vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s)));
            const o = vec3(...gun);
            p.assign(swing(p.sub(o)).add(o));
            n.assign(swing(n));
          });
        p.y.addAssign(k.oneMinus().mul(1.6));
        const turn = turned(a);
        normalLocal.assign(turn(n));
        return turn(p)
          .mul(k.greaterThan(0.001).select(float(1), float(0)))
          .add(a.xyz);
      })();
      const hurt = varying(b.y);
      const ghost = varying(b.w);
      const soot = varying(extra.z);
      /** the ground it stands on, which goes over into the ground about it */
      const floor = varying(extra.x.greaterThan(8.5).select(float(1), float(0)));
      m.colorNode = Fn(() => {
        const base = texture(map, uv()).rgb.toVar();
        const q = positionWorld;
        // Its picture keeps the shade of what stands on it.
        If(floor.greaterThan(0.5), () => {
          const mud = trodden(fbm(q.xz.mul(0.9)), fbm(q.xz.mul(0.13)));
          base.assign(mud.mul(base.g.div(0.083).clamp(0.25, 1.15)));
        });
        const f = fbm(q.xz.mul(0.8).add(q.yy.mul(0.7)));
        const char = mix(vec3(0.026, 0.023, 0.021), vec3(0.12, 0.095, 0.075), f.mul(0.5).add(0.5));
        // Roofs, sacks and crates that somebody has only half swept.
        if (season.snow)
          base.assign(
            mix(
              base,
              snow(f),
              smoothstep(0.5, 0.75, normalWorldGeometry.y)
                .mul(smoothstep(-0.9, 0, f))
                .mul(floor.mul(0.6).oneMinus())
                .mul(0.85),
            ),
          );
        if (ruin) base.assign(mix(base, char, soot.mul(0.92)));
        else {
          const burn = smoothstep(-0.35, 0.5, f.add(hurt.mul(1.5)).sub(0.7)).mul(hurt);
          base.assign(mix(base, char, burn.mul(0.85)));
          const no = ghost.greaterThan(1.5).select(float(1), float(0));
          const tint = mix(vec3(0.42, 0.62, 0.4), vec3(0.72, 0.2, 0.14), no);
          base.assign(mix(base, tint, ghost.greaterThan(0.5).select(float(0.72), float(0))));
        }
        return base;
      })();
      // A hair more: 95 can arrive as 94.9999, and would turn into bare metal.
      const rm = varying(extra.y).add(0.005);
      const rough = rm.floor().div(100).clamp(0.25, 1);
      m.roughnessNode = ruin ? mix(rough, float(0.95), soot) : rough;
      m.metalnessNode = ruin ? rm.fract().mul(soot.oneMinus()) : rm.fract();
      if (nor) m.normalMap = nor;
      return m;
    };

  interface Kind {
    near: Crowd;
    far: Crowd;
    ruin: Crowd;
  }
  const kinds = new Map<string, Kind>();
  const wanted = new Map<string, BuildingKind>();
  armies.forEach((army, side) => {
    for (const kind of ['command', ...BUILDS[army]] as const) wanted.set(nameOf(side, kind), kind);
  });
  await Promise.all(
    [...wanted].map(async ([name, kind]) => {
      const [near, far, ruin, map, nor] = await Promise.all([
        model(name, BUILT),
        model(`${name}_far`, BUILT),
        model(`${name}_ruin`, BUILT),
        picture(name, true, BUILT),
        picture(`${name}_n`, false, BUILT),
      ]);
      const [g, gf, gr] = [near, far, ruin].map((o) =>
        pack([...o.values()][0], ['_part', '_rm', '_step']),
      );
      const gun = kind === 'gunpit' ? marks.gunpit.turret : null;
      const many = laid(kind) ? 780 : 60;
      const crowd = (geo: G, n: THREE.Texture | null, max: number, lost: boolean) => {
        const c = new Crowd(geo, look(map, n, gun, lost), max, 3);
        c.mesh.castShadow = c.mesh.receiveShadow = true;
        c.mesh.name = name;
        group.add(c.mesh);
        return c;
      };
      const k = {
        near: crowd(g, nor, many, false),
        far: crowd(gf, null, many, false),
        ruin: crowd(gr, nor, many > 100 ? 120 : 40, true),
      };
      group.add(k.near.shadeWith(gf, look(map, null, gun, false)));
      kinds.set(name, k);
    }),
  );

  // Flags: on a house that has been taken over, and by each building.
  const cloth = (slots: THREE.Node<'vec4'>[]) => {
    const [a, b] = slots;
    const m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.9 });
    m.positionNode = Fn(() => {
      const turn = turned(a);
      normalLocal.assign(turn(normalLocal));
      return turn(positionLocal).add(a.xyz);
    })();
    m.colorNode = skin(varying(b.z));
    return m;
  };
  const flags = { sign: flag(3.8), pole: flag(6.4) };
  const poles = Object.fromEntries(
    Object.entries(flags).map(([k, g]) => {
      const c = new Crowd(g, cloth, 120, 2);
      c.mesh.geometry.setAttribute('color', g.getAttribute('color'));
      c.mesh.castShadow = c.mesh.receiveShadow = true;
      group.add(c.mesh);
      return [k, c];
    }),
  ) as Record<keyof typeof flags, Crowd>;

  // Earth thrown up to make the ground level: flat at the building's foot, then sloping off in a
  // ragged line until it meets the ground, which is painted the same there.
  const block = bank();
  const pads = new Crowd(
    block,
    (slots) => {
      const [a, b] = slots;
      const m = new THREE.MeshStandardNodeMaterial({ roughness: 1 });
      m.positionNode = Fn(() => {
        const turn = turned(a);
        normalLocal.assign(turn(normalLocal));
        const way = attribute<'vec4'>('extra', 'vec4');
        const p = vec3(
          positionLocal.x.mul(b.x).add(way.x),
          positionLocal.y,
          positionLocal.z.mul(b.y).add(way.y),
        );
        return turn(p).add(a.xyz);
      })();
      m.colorNode = Fn(() => {
        const q = positionWorld.xz;
        const small = fbm(q.mul(0.9));
        const c = trodden(small, fbm(q.mul(0.13))).mul(0.74);
        // Snow, trodden through to the earth here and there by the walls and whole down the slope.
        const down = smoothstep(0.02, 0.9, positionGeometry.y.negate());
        const left = small.mul(0.5).add(fbm(q.mul(0.17)));
        return season.snow
          ? mix(c, snow(small), max(smoothstep(-1.6, 0.2, left).mul(0.88), down))
          : c;
      })();
      return m;
    },
    90,
    2,
  );
  pads.mesh.receiveShadow = true;
  group.add(pads.mesh);

  const fallen = (slots: THREE.Node<'vec4'>[]) => {
    const [a, b, c] = slots;
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.95 });
    m.positionNode = Fn(() => {
      const mid = attribute<'vec4'>('extra', 'vec4').xyz;
      const p = vec3(mid.x.mul(b.x), mid.y.mul(b.z).mul(c.x), mid.z.mul(b.y)).add(
        positionLocal.mul(c.y),
      );
      const turn = (v: THREE.Node<'vec3'>) =>
        vec3(v.x.mul(a.w).sub(v.z.mul(b.w)), v.y, v.x.mul(b.w).add(v.z.mul(a.w)));
      normalLocal.assign(turn(normalLocal));
      return turn(p)
        .add(a.xyz)
        .sub(vec3(0, c.x.oneMinus().mul(1.2), 0));
    })();
    const own = Fn(() => {
      const from = attribute<'vec4'>('extra', 'vec4').w;
      const tint = (v: THREE.Node<'float'>) => {
        const n = v.add(0.5).floor();
        const byte = (k: number) => n.div(k).floor().mod(256).div(255);
        // Dust and soot dull whatever colour it had.
        return mix(vec3(byte(65536), byte(256), byte(1)), vec3(0.2, 0.18, 0.155), 0.38).mul(0.74);
      };
      const white = vec3(1, 1, 1);
      return from
        .greaterThan(OF_WALL + 0.5)
        .select(tint(c.w), from.greaterThan(OF_WALL - 0.5).select(tint(c.z), white));
    })();
    m.colorNode = skin().mul(varying(own));
    return m;
  };
  const piles: Record<Stuff, [number[], number]> = {
    stone: [[3, 11, 29], 420],
    concrete: [[7, 31], 260],
    wood: [[17], 240],
    steel: [[23], 160],
  };
  const heaped = {} as Record<Stuff, Crowd[]>;
  const pile = (seed: number, stuff: Stuff, most: number) => {
    const g = heap(seed, stuff);
    const c = new Crowd(g, fallen, most, 3);
    c.mesh.geometry.setAttribute('color', g.getAttribute('color'));
    c.mesh.castShadow = c.mesh.receiveShadow = true;
    group.add(c.mesh);
    return c;
  };
  for (const stuff of Object.keys(piles) as Stuff[])
    heaped[stuff] = piles[stuff][0].map((seed) => pile(seed, stuff, piles[stuff][1]));
  const heaps = Object.values(heaped).flat();
  const all = [...kinds.values()].flatMap((k) => [k.near, k.far, k.ruin]);
  all.push(poles.sign, poles.pole);
  const row = new Float32Array(12);
  return {
    group,
    marks,
    draw(
      list: readonly Put[],
      ruins: readonly Heap[],
      level: readonly Pad[],
      camera: THREE.PerspectiveCamera,
    ) {
      pads.begin();
      for (const o of level) {
        const k = pads.next();
        if (k >= 0) pads.data.set([o.x, o.y, o.z, o.yaw, o.hw, o.hl, 0, 0], k);
      }
      pads.end();
      for (const c of all) c.begin();
      const eye = camera.position;
      const one = (c: Crowd, o: Put, x: number, z: number) => {
        const k = c.next();
        if (k < 0) return;
        row.set([x, o.y, z, o.yaw, o.done, o.hurt, o.side, o.ghost ?? 0, o.aim ?? 0, 0, 0, 0]);
        c.data.set(c.vecs === 3 ? row : row.subarray(0, 8), k);
      };
      for (const o of list) {
        if (o.kind === 'sign' || o.kind === 'pole') {
          one(poles[o.kind], o, o.x, o.z);
          continue;
        }
        const k = kinds.get(nameOf(o.side, o.kind)) ?? kinds.get(o.kind)!;
        const d = Math.hypot(o.x - eye.x, o.y - eye.y, o.z - eye.z);
        const c = o.ruin ? k.ruin : d < CLOSE ? k.near : k.far;
        // A wall is three lengths of two metres.
        if (laid(o.kind as BuildingKind))
          for (const i of [-2, 0, 2])
            one(c, o, o.x + i * Math.cos(o.yaw), o.z - i * Math.sin(o.yaw));
        else one(c, o, o.x, o.z);
      }
      for (const c of all) c.end();
      for (const c of heaps) c.begin();
      ruins.forEach((o, i) => {
        const c = heaped[o.stuff][i % heaped[o.stuff].length];
        const k = c.next();
        const size = Math.min(1.7, 0.75 + Math.sqrt(o.hl * o.hw) * 0.07);
        if (k >= 0)
          c.data.set(
            [o.x, o.y, o.z, o.c, o.hl, o.hw, o.high, o.s, o.up, size, bytes(o.wall), bytes(o.roof)],
            k,
          );
      });
      for (const c of heaps) c.end();
    },
  };
}
