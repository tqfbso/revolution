// The drones: the one that looks, and the one that strikes.
import * as THREE from 'three/webgpu';
import { attribute, Fn, If, normalLocal, positionLocal, vec3 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Crowd } from '../command/crowd';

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

export interface DroneView {
  group: THREE.Group;
  begin(): void;
  /** `tip`: nose down; `spin`: how far its blades have gone round */
  put(
    armed: boolean,
    x: number,
    y: number,
    z: number,
    yaw: number,
    tip: number,
    spin: number,
  ): void;
  end(): void;
}

export function droneView(): DroneView {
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
  const [looks, strikes] = [false, true].map((armed) => {
    const c = new Crowd(shape(armed), paint, 160, 2);
    c.mesh.castShadow = true;
    return c;
  });
  const group = new THREE.Group();
  group.add(looks.mesh, strikes.mesh);
  return {
    group,
    begin() {
      looks.begin();
      strikes.begin();
    },
    put(armed, x, y, z, yaw, tip, spin) {
      const c = armed ? strikes : looks;
      const i = c.next();
      if (i >= 0) c.data.set([x, y, z, yaw, tip, spin % (Math.PI * 2), 1, 0], i);
    },
    end() {
      looks.end();
      strikes.end();
    },
  };
}
