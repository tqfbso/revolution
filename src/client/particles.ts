// Soft particles for smoke and dust: one pool of camera-facing sprites drawn in a single
// instanced draw. Each sprite's shape is procedural (noise eaten into a soft disc, so no
// texture downloads), lit from above and from the sun's side, and faded where it meets
// walls and the ground (soft particles), so a smoke screen has no hard lines where it cuts
// a building. The simulation decides where smoke blocks sight; this only draws it.
import * as THREE from 'three/webgpu';
import {
  color,
  float,
  instancedDynamicBufferAttribute,
  mix,
  smoothstep,
  time,
  uv,
  vec2,
} from 'three/tsl';
import { softParticles } from 'three/addons/tsl/utils/SoftParticles.js';
import { fbm } from './noisetex';

const MAX = 1600;

export interface Emit {
  x: number;
  y: number;
  z: number;
  /** velocity in m/s */
  vx?: number;
  vy?: number;
  vz?: number;
  /** size at birth and at death, metres */
  size0: number;
  size1: number;
  /** seconds */
  life: number;
  /** peak opacity */
  alpha: number;
  /** 0 grey smoke, 1 brown dust */
  dust?: number;
  /** 0..1 darkness, for soot */
  dark?: number;
  /** seconds to reach full opacity */
  fadeIn?: number;
}

export interface Particles {
  object: THREE.Sprite;
  emit(e: Emit): void;
  /** advance and upload, `dt` seconds */
  tick(dt: number): void;
  readonly live: number;
}

export function createParticles(): Particles {
  // Per sprite, uploaded each frame: position and size; opacity, dust, dark, seed.
  const posSize = new Float32Array(MAX * 4);
  const look = new Float32Array(MAX * 4);
  const posAttr = new THREE.InstancedBufferAttribute(posSize, 4);
  const lookAttr = new THREE.InstancedBufferAttribute(look, 4);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  lookAttr.setUsage(THREE.DynamicDrawUsage);
  const ps = instancedDynamicBufferAttribute<'vec4'>(posAttr, 'vec4');
  const lk = instancedDynamicBufferAttribute<'vec4'>(lookAttr, 'vec4');

  const mat = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false });
  mat.positionNode = ps.xyz;
  mat.scaleNode = ps.w;
  const seed = lk.w;
  mat.rotationNode = seed.mul(6.283).add(time.mul(seed.sub(0.5).mul(0.15)));
  // shape: a soft disc eaten by slowly churning noise
  const p = uv().sub(0.5).mul(2);
  const r = p.length();
  const n = fbm(
    uv()
      .mul(2.2)
      .add(vec2(seed.mul(17), time.mul(0.05))),
  )
    .mul(0.5)
    .add(0.5);
  const disc = float(1).sub(smoothstep(0.35, 1.0, r));
  const density = smoothstep(0.25, 0.75, n.mul(disc).mul(1.6));
  // light: brighter on top and on the sun's side, darker underneath and in the core
  const top = smoothstep(-0.9, 0.9, p.y.negate()).mul(0.35).add(0.65);
  const core = float(1).sub(disc.mul(n).mul(0.25));
  const smoke = mix(color(0xb9b8b2), color(0xa99c84), lk.y);
  const c = smoke
    .mul(float(1).sub(lk.z.mul(0.75)))
    .mul(top)
    .mul(core);
  mat.colorNode = c;
  mat.opacityNode = softParticles({ opacity: density.mul(lk.x), distance: 1.2 });
  mat.lights = false;

  const sprite = new THREE.Sprite(mat);
  sprite.count = 0;
  sprite.frustumCulled = false;
  sprite.renderOrder = 10;
  sprite.name = 'particles';

  // CPU state, structure of arrays
  const st = {
    x: new Float32Array(MAX),
    y: new Float32Array(MAX),
    z: new Float32Array(MAX),
    vx: new Float32Array(MAX),
    vy: new Float32Array(MAX),
    vz: new Float32Array(MAX),
    age: new Float32Array(MAX),
    life: new Float32Array(MAX),
    s0: new Float32Array(MAX),
    s1: new Float32Array(MAX),
    alpha: new Float32Array(MAX),
    dust: new Float32Array(MAX),
    dark: new Float32Array(MAX),
    fadeIn: new Float32Array(MAX),
    seed: new Float32Array(MAX),
  };
  let count = 0;
  let next = 0;
  let rng = 12345;
  const rnd = () => {
    rng = (rng * 16807) % 2147483647;
    return rng / 2147483647;
  };

  const write = (i: number, k: number) => {
    const t = st.age[i] / st.life[i];
    const size = st.s0[i] + (st.s1[i] - st.s0[i]) * Math.sqrt(t);
    const fin = Math.min(1, st.age[i] / Math.max(0.01, st.fadeIn[i]));
    const fout = 1 - t;
    posSize[k * 4] = st.x[i];
    posSize[k * 4 + 1] = st.y[i];
    posSize[k * 4 + 2] = st.z[i];
    posSize[k * 4 + 3] = size;
    look[k * 4] = st.alpha[i] * fin * fout * fout;
    look[k * 4 + 1] = st.dust[i];
    look[k * 4 + 2] = st.dark[i];
    look[k * 4 + 3] = st.seed[i];
  };

  return {
    object: sprite,
    get live() {
      return count;
    },
    emit(e) {
      // a full pool replaces its oldest sprite
      const i = count < MAX ? count++ : (next = (next + 1) % MAX);
      st.x[i] = e.x;
      st.y[i] = e.y;
      st.z[i] = e.z;
      st.vx[i] = e.vx ?? 0;
      st.vy[i] = e.vy ?? 0;
      st.vz[i] = e.vz ?? 0;
      st.age[i] = 0;
      st.life[i] = e.life;
      st.s0[i] = e.size0;
      st.s1[i] = e.size1;
      st.alpha[i] = e.alpha;
      st.dust[i] = e.dust ?? 0;
      st.dark[i] = e.dark ?? 0;
      st.fadeIn[i] = e.fadeIn ?? 0.15;
      st.seed[i] = rnd();
    },
    tick(dt) {
      dt = Math.min(dt, 0.1);
      const drag = Math.exp(-1.6 * dt);
      let k = 0;
      for (let i = 0; i < count; i++) {
        st.age[i] += dt;
        if (st.age[i] >= st.life[i]) continue;
        st.vx[i] *= drag;
        st.vy[i] = st.vy[i] * drag + 0.05 * dt; // warm dust and smoke rise a little
        st.vz[i] *= drag;
        st.x[i] += st.vx[i] * dt + 0.12 * dt; // a light breeze from the west
        st.y[i] += st.vy[i] * dt;
        st.z[i] += st.vz[i] * dt;
        // compact live sprites to the front, so the draw covers only them
        if (k !== i) for (const a of Object.values(st)) a[k] = a[i];
        write(k, k);
        k++;
      }
      count = k;
      next = Math.min(next, Math.max(0, count - 1));
      sprite.count = count;
      posAttr.needsUpdate = true;
      lookAttr.needsUpdate = true;
      posAttr.clearUpdateRanges();
      lookAttr.clearUpdateRanges();
      posAttr.addUpdateRange(0, count * 4);
      lookAttr.addUpdateRange(0, count * 4);
    },
  };
}

/** Scatter a direction in the horizontal plane with a little lift, for blast dust. */
export function outward(rnd: () => number, speed: number): [number, number, number] {
  const a = rnd() * Math.PI * 2;
  const s = speed * (0.4 + rnd() * 0.6);
  return [Math.cos(a) * s, rnd() * speed * 0.35, Math.sin(a) * s];
}
