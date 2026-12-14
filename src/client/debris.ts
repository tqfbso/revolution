// Cosmetic debris: when a wall or floor comes down, it breaks into chunks that tumble with
// real physics (Rapier) onto the floors still standing and the ground, then settle and stay.
// Only the picture: the simulation has already decided what fell and where the rubble lies,
// so co-op players may see chunks land differently, never a different fight.
// Rapier is loaded on the first collapse, so a game without one never downloads it.
import * as THREE from 'three/webgpu';
import { color, positionWorld, vec2 } from 'three/tsl';
import type { Block } from '../sim/block';
import {
  blockPieces,
  KIND_PROP,
  KIND_RUBBLE,
  panelPieces,
  PART_GONE,
  type Damage,
  type Piece,
} from '../sim/pieces';
import { noise } from './noisetex';

type Rapier = typeof import('@dimforge/rapier3d-compat');
type RWorld = InstanceType<Rapier['World']>;
type RBody = ReturnType<RWorld['createRigidBody']>;
type RCollider = ReturnType<RWorld['createCollider']>;

const MAX_CHUNKS = 3000; // drawn, settled or not
const MAX_LIVE = 700; // still simulated
const SETTLE_STEPS = 360; // physics steps (6 s) after which a chunk is frozen where it lies
const M = 1 / 1000;

interface Chunk {
  body: RBody | null;
  born: number; // physics step it was made on
  sx: number;
  sy: number;
  sz: number;
  pos: THREE.Vector3;
  rot: THREE.Quaternion;
  tint: THREE.Color;
}

/** Outer wall colour of each building, as art/building.py FACADES paints them (sRGB). */
const FACADE = [0x997c69, 0x866c5d, 0xc4bcad, 0xb3a281, 0xaaaaa8, 0x7c6559];

export interface DebrisView {
  mesh: THREE.InstancedMesh;
  /** a part changed: kind 0 panel, 1 slab; state as in pieces.ts */
  part(kind: number, index: number, state: number, dmg: Damage): void;
  /** the damage state changed: keep the physics world's standing parts in step */
  structure(dmg: Damage): void;
  tick(now: number): void;
  stats(): { live: number; total: number; stepMs: number };
}

/** A small fixed hash for chunk sizes and kicks. */
function rand(i: number): number {
  let h = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function createDebris(block: Block): DebrisView {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0 });
  mat.colorNode = color(0xffffff).mul(
    noise(vec2(positionWorld.x.add(positionWorld.y), positionWorld.z.add(positionWorld.y)).mul(3.1))
      .mul(0.15)
      .add(1),
  );
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, MAX_CHUNKS);
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_CHUNKS * 3), 3);
  mesh.count = 0;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.name = 'debris';

  let R: Rapier | null = null;
  let world: RWorld | null = null;
  let loading: Promise<void> | null = null;
  const chunks: Chunk[] = [];
  /** standing parts in the physics world, by part key */
  const standing = new Map<string, RCollider[]>();
  const queue: [number, number, number][] = [];
  let lastDmg: Damage | null = null;
  let last = 0;
  let acc = 0;
  let stepMs = 0;
  let seq = 0;
  let dirty = false;
  let stepCount = 0;
  const m = new THREE.Matrix4();
  const s = new THREE.Vector3();
  const c = new THREE.Color();

  const key = (kind: number, part: number) => `${kind}:${part}`;

  const addStatic = (k: string, list: Piece[]) => {
    if (!R || !world) return;
    const out: RCollider[] = [];
    for (const p of list) {
      const desc = R.ColliderDesc.cuboid(
        ((p.x1 - p.x0) / 2) * M,
        ((p.y1 - p.y0) / 2) * M,
        ((p.z1 - p.z0) / 2) * M,
      ).setTranslation(((p.x0 + p.x1) / 2) * M, ((p.y0 + p.y1) / 2) * M, ((p.z0 + p.z1) / 2) * M);
      out.push(world.createCollider(desc));
    }
    standing.set(k, out);
  };

  const removeStatic = (k: string) => {
    const list = standing.get(k);
    if (!list || !world) return;
    for (const col of list) world.removeCollider(col, false);
    standing.delete(k);
  };

  const load = async () => {
    const mod = await import('@dimforge/rapier3d-compat');
    await mod.init();
    R = mod;
    world = new mod.World({ x: 0, y: -9.81, z: 0 });
    world.timestep = 1 / 60;
    world.createCollider(mod.ColliderDesc.cuboid(200, 0.5, 200).setTranslation(0, -0.5, 0));
    // The block as it stands: walls, slabs, stairs, parapets (props and rubble are left out:
    // chunks lie on the ground among them).
    const byPart = new Map<string, Piece[]>();
    for (const p of blockPieces(block, lastDmg ?? undefined)) {
      if (p.kind === KIND_PROP || p.kind === KIND_RUBBLE) continue;
      const k = p.part < 0 ? `x:${seq++}` : key(p.kind === 2 || p.kind === 3 ? 1 : 0, p.part);
      if (p.kind === 4) continue; // stairs: not worth colliders
      let list = byPart.get(k);
      if (!list) byPart.set(k, (list = []));
      list.push(p);
    }
    for (const [k, list] of byPart) addStatic(k, list);
    for (const [kind, part, state] of queue.splice(0)) spawn(kind, part, state);
  };

  /** Break a part into chunks within its box. */
  const spawn = (kind: number, part: number, state: number) => {
    if (!R || !world) return;
    const k = key(kind, part);
    removeStatic(k);
    // A holed wall still stands: put its remaining pieces back.
    if (kind === 0 && state !== PART_GONE) {
      const left: Piece[] = [];
      panelPieces(block.panels[part], part, left, state);
      addStatic(k, left);
    }
    let x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, n: number;
    let tint: number;
    if (kind === 0) {
      const p = block.panels[part];
      const t = 150;
      x0 = Math.min(p.ax, p.bx) - t;
      x1 = Math.max(p.ax, p.bx) + t;
      z0 = Math.min(p.az, p.bz) - t;
      z1 = Math.max(p.az, p.bz) + t;
      y0 = p.y0 + (state === PART_GONE ? 0 : 300);
      y1 = state === PART_GONE ? p.y1 : p.y0 + 2200;
      n = state === PART_GONE ? 9 : 5;
      tint = p.side < 0 ? 0xe0dcd4 : FACADE[p.building % FACADE.length];
    } else {
      const sl = block.slabs[part];
      x0 = sl.x0;
      x1 = sl.x1;
      z0 = sl.z0;
      z1 = sl.z1;
      y0 = sl.y - 250;
      y1 = sl.y;
      n = 10;
      tint = 0xaaa59c;
    }
    for (let i = 0; i < n; i++) {
      const r = (j: number) => rand(seq * 16 + j);
      seq++;
      const sx = 0.25 + r(0) * 0.55;
      const sy = kind === 1 ? 0.18 + r(1) * 0.12 : 0.2 + r(1) * 0.45;
      const sz = 0.25 + r(2) * 0.55;
      const px = (x0 + (x1 - x0) * r(3)) * M;
      const py = (y0 + (y1 - y0) * r(4)) * M + sy / 2;
      const pz = (z0 + (z1 - z0) * r(5)) * M;
      const body = world.createRigidBody(
        R.RigidBodyDesc.dynamic()
          .setTranslation(px, py, pz)
          .setLinvel((r(6) - 0.5) * 3, r(7) * 1.5, (r(8) - 0.5) * 3)
          .setAngvel({ x: (r(9) - 0.5) * 6, y: (r(10) - 0.5) * 6, z: (r(11) - 0.5) * 6 }),
      );
      world.createCollider(
        R.ColliderDesc.cuboid(sx / 2, sy / 2, sz / 2)
          .setDensity(2.2)
          .setFriction(0.9)
          .setRestitution(0.05),
        body,
      );
      if (chunks.length >= MAX_CHUNKS) {
        const old = chunks.shift()!;
        if (old.body) world.removeRigidBody(old.body);
      }
      const g = 0.85 + r(12) * 0.3;
      c.setHex(tint).multiplyScalar(g);
      chunks.push({
        body,
        born: stepCount,
        sx,
        sy,
        sz,
        pos: new THREE.Vector3(px, py, pz),
        rot: new THREE.Quaternion(),
        tint: c.clone(),
      });
      dirty = true;
    }
  };

  const freeze = (ch: Chunk) => {
    if (!ch.body || !world) return;
    world.removeRigidBody(ch.body);
    ch.body = null;
  };

  return {
    mesh,
    part(kind, index, state, dmg) {
      lastDmg = dmg;
      if (!world) {
        queue.push([kind, index, state]);
        if (!loading) loading = load();
        return;
      }
      spawn(kind, index, state);
    },
    structure(dmg) {
      lastDmg = dmg;
    },
    tick(now) {
      if (!world) return;
      const dt = Math.min(0.1, (now - (last || now)) / 1000);
      last = now;
      acc += dt;
      let live = 0;
      for (const ch of chunks) if (ch.body) live++;
      // Too many tumbling at once: settle the oldest where they are.
      for (let i = 0; i < chunks.length && live > MAX_LIVE; i++)
        if (chunks[i].body) {
          freeze(chunks[i]);
          live--;
        }
      const t0 = performance.now();
      let steps = 0;
      while (acc >= 1 / 60 && steps < 3) {
        if (live > 0) world.step();
        stepCount++;
        acc -= 1 / 60;
        steps++;
      }
      if (acc > 0.1) acc = 0;
      stepMs = performance.now() - t0;
      if (live === 0 && !dirty) return;
      dirty = live > 0;
      chunks.forEach((ch, i) => {
        if (ch.body) {
          const p = ch.body.translation();
          const q = ch.body.rotation();
          ch.pos.set(p.x, p.y, p.z);
          ch.rot.set(q.x, q.y, q.z, q.w);
          if (stepCount - ch.born > SETTLE_STEPS || ch.body.isSleeping() || p.y < -5) freeze(ch);
        }
        m.compose(ch.pos, ch.rot, s.set(ch.sx, ch.sy, ch.sz));
        mesh.setMatrixAt(i, m);
        mesh.setColorAt(i, ch.tint);
      });
      mesh.count = chunks.length;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    },
    stats() {
      let live = 0;
      for (const ch of chunks) if (ch.body) live++;
      return { live, total: chunks.length, stepMs };
    },
  };
}
