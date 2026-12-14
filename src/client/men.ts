// Placeholder men until the Blender soldiers land (spike 6): a capsule per man, posed by
// posture, coloured by side, interpolated between simulation ticks. Shots are drawn as
// short-lived tracers so the fire is readable.
import * as THREE from 'three/webgpu';
import { INFO, SHOT_STRIDE, type Snapshot } from '../worker/protocol';
import { TICK_MS } from '../sim/world';

const TEAM_COLOURS = [0x6f6a4c, 0x4a4f55];
const DEAD = 0x3a3631;

export interface MenView {
  group: THREE.Group;
  /** stop drawing the capsules once the soldiers take over (tracers stay) */
  hideBodies(): void;
  update(snap: Snapshot | null, prev: Snapshot | null, now: number, receivedAt: number): void;
}

export function createMenView(): MenView {
  const group = new THREE.Group();
  const geo = new THREE.CapsuleGeometry(0.23, 1.3, 4, 10);
  geo.translate(0, 0.88, 0);
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.85 });
  const men = new THREE.InstancedMesh(geo, mat, 256);
  men.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(256 * 3), 3);
  men.count = 0;
  men.castShadow = true;
  men.receiveShadow = true;
  men.frustumCulled = false;
  group.add(men);

  // Head marker so facing reads: a small box in front of the head.
  const nose = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.12, 0.1, 0.3),
    new THREE.MeshStandardNodeMaterial({ color: 0x2b2a27, roughness: 0.6 }),
    256,
  );
  nose.count = 0;
  nose.frustumCulled = false;
  group.add(nose);

  // Tracers: a pool of line segments.
  const MAX_TRACERS = 512;
  const tracerPos = new Float32Array(MAX_TRACERS * 6);
  const tracerGeo = new THREE.BufferGeometry();
  tracerGeo.setAttribute('position', new THREE.BufferAttribute(tracerPos, 3));
  // Colour by side, so you can tell whose fire is whose: yours pale gold, theirs red-orange.
  const tracerCol = new Float32Array(MAX_TRACERS * 6);
  tracerGeo.setAttribute('color', new THREE.BufferAttribute(tracerCol, 3));
  const SIDE = [new THREE.Color(0xffe3a0), new THREE.Color(0xff6a3c)];
  const tracerMat = new THREE.LineBasicNodeMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.85,
  });
  const tracers = new THREE.LineSegments(tracerGeo, tracerMat);
  tracers.frustumCulled = false;
  group.add(tracers);
  const born = new Float32Array(MAX_TRACERS);
  let nextTracer = 0;
  let lastTick = -1;

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const c = new THREE.Color();

  return {
    group,
    hideBodies() {
      men.visible = false;
      nose.visible = false;
    },
    update(snap, prev, now, receivedAt) {
      if (!snap) return;
      const a = prev && prev.count === snap.count ? Math.min(1, (now - receivedAt) / TICK_MS) : 1;
      men.count = snap.count;
      nose.count = snap.count;
      for (let i = 0; i < snap.count; i++) {
        const x = snap.pos[i * 3];
        const y = snap.pos[i * 3 + 1];
        const z = snap.pos[i * 3 + 2];
        if (prev && a < 1) {
          p.set(
            prev.pos[i * 3] + (x - prev.pos[i * 3]) * a,
            prev.pos[i * 3 + 1] + (y - prev.pos[i * 3 + 1]) * a,
            prev.pos[i * 3 + 2] + (z - prev.pos[i * 3 + 2]) * a,
          );
        } else p.set(x, y, z);
        const team = snap.info[i * INFO];
        const state = snap.info[i * INFO + 1];
        const posture = snap.info[i * INFO + 2];
        const yaw = -snap.heading[i];
        if (posture === 2 || state !== 0) {
          // lying along the facing
          e.set(0, yaw, Math.PI / 2, 'YXZ');
          q.setFromEuler(e);
          s.set(1, 1, 1);
          p.y += 0.25;
          p.x -= Math.cos(-yaw) * 0.0;
        } else {
          q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
          s.set(1, posture === 1 ? 0.7 : 1, 1);
        }
        men.setMatrixAt(i, m.compose(p, q, s));
        men.setColorAt(i, c.setHex(state === 2 ? DEAD : (TEAM_COLOURS[team] ?? 0x777777)));
        // head marker
        const hy = posture === 2 || state !== 0 ? 0.3 : posture === 1 ? 1.15 : 1.62;
        const hx = Math.cos(snap.heading[i]) * 0.2;
        const hz = Math.sin(snap.heading[i]) * 0.2;
        const lying = posture === 2 || state !== 0;
        m.compose(
          new THREE.Vector3(
            p.x + (lying ? hx * 4 : hx),
            (lying ? p.y - 0.25 : p.y) + hy,
            p.z + (lying ? hz * 4 : hz),
          ),
          new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw + Math.PI / 2),
          state === 0 ? new THREE.Vector3(1, 1, 1) : new THREE.Vector3(0, 0, 0),
        );
        nose.setMatrixAt(i, m);
      }
      men.instanceMatrix.needsUpdate = true;
      if (men.instanceColor) men.instanceColor.needsUpdate = true;
      nose.instanceMatrix.needsUpdate = true;

      if (snap.tick !== lastTick) {
        lastTick = snap.tick;
        for (let k = 0; k < snap.shots.length; k += SHOT_STRIDE) {
          const t = nextTracer;
          nextTracer = (nextTracer + 1) % MAX_TRACERS;
          for (let j = 0; j < 6; j++) tracerPos[t * 6 + j] = snap.shots[k + j];
          const shooter = snap.shots[k + 7];
          const c = SIDE[shooter < snap.count && snap.info[shooter * INFO] !== 0 ? 1 : 0];
          for (let v = 0; v < 2; v++) c.toArray(tracerCol, t * 6 + v * 3);
          born[t] = now;
        }
      }
      // Fade by collapsing old segments.
      for (let t = 0; t < MAX_TRACERS; t++) {
        if (born[t] === 0) continue;
        if (now - born[t] > 120) {
          born[t] = 0;
          for (let j = 0; j < 6; j++) tracerPos[t * 6 + j] = 0;
        }
      }
      tracerGeo.attributes.position.needsUpdate = true;
      tracerGeo.attributes.color.needsUpdate = true;
    },
  };
}
