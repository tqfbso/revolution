// How a vehicle rides on screen. The rules turn a hull at one rate from tick to tick, start and stop
// that turn dead, and change its pace the same way; here it has weight. Place, heading and pace all
// follow by the same spring, so that it never slides sideways, and the pitch and roll answer them.
// Nothing here speaks back to the rules.
import * as THREE from 'three/webgpu';
import { type Lean, moveHull } from './motion';
import type { Machine, Make } from './vehicles';

export interface Body extends Machine, Lean {
  level: THREE.Quaternion;
  /** where it stands but for the kick of its gun, and its heading; how fast both change */
  px: number;
  pz: number;
  yaw: number;
  vx: number;
  vz: number;
  turning: number;
  /** m/s2 along the hull: what the engine or the brakes are giving */
  push: number;
  /** the tick of its last round */
  shot: number;
  fresh: boolean;
}

export const body = (make: Make, id: number, shot: number, burnt = 0): Body => ({
  make,
  x: 0,
  y: 0,
  z: 0,
  q: new THREE.Quaternion(),
  turret: 0,
  lift: 0,
  kick: 0,
  steer: 0,
  runL: id * 3,
  runR: id * 2,
  burnt,
  level: new THREE.Quaternion(),
  px: 0,
  pz: 0,
  yaw: 0,
  vx: 0,
  vz: 0,
  turning: 0,
  push: 0,
  pace: 0,
  pitch: 0,
  roll: 0,
  dp: 0,
  dr: 0,
  back: 0,
  db: 0,
  shot,
  fresh: true,
});

/** How closely it follows the rules: an eighth of a second behind them. The Velna's hulls have half
 * of this; these drive three times as fast and would trail a whole length behind their own rings. */
const GRIP = 16;
/** Metres it may be behind before it is simply put there, and seconds of its own pace on top. Fast
 * hulls must never come near this by driving, or they leap along the road. */
const LOST = 8;
const LATE = 0.5;
/** the most of a link its tracks run on from one picture to the next: past half of one they would
 * seem to flicker or to run backwards */
const LINK = 0.42;
/** metres a bump lifts one end of it, off the road and on it */
const ROUGH = 0.055;
const EVEN = 0.01;

const Y = new THREE.Vector3(0, 1, 0);
const up = new THREE.Vector3();
const flat = new THREE.Quaternion();
const turn = new THREE.Quaternion();
const tilt = new THREE.Euler();

const near = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** Ruts and tussocks too small for the map of heights: always the same in the same place. */
const bump = (x: number, z: number) =>
  0.5 * (Math.sin(x * 1.7 + Math.sin(z * 0.9) * 1.3) + Math.sin(z * 1.9 + Math.sin(x * 0.7) * 1.7));

export interface Ridden {
  x: number;
  z: number;
  yaw: number;
  /** the pace the rules give it, for the first frame it is seen */
  speed: number;
}

/** `soft`: how much it gives on its springs. `link`: metres from one link of its tracks to the next,
 * 0 on wheels. */
export function ride(
  o: Body,
  t: Ridden,
  dt: number,
  height: (x: number, z: number) => number,
  road: boolean,
  soft: number,
  link = 0,
): void {
  const lost = LOST + LATE * Math.max(t.speed, Math.hypot(o.vx, o.vz));
  if (o.fresh || Math.hypot(t.x - o.px, t.z - o.pz) > lost) {
    o.yaw = t.yaw;
    o.vx = Math.sin(t.yaw) * t.speed;
    o.vz = Math.cos(t.yaw) * t.speed;
    // As far behind as it drives, or it would brake for a moment whenever it comes into view.
    o.px = t.x - (o.vx * 2) / GRIP;
    o.pz = t.z - (o.vz * 2) / GRIP;
    o.turning = 0;
    o.pace = t.speed;
  } else {
    // A spring with no bounce in it, exact for any length of frame.
    const e = Math.exp(-GRIP * dt);
    const dx = o.px - t.x;
    const dz = o.pz - t.z;
    const da = near(o.yaw - t.yaw);
    const kx = (o.vx + GRIP * dx) * dt;
    const kz = (o.vz + GRIP * dz) * dt;
    const ka = (o.turning + GRIP * da) * dt;
    o.vx = (o.vx - GRIP * kx) * e;
    o.vz = (o.vz - GRIP * kz) * e;
    o.turning = (o.turning - GRIP * ka) * e;
    o.px = t.x + (dx + kx) * e;
    o.pz = t.z + (dz + kz) * e;
    o.yaw = t.yaw + (da + ka) * e;
  }
  const s = Math.sin(o.yaw);
  const k = Math.cos(o.yaw);
  const pace = o.vx * s + o.vz * k;
  const was = o.pace;
  moveHull(o, pace, dt, soft, o.turning);
  if (dt > 0) o.push += ((pace - was) / dt - o.push) * Math.min(1, dt * 12);

  const rough = road ? EVEN : ROUGH;
  const at = (ahead: number, left: number) => {
    const x = o.px + s * ahead + k * left;
    const z = o.pz + k * ahead - s * left;
    return height(x, z) + bump(x, z) * rough;
  };
  const hf = at(2.4, 0);
  const hb = at(-2.4, 0);
  const hl = at(0, 1.3);
  const hr = at(0, -1.3);
  const pitch = (hf - hb) / 4.8;
  const roll = (hl - hr) / 2.6;
  up.set(-pitch * s - roll * k, 1, -pitch * k + roll * s).normalize();
  flat.setFromUnitVectors(Y, up);
  o.x = o.px - Math.sin(o.yaw + o.turret) * o.back;
  o.z = o.pz - Math.cos(o.yaw + o.turret) * o.back;
  const y = Math.max((hf + hb) / 2, (hl + hr) / 2 - 0.1);
  if (o.fresh) {
    o.level.copy(flat);
    o.y = y;
  } else {
    o.level.slerp(flat, Math.min(1, dt * 9));
    o.y += (y - o.y) * Math.min(1, dt * 9);
  }
  o.fresh = false;
  // The heading is not part of what is eased, or a turning hull would lag behind its own tracks.
  o.q
    .copy(o.level)
    .multiply(turn.setFromAxisAngle(Y, o.yaw))
    .multiply(turn.setFromEuler(tilt.set(o.pitch, 0, o.roll)));

  const spin = o.turning * dt * 1.4;
  const most = link ? link * LINK : Infinity;
  o.runL += Math.max(-most, Math.min(most, pace * dt - spin));
  o.runR += Math.max(-most, Math.min(most, pace * dt + spin));
  // Front wheels point where the hull is going round to; hard over when it turns on the spot.
  const lock =
    Math.atan((o.turning * 4.4) / Math.max(1.5, Math.abs(pace))) * (pace < -0.3 ? -1 : 1);
  o.steer += (Math.max(-0.55, Math.min(0.55, lock)) - o.steer) * Math.min(1, dt * 8);
}
