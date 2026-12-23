// Tanks, carriers and lorries on screen: turrets, guns, wheels and track links are moved in the
// vertex shader by the part each vertex belongs to.
import * as THREE from 'three/webgpu';
import {
  attribute,
  cross,
  float,
  Fn,
  If,
  mix,
  normalLocal,
  positionLocal,
  smoothstep,
  texture,
  uv,
  varying,
  vec3,
} from 'three/tsl';
import { fbm } from '../client/noisetex';
import { Crowd, pack } from './crowd';
import { BASE, model, picture } from './models';

type F = THREE.Node<'float'>;
type V3 = THREE.Node<'vec3'>;

export type Make = 'tank' | 'tank_e' | 'ifv' | 'ifv_e' | 'lorry';
export interface Shape {
  pitch: number;
  axles: [number, number, number, number][];
  turret: [number, number, number];
  gun: [number, number, number];
  muzzle: [number, number, number];
}

export interface Machine {
  make: Make;
  x: number;
  y: number;
  z: number;
  q: THREE.Quaternion;
  /** the turret's turn from the hull, the gun's lift, how far the gun has kicked back */
  turret: number;
  lift: number;
  kick: number;
  /** metres each track has run */
  runL: number;
  runR: number;
  burnt: number;
}

export interface MachineView {
  group: THREE.Group;
  shapes: Record<Make, Shape>;
  draw(list: readonly Machine[], camera: THREE.PerspectiveCamera): void;
}

/** Metres ahead of the model's middle from which the gun is barrel. The rest is the shield round
 * it, which stays where it is when the barrel runs back. */
const BARREL: Record<Make, number> = {
  tank: 2.75,
  tank_e: 2.64,
  ifv: 1.78,
  ifv_e: 1.38,
  lorry: 99,
};

const MAKES: Make[] = ['tank', 'tank_e', 'ifv', 'ifv_e', 'lorry'];

export async function machineView(): Promise<MachineView> {
  const shapes = (await (await fetch(`${BASE}vehicles.json`)).json()) as Record<Make, Shape>;
  const group = new THREE.Group();
  const near = new Map<Make, Crowd>();
  const far = new Map<Make, Crowd>();

  const look =
    (make: Make, geo: THREE.BufferGeometry, map: THREE.Texture, nor: THREE.Texture | null) =>
    (s: THREE.Node<'vec4'>[]) => {
      const sh = shapes[make];
      const [a, q, t, e] = s;
      const m = new THREE.MeshStandardNodeMaterial();
      const extra = attribute<'vec4'>('extra', 'vec4');
      // Do the links along the ground head back in the model's own order?
      const P = geo.getAttribute('position');
      const X = geo.getAttribute('extra');
      let low = 1e9;
      let sense = 1;
      for (let i = 0; i < P.count; i++)
        if (Math.round(X.getX(i)) === 3 && P.getY(i) < low) {
          low = P.getY(i);
          sense = Math.cos(X.getZ(i)) > 0 ? 1 : -1;
        }
      m.positionNode = Fn(() => {
        const part = extra.x.add(0.5).floor().toVar();
        const p = positionLocal.toVar() as V3;
        const n = normalLocal.toVar() as V3;
        const spin = (v: V3, c: F, k: F) =>
          vec3(v.x, v.y.mul(c).sub(v.z.mul(k)), v.y.mul(k).add(v.z.mul(c)));
        const swing = (v: V3, c: F, k: F) =>
          vec3(v.x.mul(c).add(v.z.mul(k)), v.y, v.z.mul(c).sub(v.x.mul(k)));
        const run = p.x.greaterThan(0).select(t.z, t.w);
        If(part.equal(3), () => {
          const o = run
            .div(sh.pitch)
            .fract()
            .mul(sh.pitch * sense);
          p.addAssign(vec3(0, extra.z.sin().mul(o), extra.z.cos().mul(o).negate()));
        });
        for (const [k, ay, az, r] of sh.axles)
          If(part.equal(10 + k), () => {
            const ang = run.div(r);
            const c = ang.cos().toVar();
            const w = ang.sin().toVar();
            p.assign(spin(p.sub(vec3(0, ay, az)), c, w).add(vec3(0, ay, az)));
            n.assign(spin(n, c, w));
          });
        If(part.equal(2), () => {
          const c = t.y.cos().toVar();
          const w = t.y.sin().negate().toVar();
          const o = vec3(...sh.gun);
          p.z.subAssign(p.z.greaterThan(BARREL[make]).select(e.x, 0));
          p.assign(spin(p.sub(o), c, w).add(o));
          n.assign(spin(n, c, w));
        });
        If(part.equal(1).or(part.equal(2)), () => {
          const c = t.x.cos().toVar();
          const w = t.x.sin().toVar();
          const o = vec3(...sh.turret);
          p.assign(swing(p.sub(o), c, w).add(o));
          n.assign(swing(n, c, w));
        });
        const by = (v: V3) => {
          const u = cross(q.xyz, v).mul(2).toVar();
          return v.add(u.mul(q.w)).add(cross(q.xyz, u));
        };
        normalLocal.assign(by(n));
        return by(p).add(a.xyz);
      })();
      const burnt = varying(a.w);
      const seed = varying(e.y);
      m.colorNode = Fn(() => {
        const c = texture(map, uv()).rgb.mul(seed.mul(0.16).add(0.94)).toVar();
        const f = fbm(uv().mul(9).add(seed.mul(9)));
        const char = mix(
          vec3(0.022, 0.02, 0.019),
          vec3(0.13, 0.075, 0.045),
          smoothstep(0.15, 0.7, f),
        );
        return mix(c, char, burnt.mul(smoothstep(-0.9, 0.1, f.add(burnt)).mul(0.96)));
      })();
      // A hair more: 95 can arrive as 94.9999, and would turn into bare metal.
      const rm = varying(extra.y).add(0.005);
      m.roughnessNode = mix(rm.floor().div(100).clamp(0.25, 1), float(0.95), burnt);
      m.metalnessNode = rm.fract().mul(burnt.oneMinus());
      if (nor) m.normalMap = nor;
      return m;
    };

  await Promise.all(
    MAKES.map(async (make) => {
      const [g, gf, map, nor] = await Promise.all([
        model(make),
        model(`${make}_far`),
        picture(make, true),
        picture(`${make}_n`, false),
      ]);
      for (const [set, geos, n] of [
        [near, g, nor],
        [far, gf, null],
      ] as const) {
        const geo = pack([...geos.values()][0], ['_part', '_rm', '_run']);
        const c = new Crowd(geo, look(make, geo, map, n), 64, 4);
        c.mesh.castShadow = c.mesh.receiveShadow = true;
        set.set(make, c);
        group.add(c.mesh);
        if (set === near) {
          const plain = pack([...gf.values()][0], ['_part', '_rm', '_run']);
          group.add(c.shadeWith(plain, look(make, plain, map, null)));
        }
      }
    }),
  );
  const v = new THREE.Vector3();
  return {
    group,
    shapes,
    draw(list, camera) {
      for (const c of near.values()) c.begin();
      for (const c of far.values()) c.begin();
      list.forEach((o, i) => {
        const d0 = camera.position.distanceTo(v.set(o.x, o.y, o.z));
        const c = (d0 < 130 ? near : far).get(o.make)!;
        const k = c.next();
        if (k < 0) return;
        c.data.set(
          [
            o.x,
            o.y,
            o.z,
            o.burnt,
            o.q.x,
            o.q.y,
            o.q.z,
            o.q.w,
            o.turret,
            o.lift,
            o.runL,
            o.runR,
            o.kick,
            (i * 0.618) % 1,
            0,
            0,
          ],
          k,
        );
      });
      for (const c of near.values()) c.end();
      for (const c of far.values()) c.end();
    },
  };
}
