// The drones, theirs and ours. The one that looks: up from the drone post, over a spot for a while,
// and home again. The one that strikes: from its pilot's hands straight at what it is after.
import * as THREE from 'three/webgpu';
import { attribute, Fn, If, normalLocal, positionLocal, vec3 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Crowd } from '../command/crowd';
import type { Dart, Drone } from './kinds';

/** Ticks a looking drone stays over what it looks at. */
const EYES = { stay: 280 };

const M = 1000;
const TPS = 20;
const TURN = (Math.PI * 2) / 65536;
/** how high it flies above the ground, metres */
const HIGH = 25;
/** nearer the eye than this it is not drawn: it would fill the screen */
const NEAR = 16;
const ARM = 1.15;

/** Bigger than life, or nobody would find it from where the player looks. */
function shape(armed: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, col: number, hub: [number, number] | null = null) => {
    const f = g.toNonIndexed();
    f.deleteAttribute('uv');
    const n = f.attributes.position.count;
    const c = new THREE.Color(col);
    const extra = new Float32Array(n * 4);
    // A blade carries its hub and how it turns, and is always black: the rest its colour.
    for (let i = 0; i < n; i++)
      extra.set(hub ? [...hub, hub[0] * hub[1] > 0 ? 2 : 3, 0] : [c.r, c.g, 1, c.b], i * 4);
    f.setAttribute('extra', new THREE.BufferAttribute(extra, 4));
    parts.push(f);
  };
  const box = (w: number, h: number, l: number, x: number, y: number, z: number, col: number) => {
    const g = new THREE.BoxGeometry(w, h, l);
    g.translate(x, y, z);
    add(g, col);
  };
  if (armed) {
    // A bare frame, a battery strapped on top, and a rocket's warhead under it, nose first.
    box(0.36, 0.1, 1.0, 0, 0.04, 0, 0x1c1f20);
    box(0.3, 0.2, 0.6, 0, 0.19, -0.1, 0x6b5a34);
    box(0.16, 0.16, 0.14, 0, 0.12, 0.52, 0x101213);
    const tube = (r0: number, r1: number, l: number, z: number, col: number) => {
      const g = new THREE.CylinderGeometry(r0, r1, l, 10);
      g.rotateX(Math.PI / 2);
      g.translate(0, -0.2, z);
      add(g, col);
    };
    tube(0.03, 0.2, 0.5, 0.85, 0x4c5a35);
    tube(0.2, 0.2, 0.35, 0.43, 0x4c5a35);
    tube(0.2, 0.09, 0.3, 0.1, 0x4c5a35);
    tube(0.09, 0.09, 0.7, -0.4, 0x2b2f2c);
  } else {
    box(0.62, 0.26, 1.05, 0, 0, 0, 0x3d4340);
    box(0.4, 0.16, 0.62, 0, 0.2, -0.08, 0x23272a);
    box(0.26, 0.26, 0.26, 0, -0.24, 0.42, 0x15181a);
    box(0.06, 0.05, 1.1, 0.42, -0.5, 0, 0x23272a);
    box(0.06, 0.05, 1.1, -0.42, -0.5, 0, 0x23272a);
  }
  for (const i of [-1, 1]) {
    if (!armed) for (const z of [-0.3, 0.3]) box(0.05, 0.42, 0.05, i * 0.38, -0.3, z, 0x23272a);
    for (const j of [-1, 1]) {
      const arm = new THREE.BoxGeometry(0.11, 0.09, ARM * 1.35);
      arm.translate(0, 0, ARM * 0.7);
      arm.rotateY(Math.atan2(i, j));
      add(arm, 0x2c3133);
      const motor = new THREE.CylinderGeometry(0.12, 0.13, 0.24, 10);
      motor.translate(i * ARM, 0.1, j * ARM);
      add(motor, 0x15181a);
      const blade = new THREE.BoxGeometry(1.5, 0.02, 0.13);
      blade.translate(i * ARM, 0.25, j * ARM);
      add(blade, 0, [i * ARM, j * ARM]);
    }
  }
  return mergeGeometries(parts);
}

const ease = (t: number) => t * t * (3 - 2 * t);

export interface Flown {
  x: number;
  y: number;
  z: number;
  side: number;
  strikes: boolean;
}
/** One that strikes, as it is drawn: from where to where in this tick, or coming down. */
interface Flight {
  tick: number;
  a: [number, number, number];
  b: [number, number, number];
  yaw: number;
  /** nose down */
  tip: number;
  seen: number;
}
interface Falling {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  spin: number;
}

export function droneView(ground: (x: number, z: number) => number) {
  const paint = (slots: THREE.Node<'vec4'>[]) => {
    const [a, b] = slots;
    const e = attribute<'vec4'>('extra', 'vec4');
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.6 });
    const spin = (v: THREE.Node<'vec3'>, by: THREE.Node<'float'>) => {
      const c = by.cos();
      const s = by.sin();
      return vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s)));
    };
    m.positionNode = Fn(() => {
      const p = positionLocal.toVar();
      const n = normalLocal.toVar();
      If(e.z.greaterThan(1.5), () => {
        const hub = vec3(e.x, 0, e.y);
        p.assign(spin(p.sub(hub), b.y.mul(e.z.mul(2).sub(5))).add(hub));
      });
      // Nose down when it hurries.
      const tip = (v: THREE.Node<'vec3'>) =>
        vec3(v.x, v.y.sub(v.z.mul(b.x)), v.z.add(v.y.mul(b.x)));
      normalLocal.assign(spin(tip(n), a.w));
      return spin(tip(p), a.w).mul(b.z).add(a.xyz);
    })();
    m.colorNode = e.z.greaterThan(1.5).select(vec3(0.02, 0.02, 0.022), vec3(e.x, e.y, e.w));
    return m;
  };
  const crowd = new Crowd(shape(false), paint, 12, 2);
  const swarm = new Crowd(shape(true), paint, 64, 2);
  swarm.mesh.castShadow = true;
  const group = new THREE.Group();
  group.add(crowd.mesh, swarm.mesh);
  const flights = new Map<Dart, Flight>();
  const falling: Falling[] = [];
  crowd.mesh.castShadow = true;
  const up: Flown[] = [];
  return {
    mesh: group,
    /** where they are drawn */
    up,
    /** One comes down: on its way as it was, turning over. Null is one that was only looking. */
    drop(d: Dart | null, x: number, y: number, z: number) {
      const f = d && flights.get(d);
      const [vx, vy, vz] = f ? [0, 1, 2].map((i) => (f.b[i] - f.a[i]) * TPS * 0.6) : [0, 0, 0];
      if (falling.length < 24)
        falling.push({ x, y, z, vx, vy, vz, yaw: f?.yaw ?? 0, spin: 5 + Math.random() * 8 });
      if (d) flights.delete(d);
    },
    /** Those that strike, and those coming down; tells where one hits the ground. */
    strikers(
      list: readonly Dart[],
      tick: number,
      part: number,
      dt: number,
      eye: THREE.Vector3,
      landed: (x: number, y: number, z: number) => void,
    ) {
      swarm.begin();
      const put = (x: number, y: number, z: number, yaw: number, tip: number, spin: number) => {
        const far = Math.hypot(x - eye.x, y - eye.y, z - eye.z);
        if (far < NEAR / 2) return;
        const i = swarm.next();
        // Near its true size up close, and larger from far off, or nobody would see it come.
        const size = Math.max(0.36, Math.min(1.5, far / 170));
        if (i >= 0) swarm.data.set([x, y, z, yaw, tip, spin % (Math.PI * 2), size, 0], i);
      };
      for (const d of list) {
        let f = flights.get(d);
        const at = (): [number, number, number] => [
          d.x / M,
          ground(d.x / M, d.z / M) + d.y / M,
          d.z / M,
        ];
        if (!f) {
          const p = at();
          flights.set(d, (f = { tick, a: p, b: p, yaw: d.m.yaw * TURN, tip: 0, seen: tick }));
        }
        if (f.tick !== tick) {
          f.tick = tick;
          f.a = f.b;
          f.b = at();
          const [dx, dy, dz] = [0, 1, 2].map((i) => f!.b[i] - f!.a[i]);
          const l = Math.hypot(dx, dz);
          if (l > 0.05) f.yaw = Math.atan2(dx, dz);
          f.tip += (Math.max(-0.2, Math.min(1.2, 0.35 - dy / Math.max(l, 0.3))) - f.tip) * 0.35;
        }
        f.seen = tick;
        const [x, y, z] = [0, 1, 2].map((i) => f!.a[i] + (f!.b[i] - f!.a[i]) * part);
        up.push({ x, y, z, side: d.side, strikes: true });
        put(x, y, z, f.yaw, f.tip, (tick + part) * 2.7 + d.id);
      }
      for (const [d, f] of flights) if (f.seen !== tick) flights.delete(d);
      for (let i = falling.length - 1; i >= 0; i--) {
        const f = falling[i];
        f.vy -= 9.8 * dt;
        f.x += f.vx * dt;
        f.y += f.vy * dt;
        f.z += f.vz * dt;
        f.yaw += f.spin * dt;
        put(f.x, f.y, f.z, f.yaw, 0.9, 0);
        const g = ground(f.x, f.z);
        if (f.y > g) continue;
        landed(f.x, g, f.z);
        falling.splice(i, 1);
      }
      swarm.end();
    },
    draw(list: readonly Drone[], now: number, eye: THREE.Vector3) {
      crowd.begin();
      up.length = 0;
      for (const d of list) {
        const t = now - d.from;
        const end = 2 * d.go + EYES.stay;
        const k = ease(Math.min(1, Math.max(0, Math.min(t, end - t) / d.go)));
        const [dx, dz] = [d.x1 - d.x0, d.z1 - d.z0];
        const far = Math.hypot(dx, dz) / M;
        // A slow ring over the spot while it looks.
        const over = Math.max(0, Math.min(1, (t - d.go) / 40, (d.go + EYES.stay - t) / 40));
        const turn = (t - d.go) * 0.012;
        const x = (d.x0 + dx * k) / M + Math.sin(turn) * 16 * ease(over);
        const z = (d.z0 + dz * k) / M + Math.cos(turn) * 16 * ease(over);
        const rise = ease(Math.min(1, Math.max(0, Math.min(t, end - t) / 50)));
        const y = ground(x, z) + 0.8 + rise * HIGH + Math.sin(now * 0.09) * 0.4 * rise;
        const home = t > d.go + EYES.stay;
        const way = Math.atan2(home ? -dx : dx, home ? -dz : dz);
        const fast = far > 0 ? 4 * k * (1 - k) * 0.4 : 0;
        const yaw = way + (home ? 0 : Math.max(0, turn + Math.PI / 2) * ease(over));
        up.push({ x, y, z, side: d.side, strikes: false });
        if (Math.hypot(x - eye.x, y - eye.y, z - eye.z) < NEAR) continue;
        const i = crowd.next();
        if (i < 0) break;
        crowd.data.set([x, y, z, yaw, fast, (now * 2.1) % (Math.PI * 2), 1, 0], i);
      }
      crowd.end();
    },
  };
}
