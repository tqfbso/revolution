// A test rig for the soldiers' fighting motion (?viewer=fire): four men driven by made-up
// snapshots on a loop, so the aim, the recoil and the moves in and out of firing can be
// judged without waiting for a fight. One stands and fires, one crouches and fires, one
// walks, stops, fires and walks on, one lies and fires. Time is the rig's own, 1/30 s a
// frame, so a slow headless browser sees the same motion; tools step it with __rig.to(s).
import { FLAG_FIRED, FLAG_RELOAD, INFO, type Snapshot } from '../worker/protocol';
import { TICK_MS } from '../sim/world';
import type { SoldierView } from './soldierview';

const LOOP = 8; // seconds
const MEN = 4;
const FRAME = 1 / 30;

interface Pose {
  x: number;
  z: number;
  posture: number;
  motion: number;
  target: boolean;
  fired: boolean;
  reload: boolean;
}

/** man k at rig time t (s) */
function pose(k: number, t: number, x0: number, z0: number): Pose {
  const s = t % LOOP;
  const shot = (from: number, to: number) =>
    s >= from &&
    s < to &&
    Math.floor((s - from) / 0.3) !== Math.floor((s - from - TICK_MS / 1000) / 0.3);
  const p: Pose = {
    x: x0 + k * 2,
    z: z0,
    posture: [0, 1, 0, 2][k],
    motion: 0,
    target: false,
    fired: false,
    reload: false,
  };
  if (k === 2) {
    // walks 3 m toward the camera's left, stops and fires, walks back
    const walk = (a: number, b: number, from: number, to: number) =>
      from + ((to - from) * (s - a)) / (b - a);
    if (s < 2) p.x = walk(0, 2, x0 + 4 - 1.5, x0 + 4 + 1.5);
    else if (s < 6) p.x = x0 + 4 + 1.5;
    else p.x = walk(6, 8, x0 + 4 + 1.5, x0 + 4 - 1.5);
    p.motion = s < 2 || s >= 6 ? 1 : 0;
    p.target = s >= 2.3 && s < 5.5;
    p.z = z0 - 2.5;
    p.fired = shot(2.6, 5.2);
    return p;
  }
  p.target = s >= 1 && s < 5;
  p.fired = shot(1.5, 4.5);
  p.reload = s >= 5 && s < 6.5;
  return p;
}

export function fireRig(view: SoldierView, x0: number, y0: number, z0: number) {
  let t = 0;
  let tick = -1;
  let snap: Snapshot | null = null;
  let prev: Snapshot | null = null;
  let receivedAt = 0;
  const make = (n: number): Snapshot => {
    const ts = (n * TICK_MS) / 1000;
    const pos = new Float32Array(MEN * 3);
    const heading = new Float32Array(MEN);
    const info = new Uint8Array(MEN * INFO);
    const target = new Int16Array(MEN).fill(-1);
    for (let k = 0; k < MEN; k++) {
      const p = pose(k, ts, x0, z0);
      pos.set([p.x, y0, p.z], k * 3);
      const back = k === 2 && ts % LOOP >= 6;
      heading[k] = p.motion ? (back ? Math.PI : 0) : Math.PI / 2 + 0.5; // firing toward +z, a little turned
      info[k * INFO + 2] = p.posture;
      info[k * INFO + 4] = p.motion;
      info[k * INFO + 5] = (p.fired ? FLAG_FIRED : 0) | (p.reload ? FLAG_RELOAD : 0);
      if (p.target) target[k] = 99;
    }
    return {
      type: 'snapshot',
      tick: n,
      count: MEN,
      pos,
      heading,
      info,
      target,
    } as unknown as Snapshot;
  };
  const step = () => {
    t += FRAME;
    const n = Math.floor((t * 1000) / TICK_MS);
    if (n !== tick) {
      tick = n;
      prev = snap;
      snap = make(n);
      receivedAt = n * TICK_MS;
    }
    view.update(snap, prev, t * 1000, receivedAt);
  };
  const rig = {
    paused: false,
    get t() {
      return t;
    },
    /** run forward to rig time s without drawing */
    to(s: number) {
      rig.paused = true;
      while (t + FRAME <= s) step();
    },
    frame() {
      if (!rig.paused) step();
    },
  };
  (window as unknown as { __rig: unknown }).__rig = rig;
  return rig;
}
