// The readability layer in the world: a ring on the ground under each of the player's men
// whose colour says his state (steady, shaken, pinned, broken, down), a mark under each enemy
// one of them has in his sights, a line to where each man is going and a line to the point
// he is suppressing, and the enemies who shoot at your men, with a short line to the man.
// Flat colours, no glow: it reads on top of the picture without lighting it up.
import * as THREE from 'three/webgpu';
import { INFO, SHOT_STRIDE, type Snapshot } from '../worker/protocol';

export const MORALE_COLOURS = [0xd8d2b8, 0xd9a441, 0xd06a2a, 0xa8403a];
const DOWN = 0x7d2a26;
const ENEMY = 0x9a3b30;
const ROUTE = 0xd8d2b8;
const FIRE = 0xd9a441;
const MAX = 128;

export interface Marks {
  group: THREE.Group;
  update(snap: Snapshot | null, mine: Set<number>, selected: Set<number>): void;
}

export function createMarks(): Marks {
  const group = new THREE.Group();
  const flat = (inner: number, outer: number) =>
    new THREE.RingGeometry(inner, outer, 28).rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
  });
  const rings = new THREE.InstancedMesh(flat(0.42, 0.54), ringMat, MAX);
  rings.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
  rings.count = 0;
  rings.frustumCulled = false;
  rings.renderOrder = 5;
  group.add(rings);
  const foes = new THREE.InstancedMesh(
    new THREE.RingGeometry(0.3, 0.42, 4).rotateX(-Math.PI / 2),
    new THREE.MeshBasicNodeMaterial({
      color: ENEMY,
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
    }),
    MAX,
  );
  foes.count = 0;
  foes.frustumCulled = false;
  foes.renderOrder = 5;
  group.add(foes);

  const linePos = new Float32Array(MAX * 2 * 6);
  const lineCol = new Float32Array(MAX * 2 * 6);
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.BufferAttribute(linePos, 3));
  lineGeo.setAttribute('color', new THREE.BufferAttribute(lineCol, 3));
  const lines = new THREE.LineSegments(
    lineGeo,
    new THREE.LineBasicNodeMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    }),
  );
  lines.frustumCulled = false;
  lines.renderOrder = 5;
  group.add(lines);

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const c = new THREE.Color();
  // Enemies who fire at your men show for a while, with a line to the man they shot at, so
  // you can see where the fire is coming from.
  const REVEAL_MS = 4000;
  const LINE_MS = 1200;
  const shotAt = new Map<number, { at: number; man: number }>();
  let lastTick = -1;

  return {
    group,
    update(snap, mine, selected) {
      if (!snap) return;
      let n = 0;
      let f = 0;
      let l = 0;
      const seen = new Set<number>();
      const now = performance.now();
      if (snap.tick !== lastTick) {
        lastTick = snap.tick;
        for (let k = 0; k < snap.shots.length; k += SHOT_STRIDE) {
          const who = snap.shots[k + 7];
          if (mine.has(who) || who >= snap.count) continue;
          const man = snap.target[who];
          if (mine.has(man)) shotAt.set(who, { at: now, man });
        }
      }
      const line = (
        ax: number,
        ay: number,
        az: number,
        bx: number,
        by: number,
        bz: number,
        hex: number,
      ) => {
        if (l >= MAX * 2) return;
        linePos.set([ax, ay, az, bx, by, bz], l * 6);
        c.setHex(hex);
        lineCol.set([c.r, c.g, c.b, c.r, c.g, c.b], l * 6);
        l++;
      };
      for (let i = 0; i < snap.count; i++) {
        if (!mine.has(i)) continue;
        const o = i * INFO;
        const state = snap.info[o + 1];
        if (state === 2) continue;
        const x = snap.pos[i * 3];
        const y = snap.pos[i * 3 + 1] + 0.05;
        const z = snap.pos[i * 3 + 2];
        const sel = selected.has(i);
        p.set(x, y, z);
        s.setScalar(state === 1 ? 0.8 : sel ? 1.2 : 1);
        rings.setMatrixAt(n, m.compose(p, q, s));
        c.setHex(state === 1 ? DOWN : (MORALE_COLOURS[snap.info[o + 6]] ?? ROUTE));
        if (!sel) c.multiplyScalar(0.7);
        rings.setColorAt(n++, c);
        if (state !== 0) continue;
        const t = snap.target[i];
        if (t >= 0) seen.add(t);
        if (sel && !Number.isNaN(snap.dest[i * 3]))
          line(
            x,
            y + 0.05,
            z,
            snap.dest[i * 3],
            snap.dest[i * 3 + 1] + 0.1,
            snap.dest[i * 3 + 2],
            ROUTE,
          );
        if (!Number.isNaN(snap.aim[i * 3]))
          line(x, y + 1.3, z, snap.aim[i * 3], snap.aim[i * 3 + 1], snap.aim[i * 3 + 2], FIRE);
      }
      for (const [who, r] of shotAt) {
        if (now - r.at > REVEAL_MS || snap.info[who * INFO + 1] === 2) {
          shotAt.delete(who);
          continue;
        }
        seen.add(who);
        if (now - r.at < LINE_MS && snap.info[r.man * INFO + 1] !== 2)
          line(
            snap.pos[who * 3],
            snap.pos[who * 3 + 1] + 1.3,
            snap.pos[who * 3 + 2],
            snap.pos[r.man * 3],
            snap.pos[r.man * 3 + 1] + 1.1,
            snap.pos[r.man * 3 + 2],
            ENEMY,
          );
      }
      for (const t of seen) {
        if (f >= MAX || snap.info[t * INFO + 1] === 2) continue;
        p.set(snap.pos[t * 3], snap.pos[t * 3 + 1] + 0.05, snap.pos[t * 3 + 2]);
        s.setScalar(1);
        foes.setMatrixAt(f++, m.compose(p, q, s));
      }
      rings.count = n;
      foes.count = f;
      rings.instanceMatrix.needsUpdate = true;
      if (rings.instanceColor) rings.instanceColor.needsUpdate = true;
      foes.instanceMatrix.needsUpdate = true;
      lineGeo.setDrawRange(0, l * 2);
      lineGeo.attributes.position.needsUpdate = true;
      lineGeo.attributes.color.needsUpdate = true;
    },
  };
}
