// What the armies put up: every building of a kind in one draw, each piece let down into place as
// the work goes on. Shapes are made here until the finished models arrive (art/front).
import * as THREE from 'three/webgpu';
import {
  attribute,
  float,
  Fn,
  mix,
  normalLocal,
  positionLocal,
  positionWorld,
  smoothstep,
  varying,
  vec3,
} from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { fbm } from '../client/noisetex';
import { Crowd } from '../command/crowd';
import type { BuildingKind } from '../sim/front/kinds';

type G = THREE.BufferGeometry;

/** Muted paint: canvas, sheet steel, earth, timber. */
const TENT = 0x666a4e;
const TENT2 = 0x5a5e47;
const EARTH = 0x7a6d55;
const BAG = 0x8f8468;
const STEEL = 0x767b78;
const DARK = 0x3a3f3c;
const GREEN = 0x4d5541;
const WOOD = 0x7b6547;
const RUST = 0x6e4f3b;
const CONCRETE = 0x8a877f;
/** the cloth of a flag takes the colour of its side */
const CLOTH = 1;

/** Collects the pieces of one building; `step` is when in the work a piece appears, 0 to 1. */
class Kit {
  parts: G[] = [];
  step = 0;
  private c = new THREE.Color();
  add(g: G, col: number, cloth = 0) {
    const f = g.index ? g.toNonIndexed() : g;
    for (const n of Object.keys(f.attributes))
      if (n !== 'position' && n !== 'normal') f.deleteAttribute(n);
    const n = f.attributes.position.count;
    const color = new Float32Array(n * 3);
    const extra = new Float32Array(n * 4);
    this.c.set(col);
    f.computeBoundingBox();
    for (let i = 0; i < n; i++) {
      this.c.toArray(color, i * 3);
      extra[i * 4] = this.step;
      extra[i * 4 + 1] = cloth;
    }
    f.setAttribute('color', new THREE.BufferAttribute(color, 3));
    f.setAttribute('extra', new THREE.BufferAttribute(extra, 4));
    this.parts.push(f);
    return this;
  }
  box(x: number, y: number, z: number, sx: number, sy: number, sz: number, col: number, turn = 0) {
    const g = new THREE.BoxGeometry(sx, sy, sz);
    if (turn) g.rotateY(turn);
    g.translate(x, y + sy / 2, z);
    return this.add(g, col);
  }
  tube(x: number, y: number, z: number, r: number, h: number, col: number, r2 = r, lie = false) {
    const g = new THREE.CylinderGeometry(r2, r, h, 10);
    if (lie) g.rotateZ(Math.PI / 2).translate(x, y + r, z);
    else g.translate(x, y + h / 2, z);
    return this.add(g, col);
  }
  /** a tent or a pitched roof along z */
  gable(
    x: number,
    y: number,
    z: number,
    w: number,
    wall: number,
    h: number,
    l: number,
    col: number,
  ) {
    const s = new THREE.Shape();
    s.moveTo(-w / 2, 0);
    s.lineTo(w / 2, 0);
    s.lineTo(w / 2, wall);
    s.lineTo(0, h);
    s.lineTo(-w / 2, wall);
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: l, bevelEnabled: false });
    g.translate(x, y, z - l / 2);
    return this.add(g, col);
  }
  /** a half round roof along z */
  vault(x: number, y: number, z: number, r: number, l: number, col: number) {
    const g = new THREE.CylinderGeometry(r, r, l, 18, 1, false, 0, Math.PI);
    g.rotateZ(Math.PI / 2).rotateY(Math.PI / 2);
    g.translate(x, y, z);
    return this.add(g, col);
  }
  /** a row of sandbags from one point to another, some courses high */
  bags(x0: number, z0: number, x1: number, z1: number, rows: number, col = BAG) {
    const l = Math.hypot(x1 - x0, z1 - z0);
    const a = Math.atan2(-(z1 - z0), x1 - x0);
    const n = Math.max(1, Math.round(l / 0.52));
    for (let r = 0; r < rows; r++)
      for (let i = 0; i < n; i++) {
        const k = (i + (r % 2 ? 0.5 : 0) + 0.25) / n;
        if (k > 1) continue;
        const g = new THREE.SphereGeometry(0.5, 7, 5);
        g.scale(0.6, 0.27, 0.42);
        g.rotateY(a + Math.sin(i * 7.3 + r * 3.1) * 0.16);
        g.translate(x0 + (x1 - x0) * k, 0.12 + r * 0.21, z0 + (z1 - z0) * k);
        this.add(g, col + ((i * 5 + r * 3) % 4) * 0x020202);
      }
    return this;
  }
  /** a wall of earth in wire baskets */
  earth(x0: number, z0: number, x1: number, z1: number, h: number) {
    const l = Math.hypot(x1 - x0, z1 - z0);
    const a = Math.atan2(-(z1 - z0), x1 - x0);
    const n = Math.max(1, Math.round(l / 1.1));
    for (let i = 0; i < n; i++) {
      const k = (i + 0.5) / n;
      this.box(
        x0 + (x1 - x0) * k,
        0,
        z0 + (z1 - z0) * k,
        (l / n) * 0.97,
        h * (0.97 + ((i * 7) % 5) * 0.015),
        1.05,
        EARTH + ((i * 3) % 4) * 0x030302,
        a,
      );
    }
    return this;
  }
  flag(x: number, y: number, z: number, h: number) {
    this.tube(x, y, z, 0.05, h, DARK);
    const g = new THREE.PlaneGeometry(1.7, 1, 6, 1);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 3) * 0.12);
    g.translate(x + 0.9, y + h - 0.6, z);
    this.add(g, 0x888888, CLOTH);
    return this;
  }
  mast(x: number, z: number, h: number) {
    this.tube(x, 0, z, 0.09, h, STEEL, 0.04);
    for (let i = 1; i < 4; i++)
      this.box(x, (h * (i + 3)) / 7.2, z, 0.9 - i * 0.15, 0.04, 0.04, STEEL);
    return this;
  }
  crate(x: number, z: number, s = 1, y = 0) {
    return this.box(x, y, z, 1.2 * s, 0.8 * s, 0.9 * s, (x * 7 + z * 3) & 1 ? GREEN : WOOD, x * z);
  }
  done(): G {
    return mergeGeometries(this.parts);
  }
}

const MAKE: Record<BuildingKind, () => G> = {
  command() {
    const k = new Kit();
    k.box(0, -0.4, 0, 15, 0.5, 23, 0x6a6353);
    k.step = 0.12;
    k.earth(-7.2, -11, -7.2, 9, 1.9)
      .earth(7.2, -11, 7.2, 9, 1.9)
      .earth(-7.2, -11.2, 7.2, -11.2, 1.9);
    k.step = 0.3;
    for (const [x, z] of [
      [-3.6, -4],
      [3.4, -4],
      [0, 3.6],
    ])
      k.box(x, 0.2, z, x ? 2.5 : 9, 2.6, x ? 9 : 2.6, GREEN);
    k.step = 0.55;
    k.box(-3.6, 2.8, -4, 2.5, 2.4, 6, 0x565e49).box(3.4, 2.8, -5, 2.5, 0.9, 1.4, STEEL);
    k.box(0, 0.2, 4.95, 1.1, 2.1, 0.1, DARK).box(0, 2.8, 4, 4, 0.12, 3.4, TENT);
    k.step = 0.72;
    k.gable(0, 0.2, -4, 4.4, 2.2, 3.4, 8, TENT);
    k.step = 0.85;
    k.mast(-5.6, 5.4, 12).mast(5.6, -8.6, 9).flag(4.6, 0, 9.4, 8.5);
    k.step = 0.95;
    k.crate(5, 6).crate(5.2, 7.4).crate(-4.9, 8).bags(-6.4, 11, -2, 11, 4).bags(2, 11, 6.4, 11, 4);
    return k.done();
  },
  depot() {
    const k = new Kit();
    k.box(0, -0.4, 0, 17, 0.5, 15, 0x6d6656);
    k.step = 0.2;
    k.earth(-8.2, -7, -8.2, 5, 1.8).earth(-8.2, -7.2, 8.2, -7.2, 1.8).earth(8.2, -7, 8.2, 1, 1.8);
    k.step = 0.45;
    for (const x of [-5, -1.6]) k.box(x, 0.15, -3.4, 2.8, 1.1, 5, 0x4a5148);
    k.step = 0.65;
    k.gable(4, 0.1, -2.4, 6.4, 2.4, 3.7, 8, TENT2);
    k.step = 0.85;
    for (let i = 0; i < 12; i++) k.crate(-6 + (i % 5) * 1.6, 2.6 + Math.floor(i / 5) * 1.3, 1, 0.1);
    for (let i = 0; i < 4; i++) k.crate(-5.2 + i * 1.6, 2.8, 0.9, 0.9);
    for (let i = 0; i < 7; i++)
      k.tube(4.2 + (i % 4) * 0.75, 0.1, 4 + Math.floor(i / 4) * 0.8, 0.3, 0.9, RUST);
    k.flag(7.4, 0, 6.6, 6);
    return k.done();
  },
  barracks() {
    const k = new Kit();
    k.box(0, -0.35, 0, 11, 0.45, 17, 0x6f6756);
    k.step = 0.3;
    for (const x of [-2.9, 2.9])
      for (const z of [-7, -2.4, 2.2, 6.6]) k.box(x, 0.1, z, 5, 0.12, 0.12, WOOD);
    k.step = 0.5;
    k.gable(-2.9, 0.1, -0.6, 4.9, 1.7, 3.2, 14, TENT);
    k.step = 0.7;
    k.gable(2.9, 0.1, -0.6, 4.9, 1.7, 3.2, 14, TENT2);
    for (const x of [-2.9, 2.9]) k.box(x, 0.1, 6.45, 1.2, 1.9, 0.08, DARK);
    k.step = 0.85;
    k.bags(-5.2, 8.2, -1.4, 8.2, 3).bags(1.4, 8.2, 5.2, 8.2, 3).crate(-4.8, 7).crate(4.6, 7.1);
    k.tube(0, 0.1, -6, 0.13, 3.8, DARK).flag(0, 0, 7.8, 6.4);
    return k.done();
  },
  motors() {
    const k = new Kit();
    k.box(0, -0.35, 0, 17, 0.45, 19, CONCRETE);
    k.step = 0.25;
    for (const x of [-8, 0, 8]) for (const z of [-9, -3, 3]) k.box(x, 0.1, z, 0.3, 4.6, 0.3, STEEL);
    k.step = 0.5;
    k.box(-8.2, 0.1, -3, 0.15, 4.4, 12.4, 0x687069).box(0, 0.1, -9.2, 16.4, 4.4, 0.15, 0x687069);
    k.step = 0.68;
    k.gable(0, 4.3, -3, 17, 0.35, 1.7, 13, 0x596058);
    k.step = 0.85;
    for (let i = 0; i < 9; i++)
      k.tube(6.4 - (i % 3) * 1.1, 0.1 + Math.floor(i / 3) * 0.32, 6.6, 0.52, 0.3, 0x24262a);
    for (let i = 0; i < 5; i++) k.tube(-7.2 + i * 0.75, 0.1, 7.6, 0.3, 0.9, i % 2 ? RUST : GREEN);
    k.box(-5, 0.1, 3.4, 2.6, 0.9, 5, 0x5f6460).crate(3, -7).flag(7.7, 0, 8.6, 7);
    return k.done();
  },
  armour() {
    const k = new Kit();
    k.box(0, -0.35, 0, 19, 0.45, 25, CONCRETE);
    k.step = 0.2;
    for (const x of [-8.8, 8.8])
      for (let i = 0; i < 6; i++) k.box(x, 0.1, -11.4 + i * 4, 0.4, 6, 0.4, STEEL);
    k.step = 0.42;
    k.box(-9, 0.1, -1.4, 0.18, 5.8, 20, 0x6d726d).box(9, 0.1, -1.4, 0.18, 5.8, 20, 0x6d726d);
    k.box(0, 0.1, -11.5, 18, 5.8, 0.18, 0x6d726d);
    k.step = 0.62;
    k.gable(0, 5.8, -1.4, 18.6, 0.3, 2.3, 20.4, 0x575d58);
    k.step = 0.78;
    k.box(-6.7, 0.1, 8.7, 4.4, 5.6, 0.16, 0x5d635e).box(6.7, 0.1, 8.7, 4.4, 5.6, 0.16, 0x5d635e);
    k.box(0, 0.1, 8.5, 9, 5.2, 0.1, 0x191b1b);
    k.step = 0.9;
    for (const x of [-7.6, 7.6]) k.box(x, 0.1, 11.4, 0.35, 5.2, 0.35, 0x8a7a3f);
    k.box(0, 5.2, 11.4, 15.8, 0.5, 0.5, 0x8a7a3f).crate(7, 10).crate(-7.2, 10.2).flag(9, 0, 12, 9);
    return k.done();
  },
  forward() {
    const k = new Kit();
    k.box(0, -0.3, 0, 9.4, 0.4, 9.4, 0x6f6756);
    k.step = 0.3;
    k.bags(-4.6, -4.6, 4.6, -4.6, 4).bags(-4.6, -4.6, -4.6, 3, 4).bags(4.6, -4.6, 4.6, 3, 4);
    k.step = 0.6;
    k.gable(-1.2, 0.1, -0.8, 5, 1.7, 3, 6, TENT);
    k.box(-1.2, 0.1, 2.24, 1.2, 1.8, 0.08, DARK);
    k.step = 0.85;
    k.box(-3.1, 1.5, 2.26, 0.9, 0.9, 0.05, 0x3f6a4a).box(-3.1, 1.83, 2.3, 0.6, 0.2, 0.05, 0xcfcabb);
    k.box(-3.1, 1.63, 2.3, 0.2, 0.6, 0.05, 0xcfcabb)
      .crate(2.9, 1)
      .crate(3, 2.3)
      .crate(2.9, 1.4, 0.8, 0.8);
    k.flag(4, 0, 4, 6.5);
    return k.done();
  },
  mortars() {
    const k = new Kit();
    k.box(0, -0.35, 0, 8.6, 0.42, 8.6, 0x5f553f);
    k.step = 0.25;
    k.earth(-4.4, -4.2, -4.4, 4.2, 1.3)
      .earth(4.4, -4.2, 4.4, 4.2, 1.3)
      .earth(-4.2, -4.4, 4.2, -4.4, 1.3);
    k.earth(-4.2, 4.4, -1.2, 4.4, 1.3).earth(1.2, 4.4, 4.2, 4.4, 1.3);
    k.step = 0.75;
    for (const x of [-1.7, 1.7]) {
      const g = new THREE.CylinderGeometry(0.09, 0.11, 1.9, 9);
      g.rotateX(0.42).translate(x, 0.95, 0.6);
      k.add(g, DARK);
      k.tube(x, 0.06, 0.2, 0.45, 0.08, STEEL).box(x, 0.1, 1.1, 0.07, 1, 0.07, DARK);
    }
    k.step = 0.9;
    k.crate(-3, -2.8, 0.9).crate(-1.8, -3, 0.9).crate(2.6, -3, 0.9).flag(3.6, 0, -3.6, 5);
    return k.done();
  },
  drones() {
    const k = new Kit();
    k.box(0, -0.3, 0, 7.4, 0.4, 7.4, 0x6f6756);
    k.step = 0.3;
    k.box(-1.4, 0.1, -1.6, 2.5, 2.6, 3.6, GREEN);
    k.step = 0.6;
    k.bags(-3.6, 3.6, 3.6, 3.6, 3)
      .box(2, 0.1, -1.6, 1.7, 0.5, 1.7, STEEL)
      .box(2, 0.1, 1.2, 1.7, 0.5, 1.7, STEEL);
    k.step = 0.85;
    k.mast(-2.9, 1.4, 8)
      .box(2, 0.62, -1.6, 0.9, 0.14, 0.2, DARK)
      .box(2, 0.62, -1.6, 0.2, 0.14, 0.9, DARK);
    k.flag(3.2, 0, 3, 5.5);
    return k.done();
  },
  bunker() {
    const k = new Kit();
    k.bags(-2.8, 2.6, -1.3, 2.6, 7).bags(1.3, 2.6, 2.8, 2.6, 7).bags(-1.4, 2.6, 1.4, 2.6, 4);
    k.step = 0.4;
    k.bags(-2.8, -2.6, 2.8, -2.6, 7).bags(-2.8, -2.6, -2.8, 2.6, 7).bags(2.8, -2.6, 2.8, 2.6, 7);
    k.box(0, 0, 0, 4.6, 1.2, 4.2, 0x1c1a17);
    k.step = 0.75;
    for (let i = 0; i < 9; i++) k.tube(0, 1.55, -2.6 + i * 0.66, 0.17, 6, WOOD, 0.17, true);
    k.step = 0.9;
    k.box(0, 1.86, 0, 5.2, 0.4, 5, 0x5d553f).bags(-2.4, 2.2, 2.4, 2.2, 1);
    return k.done();
  },
  gunpit() {
    const k = new Kit();
    k.box(0, -0.3, 0, 6.6, 0.36, 6.6, 0x5f553f);
    k.step = 0.25;
    const n = 9;
    for (let i = 0; i < n; i++) {
      const a = 0.75 + (i / n) * (Math.PI * 2 - 1.5) - Math.PI;
      const b = 0.75 + ((i + 1) / n) * (Math.PI * 2 - 1.5) - Math.PI;
      const r = 3.5;
      // Open behind, at -z.
      k.bags(Math.sin(a + Math.PI * 2) * r, Math.cos(a) * r, Math.sin(b) * r, Math.cos(b) * r, 4);
    }
    k.step = 0.8;
    k.crate(-2.2, -1.9, 0.9).crate(2.1, -1.8, 0.9).flag(-3.2, 0, -3.2, 4.5);
    return k.done();
  },
  sandbags: () => new Kit().bags(-3, 0.18, 3, 0.18, 5).bags(-3, -0.2, 3, -0.2, 4).done(),
  wire() {
    const k = new Kit();
    for (let i = 0; i < 4; i++) k.box(-2.7 + i * 1.8, 0, 0, 0.07, 1, 0.07, WOOD);
    for (let i = 0; i < 26; i++) {
      const g = new THREE.TorusGeometry(0.42, 0.013, 3, 12);
      g.rotateY(Math.PI / 2 + Math.sin(i * 2.1) * 0.5).translate(-2.95 + i * 0.235, 0.44, 0);
      k.add(g, 0x5d5c57);
    }
    return k.done();
  },
  pontoon() {
    const k = new Kit();
    // One bay, eight metres of it along z.
    for (const x of [-2.2, 2.2]) k.box(x, -0.75, 0, 2.3, 0.75, 7.6, 0x4b534a);
    k.box(0, -0.1, 0, 6.2, 0.16, 7.9, 0x6a6f69);
    for (const x of [-3.1, 3.1]) k.box(x, 0.05, 0, 0.14, 0.14, 7.9, 0x8a7a3f);
    for (let i = 0; i < 6; i++) k.box(0, 0.055, -3.3 + i * 1.32, 5.6, 0.03, 0.1, 0x575c57);
    return k.done();
  },
};
/** A pole, a flag and some sandbags: a house that has been taken over. */
const sign = () => {
  const k = new Kit();
  k.flag(0, -1, 0, 4.8);
  return k.done();
};
/** The gun in a gun pit, which turns by itself. */
const cannon = () => {
  const k = new Kit();
  const g = new THREE.CylinderGeometry(0.07, 0.1, 4.4, 9);
  g.rotateX(Math.PI / 2).translate(0, 1.15, 2.2);
  k.add(g, GREEN);
  k.tube(0, 1.02, 4.3, 0.13, 0.4, DARK);
  k.box(0, 0.5, 0.35, 2.3, 1.25, 0.09, GREEN).box(0, 0.8, -0.4, 0.4, 0.5, 1.3, DARK);
  for (const x of [-1.05, 1.05]) {
    const w = new THREE.CylinderGeometry(0.48, 0.48, 0.24, 14);
    w.rotateZ(Math.PI / 2).translate(x, 0.5, 0);
    k.add(w, 0x26282a);
    const t = new THREE.BoxGeometry(0.14, 0.14, 3);
    t.rotateY(x * 0.35).translate(x * 1.3, 0.3, -1.7);
    k.add(t, GREEN);
  }
  return k.done();
};

/** Rubble in a unit square: chunks keep their size while the heap takes the size of the house. */
function heap(seed: number): G {
  let a = seed;
  const rnd = () => {
    a = (Math.imul(a, 1103515245) + 12345) & 0x7fffffff;
    return a / 0x7fffffff;
  };
  const parts: G[] = [];
  const top = (x: number, z: number) =>
    Math.max(0, 1 - Math.max(Math.abs(x), Math.abs(z)) ** 2.2) *
    (0.62 + 0.38 * Math.sin(x * 5 + z * 7 + seed));
  const piece = (g: G, x: number, y: number, z: number, col: number) => {
    const f = g.index ? g.toNonIndexed() : g;
    const n = f.attributes.position.count;
    const c = new THREE.Color(col).multiplyScalar(0.8 + rnd() * 0.4);
    const color = new Float32Array(n * 3);
    const extra = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      c.toArray(color, i * 3);
      extra.set([x, y, z, col === 0 ? 1 : 0], i * 4);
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
    new THREE.Color(0x6b6054).multiplyScalar(0.82 + rnd() * 0.3).toArray(color, i * 3);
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
  for (let i = 0; i < 150; i++) {
    const x = (rnd() * 2 - 1) * 1.05;
    const z = (rnd() * 2 - 1) * 1.05;
    const y = top(x, z);
    const r = rnd();
    if (r < 0.5)
      piece(
        spin(new THREE.BoxGeometry(0.3 + rnd() * 0.8, 0.2 + rnd() * 0.4, 0.3 + rnd() * 0.5)),
        x,
        y,
        z,
        rnd() < 0.5 ? 0x80503c : 0x948b7a,
      );
    else if (r < 0.72)
      piece(spin(new THREE.BoxGeometry(1.2 + rnd() * 1.6, 0.24, 0.8 + rnd())), x, y, z, 0x989282);
    else if (r < 0.9)
      piece(spin(new THREE.BoxGeometry(0.16, 0.16, 2 + rnd() * 2.6)), x, y, z, 0x54432f);
    else piece(spin(new THREE.BoxGeometry(1.1 + rnd(), 0.08, 1 + rnd())), x, y, z, 0x74432f);
  }
  return mergeGeometries(parts);
}

const OURS = new THREE.Color(0x2f5b86);
const THEIRS = new THREE.Color(0x8c3b2c);

const skin = (
  hurt?: THREE.Node<'float'>,
  side?: THREE.Node<'float'>,
  ghost?: THREE.Node<'float'>,
) =>
  Fn(() => {
    const base = varying(attribute<'vec3'>('color', 'vec3')).toVar();
    const q = positionWorld;
    if (side) {
      const cloth = varying(attribute<'vec4'>('extra', 'vec4').y);
      const mine = vec3(OURS.r, OURS.g, OURS.b);
      const other = vec3(THEIRS.r, THEIRS.g, THEIRS.b);
      base.assign(mix(base, mix(mine, other, side), cloth));
    }
    const grime = fbm(q.xz.mul(0.8).add(q.yy.mul(0.7)));
    const fine = fbm(q.xz.mul(3.1).add(q.yy.mul(2.3)));
    base.mulAssign(grime.mul(0.22).add(fine.mul(0.12)).add(0.96));
    // Mud comes up the first half metre.
    if (hurt) {
      const char = smoothstep(-0.35, 0.5, grime.add(hurt.mul(1.5)).sub(0.7)).mul(hurt);
      base.assign(mix(base, vec3(0.05, 0.045, 0.04), char.mul(0.85)));
    }
    if (ghost) {
      const no = ghost.greaterThan(1.5).select(float(1), float(0));
      const tint = mix(vec3(0.42, 0.62, 0.4), vec3(0.72, 0.2, 0.14), no);
      base.assign(mix(base, tint, ghost.greaterThan(0.5).select(float(0.72), float(0))));
    }
    return base;
  })();

/** Where one stands: middle, height, and the way its front looks. */
export interface Put {
  kind: BuildingKind | 'sign' | 'cannon';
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
}

export function baseView() {
  const group = new THREE.Group();
  const look = (slots: THREE.Node<'vec4'>[]) => {
    const [a, b] = slots;
    const m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.9 });
    m.positionNode = Fn(() => {
      const when = attribute<'vec4'>('extra', 'vec4').x;
      const k = smoothstep(when, when.add(0.09), b.x.mul(1.1));
      const c = a.w.cos();
      const s = a.w.sin();
      const turn = (v: THREE.Node<'vec3'>) =>
        vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s)));
      normalLocal.assign(turn(normalLocal));
      const p = positionLocal.add(vec3(0, k.oneMinus().mul(1.6), 0));
      return turn(p)
        .mul(k.greaterThan(0.001).select(float(1), float(0)))
        .add(a.xyz);
    })();
    m.colorNode = skin(varying(b.y), varying(b.z), varying(b.w));
    return m;
  };
  const crowds = new Map<Put['kind'], Crowd>();
  const make = (kind: Put['kind'], g: G, max: number) => {
    const c = new Crowd(g, look, max, 2);
    c.mesh.geometry.setAttribute('color', g.getAttribute('color'));
    c.mesh.castShadow = c.mesh.receiveShadow = true;
    c.mesh.name = kind;
    crowds.set(kind, c);
    group.add(c.mesh);
  };
  for (const kind of Object.keys(MAKE) as BuildingKind[])
    make(
      kind,
      MAKE[kind](),
      kind === 'sandbags' || kind === 'wire' ? 260 : kind === 'pontoon' ? 90 : 24,
    );
  make('sign', sign(), 60);
  make('cannon', cannon(), 24);

  // Earth thrown up to make the ground level: a block with its top at the building's foot.
  const block = new THREE.BoxGeometry(2, 4, 2);
  block.translate(0, -2, 0);
  const earth = new Float32Array(block.attributes.position.count * 3);
  for (let i = 0; i < earth.length; i += 3) new THREE.Color(0x6a604d).toArray(earth, i);
  block.setAttribute('color', new THREE.BufferAttribute(earth, 3));
  const pads = new Crowd(
    block,
    (slots) => {
      const [a, b] = slots;
      const m = new THREE.MeshStandardNodeMaterial({ roughness: 1 });
      m.positionNode = Fn(() => {
        const c = a.w.cos();
        const s = a.w.sin();
        const turn = (v: THREE.Node<'vec3'>) =>
          vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s)));
        normalLocal.assign(turn(normalLocal));
        // Wider at the bottom: loose earth does not stand up straight.
        const out = positionLocal.y.mul(-0.3);
        const p = vec3(
          positionLocal.x.mul(b.x.add(out)),
          positionLocal.y,
          positionLocal.z.mul(b.y.add(out)),
        );
        return turn(p).add(a.xyz);
      })();
      m.colorNode = skin();
      return m;
    },
    90,
    2,
  );
  pads.mesh.geometry.setAttribute('color', block.getAttribute('color'));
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
    m.colorNode = skin();
    return m;
  };
  const heaps = [3, 11, 29].map((seed) => {
    const g = heap(seed);
    const c = new Crowd(g, fallen, 80, 3);
    c.mesh.geometry.setAttribute('color', g.getAttribute('color'));
    c.mesh.castShadow = c.mesh.receiveShadow = true;
    group.add(c.mesh);
    return c;
  });
  return {
    group,
    draw(list: readonly Put[], ruins: readonly Heap[], level: readonly Pad[]) {
      pads.begin();
      for (const o of level) {
        const k = pads.next();
        if (k >= 0) pads.data.set([o.x, o.y, o.z, o.yaw, o.hw, o.hl, 0, 0], k);
      }
      pads.end();
      for (const c of crowds.values()) c.begin();
      for (const o of list) {
        const c = crowds.get(o.kind)!;
        const k = c.next();
        if (k >= 0) c.data.set([o.x, o.y, o.z, o.yaw, o.done, o.hurt, o.side, o.ghost ?? 0], k);
      }
      for (const c of crowds.values()) c.end();
      for (const c of heaps) c.begin();
      ruins.forEach((o, i) => {
        const c = heaps[i % heaps.length];
        const k = c.next();
        const size = Math.min(1.7, 0.75 + Math.sqrt(o.hl * o.hw) * 0.07);
        if (k >= 0) c.data.set([o.x, o.y, o.z, o.c, o.hl, o.hw, o.high, o.s, o.up, size, 0, 0], k);
      });
      for (const c of heaps) c.end();
    },
  };
}
