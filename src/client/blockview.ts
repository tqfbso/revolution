// Builds the picture of the block from its structure (src/sim/block.ts): walls with real
// window and door openings, slabs, stairs, parapets, ground and props. Grey box in spike 2,
// with materials ready for final art. All boxes are instanced; see boxes.ts.
import * as THREE from 'three/webgpu';
import {
  abs,
  color,
  float,
  fract,
  mix,
  mx_noise_float,
  normalWorld,
  positionWorld,
  step,
} from 'three/tsl';
import {
  BAY,
  PANEL_DOOR,
  PANEL_OPEN,
  PANEL_SOLID,
  PANEL_WINDOW,
  PARAPET,
  PROP_BARRIER,
  PROP_BENCH,
  PROP_BIN,
  PROP_CAR,
  PROP_CRATE,
  PROP_LAMP,
  PROP_RUBBLE,
  PROP_SANDBAG,
  PROP_TREE,
  SLAB,
  STOREY,
  WALL,
  type Block,
  type Panel,
} from '../sim/block';
import { boxMesh, type Box } from './boxes';

const M = 1 / 1000; // millimetres to metres

/** A physically based grey-box material with a little large-scale variation, so flat
 * surfaces do not read as plastic. Colour comes from the instance tint. */
function material(
  base: number,
  roughness: number,
  variation = 0.12,
  scale = 0.35,
): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness, metalness: 0 });
  const n = mx_noise_float(positionWorld.mul(scale)).mul(variation).add(1);
  const fine = mx_noise_float(positionWorld.mul(4.0))
    .mul(variation * 0.35)
    .add(1);
  mat.colorNode = color(base).mul(n).mul(fine);
  return mat;
}

const BUILDING_TINTS = [0xd8d0c2, 0xc9c3b6, 0xbfb6a6, 0xd2c8b8, 0xb8b2a8, 0xcfc7b4];

function panelBoxes(p: Panel, tint: number, part: number, out: Box[]): void {
  const t = WALL / 2;
  const alongX = p.az === p.bz;
  const a = alongX ? Math.min(p.ax, p.bx) : Math.min(p.az, p.bz);
  const b = alongX ? Math.max(p.ax, p.bx) : Math.max(p.az, p.bz);
  const c = alongX ? p.az : p.ax;
  const push = (u0: number, u1: number, y0: number, y1: number) => {
    if (u1 <= u0 || y1 <= y0) return;
    out.push(
      alongX
        ? {
            x0: u0 * M,
            x1: u1 * M,
            y0: y0 * M,
            y1: y1 * M,
            z0: (c - t) * M,
            z1: (c + t) * M,
            tint,
            part,
          }
        : {
            x0: (c - t) * M,
            x1: (c + t) * M,
            y0: y0 * M,
            y1: y1 * M,
            z0: u0 * M,
            z1: u1 * M,
            tint,
            part,
          },
    );
  };
  const y0 = p.y0;
  const y1 = p.y1 - SLAB;
  if (p.kind === PANEL_SOLID) {
    push(a, b, y0, y1);
  } else if (p.kind === PANEL_WINDOW) {
    const pier = (b - a - 1600) / 2;
    push(a, b, y0, y0 + 900); // sill wall
    push(a, b, y0 + 2200, y1); // lintel
    push(a, a + pier, y0 + 900, y0 + 2200);
    push(b - pier, b, y0 + 900, y0 + 2200);
  } else if (p.kind === PANEL_DOOR || p.kind === PANEL_OPEN) {
    const pier = (b - a - 1100) / 2;
    push(a, a + pier, y0, y0 + 2200);
    push(b - pier, b, y0, y0 + 2200);
    push(a, b, y0 + 2200, y1);
  }
}

export interface BlockView {
  group: THREE.Group;
  /** instanced meshes by layer, so destruction can hide parts later */
  layers: Record<string, THREE.InstancedMesh>;
  stats: { boxes: number; props: number };
}

export function buildBlockView(block: Block): BlockView {
  const group = new THREE.Group();
  const layers: Record<string, THREE.InstancedMesh> = {};

  const exterior: Box[] = [];
  const interior: Box[] = [];
  const slabs: Box[] = [];
  const roofs: Box[] = [];
  const stairs: Box[] = [];
  const frames: Box[] = [];

  block.panels.forEach((p, idx) => {
    const tint = p.side < 0 ? 0xe4e0d8 : BUILDING_TINTS[p.building % BUILDING_TINTS.length];
    panelBoxes(p, tint, idx, p.side < 0 ? interior : exterior);
    if (p.kind === PANEL_WINDOW && p.side >= 0) {
      // A thin dark frame inside the opening keeps windows readable from afar.
      const alongX = p.az === p.bz;
      const a = alongX ? Math.min(p.ax, p.bx) : Math.min(p.az, p.bz);
      const b = alongX ? Math.max(p.ax, p.bx) : Math.max(p.az, p.bz);
      const c = alongX ? p.az : p.ax;
      const mid = (a + b) / 2;
      const y = p.y0;
      const fr = (u0: number, u1: number, v0: number, v1: number) =>
        frames.push(
          alongX
            ? {
                x0: u0 * M,
                x1: u1 * M,
                y0: v0 * M,
                y1: v1 * M,
                z0: (c - 40) * M,
                z1: (c + 40) * M,
                tint: 0xffffff,
                part: idx,
              }
            : {
                x0: (c - 40) * M,
                x1: (c + 40) * M,
                y0: v0 * M,
                y1: v1 * M,
                z0: u0 * M,
                z1: u1 * M,
                tint: 0xffffff,
                part: idx,
              },
        );
      fr(mid - 800, mid + 800, y + 880, y + 960); // sill board
      fr(mid - 30, mid + 30, y + 900, y + 2200); // mullion
    }
  });

  block.slabs.forEach((s, idx) => {
    if (s.stair) return;
    const bld = block.buildings[s.building];
    const top = s.floor === bld.floors;
    (top ? roofs : slabs).push({
      x0: s.x0 * M,
      x1: s.x1 * M,
      y0: (s.y - SLAB) * M + (s.floor === 0 ? SLAB * M : 0),
      y1: s.y * M + (s.floor === 0 ? 0.12 : 0),
      z0: s.z0 * M,
      z1: s.z1 * M,
      tint: top ? 0x8d8a84 : 0xb9b4aa,
      part: idx,
    });
  });

  for (const bld of block.buildings) {
    // Stairs: a straight flight of 16 steps in the stair cell, one per storey.
    const sx0 = bld.x0 + bld.stairI * BAY + 300;
    const sz0 = bld.z0 + bld.stairJ * BAY;
    for (let f = 0; f < bld.floors; f++) {
      const base = f * STOREY;
      for (let k = 0; k < 16; k++) {
        const rise = (STOREY * (k + 1)) / 16;
        stairs.push({
          x0: sx0 * M,
          x1: (sx0 + 1200) * M,
          y0: (base + rise - 190) * M,
          y1: (base + rise) * M,
          z0: (sz0 + (k * BAY) / 16) * M,
          z1: (sz0 + ((k + 1) * BAY) / 16) * M,
          tint: 0xa8a39a,
          part: -1,
        });
      }
    }
    // Roof parapet.
    const y = bld.floors * STOREY;
    const t = WALL;
    const tint = BUILDING_TINTS[bld.id % BUILDING_TINTS.length];
    const par = (x0: number, z0: number, x1: number, z1: number) =>
      exterior.push({
        x0: x0 * M,
        x1: x1 * M,
        y0: y * M,
        y1: (y + PARAPET) * M,
        z0: z0 * M,
        z1: z1 * M,
        tint,
        part: -1,
      });
    par(bld.x0, bld.z0, bld.x1, bld.z0 + t);
    par(bld.x0, bld.z1 - t, bld.x1, bld.z1);
    par(bld.x0, bld.z0, bld.x0 + t, bld.z1);
    par(bld.x1 - t, bld.z0, bld.x1, bld.z1);
    // Coping on the parapet and a plinth at street level.
    const cope = (x0: number, z0: number, x1: number, z1: number) =>
      frames.push({
        x0: x0 * M,
        x1: x1 * M,
        y0: (y + PARAPET) * M,
        y1: (y + PARAPET + 60) * M,
        z0: z0 * M,
        z1: z1 * M,
        tint: 0xd0d0d0,
        part: -1,
      });
    cope(bld.x0 - 40, bld.z0 - 40, bld.x1 + 40, bld.z0 + t + 40);
    cope(bld.x0 - 40, bld.z1 - t - 40, bld.x1 + 40, bld.z1 + 40);
    cope(bld.x0 - 40, bld.z0 - 40, bld.x0 + t + 40, bld.z1 + 40);
    cope(bld.x1 - t - 40, bld.z0 - 40, bld.x1 + 40, bld.z1 + 40);
  }

  const add = (name: string, boxes: Box[], mat: THREE.Material) => {
    const mesh = boxMesh(boxes, mat);
    mesh.name = name;
    layers[name] = mesh;
    group.add(mesh);
  };
  add('exterior', exterior, material(0xffffff, 0.92, 0.1));
  add('interior', interior, material(0xffffff, 0.95, 0.05));
  add('slabs', slabs, material(0xffffff, 0.9, 0.08));
  add('roofs', roofs, material(0xffffff, 0.85, 0.18, 0.5));
  add('stairs', stairs, material(0xffffff, 0.88, 0.06));
  add('frames', frames, material(0x55524c, 0.7, 0.05));

  // Ground: road, pavement, courtyard, and the earth beyond.
  const groundMats = [
    material(0x3c3d3e, 0.93, 0.16, 0.25),
    material(0x8e8b85, 0.9, 0.1, 0.6),
    material(0x77705f, 0.97, 0.2, 0.3),
  ];
  const earth = new THREE.Mesh(
    new THREE.PlaneGeometry(400, 400),
    material(0x5d5848, 0.98, 0.22, 0.08),
  );
  earth.rotation.x = -Math.PI / 2;
  earth.position.y = -0.02;
  earth.receiveShadow = true;
  group.add(earth);
  for (const [x0, z0, x1, z1, kind] of block.ground) {
    const g = new THREE.Mesh(
      new THREE.BoxGeometry((x1 - x0) * M, kind === 1 ? 0.15 : 0.02, (z1 - z0) * M),
      groundMats[kind],
    );
    g.position.set(((x0 + x1) / 2) * M, kind === 1 ? 0.075 : 0.01, ((z0 + z1) / 2) * M);
    g.receiveShadow = true;
    group.add(g);
  }

  group.add(buildSurroundings());

  const props = buildProps(block);
  group.add(props);

  return {
    group,
    layers,
    stats: {
      boxes:
        exterior.length +
        interior.length +
        slabs.length +
        roofs.length +
        stairs.length +
        frames.length,
      props: block.props.length,
    },
  };
}

// Props: one instanced mesh per part of each kind.
function buildProps(block: Block): THREE.Group {
  const g = new THREE.Group();
  type Part = { geo: THREE.BufferGeometry; mat: THREE.Material; offset: THREE.Matrix4 };
  const metal = (c: number, r = 0.45) =>
    new THREE.MeshStandardNodeMaterial({ color: c, roughness: r, metalness: 0.6 });
  const rough = (c: number, r = 0.9) => material(c, r, 0.1, 1.5);
  const at = (x: number, y: number, z: number, sx = 1, sy = 1, sz = 1) =>
    new THREE.Matrix4().makeScale(sx, sy, sz).setPosition(x, y, z);
  const box = new THREE.BoxGeometry(1, 1, 1);
  const kinds: Record<number, Part[]> = {
    [PROP_CAR]: [
      { geo: box, mat: metal(0x4b5157, 0.55), offset: at(0, 0.6, 0, 4.2, 0.75, 1.8) },
      { geo: box, mat: metal(0x2a2d30, 0.3), offset: at(-0.2, 1.25, 0, 2.2, 0.6, 1.6) },
      {
        geo: new THREE.CylinderGeometry(0.33, 0.33, 1.85, 12).rotateX(Math.PI / 2),
        mat: rough(0x1c1c1c, 0.8),
        offset: at(1.3, 0.33, 0),
      },
      {
        geo: new THREE.CylinderGeometry(0.33, 0.33, 1.85, 12).rotateX(Math.PI / 2),
        mat: rough(0x1c1c1c, 0.8),
        offset: at(-1.3, 0.33, 0),
      },
    ],
    [PROP_LAMP]: [
      {
        geo: new THREE.CylinderGeometry(0.06, 0.09, 6, 8),
        mat: metal(0x3b3d3f),
        offset: at(0, 3, 0),
      },
      { geo: box, mat: metal(0x3b3d3f), offset: at(0.6, 6, 0, 1.3, 0.12, 0.25) },
    ],
    [PROP_BIN]: [{ geo: box, mat: rough(0x3d4a3a, 0.7), offset: at(0, 0.55, 0, 1.2, 1.1, 0.8) }],
    [PROP_BARRIER]: [{ geo: box, mat: rough(0xa29d92), offset: at(0, 0.4, 0, 1.5, 0.8, 0.5) }],
    [PROP_CRATE]: [{ geo: box, mat: rough(0x6e5a3f, 0.85), offset: at(0, 0.4, 0, 0.8, 0.8, 0.8) }],
    [PROP_SANDBAG]: [
      {
        geo: new THREE.CapsuleGeometry(0.25, 0.6, 4, 8).rotateZ(Math.PI / 2),
        mat: rough(0x8a7f62, 0.95),
        offset: at(0, 0.22, 0, 1, 0.8, 1),
      },
    ],
    [PROP_TREE]: [
      {
        geo: new THREE.CylinderGeometry(0.15, 0.22, 4, 8),
        mat: rough(0x4a3d30),
        offset: at(0, 2, 0),
      },
      {
        geo: new THREE.IcosahedronGeometry(2.4, 1),
        mat: rough(0x4d5a3a, 0.95),
        offset: at(0, 5, 0, 1, 1.2, 1),
      },
    ],
    [PROP_BENCH]: [{ geo: box, mat: rough(0x5c4c3a), offset: at(0, 0.45, 0, 1.8, 0.08, 0.5) }],
    [PROP_RUBBLE]: [
      {
        geo: new THREE.DodecahedronGeometry(0.5, 0),
        mat: rough(0x8c8476, 0.95),
        offset: at(0, 0.15, 0, 1.4, 0.45, 1.1),
      },
    ],
  };
  for (const [kindKey, parts] of Object.entries(kinds)) {
    const kind = Number(kindKey);
    const list = block.props.filter((p) => p.kind === kind);
    if (list.length === 0) continue;
    for (const part of parts) {
      const mesh = new THREE.InstancedMesh(part.geo, part.mat, list.length);
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      list.forEach((p, i) => {
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -(p.heading / 65536) * Math.PI * 2);
        m.makeRotationFromQuaternion(q).setPosition(p.x * M, 0, p.z * M);
        mesh.setMatrixAt(i, m.multiply(part.offset));
      });
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      g.add(mesh);
    }
  }
  return g;
}

/** Neighbouring blocks beyond the streets: solid volumes with painted window rows, enough to
 * close the horizon and frame the slice block. Never entered, never destroyed. */
function buildSurroundings(): THREE.InstancedMesh {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0 });
  // Facade pattern in world space: 3 m bays and storeys, a dark window in each.
  const along = mix(positionWorld.x, positionWorld.z, step(0.5, abs(normalWorld.x)));
  const u = fract(along.div(3));
  const v = fract(positionWorld.y.div(3));
  const win = step(0.22, u).mul(step(u, 0.78)).mul(step(0.3, v)).mul(step(v, 0.73));
  const wall = mx_noise_float(positionWorld.mul(0.3)).mul(0.1).add(1);
  const facade = mix(
    color(0xc4bcae).mul(wall),
    color(0x2b2c2d),
    win.mul(float(1).sub(step(0.5, abs(normalWorld.y)))),
  );
  mat.colorNode = facade;
  const boxes: Box[] = [];
  const blocks: [number, number, number, number][] = [
    [-120, -120, -50, -50],
    [-34, -120, 60, -50],
    [-120, -34, -50, 60],
    [62, -120, 120, -50],
    [-120, 62, -50, 120],
    [62, -34, 120, 120],
    [-34, 62, 60, 120],
  ];
  let seed = 3;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) % 1000) / 1000;
  for (const [x0, z0, x1, z1] of blocks) {
    for (let x = x0; x < x1 - 8;) {
      const w = 12 + Math.floor(rnd() * 4) * 3;
      const xe = Math.min(x + w, x1);
      for (let z = z0; z < z1 - 8;) {
        const d = 12 + Math.floor(rnd() * 4) * 3;
        const ze = Math.min(z + d, z1);
        const h = (2 + Math.floor(rnd() * 5)) * 3;
        boxes.push({
          x0: x + 0.5,
          x1: xe - 0.5,
          y0: 0,
          y1: h,
          z0: z + 0.5,
          z1: ze - 0.5,
          tint: 0xffffff,
          part: -1,
        });
        z = ze + 2;
      }
      x = xe + 2;
    }
  }
  const mesh = boxMesh(boxes, mat);
  mesh.name = 'surroundings';
  return mesh;
}
