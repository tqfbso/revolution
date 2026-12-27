// How men and vehicles carry their weight on screen. The rules move a man at full pace from one
// tick to the next and stop him dead; here he gathers way, slows, steps round, and goes to ground
// or gets up in the time it takes. The picture runs a few tenths of a second behind the rules and
// never speaks back to them.
import type { Clip, Figure, Pose } from './men';

/** Somebody not drawn before. `luck`: 0 to 999. */
export const figure = (side: number, yaw: number, luck: number): Figure => ({
  side,
  x: 0,
  y: 0,
  z: 0,
  yaw,
  vx: 0,
  vz: 0,
  leanX: 0,
  leanZ: 0,
  lying: 0,
  slopeX: 0,
  slopeZ: 0,
  restX: 1e9,
  restZ: 1e9,
  fresh: true,
  pose: 'idle',
  at: luck * 0.004,
  from: 0,
  since: 9,
  fade: 0.2,
  kit: 0,
  seed: luck / 1000,
  hidden: false,
});

/** What the rules say of a man this frame, in metres and seconds. */
export interface Told {
  x: number;
  z: number;
  yaw: number;
  /** the ground speed the rules give him, for the first frame he is seen */
  speed: number;
  down: boolean;
  onBack: boolean;
  tube: boolean;
  low: boolean;
  reload: boolean;
  shot: boolean;
  /** his squad is in a fight */
  fight: boolean;
  target: boolean;
  /** he would sooner stand than kneel: behind something, or by habit */
  tall: boolean;
  easy: boolean;
  /** a leader who has just been given an order */
  wave: boolean;
}

/** how high he is: 2 on his feet, 1 on a knee, 0 on his belly, -1 hit */
const HIGH: Record<Pose, number> = {
  idle: 2,
  walk: 2,
  run: 2,
  jog: 2,
  stalk: 2,
  shift: 2,
  signal: 2,
  aim: 2,
  fire: 2,
  kneel: 1,
  aimk: 1,
  firek: 1,
  reload: 1,
  tube: 1,
  crawl: 0,
  prone: 0,
  firep: 0,
  drop: 0,
  kdrop: 0,
  getup: 2,
  kget: 1,
  fall: -1,
  back: -1,
};
const VIA: Partial<Record<string, Pose>> = {
  '20': 'drop',
  '02': 'getup',
  '10': 'kdrop',
  '01': 'kget',
};
/** how sharply he answers a change of pace */
const GRIP = 11;
/** how far he throws his weight into it: metres his head goes, for each metre of height and m/s2 */
const THROW = 0.022;
const MOST = 0.2;

function want(f: Figure, t: Told, v: number, off: number): Pose {
  if (t.down) return t.onBack ? 'back' : 'fall';
  if (t.tube) return 'tube';
  if (t.low) return v > 0.12 ? 'crawl' : t.shot ? 'firep' : 'prone';
  // A pace once taken is kept a little past its limit, so nobody flickers between two.
  const keep = (p: Pose) => (f.pose === p ? 0.2 : 0);
  if (v > 3.15 - keep('run')) return 'run';
  if (v > 2.2 - keep('jog') + keep('stalk')) return 'jog';
  if (v > 0.35 - keep('walk') / 2) return t.fight && v > 1 ? 'stalk' : 'walk';
  if (t.reload) return 'reload';
  if (t.shot) return t.tall ? 'fire' : 'firek';
  const aim = t.fight || t.target;
  const still: Pose = aim ? (t.tall ? 'aim' : 'aimk') : t.easy ? 'kneel' : 'idle';
  if (HIGH[still] === 2 && Math.abs(off) > (f.pose === 'shift' ? 0.12 : 0.55)) return 'shift';
  return t.wave && !aim ? 'signal' : still;
}

/** Seconds to pass from one posture into the next. */
function blend(from: Pose, to: Pose): number {
  if (to === 'fire' || to === 'firek' || to === 'firep') return 0.05;
  if (HIGH[to] < 0) return 0.16;
  if (HIGH[from] !== HIGH[to]) return 0.4;
  return HIGH[to] === 2 ? 0.28 : 0.22;
}

export function moveMan(
  f: Figure,
  t: Told,
  dt: number,
  clips: Record<Pose, Clip>,
  frame: (f: Figure) => number,
): void {
  const [wx, wz] = [f.vx, f.vz];
  const gone = Math.abs(t.x - f.x) + Math.abs(t.z - f.z) > 4;
  if (f.fresh || gone) {
    f.x = t.x;
    f.z = t.z;
    f.yaw = t.yaw;
    f.vx = Math.sin(t.yaw) * t.speed;
    f.vz = Math.cos(t.yaw) * t.speed;
  } else {
    // A spring with no bounce in it, exact for any length of frame.
    const e = Math.exp(-GRIP * dt);
    const dx = f.x - t.x;
    const dz = f.z - t.z;
    const kx = (f.vx + GRIP * dx) * dt;
    const kz = (f.vz + GRIP * dz) * dt;
    f.vx = (f.vx - GRIP * kx) * e;
    f.vz = (f.vz - GRIP * kz) * e;
    f.x = t.x + (dx + kx) * e;
    f.z = t.z + (dz + kz) * e;
  }
  const v = Math.hypot(f.vx, f.vz);
  // He leans the way he is being driven: ahead to set off, back to stop, into a bend.
  const upright = HIGH[f.pose] === 2 && !gone && dt > 0;
  const ax = upright ? ((f.vx - wx) / dt) * THROW : 0;
  const az = upright ? ((f.vz - wz) / dt) * THROW : 0;
  const less = Math.min(1, MOST / (Math.hypot(ax, az) || 1));
  const quick = Math.min(1, dt * 9);
  f.leanX += (ax * less - f.leanX) * quick;
  f.leanZ += (az * less - f.leanZ) * quick;

  const to = t.yaw - f.yaw;
  const off = Math.atan2(Math.sin(to), Math.cos(to));
  const high = HIGH[f.pose];
  const most = (high < 0 ? 0 : v > 0.35 ? 6.5 : high === 2 ? 3.4 : high === 1 ? 2.6 : 1.4) * dt;
  f.yaw += Math.max(-most, Math.min(most, off * Math.min(1, dt * 9)));

  let now = want(f, t, v, off);
  const pass = clips[f.pose];
  const busy = f.pose in WAY && f.at < (pass.n - 1) / pass.fps;
  if (HIGH[now] >= 0 && !f.fresh) {
    if (busy) now = f.pose;
    // One change of pace at a time: a second in the middle of the first would make him jump.
    else if (clips[f.pose].speed && HIGH[f.pose] === 2 && HIGH[now] === 2 && f.since < f.fade)
      now = f.pose;
    else if (!(f.pose in WAY)) now = VIA[`${high}${HIGH[now]}`] ?? now;
  }
  if (now !== f.pose) {
    const c = clips[f.pose];
    const n = clips[now];
    f.from = frame(f);
    f.since = 0;
    f.fade = blend(f.pose, now);
    // Feet carry on from where they were.
    f.at =
      n.loop && c.loop && n.speed && c.speed
        ? ((f.at * c.fps) / c.n / n.fps) * n.n
        : n.loop
          ? f.seed * 2
          : 0;
    f.pose = now;
  }
  const n = clips[now];
  // The feet go at the pace of the ground under them. A man in a hurry gets up faster.
  const rate = n.speed
    ? Math.max(0.35, Math.min(now === 'run' ? 1.85 : 1.4, v / n.speed))
    : now in WAY && v > 1
      ? 1.4
      : 1;
  f.at += dt * rate;
  if (now.startsWith('fire') && f.at > n.n / n.fps) f.at = 0;
  f.since += dt;
  f.fresh = false;
}
const WAY: Partial<Record<Pose, true>> = { drop: true, getup: true, kdrop: true, kget: true };

/** Sets him on the ground, and whoever lies down along the slope of it. */
export function settleMan(f: Figure, dt: number, height: (x: number, z: number) => number): void {
  f.y = height(f.x, f.z);
  const flat = HIGH[f.pose] <= 0 ? 1 : 0;
  f.lying += (flat - f.lying) * Math.min(1, dt * 5);
  // Not asked again for one who lies still: the fallen are many.
  if (!flat || Math.abs(f.x - f.restX) + Math.abs(f.z - f.restZ) < 0.15) return;
  f.restX = f.x;
  f.restZ = f.z;
  const most = (v: number) => Math.max(-0.6, Math.min(0.6, v / 1.4));
  f.slopeX = most(height(f.x + 0.7, f.z) - height(f.x - 0.7, f.z));
  f.slopeZ = most(height(f.x, f.z + 0.7) - height(f.x, f.z - 0.7));
}

/** The lean of a hull on its springs, in radians, and how fast it is going over. */
export interface Lean {
  pace: number;
  pitch: number;
  roll: number;
  dp: number;
  dr: number;
  /** metres a shot has pushed it back along the barrel, and how fast it is still going */
  back: number;
  db: number;
}

/** Brakes throw the nose down, the throttle lifts it, a bend leans it outward, and it rocks before
 * it settles. `turning`: radians a second, to its left. */
export function moveHull(o: Lean, speed: number, dt: number, soft: number, turning = 0): void {
  const push = Math.max(-5, Math.min(3, (speed - o.pace) / Math.max(dt, 0.001)));
  o.pace = speed;
  const aim = -push * 0.014 * soft;
  const over = Math.max(-0.07, Math.min(0.07, speed * turning * 0.011 * soft));
  // Small steps: a spring this stiff would leap about on a long frame.
  for (let left = Math.min(dt, 0.2); left > 0; left -= 0.02) {
    const h = Math.min(left, 0.02);
    o.dp += ((aim - o.pitch) * 52 - o.dp * 4.6) * h;
    o.dr += ((over - o.roll) * 60 - o.dr * 5) * h;
    o.pitch += o.dp * h;
    o.roll += o.dr * h;
    o.db -= (o.back * 90 + o.db * 19) * h;
    o.back += o.db * h;
  }
}

/** The gun's kick, taken by the hull. `turret` is its turn from the hull. */
export function kickHull(o: Lean, turret: number, k: number): void {
  o.dp -= Math.cos(turret) * k;
  o.dr += Math.sin(turret) * k * 1.25;
  o.db += k * 7;
}

/** How far the barrel stands back, 0 to 1, so many seconds after a shot: home in a twentieth of a
 * second for a tank, and pushed out again slowly by its springs. */
export function kickBarrel(t: number, big: boolean): number {
  const [home, out] = big ? [0.05, 0.6] : [0.02, 0.13];
  if (t < 0 || t > home + out) return 0;
  if (t < home) return t / home;
  const k = 1 - (t - home) / out;
  return k * k * (3 - 2 * k);
}
