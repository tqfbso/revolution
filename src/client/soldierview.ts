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

const FIRE_HOLD_MS = 700;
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

  return {
    group,
    update(snap, prev, now, receivedAt) {
      const dt = Math.min(0.1, (now - last) / 1000);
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
        if (flags & FLAG_FIRED) m.firedAt = now;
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
        else if (flags & FLAG_RELOAD && motion === 0) play(m, 'reload', 1);
        else if (motion === 2) play(m, 'run', pace(m, 'run'));
        else if (motion === 3 || (motion > 0 && posture === 1)) play(m, 'sneak', pace(m, 'sneak'));
        else if (motion === 1) play(m, 'walk', pace(m, 'walk'));
        else if (now - m.firedAt < FIRE_HOLD_MS && posture === 0) play(m, 'fire', 1);
        else if (posture === 1) play(m, 'crouch', 1);
        else play(m, 'idle', 1);
        m.mixer.update(dt);
      }
    },
  };
}
