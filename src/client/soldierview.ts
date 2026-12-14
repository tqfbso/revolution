// The men in the fight drawn as the Blender soldier: one skinned clone per man, posed by an
// animation picked from his state in the simulation (lying dead or wounded, prone, crouched,
// sneaking, walking, running, firing), turned smoothly toward his heading and moved
// smoothly between ticks. The enemy wears a different uniform.
import * as THREE from 'three/webgpu';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import {
  FLAG_AID,
  FLAG_FIRED,
  FLAG_HIT,
  FLAG_RELOAD,
  FLAG_TREATED,
  INFO,
  type Snapshot,
} from '../worker/protocol';
import { TICK_MS } from '../sim/world';
import type { SoldierAsset } from './soldiers';

// Linear colours (as in art/soldier.py) for the defenders: a cool blue-grey that reads
// apart from the attackers' olive at every zoom.
const ENEMY: Record<string, number[]> = {
  uniform: [0.085, 0.092, 0.105],
  helmet: [0.06, 0.066, 0.074],
  gear: [0.045, 0.048, 0.05],
};

/** a man stays shouldered this long after his last round, so he does not lower the rifle
 * between shots */
const AIM_HOLD_MS = 2500;
/** how fast the rifle comes up and goes down (per second) and the kick dies away */
const AIM_RATE = 7;
const KICK_DECAY = 22;
/** the shot's kick: the rifle comes back into the shoulder (m) and the muzzle rises (rad);
 * large enough to read at a distance */
const KICK_BACK = 0.05;
const KICK_RISE = 0.09;
/** the shouldered rifle, from the shoulder joint (m): the grip sits this far ahead along the
 * barrel, this far below and this far in toward the chest; the left hand under the
 * handguard further on */
const GRIP_AHEAD = 0.27;
const GRIP_DOWN = 0.06;
const GRIP_IN = 0.06;
const GUARD_AHEAD = 0.27;
const GUARD_DOWN = 0.07;
/** bones the aim works on; the legs and hips keep whatever their clip is doing.
 * chest and head take the fire clip's lean, the arms are placed by IK to hold the rifle */
const AIM_BONES = [
  'upper_arm.R',
  'forearm.R',
  'hand.R',
  'upper_arm.L',
  'forearm.L',
  'hand.L',
  'chest',
  'head',
];
const [UA_R, FA_R, HA_R, UA_L, FA_L, HA_L, CHEST, HEAD] = AIM_BONES.map((_, k) => k);
const FADE = 0.15;
// Ground speed (m/s) of each moving clip at its own pace, from art/soldier.py: stride and
// cycle length. The clip plays at the man's real speed over this, so his feet stay put.
const CLIP_SPEED: Record<string, number> = { walk: 1.4, run: 3.5, sneak: 0.9 };

interface Man {
  root: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  actions: Map<string, THREE.AnimationAction>;
  current: string;
  yaw: number;
  firedAt: number;
  team: number;
  /** the aim bones, the rifle's raise (0 low ready, 1 shouldered) and the shot's kick */
  bones: (THREE.Object3D | undefined)[];
  aim: number;
  kick: number;
  /** last drawn position and smoothed ground speed (m/s) */
  last: THREE.Vector3;
  speed: number;
}

export interface SoldierView {
  group: THREE.Group;
  update(snap: Snapshot | null, prev: Snapshot | null, now: number, receivedAt: number): void;
}

export function createSoldierView(
  asset: SoldierAsset,
  /** called with each new man, to dress him further (the cutaway's silhouettes) */
  onAdd: (root: THREE.Object3D, team: number) => void = () => {},
): SoldierView {
  const group = new THREE.Group();
  const men: Man[] = [];
  const enemyMats = new Map<THREE.Material, THREE.Material>();
  let last = performance.now();

  const uniformFor = (root: THREE.Object3D, team: number) => {
    if (team !== 1) return;
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const swap = (m: THREE.Material) => {
        const c = ENEMY[m.name];
        if (!c) return m;
        let e = enemyMats.get(m);
        if (!e) {
          e = m.clone();
          (e as THREE.MeshStandardMaterial).color.setRGB(c[0], c[1], c[2]);
          enemyMats.set(m, e);
        }
        return e;
      };
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
    });
  };

  // The shouldered pose, read once from the fire clip's first frame: the chest's lean and
  // the head's tilt onto the sights, and how the rifle sits in the right hand (which of the
  // hand's own axes runs along the barrel and which is the rifle's top).
  const bone = (root: THREE.Object3D, n: string) =>
    root.getObjectByName(n) ?? root.getObjectByName(n.replace('.', ''));
  const aimQ: (THREE.Quaternion | null)[] = [];
  const barrel = new THREE.Vector3(0, 0, 1);
  const top = new THREE.Vector3(0, 1, 0);
  {
    const fire = asset.clips.find((c) => c.name === 'fire');
    const r = clone(asset.scene);
    const mx = new THREE.AnimationMixer(r);
    if (fire) {
      mx.clipAction(fire).play();
      mx.update(0);
      r.updateMatrixWorld(true);
      for (const n of AIM_BONES) aimQ.push(bone(r, n)?.quaternion.clone() ?? null);
      const h = bone(r, 'hand.R');
      if (h) {
        const inv = h.getWorldQuaternion(new THREE.Quaternion()).invert();
        barrel.set(0, 0, 1).applyQuaternion(inv); // glTF +z is his front: the rifle is level
        top.set(0, 1, 0).applyQuaternion(inv);
        top.addScaledVector(barrel, -top.dot(barrel)).normalize();
      }
    }
  }
  const local = new THREE.Matrix4().makeBasis(
    barrel,
    top,
    new THREE.Vector3().crossVectors(barrel, top),
  );
  local.transpose();

  // Scratch for the IK.
  const q = new THREE.Quaternion();
  const pq = new THREE.Quaternion();
  const m4 = new THREE.Matrix4();
  const UP = new THREE.Vector3(0, 1, 0);
  const va = new THREE.Vector3();
  const vb = new THREE.Vector3();
  const vc = new THREE.Vector3();
  const vd = new THREE.Vector3();
  const elbow = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const left = new THREE.Vector3();
  const up = new THREE.Vector3();
  const sh = new THREE.Vector3();
  const grip = new THREE.Vector3();
  const guard = new THREE.Vector3();
  const pole = new THREE.Vector3();
  const goal: THREE.Quaternion[] = AIM_BONES.map(() => new THREE.Quaternion());

  /** turn bone b (in world space) so the direction from..to becomes from..want, and keep
   * the result in goal[k] as the bone's local rotation */
  const swing = (
    b: THREE.Object3D,
    from: THREE.Vector3,
    to: THREE.Vector3,
    want: THREE.Vector3,
  ): void => {
    va.subVectors(to, from).normalize();
    vb.subVectors(want, from).normalize();
    q.setFromUnitVectors(va, vb);
    b.getWorldQuaternion(pq);
    pq.premultiply(q);
    b.parent?.getWorldQuaternion(q);
    b.quaternion.copy(q.invert().multiply(pq));
    b.updateMatrixWorld(true);
  };
  /** two-bone IK: the upper arm and forearm of an arm so its wrist reaches t, the elbow
   * bending toward pole */
  const reach = (
    upper: THREE.Object3D,
    fore: THREE.Object3D,
    hand: THREE.Object3D,
    t: THREE.Vector3,
    pl: THREE.Vector3,
  ): void => {
    const a = upper.getWorldPosition(new THREE.Vector3());
    const b = fore.getWorldPosition(vc);
    const c = hand.getWorldPosition(vd);
    const l1 = a.distanceTo(b);
    const l2 = b.distanceTo(c);
    dir.subVectors(t, a);
    const d = Math.min(l1 + l2 - 1e-3, Math.max(Math.abs(l1 - l2) + 1e-3, dir.length()));
    dir.normalize();
    const cosA = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d);
    const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
    va.subVectors(pl, a);
    va.addScaledVector(dir, -va.dot(dir)).normalize();
    elbow
      .copy(a)
      .addScaledVector(dir, cosA * l1)
      .addScaledVector(va, sinA * l1);
    swing(upper, a, b.clone(), elbow);
    const b2 = fore.getWorldPosition(new THREE.Vector3());
    const c2 = hand.getWorldPosition(new THREE.Vector3());
    swing(fore, b2, c2, vb.copy(a).addScaledVector(dir, d));
  };
  /** the rifle shouldered and pointing along d, as rotations of the aim bones in goal[] */
  const shoulder = (m: Man, d: THREE.Vector3, kick: number) => {
    const [uaR, faR, haR, uaL, faL, haL] = m.bones;
    if (!uaR || !faR || !haR || !uaL || !faL || !haL) return false;
    left.crossVectors(UP, d).normalize();
    up.crossVectors(d, left).normalize();
    uaR.getWorldPosition(sh);
    grip
      .copy(sh)
      .addScaledVector(d, GRIP_AHEAD - KICK_BACK * kick)
      .addScaledVector(up, -GRIP_DOWN)
      .addScaledVector(left, GRIP_IN);
    pole.copy(sh).addScaledVector(left, -0.5).addScaledVector(up, -0.6);
    reach(uaR, faR, haR, grip, pole);
    // the hand: barrel along d, the rifle's top up
    m4.makeBasis(d, up, vc.crossVectors(d, up)).multiply(local);
    pq.setFromRotationMatrix(m4);
    haR.parent?.getWorldQuaternion(q);
    haR.quaternion.copy(q.invert().multiply(pq));
    haR.updateMatrixWorld(true);
    guard.copy(grip).addScaledVector(d, GUARD_AHEAD).addScaledVector(up, -GUARD_DOWN);
    uaL.getWorldPosition(pole).addScaledVector(left, 0.15).addScaledVector(up, -0.6);
    reach(uaL, faL, haL, guard, pole);
    for (const k of [UA_R, FA_R, HA_R, UA_L, FA_L]) goal[k].copy(m.bones[k]!.quaternion);
    return true;
  };
  const facing = new THREE.Vector3();
  const tp = new THREE.Vector3();

  const add = (team: number): Man => {
    const root = clone(asset.scene);
    uniformFor(root, team);
    onAdd(root, team);
    const mixer = new THREE.AnimationMixer(root);
    const actions = new Map<string, THREE.AnimationAction>();
    for (const clip of asset.clips) actions.set(clip.name, mixer.clipAction(clip));
    const hit = actions.get('hit');
    if (hit) {
      hit.setLoop(THREE.LoopOnce, 1);
      hit.clampWhenFinished = false;
    }
    group.add(root);
    const man: Man = {
      root,
      mixer,
      actions,
      current: '',
      yaw: 0,
      firedAt: -1e9,
      team,
      bones: AIM_BONES.map((n) => bone(root, n)),
      aim: 0,
      kick: 0,
      last: new THREE.Vector3(),
      speed: 0,
    };
    return man;
  };

  const play = (m: Man, name: string, scale = 1, still = false) => {
    const a = m.actions.get(name) ?? m.actions.get('idle');
    if (!a) return;
    a.timeScale = still ? 0 : scale;
    if (m.current === name) return;
    const from = m.actions.get(m.current);
    a.reset().play();
    if (still) a.time = 0;
    if (from) a.crossFadeFrom(from, FADE, false);
    m.current = name;
  };

  const p = new THREE.Vector3();
  /** the clip's rate for the man's real speed, within limits that still look like the gait */
  const pace = (m: Man, clip: string) =>
    Math.min(1.5, Math.max(0.55, m.speed / (CLIP_SPEED[clip] ?? 1)));

  /** Shoulder man i's rifle toward his target (or straight ahead), blended in by m.aim over
   * whatever his clip did with his arms, the shot's kick taken by the rifle and the chest. */
  const aimRifle = (m: Man, snap: Snapshot, i: number) => {
    const base = m.bones.map((b) => b?.quaternion.clone() ?? null);
    const chest = m.bones[CHEST];
    const head = m.bones[HEAD];
    if (chest && aimQ[CHEST]) chest.quaternion.slerp(aimQ[CHEST]!, m.aim);
    if (head && aimQ[HEAD]) head.quaternion.slerp(aimQ[HEAD]!, m.aim);
    m.root.updateMatrixWorld(true);
    // Toward the target's chest when he is roughly in front, else level ahead.
    facing.set(Math.sin(m.yaw), 0, Math.cos(m.yaw));
    dir.copy(facing);
    const t = snap.target[i];
    if (t >= 0 && t < snap.count) {
      m.bones[UA_R]?.getWorldPosition(sh);
      tp.set(snap.pos[t * 3], snap.pos[t * 3 + 1] + 1.2, snap.pos[t * 3 + 2]).sub(sh);
      const flat = Math.hypot(tp.x, tp.z);
      if (flat > 0.5 && (tp.x * facing.x + tp.z * facing.z) / flat > 0.6) dir.copy(tp);
      else dir.y = flat > 0.5 ? Math.max(-0.5, Math.min(0.5, tp.y / flat)) : 0;
    }
    dir.normalize();
    const want = vd.copy(dir);
    if (m.kick > 0.02) {
      left.crossVectors(UP, want).normalize();
      want.applyAxisAngle(left, -KICK_RISE * m.kick); // muzzle climbs
    }
    const aimed = shoulder(m, want.clone(), m.kick);
    m.bones.forEach((b, k) => {
      const from = base[k];
      if (!b || !from) return;
      if (k === CHEST || k === HEAD) {
        if (k === CHEST && m.kick > 0.02) {
          q.setFromAxisAngle(vc.set(1, 0, 0), -0.08 * m.kick); // rocked back
          b.quaternion.multiply(q);
        }
        return;
      }
      if (!aimed || k === HA_L) {
        b.quaternion.copy(from);
        return;
      }
      b.quaternion.copy(from).slerp(goal[k], m.aim);
    });
  };

  return {
    group,
    update(snap, prev, now, receivedAt) {
      const dt = Math.max(0, Math.min(0.1, (now - last) / 1000));
      last = now;
      if (!snap) return;
      while (men.length < snap.count) men.push(add(snap.info[men.length * INFO]));
      const a = prev && prev.count === snap.count ? Math.min(1, (now - receivedAt) / TICK_MS) : 1;
      const fresh = prev === null || prev.tick !== snap.tick;
      for (let i = 0; i < men.length; i++) {
        const m = men[i];
        m.root.visible = i < snap.count;
        if (i >= snap.count) continue;
        const o = i * INFO;
        const state = snap.info[o + 1];
        const posture = snap.info[o + 2];
        const motion = snap.info[o + 4];
        const flags = snap.info[o + 5];
        if (flags & FLAG_FIRED && fresh) {
          m.firedAt = now;
          m.kick = 1;
        }
        const x = snap.pos[i * 3];
        const y = snap.pos[i * 3 + 1];
        const z = snap.pos[i * 3 + 2];
        if (prev && a < 1)
          p.set(
            prev.pos[i * 3] + (x - prev.pos[i * 3]) * a,
            prev.pos[i * 3 + 1] + (y - prev.pos[i * 3 + 1]) * a,
            prev.pos[i * 3 + 2] + (z - prev.pos[i * 3 + 2]) * a,
          );
        else p.set(x, y, z);
        if (dt > 0) {
          const v = Math.hypot(p.x - m.last.x, p.z - m.last.z) / dt;
          m.speed += (Math.min(v, 8) - m.speed) * Math.min(1, dt * 12);
        }
        m.last.copy(p);
        m.root.position.copy(p);

        // glTF +z is his front; the simulation's heading runs from +x toward +z.
        const want = Math.PI / 2 - snap.heading[i];
        let d = want - m.yaw;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        m.yaw += state === 0 ? d * Math.min(1, dt * 10) : 0;
        if (m.current === '') m.yaw = want;
        m.root.rotation.y = m.yaw;

        if (state === 2) play(m, 'wounded', 1, true);
        else if (state === 1) play(m, 'wounded', flags & FLAG_TREATED ? 0.25 : 0.7);
        else if (fresh && flags & FLAG_HIT && posture === 0 && m.current !== 'hit') play(m, 'hit');
        else if (m.current === 'hit' && (m.actions.get('hit')?.isRunning() ?? false)) {
          // let the flinch finish
        } else if (posture === 2) play(m, 'prone', 1);
        else if (flags & FLAG_AID) play(m, 'crouch', 1.6);
        else if (flags & FLAG_RELOAD && motion === 0)
          play(m, posture === 1 ? 'crouch' : 'reload', 1);
        else if (motion === 2) play(m, 'run', pace(m, 'run'));
        else if (motion === 3 || (motion > 0 && posture === 1)) play(m, 'sneak', pace(m, 'sneak'));
        else if (motion === 1) play(m, 'walk', pace(m, 'walk'));
        else if (posture === 1) play(m, 'crouch', 1);
        else play(m, 'idle', 1);
        m.mixer.update(dt);

        // In a fight a still man keeps the rifle up, standing or crouched; it comes up and
        // goes down smoothly instead of snapping between clips with every round.
        const fighting =
          state === 0 &&
          motion === 0 &&
          posture !== 2 &&
          !(flags & (FLAG_RELOAD | FLAG_AID)) &&
          (snap.target[i] >= 0 || now - m.firedAt < AIM_HOLD_MS);
        m.aim += ((fighting ? 1 : 0) - m.aim) * Math.min(1, dt * AIM_RATE);
        m.kick *= Math.exp(-dt * KICK_DECAY);
        if (m.aim > 0.01) aimRifle(m, snap, i);
      }
    },
  };
}
