// Smoke, dust, fire, tracers, flashes and flying earth. The smoke is a set of photographs of a
// simulated cloud lit from six sides (art/command/smoke.py), mixed by where the sun stands, so it
// darkens on the side away from it like the real thing.
import * as THREE from 'three/webgpu';
import {
  cameraPosition,
  clamp,
  cross,
  float,
  Fn,
  mix,
  normalize,
  positionGeometry,
  positionWorld,
  smoothstep,
  texture,
  uniform,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { Crowd } from './crowd';
import { airAt, SUN } from './light';
import { picture } from './models';
import { season } from './weather';

type F = THREE.Node<'float'>;
type V3 = THREE.Node<'vec3'>;

interface Puff {
  sheet: 0 | 1 | 2;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  grow: number;
  age: number;
  life: number;
  turn: number;
  spin: number;
  /** seconds for the pictures to run through; fire repeats */
  roll: number;
  start: number;
  alpha: number;
  r: number;
  g: number;
  b: number;
  heat: number;
  /** the ground under it */
  floor: number;
  d: number;
  gun: boolean;
}
interface Streak {
  x: number;
  y: number;
  z: number;
  dx: number;
  dy: number;
  dz: number;
  speed: number;
  left: number;
  gone: number;
  len: number;
  wide: number;
  tint: number;
}
interface Flash {
  x: number;
  y: number;
  z: number;
  dx: number;
  dy: number;
  dz: number;
  size: number;
  age: number;
  life: number;
  round: number;
}
interface Bit {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  spin: number;
  a: number;
  col: number;
  rest: boolean;
}
/** A picture of a gun going off that lies along the barrel, or of the dust it beats out of the
 * ground, which lies flat. */
interface Shot {
  flat: boolean;
  x: number;
  y: number;
  z: number;
  dx: number;
  dy: number;
  dz: number;
  size: number;
  age: number;
  /** seconds for the pictures to run through */
  life: number;
  alpha: number;
  r: number;
  g: number;
  b: number;
  /** 1 or -1: which way up, so that no two look the same */
  flip: number;
  /** the first picture shown: a later one for gas that no longer burns */
  first: number;
  floor: number;
  /** how far from the eye */
  d: number;
}
interface Spark {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  left: number;
  floor: number;
}
/** A rocket on its way, laying its trail. */
interface Flight {
  x: number;
  y: number;
  z: number;
  dx: number;
  dy: number;
  dz: number;
  speed: number;
  left: number;
  gone: number;
  next: number;
}
/** Something that goes on smoking or burning. */
export interface Source {
  x: number;
  y: number;
  z: number;
  /** seconds left */
  left: number;
  every: number;
  wait: number;
  kind: 'fire' | 'black' | 'grey' | 'screen' | 'wisp';
  size: number;
}

const rnd = (a = 1, b?: number) =>
  b === undefined ? Math.random() * a : a + Math.random() * (b - a);
const DUST: [number, number, number] = [0.34, 0.29, 0.22];
const PLASTER: [number, number, number] = [0.52, 0.47, 0.41];
/** The most there is at once of what guns make, however many fire. When it is reached the nearest
 * to the eye are kept. */
const MOST = { blasts: 36, skirts: 20, flames: 110, sparks: 220, puffs: 240 };
/** the most clouds of smoke and dust in the air */
const PUFFS = 1700;
/** how dense a cloud must be to be drawn */
const GONE = 0.025;
/** m from the eye within which small arms smoke and stir up dust */
const FINE = 230;
/** a light wind from the west */
export const WIND = { x: 1.1, z: -0.35 };

export type Fx = Awaited<ReturnType<typeof effects>>;

export async function effects(ground: (x: number, z: number) => number) {
  const group = new THREE.Group();
  const names = ['blast', 'puff', 'fire', 'muzzle', 'skirt'];
  const pics = await Promise.all(
    names.flatMap((n) => [picture(`${n}_a`, false), picture(`${n}_b`, false)]),
  );
  for (const p of pics) {
    p.generateMipmaps = false;
    p.minFilter = THREE.LinearFilter;
  }
  const quad = new THREE.PlaneGeometry(1, 1);
  const right = uniform(new THREE.Vector3(1, 0, 0));
  const up = uniform(new THREE.Vector3(0, 1, 0));
  const sun = vec3(SUN.x, SUN.y, SUN.z);
  // Smoke is lit by the sun and the sky of the hour.
  const sunny = new THREE.Color(1.0, 0.89, 0.74);
  const cloudy = new THREE.Color(0.5, 0.56, 0.63);
  if (season.night) {
    sunny.setRGB(0.13, 0.16, 0.21);
    cloudy.setRGB(0.07, 0.085, 0.115);
  } else if (season.dull) sunny.setRGB(0.42, 0.44, 0.46);

  const cloud = (i: number) => (s: THREE.Node<'vec4'>[]) => {
    const [p, q, c] = s;
    const m = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const cs = q.x.cos();
    const sn = q.x.sin();
    // Thin air close to the eye: a cloud you fly through would fill the whole picture at once.
    const clear = smoothstep(1, 3.4, cameraPosition.sub(p.xyz).length().div(p.w));
    const wide = p.w.mul(clear.greaterThan(0.01).select(1, 0));
    const R = right.mul(cs).add(up.mul(sn)) as unknown as V3;
    const U = up.mul(cs).sub(right.mul(sn)) as unknown as V3;
    m.positionNode = p.xyz
      .add(R.mul(positionGeometry.x.mul(wide)))
      .add(U.mul(positionGeometry.y.mul(wide)))
      // flames stand in front of the hull they come out of, not inside it
      .add(normalize(cameraPosition.sub(p.xyz)).mul(i === 2 ? 1.7 : 0));
    const vR = varying(R);
    const vU = varying(U);
    const uv0 = varying(positionGeometry.xy.add(0.5));
    const f = varying(q.y);
    const alpha = varying(q.z.mul(clear));
    const tint = varying(c);
    const at = (fr: F) =>
      vec2(fr.mod(8).add(uv0.x), fr.div(8).floor().add(uv0.y.oneMinus())).div(8);
    const both = (t: THREE.Texture) =>
      mix(texture(t, at(f.floor())), texture(t, at(f.floor().add(1).min(63))), f.fract());
    const A = both(pics[i * 2]).toVar();
    const B = both(pics[i * 2 + 1]).toVar();
    const V = normalize(cameraPosition.sub(varying(p.xyz)));
    const by = (axis: V3, a: F, b: F) => {
      const k = sun.dot(axis);
      return k
        .max(0)
        .mul(k.max(0))
        .mul(a)
        .add(k.min(0).mul(k.min(0)).mul(b));
    };
    // Smoke lies in many layers, so its share of the haze is worked out at the corners only.
    m.fog = false;
    const haze = airAt(p.xyz);
    const through = (c: V3) => mix(c, haze.rgb, haze.a) as unknown as V3;
    m.colorNode = Fn(() => {
      const back = i === 2 ? B.y.mul(0.8) : B.z;
      const lit = by(vR, A.x, A.y)
        .add(by(vU, A.z, B.x))
        .add(by(V as unknown as V3, B.y, back.add(0.15)));
      const sky = A.z.mul(0.6).add(B.y.mul(0.28)).add(0.12);
      const col = tint.rgb.mul(
        vec3(sunny.r, sunny.g, sunny.b)
          .mul(lit)
          .add(vec3(cloudy.r, cloudy.g, cloudy.b).mul(sky)),
      );
      if (i === 2) {
        const h = B.z;
        return through(
          mix(
            col,
            vec3(h.mul(2.6), h.pow(2.1).mul(1.35), h.pow(4).mul(0.55)),
            smoothstep(0.04, 0.4, h),
          ) as unknown as V3,
        );
      }
      // the first instants of a blast glow from inside
      return through(col.add(vec3(1.9, 0.95, 0.35).mul(tint.w).mul(A.w)) as unknown as V3);
    })();
    // Thins out where it meets the ground, instead of being cut off by it.
    const low = smoothstep(
      0,
      1,
      positionWorld.y.sub(varying(q.w)).div(varying(p.w).mul(0.3)).add(0.12),
    );
    m.opacityNode = clamp(A.w.mul(alpha).mul(low), 0, 1);
    return m;
  };
  const clouds = [0, 1, 2].map((i) => new Crowd(quad, cloud(i), i === 1 ? 1500 : i ? 240 : 90, 3));
  clouds.forEach((c, i) => {
    c.mesh.renderOrder = 10 + (i === 2 ? 0 : i === 1 ? 1 : 2);
    group.add(c.mesh);
  });

  // ---- a gun's blast along the barrel, and the sheet of dust under it
  const shotLook = (i: 3 | 4) => (s: THREE.Node<'vec4'>[]) => {
    const [p, q, c, d] = s;
    const m = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const see = cameraPosition.sub(p.xyz);
    const to = normalize(see);
    const clear = smoothstep(0.7, 2, see.length().div(p.w));
    const wide = p.w.mul(clear.greaterThan(0.01).select(1, 0));
    let R: V3;
    let U: V3;
    let V: V3;
    if (i === 4) {
      R = normalize(vec3(d.x, 0, d.z)) as unknown as V3;
      V = vec3(0, 1, 0) as unknown as V3;
      U = cross(V, R).mul(q.x) as unknown as V3;
    } else {
      // A barrel that points at the eye still shows a round ball of smoke, never a thin edge.
      const flat = d.xyz.sub(to.mul(d.xyz.dot(to)));
      R = normalize(flat) as unknown as V3;
      V = to as unknown as V3;
      U = cross(V, R).mul(q.x) as unknown as V3;
    }
    const long = i === 3 ? d.xyz.cross(to).length().max(0.8) : float(1);
    // The muzzle is near the left edge of the picture, the middle of the dust left of its centre.
    m.positionNode = p.xyz
      .add(
        R.mul(
          positionGeometry.x
            .add(i === 3 ? 0.33 : 0.06)
            .mul(wide)
            .mul(long),
        ),
      )
      .add(U.mul(positionGeometry.y.mul(wide).mul(i === 3 ? 0.78 : 1)))
      .add(to.mul(i === 3 ? 0.4 : 0));
    const uv0 = varying(positionGeometry.xy.add(0.5));
    const f = varying(q.y);
    const alpha = varying(q.z.mul(clear));
    const vR = varying(R);
    const vU = varying(U);
    const vV = varying(V);
    const tint = varying(c);
    const at = (fr: F) =>
      vec2(fr.mod(8).add(uv0.x), fr.div(8).floor().add(uv0.y.oneMinus())).div(8);
    const both = (t: THREE.Texture) =>
      mix(texture(t, at(f.floor())), texture(t, at(f.floor().add(1).min(63))), f.fract());
    const A = both(pics[i * 2]).toVar();
    const B = both(pics[i * 2 + 1]).toVar();
    const by = (axis: V3, a: F, b: F) => {
      const k = sun.dot(axis);
      return k
        .max(0)
        .mul(k.max(0))
        .mul(a)
        .add(k.min(0).mul(k.min(0)).mul(b));
    };
    m.fog = false;
    const haze = airAt(p.xyz);
    m.colorNode = Fn(() => {
      const lit = by(vR, A.x, A.y)
        .add(by(vU, A.z, B.x))
        .add(by(vV, B.y, i === 3 ? B.y.mul(0.8) : B.z));
      const sky = i === 3 ? A.z.mul(0.6).add(B.y.mul(0.28)).add(0.12) : B.y.mul(0.8).add(0.12);
      const col = tint.rgb.mul(
        vec3(sunny.r, sunny.g, sunny.b)
          .mul(lit)
          .add(vec3(cloudy.r, cloudy.g, cloudy.b).mul(sky)),
      );
      const own = mix(col, haze.rgb, haze.a);
      if (i === 4) return own;
      const h = B.z;
      // The gas is brightest where it is thickest, and the smoke round it keeps its folds.
      const k = h.mul(A.w).mul(B.y.mul(0.5).add(0.5));
      const hot = vec3(k.mul(2.7), k.pow(1.6).mul(1.2), k.pow(4).mul(0.6));
      // Gas going out turns to brown soot. Red over pale smoke would come out pink.
      const soot = own.mul(mix(vec3(1, 1, 1), vec3(0.62, 0.5, 0.4), smoothstep(0, 0.25, h)));
      return mix(soot, hot, smoothstep(0.12, 0.55, h));
    })();
    const low = smoothstep(
      0,
      1,
      positionWorld.y.sub(varying(q.w)).div(varying(p.w).mul(0.13)).add(0.12),
    );
    m.opacityNode = clamp(A.w.mul(alpha).mul(i === 3 ? low : 1), 0, 1);
    return m;
  };
  const blastCrowd = new Crowd(quad, shotLook(3), MOST.blasts, 4);
  const skirtCrowd = new Crowd(quad, shotLook(4), MOST.skirts, 4);
  skirtCrowd.mesh.renderOrder = 9;
  blastCrowd.mesh.renderOrder = 13;
  group.add(skirtCrowd.mesh, blastCrowd.mesh);

  // ---- the flame of anything smaller: one of the burning pictures of the big gun
  const flameMat = (s: THREE.Node<'vec4'>[]) => {
    const [p, d] = s;
    const m = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const see = cameraPosition.sub(p.xyz);
    const far = see.length();
    const to = normalize(see);
    const size = p.w.max(far.mul(0.0024));
    const flat = d.xyz.sub(to.mul(d.xyz.dot(to)));
    const long = flat.length().max(0.5);
    const R = normalize(flat);
    const odd = d.w.fract().greaterThan(0.5).select(1, -1);
    m.positionNode = p.xyz
      .add(R.mul(positionGeometry.x.add(0.42).mul(size).mul(2.1).mul(long)))
      .add(cross(to, R).mul(positionGeometry.y.mul(size).mul(odd)))
      .add(to.mul(0.12));
    // the part of the picture the flame fills
    const cut = varying(vec2(positionGeometry.x.mul(0.34).add(0.23), positionGeometry.y.mul(0.36)));
    const fr = varying(d.w.floor()).add(0.5).floor();
    const at = vec2(fr.mod(8).add(cut.x), fr.div(8).floor().add(cut.y.oneMinus()).sub(0.5));
    const h = texture(pics[7], at.div(8)).z.mul(texture(pics[6], at.div(8)).w);
    m.colorNode = vec3(1.8, h.mul(0.85).add(0.28), h.pow(3).mul(0.5).add(0.06));
    m.opacityNode = smoothstep(0.12, 0.85, h);
    m.fog = false;
    return m;
  };
  const flameCrowd = new Crowd(quad, flameMat, MOST.flames, 2);
  flameCrowd.mesh.renderOrder = 22;
  group.add(flameCrowd.mesh);

  // ---- tracers and rockets: thin streaks turned to face the eye
  const streakMat = (s: THREE.Node<'vec4'>[]) => {
    const [p, d] = s;
    const m = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const see = cameraPosition.sub(p.xyz);
    const side = normalize(cross(d.xyz, see));
    const w = p.w.max(see.length().mul(0.00042));
    m.positionNode = p.xyz
      .add(d.xyz.mul(positionGeometry.y.sub(0.5).mul(d.w)))
      .add(side.mul(positionGeometry.x.mul(w)));
    const u = varying(positionGeometry.xy);
    m.colorNode = vec3(1.0, 0.62, 0.32);
    m.opacityNode = smoothstep(0.5, 0.1, u.x.abs()).mul(u.y.add(0.5).pow(1.6)).mul(0.9);
    m.fog = false;
    return m;
  };
  const streakCrowd = new Crowd(quad, streakMat, 900, 2);
  streakCrowd.mesh.renderOrder = 20;
  group.add(streakCrowd.mesh);

  // ---- the flash of a shell going off: a ragged ball
  const flashMat = (s: THREE.Node<'vec4'>[]) => {
    const [p, d] = s;
    const m = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const see = cameraPosition.sub(p.xyz);
    const far = see.length();
    const size = p.w.max(far.mul(0.0022));
    const side = normalize(cross(d.xyz, see));
    m.positionNode = p.xyz
      .add(d.xyz.mul(positionGeometry.y.add(0.32).mul(size).mul(1.9)))
      .add(side.mul(positionGeometry.x.mul(size)))
      .add(normalize(see).mul(0.15));
    const u = varying(positionGeometry.xy);
    const seed = varying(d.w);
    m.colorNode = Fn(() => {
      const a = u.x.atan(u.y.add(0.3));
      const spike = a
        .mul(5)
        .add(seed.mul(17))
        .sin()
        .mul(0.16)
        .add(a.mul(11).add(seed.mul(5)).sin().mul(0.1))
        .add(0.8);
      const r = vec2(u.x.mul(1.4), u.y.add(0.28).mul(0.95)).length().div(spike);
      const k = smoothstep(0.42, 0.0, r);
      return vec4(mix(vec3(1.0, 0.42, 0.12), vec3(1.0, 0.86, 0.62), k).mul(1.7), k.pow(1.3));
    })().rgb;
    m.opacityNode = Fn(() => {
      const a = u.x.atan(u.y.add(0.3));
      const spike = a
        .mul(5)
        .add(seed.mul(17))
        .sin()
        .mul(0.16)
        .add(a.mul(11).add(seed.mul(5)).sin().mul(0.1))
        .add(0.8);
      const r = vec2(u.x.mul(1.4), u.y.add(0.28).mul(0.95)).length().div(spike);
      return smoothstep(0.42, 0.0, r).pow(1.3);
    })();
    m.fog = false;
    return m;
  };
  const flashCrowd = new Crowd(quad, flashMat, 80, 2);
  flashCrowd.mesh.renderOrder = 21;
  group.add(flashCrowd.mesh);

  // ---- clods, bricks and splinters
  const lump = new THREE.IcosahedronGeometry(0.5, 0);
  const lumpMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, flatShading: true });
  const BITS = 900;
  const lumps = new THREE.InstancedMesh(lump, lumpMat, BITS);
  lumps.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(BITS * 3), 3);
  lumps.castShadow = true;
  lumps.receiveShadow = true;
  lumps.frustumCulled = false;
  lumps.count = 0;
  group.add(lumps);

  const puffs: Puff[] = [];
  const streaks: Streak[] = [];
  const flashes: Flash[] = [];
  const bits: Bit[] = [];
  const sources: Source[] = [];
  const shots: Shot[] = [];
  const flames: (Flash & { d: number })[] = [];
  const sparks: Spark[] = [];
  const flights: Flight[] = [];
  /** puffs still in the air that came from guns */
  let guns = 0;

  const eye = new THREE.Vector3();
  const view = new THREE.Frustum();
  const ball = new THREE.Sphere();
  const farFrom = (x: number, y: number, z: number) => Math.hypot(x - eye.x, y - eye.y, z - eye.z);
  const onScreen = (x: number, y: number, z: number, r: number) => {
    ball.center.set(x, y, z);
    ball.radius = r;
    return view.intersectsSphere(ball);
  };
  /** Room for one more, if need be in place of the farthest. */
  const admit = <T extends { d: number }>(
    list: T[],
    o: T,
    most: number,
    same: (q: T) => boolean,
  ) => {
    let n = 0;
    let worst = -1;
    list.forEach((q, i) => {
      if (!same(q)) return;
      n++;
      if (worst < 0 || q.d > list[worst].d) worst = i;
    });
    if (n < most) list.push(o);
    else if (list[worst].d > o.d) list[worst] = o;
  };
  const shoot = (o: Omit<Shot, 'age' | 'flip' | 'floor' | 'd'>) => {
    if (!onScreen(o.x, o.y, o.z, o.size)) return;
    admit(
      shots,
      {
        ...o,
        age: 0,
        flip: Math.random() < 0.5 ? 1 : -1,
        floor: ground(o.x, o.z),
        d: farFrom(o.x, o.y, o.z),
      },
      o.flat ? MOST.skirts : MOST.blasts,
      (q) => q.flat === o.flat,
    );
  };
  /** Smoke or dust of small arms: the more of it hangs in the air, the nearer it has to be. */
  const wisp = (o: Partial<Puff> & { x: number; y: number; z: number }, reach = FINE) => {
    const d = farFrom(o.x, o.y, o.z);
    if (d > reach * (1 - guns / MOST.puffs) || !onScreen(o.x, o.y, o.z, 6)) return;
    puff({ ...o, gun: true });
  };

  const puff = (o: Partial<Puff> & { x: number; y: number; z: number }) => {
    if (puffs.length > PUFFS) return;
    puffs.push({
      sheet: 1,
      vx: 0,
      vy: 0,
      vz: 0,
      size: 1,
      grow: 1,
      age: 0,
      life: 3,
      turn: rnd(-0.5, 0.5),
      spin: rnd(-0.12, 0.12),
      roll: 0,
      start: 0,
      alpha: 1,
      r: DUST[0],
      g: DUST[1],
      b: DUST[2],
      heat: 0,
      floor: ground(o.x, o.z),
      d: 0,
      gun: false,
      ...o,
    });
    if (o.gun) guns++;
  };
  const bit = (
    x: number,
    y: number,
    z: number,
    v: number,
    size: number,
    col: number,
    nx = 0,
    nz = 0,
  ) => {
    if (bits.length >= BITS) bits.shift();
    const a = rnd(6.283);
    const e = rnd(0.25, 1);
    bits.push({
      x,
      y,
      z,
      vx: (Math.cos(a) * 0.6 + nx) * v * rnd(0.3, 1),
      vy: e * v,
      vz: (Math.sin(a) * 0.6 + nz) * v * rnd(0.3, 1),
      size,
      spin: rnd(-9, 9),
      a: rnd(6),
      col,
      rest: false,
    });
  };

  const api = {
    group,
    puff,
    /** A shell or grenade going off. `r` is the size of the hole it leaves, in metres; `soot` less
     * than one for what burns, whose smoke is darker than dust. */
    blast(x: number, y: number, z: number, r: number, inHouse = false, soot = 1) {
      const c = (inHouse ? PLASTER : DUST).map((k) => k * soot);
      const dark = inHouse ? 0.75 : 0.62;
      puff({
        sheet: 0,
        x,
        y: y + r * 2.4,
        z,
        size: r * 7.5,
        grow: 0.16,
        life: 4.4,
        roll: 4.4,
        alpha: 1.0,
        r: c[0] * dark,
        g: c[1] * dark,
        b: c[2] * dark,
        heat: 1,
        spin: 0,
        turn: rnd(-0.15, 0.15),
        vx: WIND.x * 0.5,
        vz: WIND.z * 0.5,
      });
      flashes.push({
        x,
        y: y + r * 0.7,
        z,
        dx: 0,
        dy: 1,
        dz: 0,
        size: r * 3.4,
        age: 0,
        life: 0.09,
        round: rnd(1),
      });
      // dust shaken out along the ground, and the haze that stays
      const n = Math.round(6 + r * 5);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * 6.283 + rnd(0.5);
        const v = r * rnd(2.2, 4.4);
        puff({
          x: x + Math.cos(a) * r * 0.6,
          y: y + r * 0.45,
          z: z + Math.sin(a) * r * 0.6,
          vx: Math.cos(a) * v,
          vy: rnd(0.4),
          vz: Math.sin(a) * v,
          size: r * 1.6,
          grow: r * 0.75,
          life: rnd(3.5, 7),
          alpha: 0.42,
          r: c[0],
          g: c[1],
          b: c[2],
        });
      }
      const m = Math.round(16 + r * 16);
      for (let i = 0; i < m; i++)
        bit(
          x,
          y + 0.3,
          z,
          5 + r * 3.4,
          rnd(0.05, 0.12 + r * 0.05),
          inHouse ? (i % 3 ? 0x7d5a47 : 0x99907e) : i % 4 ? 0x3d3226 : 0x5a5347,
        );
    },
    /** A wall giving way: bricks out, plaster dust rolling down the front. (nx, nz) faces out. */
    burst(x: number, y: number, z: number, nx: number, nz: number, r: number) {
      const down = Math.max(0.5, y - ground(x, z));
      for (let i = 0; i < 12 + r * 9; i++)
        bit(
          x + rnd(-r, r) * -nz,
          y + rnd(-r, r) * 0.7,
          z + rnd(-r, r) * nx,
          3.4 + r * 1.3,
          rnd(0.09, 0.28),
          i % 3 ? 0x7a5747 : 0x8f8778,
          nx * 1.1,
          nz * 1.1,
        );
      for (let i = 0; i < 9 + r * 6; i++) {
        const v = rnd(0.8, 4);
        puff({
          x: x + nx * 0.5 + rnd(-r, r) * -nz,
          y: y + rnd(-r, r) * 0.6,
          z: z + nz * 0.5 + rnd(-r, r) * nx,
          vx: nx * v + rnd(-0.6, 0.6),
          vy: rnd(-0.8, 0.6),
          vz: nz * v + rnd(-0.6, 0.6),
          size: r * rnd(1, 2),
          grow: r * 0.7,
          life: rnd(4, 9),
          alpha: 0.55,
          r: PLASTER[0],
          g: PLASTER[1],
          b: PLASTER[2],
        });
      }
      for (let i = 0; i < 6; i++)
        puff({
          x: x + nx * rnd(0.5, 2.5) + rnd(-2, 2) * -nz,
          y: y - down * rnd(0.6, 0.95),
          z: z + nz * rnd(0.5, 2.5) + rnd(-2, 2) * nx,
          vx: nx * 1.4,
          vy: 0.15,
          vz: nz * 1.4,
          size: 2.2,
          grow: 0.9,
          life: rnd(6, 11),
          alpha: 0.34,
          r: PLASTER[0],
          g: PLASTER[1],
          b: PLASTER[2],
        });
    },
    /** A bullet striking earth or plaster. */
    strike(x: number, y: number, z: number, wall: boolean, big = 1) {
      const c = wall ? PLASTER : DUST;
      puff({
        x,
        y: y + 0.15 * big,
        z,
        vy: wall ? 0.1 : 1.1 * big,
        size: 0.35 * big,
        grow: 0.7 * big,
        life: rnd(0.7, 1.5) * Math.sqrt(big),
        alpha: 0.55,
        r: c[0],
        g: c[1],
        b: c[2],
      });
      if (Math.random() < 0.4) bit(x, y, z, 2.6, rnd(0.03, 0.07), wall ? 0x99907e : 0x3d3226);
    },
    tracer(
      x: number,
      y: number,
      z: number,
      tx: number,
      ty: number,
      tz: number,
      speed: number,
      heavy = false,
    ) {
      const dx = tx - x;
      const dy = ty - y;
      const dz = tz - z;
      const l = Math.hypot(dx, dy, dz) || 1;
      streaks.push({
        x,
        y,
        z,
        dx: dx / l,
        dy: dy / l,
        dz: dz / l,
        speed,
        left: l,
        gone: 0,
        len: heavy ? 13 : 5,
        wide: heavy ? 0.12 : 0.045,
        tint: 0,
      });
    },
    /** The flame at a muzzle for a moment; `size` is its width in metres. */
    flame(x: number, y: number, z: number, dx: number, dy: number, dz: number, size: number) {
      if (!onScreen(x, y, z, size * 2)) return;
      const life = size > 0.9 ? 0.07 : 0.045;
      const d = farFrom(x, y, z);
      // Which of the burning pictures, and which way up.
      const round = 5 + Math.floor(rnd(9)) + rnd(0.02, 0.98);
      admit(flames, { x, y, z, dx, dy, dz, size, age: 0, life, round, d }, MOST.flames, () => true);
    },
    /** Burning gas and smoke along a barrel; `size` is the width of the whole picture, of which
     * the smoke fills three quarters. */
    jet(
      x: number,
      y: number,
      z: number,
      dx: number,
      dy: number,
      dz: number,
      size: number,
      life: number,
      alpha: number,
      first = 4,
    ) {
      const [r, g, b] = [0.4, 0.39, 0.375];
      shoot({ flat: false, x, y, z, dx, dy, dz, size, life, alpha, first, r, g, b });
    },
    /** Dust beaten out of the ground under a muzzle. */
    skirt(x: number, z: number, dx: number, dz: number, size: number, alpha: number, life = 4.2) {
      const [r, g, b] = DUST;
      const y = ground(x, z) + 0.35 + size * 0.015;
      shoot({ flat: true, x, y, z, dx, dy: 0, dz, size, life, alpha, first: 2, r, g, b });
    },
    wisp,
    /** A shot striking armour: splinters of hot metal, and paint and dirt knocked off. */
    clang(x: number, y: number, z: number, big: number) {
      if (!onScreen(x, y, z, 12)) return;
      const n = Math.round(4 + big * 3);
      const floor = ground(x, z);
      for (let i = 0; i < n && sparks.length < MOST.sparks; i++) {
        const a = rnd(6.283);
        const v = rnd(5, 11) * (0.7 + big * 0.16);
        const up = rnd(-0.1, 0.9);
        sparks.push({
          x,
          y,
          z,
          vx: Math.cos(a) * v,
          vy: up * v,
          vz: Math.sin(a) * v,
          left: rnd(0.18, 0.5),
          floor,
        });
      }
      const flash = { dx: 0, dy: 1, dz: 0, size: 0.28 * big, age: 0, life: 0.07, round: rnd(1) };
      flashes.push({ x, y, z, ...flash });
      for (let i = 0; i < Math.ceil(big * 0.8); i++)
        wisp(
          {
            x: x + rnd(-0.4, 0.4),
            y: y + rnd(-0.2, 0.4),
            z: z + rnd(-0.4, 0.4),
            vx: rnd(-2, 2),
            vy: rnd(0.3, 1.6),
            vz: rnd(-2, 2),
            size: 0.3 * big,
            grow: 0.32 * big,
            life: rnd(1, 2.4),
            alpha: 0.4,
            r: 0.24,
            g: 0.225,
            b: 0.205,
          },
          FINE * 2,
        );
    },
    /** A rocket that burns its way to where it is going. */
    fly(x: number, y: number, z: number, tx: number, ty: number, tz: number, speed: number) {
      const l = Math.hypot(tx - x, ty - y, tz - z) || 1;
      flights.push({
        x,
        y,
        z,
        dx: (tx - x) / l,
        dy: (ty - y) / l,
        dz: (tz - z) / l,
        speed,
        left: l,
        gone: 0,
        next: 7,
      });
    },
    /** Dust and spray thrown up behind a moving vehicle. */
    wake(x: number, z: number, speed: number, road: boolean) {
      puff({
        x,
        y: ground(x, z) + 0.2,
        z,
        vy: rnd(0.1, 0.35),
        vx: rnd(-0.4, 0.4),
        vz: rnd(-0.4, 0.4),
        size: 0.55,
        grow: 0.75 + speed * 0.05,
        life: rnd(1.2, 2.6),
        alpha: road ? 0.05 : 0.13,
        r: road ? 0.36 : DUST[0],
        g: road ? 0.36 : DUST[1],
        b: road ? 0.36 : DUST[2],
      });
    },
    source(s: Omit<Source, 'wait'>): Source {
      const o = { ...s, wait: 0 };
      sources.push(o);
      return o;
    },
    /** For the smoke that hides men from men: how thick it is between two points, 0 to 1. */
    screens: sources,
    step(dt: number, camera: THREE.Camera) {
      for (let i = sources.length - 1; i >= 0; i--) {
        const s = sources[i];
        s.left -= dt;
        s.wait -= dt;
        if (s.left <= 0) {
          sources.splice(i, 1);
          continue;
        }
        while (s.wait <= 0) {
          s.wait += s.every;
          const j = s.size * 0.3;
          const x = s.x + rnd(-j, j);
          const z = s.z + rnd(-j, j);
          if (s.kind === 'fire')
            puff({
              sheet: 2,
              x,
              y: s.y + s.size * 0.8,
              z,
              size: s.size * rnd(1.8, 2.4),
              grow: 0.1,
              life: 1.6,
              roll: 1.6,
              start: rnd(40),
              alpha: 1,
              r: 0.09,
              g: 0.08,
              b: 0.075,
              spin: 0,
              turn: rnd(-0.12, 0.12),
            });
          else if (s.kind === 'wisp')
            wisp({
              x,
              y: s.y,
              z,
              vy: rnd(0.4, 0.9),
              size: s.size,
              grow: 0.55,
              life: rnd(1.4, 2.4),
              alpha: 0.2,
              r: 0.6,
              g: 0.59,
              b: 0.58,
            });
          else if (s.kind === 'screen')
            puff({
              x: x + rnd(-2, 2),
              y: s.y + 0.7,
              z: z + rnd(-2, 2),
              vx: WIND.x + rnd(-0.5, 0.5),
              vy: rnd(0.15, 0.5),
              vz: WIND.z + rnd(-0.5, 0.5),
              size: s.size * 0.6,
              grow: 0.62,
              life: rnd(15, 22),
              alpha: 0.8,
              r: 0.5,
              g: 0.51,
              b: 0.52,
            });
          else {
            const k = s.kind === 'black' ? 0.05 : 0.42;
            puff({
              x,
              y: s.y + s.size * 0.6,
              z,
              vx: WIND.x * 0.9,
              vy: s.kind === 'black' ? rnd(5, 7) : rnd(2.2, 3.4),
              vz: WIND.z * 0.9,
              size: s.size * 0.9,
              grow: s.size * 0.42,
              life: rnd(8, 13),
              alpha: s.kind === 'black' ? 0.8 : 0.45,
              r: k,
              g: k * 0.97,
              b: k * 0.94,
            });
          }
        }
      }

      const cam = camera.position;
      eye.copy(cam);
      view.setFromProjectionMatrix(
        pose.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
        THREE.WebGPUCoordinateSystem,
      );
      for (let i = flights.length - 1; i >= 0; i--) {
        const f = flights[i];
        f.gone += f.speed * dt;
        // The motor lights a few metres out, and its smoke hangs where it was laid.
        for (; f.next < Math.min(f.gone, f.left); f.next += rnd(2.6, 4))
          wisp(
            {
              x: f.x + f.dx * f.next,
              y: f.y + f.dy * f.next,
              z: f.z + f.dz * f.next,
              vx: rnd(-0.3, 0.3),
              vy: rnd(0.3),
              vz: rnd(-0.3, 0.3),
              size: 0.55,
              grow: 0.6,
              life: rnd(1.6, 3),
              alpha: 0.34,
              r: 0.6,
              g: 0.6,
              b: 0.59,
            },
            FINE * 1.8,
          );
        if (f.gone >= f.left) flights.splice(i, 1);
      }
      right.value.setFromMatrixColumn(camera.matrixWorld, 0);
      up.value.setFromMatrixColumn(camera.matrixWorld, 1);
      for (let i = puffs.length - 1; i >= 0; i--) {
        const p = puffs[i];
        p.age += dt;
        if (p.age >= p.life) {
          if (p.gun) guns--;
          puffs[i] = puffs[puffs.length - 1];
          puffs.pop();
          continue;
        }
        const drag = Math.exp(-dt * 1.6);
        p.vx = WIND.x * 0.7 + (p.vx - WIND.x * 0.7) * drag;
        p.vz = WIND.z * 0.7 + (p.vz - WIND.z * 0.7) * drag;
        p.vy *= Math.exp(-dt * 0.35);
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.size += p.grow * dt * (p.sheet === 0 ? 1 : 1.35 - Math.min(1, p.age / p.life));
        p.turn += p.spin * dt;
        p.heat = Math.max(0, p.heat - dt * 7);
        p.d = (p.x - cam.x) ** 2 + (p.y - cam.y) ** 2 + (p.z - cam.z) ** 2;
      }
      puffs.sort((a, b) => b.d - a.d);
      for (const c of clouds) c.begin();
      for (const p of puffs) {
        const c = clouds[p.sheet];
        const t = p.age / p.life;
        const rise = p.sheet === 0 ? 1 : Math.min(1, p.age * (p.life > 10 ? 1.4 : 6));
        const fall = p.sheet === 2 ? Math.min(1, (1 - t) * 4) : 1 - t * t;
        // The last of a cloud is its widest, and hardly to be seen: it goes a little sooner.
        const alpha = p.alpha * rise * fall - GONE;
        if (alpha <= 0 && p.heat <= 0) continue;
        const k = c.next();
        if (k < 0) continue;
        let f: number;
        if (p.sheet === 0) f = Math.min(62.9, 64 * Math.pow(p.age / 4.5, 1 / 1.6));
        else if (p.sheet === 2) f = (p.start + (p.age / 1.6) * 64) % 63;
        else f = 4 + t * 58;
        const d = c.data;
        d[k] = p.x;
        d[k + 1] = p.y;
        d[k + 2] = p.z;
        d[k + 3] = p.size;
        d[k + 4] = p.turn;
        d[k + 5] = f;
        d[k + 6] = Math.max(0, alpha);
        d[k + 7] = p.floor;
        d[k + 8] = p.r;
        d[k + 9] = p.g;
        d[k + 10] = p.b;
        d[k + 11] = p.heat;
      }
      for (const c of clouds) c.end();

      blastCrowd.begin();
      skirtCrowd.begin();
      for (let i = shots.length - 1; i >= 0; i--) {
        const s = shots[i];
        s.age += dt;
        s.d = farFrom(s.x, s.y, s.z);
        if (s.age >= s.life) {
          shots[i] = shots[shots.length - 1];
          shots.pop();
        }
      }
      shots.sort((a, b) => b.d - a.d);
      for (const s of shots) {
        const c = s.flat ? skirtCrowd : blastCrowd;
        const k = c.next();
        if (k < 0) continue;
        const t = s.age / s.life;
        // The pictures were taken close together at first and further apart later. The first
        // frame of a shot is already a flame.
        const f = Math.max(s.first, Math.min(62.9, 64 * Math.pow(t, s.flat ? 1 / 1.7 : 0.42)));
        const slow = 0.5 * s.age * Math.min(1, s.age / 1.5);
        const d = c.data;
        d[k] = s.x + WIND.x * slow;
        d[k + 1] = s.y;
        d[k + 2] = s.z + WIND.z * slow;
        d[k + 3] = s.size * (1 + t * 0.12);
        d[k + 4] = s.flip;
        d[k + 5] = f;
        d[k + 6] = s.alpha * (1 - t * 0.55);
        d[k + 7] = s.floor;
        d[k + 8] = s.r;
        d[k + 9] = s.g;
        d[k + 10] = s.b;
        d[k + 11] = 0;
        d[k + 12] = s.dx;
        d[k + 13] = s.dy;
        d[k + 14] = s.dz;
        d[k + 15] = 0;
      }
      blastCrowd.end();
      skirtCrowd.end();

      flameCrowd.begin();
      for (let i = flames.length - 1; i >= 0; i--) {
        const f = flames[i];
        const k = flameCrowd.next();
        if (k >= 0) {
          const d = flameCrowd.data;
          d[k] = f.x;
          d[k + 1] = f.y;
          d[k + 2] = f.z;
          d[k + 3] = f.size * (1 - (f.age / f.life) * 0.4);
          d[k + 4] = f.dx;
          d[k + 5] = f.dy;
          d[k + 6] = f.dz;
          d[k + 7] = f.round;
        }
        f.age += dt;
        if (f.age > f.life) {
          flames[i] = flames[flames.length - 1];
          flames.pop();
        }
      }
      flameCrowd.end();

      streakCrowd.begin();
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        s.left -= dt;
        s.vy -= 9.8 * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.z += s.vz * dt;
        if (s.y < s.floor + 0.05 && s.vy < 0) s.vy *= -0.35;
        if (s.left <= 0) {
          sparks[i] = sparks[sparks.length - 1];
          sparks.pop();
          continue;
        }
        const k = streakCrowd.next();
        if (k < 0) continue;
        const v = Math.hypot(s.vx, s.vy, s.vz) || 1;
        const d = streakCrowd.data;
        d[k] = s.x;
        d[k + 1] = s.y;
        d[k + 2] = s.z;
        d[k + 3] = 0.03 * Math.min(1, s.left * 5);
        d[k + 4] = s.vx / v;
        d[k + 5] = s.vy / v;
        d[k + 6] = s.vz / v;
        d[k + 7] = Math.max(0.12, v * 0.045);
      }
      for (const f of flights) {
        if (f.gone < 7) continue;
        const k = streakCrowd.next();
        if (k < 0) break;
        const at = f.gone - 0.9;
        const d = streakCrowd.data;
        d[k] = f.x + f.dx * at;
        d[k + 1] = f.y + f.dy * at;
        d[k + 2] = f.z + f.dz * at;
        d[k + 3] = 0.24;
        d[k + 4] = f.dx;
        d[k + 5] = f.dy;
        d[k + 6] = f.dz;
        d[k + 7] = 1.9;
      }
      for (let i = streaks.length - 1; i >= 0; i--) {
        const s = streaks[i];
        s.gone += s.speed * dt;
        if (s.gone - s.len > s.left) {
          streaks.splice(i, 1);
          continue;
        }
        const head = Math.min(s.gone, s.left);
        const tail = Math.max(0, s.gone - s.len);
        const k = streakCrowd.next();
        if (k < 0) continue;
        const mid = (head + tail) / 2;
        streakCrowd.data.set(
          [
            s.x + s.dx * mid,
            s.y + s.dy * mid,
            s.z + s.dz * mid,
            s.wide,
            s.dx,
            s.dy,
            s.dz,
            Math.max(0.1, head - tail),
          ],
          k,
        );
      }
      streakCrowd.end();

      flashCrowd.begin();
      for (let i = flashes.length - 1; i >= 0; i--) {
        const f = flashes[i];
        const k = flashCrowd.next();
        if (k >= 0) {
          const s = f.size * (1 - (f.age / f.life) * 0.5);
          flashCrowd.data.set([f.x, f.y, f.z, s, f.dx, f.dy, f.dz, f.round], k);
        }
        f.age += dt;
        if (f.age > f.life) flashes.splice(i, 1);
      }
      flashCrowd.end();

      const col = lumps.instanceColor!.array as Float32Array;
      bits.forEach((b, i) => {
        if (!b.rest) {
          b.vy -= 9.8 * dt;
          b.x += b.vx * dt;
          b.y += b.vy * dt;
          b.z += b.vz * dt;
          b.a += b.spin * dt;
          const g = ground(b.x, b.z) + b.size * 0.25;
          if (b.y < g) {
            b.y = g;
            if (Math.abs(b.vy) < 1.2) b.rest = true;
            b.vy *= -0.22;
            b.vx *= 0.45;
            b.vz *= 0.45;
            b.spin *= 0.4;
          }
        }
        pose.compose(
          at.set(b.x, b.y, b.z),
          quat.setFromAxisAngle(axis, b.a),
          scale.set(b.size * 1.4, b.size * 0.8, b.size),
        );
        lumps.setMatrixAt(i, pose);
        tint.set(b.col).toArray(col, i * 3);
      });
      lumps.count = bits.length;
      if (!bits.length) return;
      for (const [a, n] of [
        [lumps.instanceMatrix, 16],
        [lumps.instanceColor!, 3],
      ] as const) {
        a.clearUpdateRanges();
        a.addUpdateRange(0, bits.length * n);
        a.needsUpdate = true;
      }
    },
  };
  const pose = new THREE.Matrix4();
  const at = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const axis = new THREE.Vector3(0.5, 0.7, 0.5).normalize();
  const scale = new THREE.Vector3();
  const tint = new THREE.Color();
  return api;
}
