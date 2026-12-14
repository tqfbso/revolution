// Seeing into the buildings during the fight. Three things, all in the materials of the
// buildings, so nothing is rebuilt and both renderers run them:
//
// - The cut: a building with your men inside drops everything above the floor where they
//   are, 1.4 m over that floor, so you look down into the rooms. Z (or Page Down) cuts every
//   building at a floor you choose, a floor lower each press; shift + Z (Page Up) goes back
//   up, and past the top returns to the automatic cut. The cut moves smoothly.
// - See-through: wall that stands between the camera and one of your men inside is
//   dithered away around the line of sight, so he is not lost behind the near wall.
// - Silhouettes: any part of your men still hidden behind something is drawn as a flat,
//   muted silhouette over it. Enemy men get none: you only see them when you see them.
//
// The buildings keep their full shadows: the sun still falls as if the roof were there.
// Clicks ignore what the cut and the see-through took away (`hidden`), so a right click on
// a cut building lands on the floor you see.
import * as THREE from 'three/webgpu';
import {
  bool,
  cameraFar,
  cameraNear,
  cameraPosition,
  clamp,
  color,
  dot,
  float,
  Fn,
  If,
  max,
  interleavedGradientNoise,
  length,
  perspectiveDepthToViewZ,
  positionView,
  positionWorld,
  screenCoordinate,
  screenUV,
  select,
  smoothstep,
  uniform,
} from 'three/tsl';
import { STOREY, type Block } from '../sim/block';
import { INFO, type Snapshot } from '../worker/protocol';
import { STATE_DEAD } from '../sim/world';

const M = 1 / 1000;
const ABOVE_FLOOR = 1.4; // the cut, over the floor in view
const NONE = 1e4;
const FOCUS = 8; // men the see-through follows
const RADIUS = 1.7; // of the see-through around the line of sight, m
const NEAR_GAP = 0.9; // nothing within this of the man (his own floor and cover) dithers
const XRAY = 0x9d977c; // muted sand, a shade under the ground rings
/** render orders: silhouettes after the buildings, the men after the silhouettes */
export const XRAY_ORDER = 1;
export const MEN_ORDER = 2;
/** the layer of the silhouettes, which the depth pre-pass leaves out */
export const XRAY_LAYER = 2;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any; // TSL node chains: their full types are too deep for the checker

export interface Cutaway {
  /** give the cut and see-through to the meshes of building `b` (its Blender art) */
  prepare(root: THREE.Object3D, b: number): void;
  /** the same for one shared node material */
  apply(mat: THREE.NodeMaterial): void;
  /** draw a soldier after the silhouettes; give him one if he is on your side */
  man(root: THREE.Object3D, friendly: boolean): void;
  update(
    snap: Snapshot | null,
    mine: number[],
    selected: number[],
    camera: THREE.Camera,
    dt: number,
  ): void;
  /** whether a point on a building is cut or seen through (for clicks) */
  hidden(p: THREE.Vector3): boolean;
}

/**
 * @param depth the opaque pre-pass depth, when the image pipeline has one; without it the
 * silhouettes fall back to a plain depth test
 */
export function createCutaway(block: Block, depth: N | null): Cutaway {
  const blds = block.buildings;
  const top = Math.max(...blds.map((b) => b.floors)) - 1;
  // Per building: the cut now (smoothed) and the cut wanted.
  const cutNow = blds.map(() => NONE);
  const cutWant = blds.map(() => NONE);
  const cutU = blds.map(() => uniform(NONE));
  const focus = Array.from({ length: FOCUS }, () => new THREE.Vector3(0, -1000, 0));
  const focusU = focus.map((f) => uniform(f));
  const focusOn = Array.from({ length: FOCUS }, () => uniform(0));
  const anyFocus = uniform(0);
  let manual: number | null = null;
  const camPos = new THREE.Vector3();

  // The cut height over this fragment: the cut of the building it is in.
  let cutHere: N = float(NONE);
  blds.forEach((b, i) => {
    const inside = positionWorld.x
      .greaterThan(b.x0 * M - 0.05)
      .and(positionWorld.x.lessThan(b.x1 * M + 0.05))
      .and(positionWorld.z.greaterThan(b.z0 * M - 0.05))
      .and(positionWorld.z.lessThan(b.z1 * M + 0.05));
    cutHere = select(inside, cutU[i], cutHere);
  });
  const kept = positionWorld.y.lessThan(cutHere);

  // The see-through: how far into the cylinder around each line of sight this fragment is.
  // Branches on uniforms, so with no man inside nothing past the cut is computed.
  const mask = Fn(() => {
    const keep = kept.toVar();
    If(keep.and(anyFocus.greaterThan(0.5)), () => {
      const fade = float(0).toVar();
      for (let k = 0; k < FOCUS; k++) {
        If(focusOn[k].greaterThan(0.5), () => {
          const f = focusU[k];
          const d = f.sub(cameraPosition);
          const t = clamp(dot(positionWorld.sub(cameraPosition), d).div(dot(d, d)), 0, 1);
          const off = length(positionWorld.sub(cameraPosition.add(d.mul(t))));
          const inSight = t
            .lessThan(0.999)
            .and(length(f.sub(positionWorld)).greaterThan(NEAR_GAP))
            .and(positionWorld.y.greaterThan(f.y.sub(0.2)));
          fade.assign(max(fade, select(inSight, smoothstep(RADIUS, RADIUS * 0.45, off), 0)));
        });
      }
      // Keep a sparse 15 % of the wall even at the centre so its shape still reads.
      keep.assign(interleavedGradientNoise(screenCoordinate.xy).greaterThan(fade.mul(0.85)));
    });
    return keep;
  })();

  const apply = (mat: THREE.NodeMaterial) => {
    mat.maskNode = mask;
    mat.maskShadowNode = bool(true); // full shadows, as if nothing were cut
    mat.needsUpdate = true;
  };
  // A building's own materials stay as they are; a masked copy of each is swapped in only
  // while the building is cut or may stand in a line of sight, because a material that can
  // discard costs the GPU its early depth test.
  const cutCopy = new WeakMap<THREE.Material, THREE.Material>();
  const masked = (m: THREE.Material): THREE.Material => {
    let out = cutCopy.get(m);
    if (out) return out;
    const nm = new THREE.MeshStandardNodeMaterial();
    // as the renderer's own conversion of a plain material does
    for (const key in m)
      if (key !== 'id' && key !== 'uuid')
        (nm as unknown as Record<string, unknown>)[key] = (m as unknown as Record<string, unknown>)[
          key
        ];
    apply(nm);
    out = nm;
    cutCopy.set(m, out);
    return out;
  };
  interface Swap {
    mesh: THREE.Mesh;
    plain: THREE.Material | THREE.Material[];
    cut: THREE.Material | THREE.Material[];
  }
  const swaps: Swap[][] = blds.map(() => []);
  const active = blds.map(() => false);
  // The masked copies are new shaders. Shown for the first time when your men first reach a
  // building, they would compile mid-fight (a hitch of a few hundred milliseconds on the Mac).
  // So each building shows them for its first frames after it loads, while nothing is cut
  // and the hitch is part of loading.
  const warm = blds.map(() => 0);

  // Silhouettes: flat and opaque, drawn after the buildings and before the men (render
  // order), only where the opaque scene in front is clearly nearer than the man. So a wall
  // over him shows his shape, his own arm does not, and a man in front simply covers the
  // silhouette of the man behind. They stay out of the pre-pass (XRAY_LAYER).
  const xrayMat = new THREE.MeshBasicNodeMaterial({ depthWrite: false });
  xrayMat.colorNode = color(XRAY);
  if (depth) {
    xrayMat.depthTest = false;
    const sceneZ = perspectiveDepthToViewZ(depth.sample(screenUV).r, cameraNear, cameraFar);
    xrayMat.maskNode = sceneZ.sub(positionView.z).greaterThan(0.5);
  } else {
    xrayMat.depthFunc = THREE.GreaterDepth;
  }

  const p = new THREE.Vector3();
  const seg = new THREE.Vector3();
  const rel = new THREE.Vector3();

  const cutAt = (x: number, z: number) => {
    for (let i = 0; i < blds.length; i++) {
      const b = blds[i];
      if (x > b.x0 * M - 0.05 && x < b.x1 * M + 0.05 && z > b.z0 * M - 0.05 && z < b.z1 * M + 0.05)
        return cutNow[i];
    }
    return NONE;
  };
  const buildingAt = (x: number, z: number) =>
    blds.findIndex((b) => x > b.x0 * M && x < b.x1 * M && z > b.z0 * M && z < b.z1 * M);

  // Whether a line of sight from the camera to one of the men followed passes near building
  // b (slab test of the segment against its box, grown by the see-through radius).
  const inSightLines = (b: number, n: number) => {
    const B = blds[b];
    const lo = [B.x0 * M - RADIUS, -1, B.z0 * M - RADIUS];
    const hi = [B.x1 * M + RADIUS, (B.floors + 1) * (STOREY / 1000) + RADIUS, B.z1 * M + RADIUS];
    const o = [camPos.x, camPos.y, camPos.z];
    for (let k = 0; k < n; k++) {
      const f = [focus[k].x, focus[k].y, focus[k].z];
      let t0 = 0;
      let t1 = 1;
      for (let a = 0; a < 3 && t0 <= t1; a++) {
        const d = f[a] - o[a];
        if (Math.abs(d) < 1e-9) {
          if (o[a] < lo[a] || o[a] > hi[a]) t0 = 2;
          continue;
        }
        const ta = (lo[a] - o[a]) / d;
        const tb = (hi[a] - o[a]) / d;
        t0 = Math.max(t0, Math.min(ta, tb));
        t1 = Math.min(t1, Math.max(ta, tb));
      }
      if (t0 <= t1) return true;
    }
    return false;
  };

  // The control: keys, and a small panel to click.
  const panel = document.createElement('div');
  panel.id = 'floors';
  panel.innerHTML =
    '<button data-d="1" title="Shift + Z or Page Up">▲</button><span></span><button data-d="-1" title="Z or Page Down">▼</button>';
  const label = panel.querySelector('span')!;
  document.body.appendChild(panel);
  const step = (d: number) => {
    if (d < 0) manual = manual === null ? top : Math.max(0, manual - 1);
    else if (manual !== null) manual = manual + 1 > top ? null : manual + 1;
    show();
  };
  const show = () => {
    label.textContent =
      manual === null
        ? 'View: auto'
        : manual === 0
          ? 'View: ground floor'
          : `View: floor ${manual}`;
  };
  show();
  panel.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (b) step(Number(b.dataset.d));
  });
  panel.addEventListener('pointerdown', (e) => e.stopPropagation());
  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement || e.metaKey || e.ctrlKey) return;
    const k = e.key.toLowerCase();
    if (k === 'pagedown' || (k === 'z' && !e.shiftKey)) step(-1);
    else if (k === 'pageup' || (k === 'z' && e.shiftKey)) step(1);
    else return;
    e.preventDefault();
  });

  return {
    prepare(root, b) {
      root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const plain = mesh.material;
        const cut = Array.isArray(plain) ? plain.map(masked) : masked(plain);
        swaps[b].push({ mesh, plain, cut });
        if (active[b]) mesh.material = cut;
      });
      warm[b] = 3;
    },
    apply,
    man(root, friendly) {
      const add: [THREE.Object3D, THREE.Mesh][] = [];
      root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh || mesh.userData.xray) return;
        mesh.renderOrder = MEN_ORDER;
        if (friendly && mesh.parent) add.push([mesh.parent, mesh]);
      });
      for (const [parent, mesh] of add) {
        let x: THREE.Mesh;
        const sk = mesh as THREE.SkinnedMesh;
        if (sk.isSkinnedMesh) {
          const s = new THREE.SkinnedMesh(sk.geometry, xrayMat);
          s.bind(sk.skeleton, sk.bindMatrix);
          s.bindMode = sk.bindMode;
          x = s;
        } else x = new THREE.Mesh(mesh.geometry, xrayMat);
        x.position.copy(mesh.position);
        x.quaternion.copy(mesh.quaternion);
        x.scale.copy(mesh.scale);
        x.userData.xray = true;
        x.frustumCulled = false;
        x.renderOrder = XRAY_ORDER;
        x.layers.set(XRAY_LAYER);
        x.castShadow = false;
        x.receiveShadow = false;
        parent.add(x);
      }
    },
    update(snap, mine, selected, camera, dt) {
      camera.getWorldPosition(camPos);
      // Which floor of which building the cut shows: your men's highest floor there,
      // the selected men's if any of them are inside.
      const want = blds.map(() => -1);
      const wantSel = blds.map(() => -1);
      let nf = 0;
      if (snap) {
        const sel = new Set(selected);
        const order = [...mine].sort((a, b) => Number(sel.has(b)) - Number(sel.has(a)));
        for (const i of order) {
          if (i >= snap.count || snap.info[i * INFO + 1] === STATE_DEAD) continue;
          p.set(snap.pos[i * 3], snap.pos[i * 3 + 1], snap.pos[i * 3 + 2]);
          const b = buildingAt(p.x, p.z);
          if (b < 0) continue;
          const floor = Math.max(0, Math.floor((p.y * 1000 + 600) / STOREY));
          want[b] = Math.max(want[b], floor);
          if (sel.has(i)) wantSel[b] = Math.max(wantSel[b], floor);
          if (nf < FOCUS) focus[nf++].set(p.x, p.y + 0.9, p.z);
        }
      }
      for (let k = 0; k < FOCUS; k++) focusOn[k].value = k < nf ? 1 : 0;
      anyFocus.value = nf > 0 ? 1 : 0;
      for (let b = 0; b < blds.length; b++) {
        const floor = manual !== null ? manual : wantSel[b] >= 0 ? wantSel[b] : want[b];
        cutWant[b] =
          floor < 0 || floor >= blds[b].floors ? NONE : (floor * STOREY) / 1000 + ABOVE_FLOOR;
        // Ease toward it: quick, but a floor change is seen, not a pop.
        const from = cutNow[b] >= NONE ? blds[b].floors * 3 + 3 : cutNow[b];
        const to = cutWant[b] >= NONE ? blds[b].floors * 3 + 3 : cutWant[b];
        let now = from + (to - from) * Math.min(1, dt * 8);
        if (Math.abs(to - now) < 0.02) now = to;
        cutNow[b] = cutWant[b] >= NONE && now >= blds[b].floors * 3 + 3 - 0.02 ? NONE : now;
        cutU[b].value = cutNow[b];
        const on = warm[b] > 0 || cutNow[b] < NONE || (nf > 0 && inSightLines(b, nf));
        if (warm[b] > 0) warm[b]--;
        if (on !== active[b]) {
          active[b] = on;
          for (const w of swaps[b]) w.mesh.material = on ? w.cut : w.plain;
        }
      }
    },
    hidden(q) {
      if (q.y > cutAt(q.x, q.z) + 0.02) return true;
      for (let k = 0; k < FOCUS; k++) {
        if (focusOn[k].value === 0) continue;
        const f = focus[k];
        seg.subVectors(f, camPos);
        rel.subVectors(q, camPos);
        const t = Math.min(1, Math.max(0, rel.dot(seg) / seg.lengthSq()));
        if (t >= 0.999 || q.distanceTo(f) <= NEAR_GAP || q.y <= f.y - 0.2) continue;
        const off = rel.sub(seg.multiplyScalar(t)).length();
        if (off < RADIUS * 0.7) return true;
      }
      return false;
    },
  };
}
