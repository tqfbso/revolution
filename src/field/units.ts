// Men, vehicles, drones, tracers, blasts and smoke for the field battle. Everything is drawn
// from snapshots, interpolated between them. Men grow a little with distance so a squad still
// reads as men from the company view.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Merge parts whether or not they are indexed. */
function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  return mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)));
}
import type { FieldMap } from '../sim/field/map';
import {
  P_CROUCH,
  P_PRONE,
  R_IFV,
  ST_DEAD,
  ST_DOWN,
  W_ATGM,
  W_CANNON,
  W_GRENADE,
  W_MORTAR,
  W_RPG,
} from '../sim/field/battle';
import type { FieldInit, FieldSnapshot } from './protocol';
import { heightAt } from './terrain';

const OWN = new THREE.Color(0x5f6b4a);
const OWN_LIGHT = new THREE.Color(0x8b9468);
const FOE = new THREE.Color(0x6b5a4a);
const DOWN = new THREE.Color(0x3a3833);

export interface Units {
  group: THREE.Group;
  /** call every frame with the two latest snapshots and how far between them */
  update(
    prev: FieldSnapshot,
    cur: FieldSnapshot,
    alpha: number,
    camDist: number,
    now: number,
  ): void;
  /** call once per snapshot (shots, blasts, smoke) */
  onSnapshot(s: FieldSnapshot, now: number): void;
  /** where man i is drawn now, metres (x, y) */
  pos(i: number): [number, number];
}

export function createUnits(map: FieldMap, init: FieldInit): Units {
  const group = new THREE.Group();
  const n = init.count;
  const infantry: number[] = [];
  const vehicles: number[] = [];
  for (let i = 0; i < n; i++) (init.role[i] === R_IFV ? vehicles : infantry).push(i);

  // ---- men: a body and a head, feet at the origin ----
  const body = merge([
    new THREE.BoxGeometry(0.5, 1.35, 0.32).translate(0, 0.68, 0),
    new THREE.BoxGeometry(0.28, 0.3, 0.3).translate(0, 1.55, 0),
    new THREE.BoxGeometry(0.1, 0.1, 0.9).translate(0.18, 1.15, 0.35), // the rifle, forward
  ]);
  const men = new THREE.InstancedMesh(
    body,
    new THREE.MeshStandardNodeMaterial({ roughness: 0.85 }),
    infantry.length,
  );
  men.castShadow = true;
  men.frustumCulled = false;
  group.add(men);

  // ---- vehicles ----
  const hull = merge([
    new THREE.BoxGeometry(3.2, 1.6, 6.6).translate(0, 1.2, 0),
    new THREE.BoxGeometry(2.0, 0.8, 2.2).translate(0, 2.4, 0.3),
    new THREE.CylinderGeometry(0.09, 0.09, 2.8, 6).rotateX(Math.PI / 2).translate(0, 2.5, 2.6),
  ]);
  const vehicleMeshes = vehicles.map((i) => {
    const mesh = new THREE.Mesh(
      hull,
      new THREE.MeshStandardNodeMaterial({
        color: init.side[i] === 0 ? 0x56603f : 0x5d5245,
        roughness: 0.7,
      }),
    );
    mesh.castShadow = true;
    group.add(mesh);
    return mesh;
  });

  // ---- drones, high over the field, and the footprint of your own ----
  const droneGeo = merge([
    new THREE.BoxGeometry(1.6, 0.15, 0.15),
    new THREE.BoxGeometry(0.15, 0.15, 1.6),
    new THREE.BoxGeometry(0.4, 0.25, 0.4),
  ]);
  const droneEls = init.elements.filter((e) => e.kind === 4);
  const drones = droneEls.map((e) => {
    const mesh = new THREE.Mesh(
      droneGeo,
      new THREE.MeshBasicNodeMaterial({ color: e.side === 0 ? 0x2c2f2a : 0x5a2a22 }),
    );
    group.add(mesh);
    return mesh;
  });
  const footprint = (() => {
    const pts: THREE.Vector3[] = [];
    for (let k = 0; k <= 64; k++) {
      const a = (k / 64) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * 140, 0, Math.sin(a) * 140));
    }
    return new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineDashedNodeMaterial({
        color: 0xd8d2b8,
        transparent: true,
        opacity: 0.55,
        dashSize: 6,
        gapSize: 5,
      }),
    );
  })();
  footprint.computeLineDistances();
  group.add(footprint);

  // ---- tracers: one pool of line segments ----
  const MAX_TRACERS = 600;
  const tracerPos = new Float32Array(MAX_TRACERS * 6);
  const tracerCol = new Float32Array(MAX_TRACERS * 6);
  const tracerGeo = new THREE.BufferGeometry();
  tracerGeo.setAttribute('position', new THREE.BufferAttribute(tracerPos, 3));
  tracerGeo.setAttribute('color', new THREE.BufferAttribute(tracerCol, 3));
  const tracerLines = new THREE.LineSegments(
    tracerGeo,
    new THREE.LineBasicNodeMaterial({ vertexColors: true, transparent: true, opacity: 0.95 }),
  );
  tracerLines.frustumCulled = false;
  group.add(tracerLines);
  interface Tracer {
    a: THREE.Vector3;
    b: THREE.Vector3;
    t0: number;
    dur: number;
    color: THREE.Color;
    len: number;
  }
  let tracers: Tracer[] = [];

  // ---- blasts: a flash and a lingering puff ----
  const puffGeo = new THREE.IcosahedronGeometry(1, 1);
  interface Puff {
    mesh: THREE.Mesh;
    t0: number;
    dur: number;
    r: number;
    flash: boolean;
  }
  let puffs: Puff[] = [];
  const addPuff = (
    p: THREE.Vector3,
    r: number,
    dur: number,
    color: number,
    opacity: number,
    flash: boolean,
    now: number,
  ) => {
    const mesh = new THREE.Mesh(
      puffGeo,
      new THREE.MeshBasicNodeMaterial({ color, transparent: true, opacity, depthWrite: false }),
    );
    mesh.position.copy(p);
    group.add(mesh);
    puffs.push({ mesh, t0: now, dur, r, flash });
  };

  // ---- smoke clouds from the snapshot ----
  const smokeMat = new THREE.MeshStandardNodeMaterial({
    color: 0xd9d8d2,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    roughness: 1,
  });
  const smokeMeshes: THREE.Mesh[] = [];

  const v = new THREE.Vector3();
  const at = (x: number, y: number, h = 0) => v.set(x, heightAt(map, x, y) + h, -y).clone();
  const drawn = new Float32Array(n * 2);
  const mtx = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const sc = new THREE.Vector3();
  const pp = new THREE.Vector3();
  const col = new THREE.Color();
  const lerpAngle = (a: number, b: number, t: number) => {
    let d = b - a;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return a + d * t;
  };

  return {
    group,
    pos: (i) => [drawn[i * 2], drawn[i * 2 + 1]],
    update(prev, cur, alpha, camDist, now) {
      const grow = Math.min(3.2, Math.max(1, camDist / 160));
      infantry.forEach((i, k) => {
        const x = prev.x[i] + (cur.x[i] - prev.x[i]) * alpha;
        const y = prev.y[i] + (cur.y[i] - prev.y[i]) * alpha;
        drawn[i * 2] = x;
        drawn[i * 2 + 1] = y;
        const own = init.side[i] === 0;
        const seen = cur.know[i] === 2;
        const st = cur.state[i];
        if (!seen && !(st === ST_DEAD && cur.know[i] > 0)) {
          sc.set(0, 0, 0);
          mtx.compose(pp.set(0, -100, 0), q.identity(), sc);
          men.setMatrixAt(k, mtx);
          return;
        }
        const head = lerpAngle(prev.heading[i], cur.heading[i], alpha);
        const posture = cur.posture[i];
        const lying = st >= ST_DOWN || posture === P_PRONE;
        pp.set(x, heightAt(map, x, y), -y);
        if (lying) {
          // lying along the way he faces: the body's up axis turned to point forward
          e.set(Math.PI / 2, Math.PI - head, 0, 'YXZ');
          pp.y += 0.18;
          sc.set(grow, grow, grow);
        } else {
          e.set(0, Math.PI - head, 0, 'YXZ');
          sc.set(grow, posture === P_CROUCH ? grow * 0.68 : grow, grow);
        }
        q.setFromEuler(e);
        mtx.compose(pp, q, sc);
        men.setMatrixAt(k, mtx);
        if (st >= ST_DOWN) col.copy(DOWN);
        else col.copy(own ? (cur.supp[i] > 250 ? OWN : OWN_LIGHT) : FOE);
        men.setColorAt(k, col);
      });
      men.instanceMatrix.needsUpdate = true;
      if (men.instanceColor) men.instanceColor.needsUpdate = true;
      vehicles.forEach((i, k) => {
        const mesh = vehicleMeshes[k];
        const x = prev.x[i] + (cur.x[i] - prev.x[i]) * alpha;
        const y = prev.y[i] + (cur.y[i] - prev.y[i]) * alpha;
        drawn[i * 2] = x;
        drawn[i * 2 + 1] = y;
        mesh.visible = cur.know[i] > 0 || init.side[i] === 0;
        if (cur.know[i] === 1 && init.side[i] !== 0) {
          mesh.position.set(cur.lastX[i], heightAt(map, cur.lastX[i], cur.lastY[i]), -cur.lastY[i]);
        } else mesh.position.set(x, heightAt(map, x, y), -y);
        mesh.rotation.y = Math.PI - lerpAngle(prev.heading[i], cur.heading[i], alpha);
        const dead = cur.state[i] === ST_DEAD;
        (mesh.material as THREE.MeshStandardNodeMaterial).color.setHex(
          dead ? 0x2a2725 : init.side[i] === 0 ? 0x56603f : 0x5d5245,
        );
        const s = Math.min(2, Math.max(1, camDist / 300));
        mesh.scale.setScalar(s);
      });
      droneEls.forEach((el, k) => {
        const a = prev.elements[el.id];
        const b = cur.elements[el.id];
        const x = a.dx + (b.dx - a.dx) * alpha;
        const y = a.dy + (b.dy - a.dy) * alpha;
        const m = drones[k];
        m.position.set(x, heightAt(map, x, y) + 90, -y);
        m.scale.setScalar(Math.max(1, camDist / 90));
        m.rotation.y = now / 300;
        if (el.side === 0) footprint.position.set(x, heightAt(map, x, y) + 1, -y);
      });
      // tracers
      tracers = tracers.filter((t) => now - t.t0 < t.dur);
      let c = 0;
      for (const t of tracers) {
        if (c >= MAX_TRACERS) break;
        const f = (now - t.t0) / t.dur;
        const head = Math.min(1, f + t.len);
        const tail = Math.max(0, f);
        const o = c * 6;
        tracerPos[o] = t.a.x + (t.b.x - t.a.x) * tail;
        tracerPos[o + 1] = t.a.y + (t.b.y - t.a.y) * tail;
        tracerPos[o + 2] = t.a.z + (t.b.z - t.a.z) * tail;
        tracerPos[o + 3] = t.a.x + (t.b.x - t.a.x) * head;
        tracerPos[o + 4] = t.a.y + (t.b.y - t.a.y) * head;
        tracerPos[o + 5] = t.a.z + (t.b.z - t.a.z) * head;
        for (let k = 0; k < 2; k++) {
          tracerCol[o + k * 3] = t.color.r;
          tracerCol[o + k * 3 + 1] = t.color.g;
          tracerCol[o + k * 3 + 2] = t.color.b;
        }
        c++;
      }
      tracerGeo.setDrawRange(0, c * 2);
      tracerGeo.attributes.position.needsUpdate = true;
      tracerGeo.attributes.color.needsUpdate = true;
      // puffs
      puffs = puffs.filter((p) => {
        const f = (now - p.t0) / p.dur;
        if (f >= 1) {
          group.remove(p.mesh);
          (p.mesh.material as THREE.Material).dispose();
          return false;
        }
        const s = p.flash ? p.r * (0.4 + f) : p.r * (0.5 + Math.sqrt(f) * 0.9);
        p.mesh.scale.set(s, p.flash ? s : s * 0.7, s);
        const mat = p.mesh.material as THREE.MeshBasicNodeMaterial;
        mat.opacity = (p.flash ? 0.9 : 0.55) * (1 - f);
        if (!p.flash) p.mesh.position.y += 0.01;
        return true;
      });
    },
    onSnapshot(s, now) {
      // shots: one tracer per round (a few per burst), from the muzzle to where it went
      const sh = s.shots;
      for (let k = 0; k < sh.length; k += 8) {
        const who = sh[k + 7];
        const own = init.side[who] === 0;
        const seen = own || s.know[who] > 0;
        if (!seen) continue;
        const w = sh[k + 4];
        const a = at(sh[k], sh[k + 1], w === W_CANNON ? 2.5 : 1.1);
        const b = at(sh[k + 2], sh[k + 3], 0.8);
        const d = a.distanceTo(b);
        const heavy = w === W_CANNON || w === W_RPG || w === W_ATGM;
        const rounds = heavy ? 1 : Math.min(4, Math.ceil(sh[k + 5] / 2));
        const speed = w === W_ATGM ? 200 : w === W_RPG ? 150 : 850;
        for (let r = 0; r < rounds; r++)
          tracers.push({
            a: a.clone(),
            b: b
              .clone()
              .add(
                new THREE.Vector3(
                  (Math.random() - 0.5) * 3,
                  (Math.random() - 0.5) * 2,
                  (Math.random() - 0.5) * 3,
                ),
              ),
            t0: now + r * 70 + Math.random() * 40,
            dur: Math.max(120, (d / speed) * 1000),
            color: new THREE.Color(heavy ? 0xffd090 : own ? 0xf0dfa8 : 0xc8e0a0),
            len: heavy ? 0.12 : Math.min(0.5, 18 / Math.max(1, d)),
          });
        if (own || s.know[who] === 2) addPuff(a, 0.6, 90, 0xfff0c0, 0.9, true, now);
      }
      const bl = s.blasts;
      for (let k = 0; k < bl.length; k += 3) {
        const w = bl[k + 2];
        if (w < 0) continue; // smoke popping: the cloud shows it
        const p = at(bl[k], bl[k + 1], 0.5);
        const big = w === W_MORTAR ? 7 : w === W_GRENADE ? 3 : w === W_CANNON ? 1.8 : 3;
        addPuff(p, big, 260, 0xffc070, 0.9, true, now);
        addPuff(p, big * 1.4, w === W_MORTAR ? 4500 : 2200, 0x6a6458, 0.55, false, now);
      }
      // smoke clouds
      const cl = s.clouds;
      const count = cl.length / 3;
      while (smokeMeshes.length < count * 3) {
        const m = new THREE.Mesh(puffGeo, smokeMat);
        group.add(m);
        smokeMeshes.push(m);
      }
      smokeMeshes.forEach((m, k) => {
        const c = Math.floor(k / 3);
        if (c >= count) {
          m.visible = false;
          return;
        }
        const j = k % 3;
        const x = cl[c * 3] + (j - 1) * cl[c * 3 + 2] * 0.45;
        const y = cl[c * 3 + 1] + (((j * 7) % 3) - 1) * cl[c * 3 + 2] * 0.3;
        const r = cl[c * 3 + 2] * (0.75 + j * 0.12);
        m.visible = true;
        m.position.set(x, heightAt(map, x, y) + r * 0.45, -y);
        m.scale.set(r, r * 0.7, r);
      });
    },
  };
}
