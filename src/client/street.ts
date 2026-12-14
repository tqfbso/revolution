// The street as it is lived in (art/props.py, `npm run art`): the simulation's props drawn as
// what they are (a wheelie container, a jersey barrier, a crate, sandbags, a bench, a lamp,
// trees) and the dressing the fight never sees: utility poles with sagging wires and service
// drops to the roofs, manholes and gully grates, traffic signs and litter. Placement is
// deterministic from the block, so every player sees the same street. Only the picture.
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  PROP_BARRIER,
  PROP_BENCH,
  PROP_BIN,
  PROP_CRATE,
  PROP_LAMP,
  PROP_SANDBAG,
  PROP_TREE,
  type Block,
} from '../sim/block';

const M = 1 / 1000;
/** prop kind to the piece that draws it */
const PIECE: Record<number, string> = {
  [PROP_BIN]: 'bin',
  [PROP_BARRIER]: 'barrier',
  [PROP_CRATE]: 'crate',
  [PROP_SANDBAG]: 'sandbag',
  [PROP_BENCH]: 'bench',
  [PROP_LAMP]: 'lamp',
};
const BIN_COLOURS = [0x3d4a3a, 0x4d4f4f, 0x5a4a36, 0x3a4550, 0x2f3a2c];
const LITTER = [
  'paper',
  'paper',
  'paper',
  'paper',
  'can',
  'can',
  'bottle',
  'bottle',
  'card',
  'card',
  'box',
  'bricks',
  'bricks',
  'bag',
  'paper',
  'can',
  'card',
  'bricks',
  'bottle',
  'tyre',
];

/** The kinds of sim prop this module draws, so the grey boxes for them can be hidden. */
export const STREET_PROP_KINDS = [...Object.keys(PIECE).map(Number), PROP_TREE];

interface Placement {
  x: number;
  z: number;
  /** turn about y, radians */
  yaw: number;
  y?: number;
}

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Sagging wire between two points as a thin tube. */
function wire(a: THREE.Vector3, b: THREE.Vector3, sag: number, radius = 0.012) {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    const p = a.clone().lerp(b, t);
    p.y -= sag * 4 * t * (1 - t);
    pts.push(p);
  }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 12, radius, 3, false);
}

function insideBuilding(block: Block, x: number, z: number, margin: number): boolean {
  return block.buildings.some(
    (b) =>
      x > b.x0 * M - margin &&
      x < b.x1 * M + margin &&
      z > b.z0 * M - margin &&
      z < b.z1 * M + margin,
  );
}

/** Height of the ground surface: kerbed pavements stand 15 cm above the road. */
function groundAt(block: Block, x: number, z: number): number {
  let y = 0;
  for (const [x0, z0, x1, z1, kind] of block.ground)
    if (x >= x0 * M && x <= x1 * M && z >= z0 * M && z <= z1 * M)
      y = Math.max(y, kind === 1 ? 0.15 : 0.02);
  return y;
}

function onRoad(block: Block, x: number, z: number, margin: number): boolean {
  return block.ground.some(
    ([x0, z0, x1, z1, kind]) =>
      kind === 0 &&
      x > x0 * M - margin &&
      x < x1 * M + margin &&
      z > z0 * M - margin &&
      z < z1 * M + margin,
  );
}

export async function loadStreet(block: Block): Promise<THREE.Group> {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(new URL('models/props.glb', document.baseURI).href);
  gltf.scene.updateMatrixWorld(true);
  const group = new THREE.Group();
  group.name = 'street';
  const places = new Map<string, Placement[]>();
  const put = (piece: string, p: Placement) => {
    if (!places.has(piece)) places.set(piece, []);
    places.get(piece)!.push({ ...p, y: p.y ?? groundAt(block, p.x, p.z) });
  };
  const yawOf = (heading: number) => -(heading / 65536) * Math.PI * 2;

  // The simulation's props.
  block.props.forEach((p, i) => {
    const x = p.x * M;
    const z = p.z * M;
    if (p.kind === PROP_TREE) put(`tree${i % 3}`, { x, z, yaw: i * 2.4 });
    else if (PIECE[p.kind]) put(PIECE[p.kind], { x, z, yaw: yawOf(p.heading) });
  });

  // Utility poles on the far side of each street, wires along it, drops to the roofs.
  const wires: THREE.BufferGeometry[] = [];
  const R = rng(91);
  const poleLine = (along: 'x' | 'z', at: number, from: number, to: number, step: number) => {
    const poles: THREE.Vector3[] = [];
    for (let s = from, k = 0; s <= to; s += step, k++) {
      const x = along === 'x' ? s : at;
      const z = along === 'x' ? at : s;
      if (onRoad(block, x, z, 1)) continue;
      // crossarm across the street: the piece's crossarm runs along its x
      const yaw = along === 'x' ? Math.PI / 2 : 0;
      put(k % 3 === 1 ? 'pole_tx' : 'pole', { x, z, yaw });
      poles.push(new THREE.Vector3(x, 0, z));
    }
    for (let k = 0; k + 1 < poles.length; k++) {
      for (const off of [-0.8, 0, 0.8]) {
        const d = along === 'x' ? new THREE.Vector3(0, 8.68, off) : new THREE.Vector3(off, 8.68, 0);
        wires.push(wire(poles[k].clone().add(d), poles[k + 1].clone().add(d), 0.5 + R() * 0.25));
      }
    }
    return poles;
  };
  const north = poleLine('x', -49.3, -57, 57, 19);
  const west = poleLine('z', -49.3, -55, 57, 19);
  // service drops across the street to the parapet of the building behind
  for (const pole of [...north, ...west]) {
    const towardX = west.includes(pole);
    for (const b of block.buildings) {
      const x0 = b.x0 * M;
      const x1 = b.x1 * M;
      const z0 = b.z0 * M;
      const z1 = b.z1 * M;
      const top = b.floors * 3 + 0.6;
      const hit = towardX
        ? Math.abs(x0 - -30) < 0.1 && pole.z > z0 + 1 && pole.z < z1 - 1
        : Math.abs(z0 - -30) < 0.1 && pole.x > x0 + 1 && pole.x < x1 - 1;
      if (!hit) continue;
      const a = pole.clone().add(new THREE.Vector3(0, 7.9, 0));
      const end = towardX
        ? new THREE.Vector3(x0 - 0.2, top, pole.z + (R() - 0.5) * 4)
        : new THREE.Vector3(pole.x + (R() - 0.5) * 4, top, z0 - 0.2);
      wires.push(wire(a, end, 1.2 + R() * 0.5, 0.01));
    }
  }
  const wireMat = new THREE.MeshStandardNodeMaterial({ color: 0x141414, roughness: 0.6 });
  const wireMesh = new THREE.Mesh(mergeGeometries(wires), wireMat);
  wireMesh.name = 'wires';
  group.add(wireMesh);

  // Gully grates against the kerb, manholes in the carriageway, a few traffic signs.
  for (let x = -55; x <= 55; x += 13) put('gully', { x, z: -36.3, yaw: 0 });
  for (let z = -28; z <= 55; z += 13) put('gully', { x: -36.3, z, yaw: Math.PI / 2 });
  for (const [x, z] of [
    [-20, -42.5],
    [14, -41.2],
    [41, -43],
    [-42.6, -10],
    [-41.5, 24],
  ])
    put('manhole', { x, z, yaw: x * 0.3 });
  put('sign_round', { x: -35.6, z: -34.5, yaw: Math.PI });
  put('sign_triangle', { x: -50, z: -35, yaw: -Math.PI / 2 });
  put('sign_square', { x: -34.6, z: -50, yaw: 0 });
  put('sign_triangle', { x: 20, z: -35.2, yaw: Math.PI });

  // Litter: drifts against the kerbs and walls, a scatter on the pavements and in the yard.
  const L = rng(7);
  const scatter = (n: number, pick: () => [number, number] | null) => {
    for (let i = 0; i < n; i++) {
      const at = pick();
      if (!at) continue;
      const [x, z] = at;
      if (insideBuilding(block, x, z, 0.25)) continue;
      put(`litter_${LITTER[Math.floor(L() * LITTER.length)]}`, { x, z, yaw: L() * Math.PI * 2 });
    }
  };
  // gutters along both streets
  scatter(90, () => [-58 + L() * 116, -36.6 - L() * 0.6]);
  scatter(70, () => [-36.6 - L() * 0.6, -36 + L() * 94]);
  // pavements, thicker near the walls
  scatter(110, () => [-58 + L() * 116, -30.2 - L() * L() * 5.6]);
  scatter(80, () => [-30.2 - L() * L() * 5.6, -30 + L() * 88]);
  // the yard
  scatter(140, () => [-29 + L() * 58, -29 + L() * 58]);

  // One instanced mesh per material of each piece.
  for (const [piece, list] of places) {
    const node = gltf.scene.getObjectByName(piece);
    if (!node) continue;
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const place = new THREE.Matrix4();
    const m = new THREE.Matrix4();
    const inv = new THREE.Matrix4().copy(node.matrixWorld).invert();
    const tint = new THREE.Color();
    node.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const local = new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld);
      const inst = new THREE.InstancedMesh(mesh.geometry, mesh.material, list.length);
      const plastic = (mesh.material as THREE.Material).name === 'plastic';
      list.forEach((p, i) => {
        q.setFromAxisAngle(up, p.yaw);
        place.makeRotationFromQuaternion(q).setPosition(p.x, p.y ?? 0, p.z);
        inst.setMatrixAt(i, m.multiplyMatrices(place, local));
        if (plastic) inst.setColorAt(i, tint.setHex(BIN_COLOURS[i % BIN_COLOURS.length]));
      });
      const small = piece.startsWith('litter') || piece === 'manhole' || piece === 'gully';
      inst.castShadow = !small;
      inst.receiveShadow = true;
      inst.name = piece;
      inst.computeBoundingSphere();
      group.add(inst);
    });
  }
  return group;
}
