// What a gun does to the air and the ground around it when it goes off, from a rifle to a tank. The
// blast starts at the muzzle of the model as it is drawn, not where the rules say the shot began.
// How much of this there can be at once is limited in fx.ts.
import * as THREE from 'three/webgpu';
import type { Fx } from './fx';
import type { Figure, Pose } from './men';
import type { Machine, Make, Shape } from './vehicles';

type P3 = [number, number, number];

/** Where a man's muzzle is: metres to his left, up, and ahead (tools/command/muzzles.mjs). */
const MUZZLE: Partial<Record<Pose, P3>> = {
  fire: [-0.16, 1.35, 1.1],
  firek: [-0.15, 0.92, 1.13],
  firep: [-0.04, 0.26, 1.48],
  aim: [-0.15, 1.35, 1.1],
  aimk: [-0.14, 0.92, 1.13],
  prone: [-0.04, 0.26, 1.48],
  tube: [-0.14, 1.0, 0.8],
};
/** m/s of a rocket from the shoulder */
export const ROCKET = 240;
/** a machine gun is that much longer */
const LONGER = 0.14;

export function gunfire(
  fx: Fx,
  shapes: Record<Make, Shape>,
  ground: (x: number, z: number) => number,
  onRoad: (x: number, z: number) => boolean,
) {
  const v = new THREE.Vector3();
  /** The way the barrel points and where it ends, by the same turns as in the shader. */
  const muzzleOf = (o: Machine): { at: P3; way: P3 } => {
    const sh = shapes[o.make];
    // Of two guns, one or the other.
    const x = (sh.wide ?? 0) * (Math.random() < 0.5 ? -1 : 1);
    const turned = (y: number, z: number, whole: boolean): P3 => {
      const [cl, sl] = [Math.cos(o.lift), Math.sin(o.lift)];
      const [gy, gz] = whole ? [sh.gun[1], sh.gun[2]] : [0, 0];
      const y1 = (y - gy) * cl + (z - gz) * sl + gy;
      const z1 = (z - gz) * cl - (y - gy) * sl + gz;
      const [ct, st] = [Math.cos(o.turret), Math.sin(o.turret)];
      const tz = whole ? sh.turret[2] : 0;
      const x1 = whole ? x : 0;
      v.set(x1 * ct + (z1 - tz) * st, y1, (z1 - tz) * ct - x1 * st + tz).applyQuaternion(o.q);
      return whole ? [v.x + o.x, v.y + o.y, v.z + o.z] : [v.x, v.y, v.z];
    };
    return { at: turned(sh.muzzle[1], sh.muzzle[2], true), way: turned(0, 1, false) };
  };
  const along = ([x, y, z]: P3, [tx, ty, tz]: P3): P3 => {
    const l = Math.hypot(tx - x, ty - y, tz - z) || 1;
    return [(tx - x) / l, (ty - y) / l, (tz - z) / l];
  };
  const muzzleOfMan = (f: Figure | null, from: P3, to: P3, mg: boolean): P3 => {
    const m = f && !f.hidden ? MUZZLE[f.pose] : null;
    if (!f || !m) {
      const w = along(from, to);
      const o = f ? 0.85 : 0.1;
      return [from[0] + w[0] * o, from[1] + w[1] * o, from[2] + w[2] * o];
    }
    const [s, c] = [Math.sin(f.yaw), Math.cos(f.yaw)];
    const ahead = m[2] + (mg ? LONGER : 0);
    return [f.x + m[0] * c + ahead * s, f.y + m[1], f.z + ahead * c - m[0] * s];
  };
  /** Dust shaken off the hull and out from under the tracks. */
  const shaken = (o: Machine, soil: number) => {
    for (const side of [-1, 1])
      for (const end of [-2.2, 1.6]) {
        v.set(side * 1.9, 0.5, end).applyQuaternion(o.q);
        fx.wisp({
          x: o.x + v.x,
          y: o.y + v.y,
          z: o.z + v.z,
          vx: v.x * 0.9,
          vy: 0.3,
          vz: v.z * 0.9,
          size: 1.1,
          grow: 1,
          life: 1.6 + Math.random() * 1.2,
          alpha: 0.24 * soil,
        });
      }
  };

  return {
    /** A howitzer lobs a shell over the houses: all blast, and nothing to be seen flying. */
    howl(o: Machine) {
      const { at, way } = muzzleOf(o);
      const [x, y, z] = at;
      const [dx, dy, dz] = way;
      fx.flame(x, y, z, dx, dy, dz, 2.3);
      fx.jet(x, y, z, dx, dy, dz, 17, 4.2, 0.9);
      fx.skirt(o.x + dx * 3, o.z + dz * 3, dx, dz, 22, 0.6 * (onRoad(o.x, o.z) ? 0.4 : 1));
      fx.source({ x, y, z, left: 1.8, every: 0.3, kind: 'wisp', size: 0.45 });
      shaken(o, onRoad(o.x, o.z) ? 0.4 : 1);
    },

    /** One rocket out of a rack of tubes: fire behind it as well as before, and it can be seen going. */
    volley(o: Machine) {
      const { at, way } = muzzleOf(o);
      const [dx, dy, dz] = way;
      const wide = (Math.random() - 0.5) * 0.8;
      const [x, y, z] = [at[0] + wide * dz, at[1] + (Math.random() - 0.5) * 0.5, at[2] - wide * dx];
      const [bx, by, bz] = [x - dx * 3.2, y - dy * 3.2, z - dz * 3.2];
      fx.flame(x, y, z, dx, dy, dz, 0.9);
      fx.flame(bx, by, bz, -dx, -dy, -dz, 1.5);
      fx.jet(bx, by, bz, -dx, -dy, -dz, 12, 3.4, 0.7, 25);
      fx.skirt(bx - dx * 2, bz - dz * 2, -dx, -dz, 12, onRoad(bx, bz) ? 0.25 : 0.6, 3);
      fx.fly(x, y, z, x + dx * 260, y + dy * 260, z + dz * 260, 170);
    },

    /** A tank gun, or one round of a carrier's cannon. Without a body it is a gun in a pit. */
    gun(o: Machine | null, from: P3, to: P3, big: boolean) {
      const { at, way } = o ? muzzleOf(o) : { at: from, way: along(from, to) };
      const [x, y, z] = at;
      const [dx, dy, dz] = way;
      fx.tracer(x, y, z, ...to, big ? 900 : 700, true);
      const soil = onRoad(x, z) ? 0.4 : 1;
      if (!big) {
        fx.flame(x, y, z, dx, dy, dz, 1.15);
        fx.jet(x, y, z, dx, dy, dz, 5.2, 1.3, 0.42);
        if (Math.random() < 0.5) fx.skirt(x, z, dx, dz, 5, 0.3 * soil, 2);
        return;
      }
      fx.flame(x, y, z, dx, dy, dz, 1.7);
      // Thinner and shorter than for a single tank: here twenty of them fire at once.
      fx.jet(x, y, z, dx, dy, dz, 12, 2.6, 0.6);
      const high = y - ground(x, z);
      if (high < 6) fx.skirt(x + dx, z + dz, dx, dz, 14, 0.42 * soil, 2.8);
      // What the bore goes on breathing out.
      fx.source({ x, y, z, left: 1.3, every: 0.3, kind: 'wisp', size: 0.35 });
      if (o) shaken(o, soil);
    },

    /** One round of a rifle or a machine gun. `f` is the man who fired, if he is in the open. */
    small(f: Figure | null, from: P3, to: P3, mg: boolean, trace: boolean) {
      const at = muzzleOfMan(f, from, to, mg);
      const [x, y, z] = at;
      const [dx, dy, dz] = along(at, to);
      fx.flame(x, y, z, dx, dy, dz, (mg ? 0.34 : 0.22) * (0.75 + Math.random() * 0.5));
      if (trace) fx.tracer(x, y, z, ...to, 420);
      if (Math.random() < (mg ? 0.45 : 0.3))
        fx.wisp({
          x: x + dx * 0.3,
          y: y + dy * 0.3,
          z: z + dz * 0.3,
          vx: dx * 2.4,
          vy: 0.25,
          vz: dz * 2.4,
          size: 0.22,
          grow: 0.5,
          life: 0.7 + Math.random() * 0.7,
          alpha: mg ? 0.16 : 0.11,
          r: 0.62,
          g: 0.61,
          b: 0.6,
        });
      // Lying down, the blast stirs the ground in front of him.
      if (f?.pose === 'firep' && Math.random() < (mg ? 0.3 : 0.22))
        fx.wisp({
          x: x + dx * 0.5,
          y: f.y + 0.12,
          z: z + dz * 0.5,
          vx: dx * 1.2,
          vy: 0.15,
          vz: dz * 1.2,
          size: 0.4,
          grow: 0.7,
          life: 1 + Math.random(),
          alpha: 0.28,
        });
    },

    /** Something small has struck. The rules say `wall` for masonry and give the hits on a hull no
     * mark of their own but their size: 5 from a tank, 2 from a cannon. */
    strike([x, y, z]: P3, wall: boolean, big: number) {
      if (!wall && (big === 5 || big === 2)) fx.clang(x, y, z, big);
      else fx.strike(x, y, z, wall, big);
    },

    /** A rocket leaving the shoulder: more comes out behind the man than in front. */
    rocket(f: Figure | null, from: P3, to: P3) {
      const at = muzzleOfMan(f, from, to, false);
      const [dx, dy, dz] = along(at, to);
      const [bx, by, bz] = [at[0] - dx * 1.5, at[1] - dy * 1.5, at[2] - dz * 1.5];
      fx.flame(...at, dx, dy, dz, 0.45);
      fx.jet(bx, by, bz, -dx, -dy, -dz, 6, 2.4, 0.45, 25);
      fx.skirt(bx - dx * 2, bz - dz * 2, -dx, -dz, 7, onRoad(bx, bz) ? 0.25 : 0.6, 3);
      fx.fly(...at, ...to, ROCKET);
    },
  };
}
