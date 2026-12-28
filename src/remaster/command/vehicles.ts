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
import { Crowd, Edge, pack } from './crowd';
import { BASE, model, picture } from './models';

type F = THREE.Node<'float'>;
type V3 = THREE.Node<'vec3'>;

export type Make =
  | 'tank'
  | 'tank_e'
  | 'ifv'
  | 'ifv_e'
  | 'flak'
  | 'flak_e'
  | 'howitzer'
  | 'howitzer_e'
  | 'plough'
  | 'plough_e'
  | 'lorry'
  | 'pickup'
  | 'guntruck'
  | 'rockets'
  | 'mule'
  | 'crawler';
export interface Shape {
  pitch: number;
  axles: [number, number, number, number][];
  turret: [number, number, number];
  gun: [number, number, number];
  muzzle: [number, number, number];
  /** guns this far out on either side, and none in the middle */
  wide?: number;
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
  /** how far the front wheels are turned to its left, on one that has no tracks */
  steer: number;
  /** metres each track has run */
  runL: number;
  runR: number;
  burnt: number;
  /** which of the colours a car came in, from 0 to 1, for those that were somebody's car */
  paint?: number;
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
  flak: 0.72,
  flak_e: 1.32,
  howitzer: 1.46,
  howitzer_e: 2.66,
  plough: 99,
  plough_e: 99,
  lorry: 99,
  pickup: -1.12,
  guntruck: -1.52,
  rockets: 99,
  mule: 99,
  crawler: 99,
};
/** The roughness by which car paint is known, and what cars were sprayed: the first ones are what
 * one side finds, the last what the other does. */
const SPRAYED = 55;
const PAINTS = [0xc9c6bc, 0xb39d78, 0x8d9698, 0x804634, 0x5b6a78, 0x55583f, 0x5f3127, 0x3f4447];

/** the makes of the Brodna battle */
const MAKES: readonly Make[] = ['tank', 'tank_e', 'ifv', 'ifv_e', 'lorry'];
/** metres to where the plain model and the plainest take over, and the most drawn with each */
const AWAY = [130, 320];
const MOST = [40, 90, 600];
/** the most of all makes together drawn in full, more or less: each has as many corners as eighty
 * men */
const FULL = 30;

/** Draws vehicles of these makes, and loads no others. */
export async function machineView(makes = MAKES): Promise<MachineView> {
  const shapes = (await (await fetch(`${BASE}vehicles.json`)).json()) as Record<Make, Shape>;
  const group = new THREE.Group();
  /** by make, from the full model to the plainest */
  const crowds = new Map<Make, Crowd[]>();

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
      let tracks = false;
      /** how far out each axle's wheels are */
      const out = sh.axles.map(() => 0);
      const count = sh.axles.map(() => 0);
      for (let i = 0; i < P.count; i++) {
        const part = Math.round(X.getX(i));
        const n = sh.axles.findIndex((x) => x[0] + 10 === part);
        if (n >= 0) {
          out[n] += Math.abs(P.getX(i));
          count[n]++;
        }
        if (part !== 3) continue;
        tracks = true;
        if (P.getY(i) >= low) continue;
        low = P.getY(i);
        sense = Math.cos(X.getZ(i)) > 0 ? 1 : -1;
      }
      const front = Math.max(...sh.axles.map((x) => x[2]));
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
        sh.axles.forEach(([k, ay, az, r], i) => {
          If(part.equal(10 + k), () => {
            const ang = run.div(r);
            const c = ang.cos().toVar();
            const w = ang.sin().toVar();
            p.assign(spin(p.sub(vec3(0, ay, az)), c, w).add(vec3(0, ay, az)));
            n.assign(spin(n, c, w));
            // Those ahead of the middle steer, the foremost most.
            if (tracks || az <= 0 || !count[i]) return;
            const by = e.z.mul(az / front);
            const hub = vec3(p.x.sign().mul(out[i] / count[i]), 0, az);
            const [cs, sn] = [by.cos().toVar(), by.sin().toVar()];
            p.assign(swing(p.sub(hub), cs, sn).add(hub));
            n.assign(swing(n, cs, sn));
          });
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
      let paint: V3 = vec3(1);
      PAINTS.forEach((p, i) => {
        const k = new THREE.Color(p).multiplyScalar(1 / 0.56);
        paint = e.w.greaterThan(i / PAINTS.length - 0.001).select(vec3(k.r, k.g, k.b), paint) as V3;
      });
      const car = varying(extra.y.add(0.005).floor().equal(SPRAYED).select(paint, vec3(1)));
      m.colorNode = Fn(() => {
        const c = texture(map, uv()).rgb.mul(car).mul(seed.mul(0.16).add(0.94)).toVar();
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
    makes.map(async (make) => {
      const [g, gf, gt, map, nor] = await Promise.all([
        model(make),
        model(`${make}_far`),
        model(make === 'lorry' ? 'lorry_far' : `${make}_tiny`),
        picture(make, true),
        picture(`${make}_n`, false),
      ]);
      const shape = (m: Map<string, THREE.BufferGeometry>) =>
        pack([...m.values()][0], ['_part', '_rm', '_run']);
      const geos = [shape(g), shape(gf), shape(gt)];
      const set = geos.map((geo, i) => {
        const c = new Crowd(geo, look(make, geo, map, i ? null : nor), MOST[i], 4);
        c.mesh.castShadow = c.mesh.receiveShadow = true;
        group.add(c.mesh);
        // The shadow is the next plainer model's.
        if (i < 2) group.add(c.shadeWith(geos[i + 1], look(make, geos[i + 1], map, null)));
        return c;
      });
      crowds.set(make, set);
    }),
  );
  const edge = new Edge(AWAY[0], FULL, 55);
  const frustum = new THREE.Frustum();
  const mat = new THREE.Matrix4();
  // Wide enough that the shadow of one just out of the picture still falls into it.
  const ball = new THREE.Sphere(new THREE.Vector3(), 16);
  const v = new THREE.Vector3();
  return {
    group,
    shapes,
    draw(list, camera) {
      frustum.setFromProjectionMatrix(
        mat.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
        THREE.WebGPUCoordinateSystem,
      );
      for (const set of crowds.values()) for (const c of set) c.begin();
      list.forEach((o, i) => {
        const away = camera.position.distanceTo(v.set(o.x, o.y, o.z));
        ball.center.copy(v);
        if (!frustum.intersectsSphere(ball)) return;
        const set = crowds.get(o.make)!;
        edge.see(away);
        let l = away < edge.at ? 0 : away < AWAY[1] ? 1 : 2;
        let k = set[l].next();
        while (k < 0 && l < 2) k = set[++l].next();
        if (k < 0) return;
        const c = set[l];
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
            o.steer,
            o.paint ?? 0,
          ],
          k,
        );
      });
      edge.settle();
      for (const set of crowds.values()) for (const c of set) c.end();
    },
  };
}
