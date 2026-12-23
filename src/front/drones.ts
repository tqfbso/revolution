// The drones, theirs and ours: up from the drone post, over a spot for a while, and home again.
import * as THREE from 'three/webgpu';
import { attribute, Fn, If, normalLocal, positionLocal, vec3 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Crowd } from '../command/crowd';
import { type Drone, EYES } from '../sim/front/war';

const M = 1000;
/** how high it flies above the ground, metres */
const HIGH = 25;
/** nearer the eye than this it is not drawn: it would fill the screen */
const NEAR = 16;
const ARM = 1.15;

/** Bigger than life, or nobody would find it from where the player looks. */
function shape(): THREE.BufferGeometry {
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
  box(0.62, 0.26, 1.05, 0, 0, 0, 0x3d4340);
  box(0.4, 0.16, 0.62, 0, 0.2, -0.08, 0x23272a);
  box(0.26, 0.26, 0.26, 0, -0.24, 0.42, 0x15181a);
  box(0.06, 0.05, 1.1, 0.42, -0.5, 0, 0x23272a);
  box(0.06, 0.05, 1.1, -0.42, -0.5, 0, 0x23272a);
  for (const i of [-1, 1]) {
    for (const z of [-0.3, 0.3]) box(0.05, 0.42, 0.05, i * 0.38, -0.3, z, 0x23272a);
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
}

export function droneView(ground: (x: number, z: number) => number) {
  const crowd = new Crowd(
    shape(),
    (slots) => {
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
        return spin(tip(p), a.w).add(a.xyz);
      })();
      m.colorNode = e.z.greaterThan(1.5).select(vec3(0.02, 0.02, 0.022), vec3(e.x, e.y, e.w));
      return m;
    },
    12,
    2,
  );
  crowd.mesh.castShadow = true;
  const up: Flown[] = [];
  return {
    mesh: crowd.mesh,
    /** where they are drawn */
    up,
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
        up.push({ x, y, z, side: d.side });
        if (Math.hypot(x - eye.x, y - eye.y, z - eye.z) < NEAR) continue;
        const i = crowd.next();
        if (i < 0) break;
        crowd.data.set([x, y, z, yaw, fast, (now * 2.1) % (Math.PI * 2), 0, 0], i);
      }
      crowd.end();
    },
  };
}
