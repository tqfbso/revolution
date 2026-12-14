// Builds the picture of the block from its structure (src/sim/block.ts): walls with real
// window and door openings, slabs, stairs, parapets, ground and props. Grey box in spike 2,
// with materials ready for final art. All boxes are instanced; see boxes.ts.
import * as THREE from 'three/webgpu';
import { color, positionWorld, vec2 } from 'three/tsl';
import {
  PANEL_WINDOW,
  PROP_BARRIER,
  PROP_BENCH,
  PROP_BIN,
  PROP_CAR,
  PROP_CRATE,
  PROP_LAMP,
  PROP_RUBBLE,
  PROP_SANDBAG,
  PROP_TREE,
  type Block,
  type Panel,
} from '../sim/block';
import {
  blockPieces,
  KIND_ROOF,
  KIND_SLAB,
  KIND_STAIR,
  panelPieces,
  parapetBox,
  PART_GONE,
  PART_INTACT,
  type BoxMm,
  type Damage,
  type Piece,
} from '../sim/pieces';
import { boxMesh, fillBoxes, type Box } from './boxes';
import { createRubbleView } from './rubble';
import {
  asphaltMaterial,
  backdropFacadeMaterial,
  courtyardMaterial,
  outskirtsMaterial,
  pavementMaterial,
  roadMarkings,
} from './surfaces';
import { noise } from './noisetex';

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
  const n = noise(
    vec2(positionWorld.x.add(positionWorld.y), positionWorld.z.add(positionWorld.y)).mul(scale),
  )
    .mul(variation)
    .add(1);
  const fine = noise(
    vec2(positionWorld.x.add(positionWorld.y), positionWorld.z.add(positionWorld.y)).mul(4.0),
  )
    .mul(variation * 0.35)
    .add(1);
  mat.colorNode = color(base).mul(n).mul(fine);
  return mat;
}

const BUILDING_TINTS = [0xd8d0c2, 0xc9c3b6, 0xbfb6a6, 0xd2c8b8, 0xb8b2a8, 0xcfc7b4];

/** A sim piece (mm) as a render box (m). */
function toBox(p: BoxMm, tint: number, part: number): Box {
  return {
    x0: p.x0 * M,
    x1: p.x1 * M,
    y0: p.y0 * M,
    y1: p.y1 * M,
    z0: p.z0 * M,
    z1: p.z1 * M,
    tint,
    part,
  };
}

type Layers = Record<'exterior' | 'interior' | 'slabs' | 'roofs' | 'stairs' | 'frames', Box[]>;

/** Every structural box of the block as it now stands, by render layer. */
function collect(block: Block, dmg?: Damage, covered = new Set<number>()): Layers {
  const L: Layers = { exterior: [], interior: [], slabs: [], roofs: [], stairs: [], frames: [] };
  const top = (p: Panel) => p.floor === block.buildings[p.building].floors - 1;
  const pieces: Piece[] = [];
  block.panels.forEach((p, idx) => {
    const state = dmg ? dmg.panel[idx] : PART_INTACT;
    if (state === PART_GONE || covered.has(p.building)) return;
    const tint = p.side < 0 ? 0xe4e0d8 : BUILDING_TINTS[p.building % BUILDING_TINTS.length];
    pieces.length = 0;
    panelPieces(p, idx, pieces, state);
    for (const q of pieces) (p.side < 0 ? L.interior : L.exterior).push(toBox(q, tint, idx));
    if (p.side >= 0 && top(p)) {
      // Parapet and its coping, which fall with the wall under them.
      const par = parapetBox(p);
      L.exterior.push(toBox(par, tint, idx));
      L.frames.push(
        toBox(
          {
            x0: par.x0 - 40,
            x1: par.x1 + 40,
            y0: par.y1,
            y1: par.y1 + 60,
            z0: par.z0 - 40,
            z1: par.z1 + 40,
          },
          0xd0d0d0,
          idx,
        ),
      );
    }
    if (p.kind === PANEL_WINDOW && p.side >= 0 && state === PART_INTACT) {
      // A thin dark frame inside the opening keeps windows readable from afar.
      const alongX = p.az === p.bz;
      const a = alongX ? Math.min(p.ax, p.bx) : Math.min(p.az, p.bz);
      const b = alongX ? Math.max(p.ax, p.bx) : Math.max(p.az, p.bz);
      const c = alongX ? p.az : p.ax;
      const mid = (a + b) / 2;
      const y = p.y0;
      const fr = (u0: number, u1: number, v0: number, v1: number) =>
        L.frames.push(
          toBox(
            alongX
              ? { x0: u0, x1: u1, y0: v0, y1: v1, z0: c - 40, z1: c + 40 }
              : { x0: c - 40, x1: c + 40, y0: v0, y1: v1, z0: u0, z1: u1 },
            0xffffff,
            idx,
          ),
        );
      fr(mid - 800, mid + 800, y + 880, y + 960); // sill board
      fr(mid - 30, mid + 30, y + 900, y + 2200); // mullion
    }
  });
  // Slabs and stairs straight from the simulation's pieces.
  for (const q of blockPieces(block, dmg ? { ...dmg, rubble: new Int16Array(0) } : undefined)) {
    if (covered.has(q.building)) continue;
    if (q.kind === KIND_SLAB) L.slabs.push(toBox(q, 0xb9b4aa, q.part));
    else if (q.kind === KIND_ROOF) L.roofs.push(toBox(q, 0x8d8a84, q.part));
    else if (q.kind === KIND_STAIR) L.stairs.push(toBox(q, 0xa8a39a, q.part));
  }
  return L;
}

export interface BlockView {
  group: THREE.Group;
  /** instanced meshes by layer */
  layers: Record<string, THREE.InstancedMesh>;
  stats: { boxes: number; props: number };
  /** redraw the structure and the rubble for a new damage state */
  update(dmg: Damage): void;
  /** stop drawing a building's structure: its detailed art (building.ts) has taken over */
  cover(building: number): void;
  /** animate rubble settling */
  tick(now: number): void;
}

export function buildBlockView(block: Block): BlockView {
  const group = new THREE.Group();
  const layers: Record<string, THREE.InstancedMesh> = {};
  const mats: Record<keyof Layers, THREE.Material> = {
    exterior: material(0xffffff, 0.92, 0.1),
    interior: material(0xffffff, 0.95, 0.05),
    slabs: material(0xffffff, 0.9, 0.08),
    roofs: material(0xffffff, 0.85, 0.18, 0.5),
    stairs: material(0xffffff, 0.88, 0.06),
    frames: material(0x55524c, 0.7, 0.05),
  };
  const built = collect(block);
  let boxes = 0;
  for (const name of Object.keys(mats) as (keyof Layers)[]) {
    // Room for breaches, which take more boxes than the walls they replace.
    const mesh = boxMesh(built[name], mats[name], Math.ceil(built[name].length * 1.5) + 64);
    mesh.name = name;
    layers[name] = mesh;
    group.add(mesh);
    boxes += built[name].length;
  }
  const rubble = createRubbleView(block);
  group.add(rubble.mesh);

  // Ground: road, pavement, courtyard, and the earth beyond.
  const groundMats = [asphaltMaterial(), pavementMaterial(), courtyardMaterial()];
  const earth = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), outskirtsMaterial());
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

  // Faded centre lines on the roads, none across the crossing.
  const roads = block.ground.filter((g) => g[4] === 0).map((g) => g.slice(0, 4).map((v) => v * M));
  const crossings = roads.flatMap((a, i) =>
    roads
      .slice(i + 1)
      .map((b) => [
        Math.max(a[0], b[0]),
        Math.max(a[1], b[1]),
        Math.min(a[2], b[2]),
        Math.min(a[3], b[3]),
      ]),
  );
  group.add(roadMarkings(roads as [number, number, number, number][], crossings));

  group.add(buildSurroundings());

  const props = buildProps(block);
  group.add(props);

  const covered = new Set<number>();
  let last: Damage | undefined;
  const redraw = (dmg: Damage | undefined) => {
    const now = collect(block, dmg, covered);
    for (const name of Object.keys(mats) as (keyof Layers)[]) {
      const mesh = layers[name];
      if (now[name].length > mesh.instanceMatrix.count) {
        group.remove(mesh);
        mesh.dispose();
        const bigger = boxMesh(now[name], mats[name], now[name].length * 2);
        bigger.name = name;
        layers[name] = bigger;
        group.add(bigger);
      } else fillBoxes(mesh, now[name]);
    }
  };
  return {
    group,
    layers,
    stats: { boxes, props: block.props.length },
    cover(building) {
      covered.add(building);
      redraw(last);
    },
    update(dmg) {
      last = dmg;
      redraw(dmg);
      rubble.update(dmg);
    },
    tick(now) {
      rubble.tick(now);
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
      mesh.name = `prop-${kind}`;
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
  const mat = backdropFacadeMaterial();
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
