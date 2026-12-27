// Helicopters, jets and transport planes: the models of art/remaster, with blades that turn in the
// vertex shader and the faint disc a turning rotor makes.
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
import { fbm } from './client/noisetex';
import { Crowd, pack } from './command/crowd';
import { model, MODELS, picture } from './command/models';

type F = THREE.Node<'float'>;
type V3 = THREE.Node<'vec3'>;
type V4 = THREE.Node<'vec4'>;

export type Craft =
  'gunship' | 'gunship_e' | 'lift' | 'lift_e' | 'jet' | 'jet_e' | 'plane' | 'plane_e';
/** part, axis, hub, radians a second (whole numbers, so that a clock of one turn never jumps), reach */
type Turn = [number, 'x' | 'y' | 'z', number, number, number, number, number];
interface Shape {
  turns: Turn[];
}

export interface Flyer {
  craft: Craft;
  x: number;
  y: number;
  z: number;
  q: THREE.Quaternion;
  /** seconds its blades have turned */
  spin: number;
  burnt: number;
  /** down for good: its blades hang */
  still: boolean;
}

export interface AirView {
  group: THREE.Group;
  /** Whether it can be drawn yet. */
  has(craft: Craft): boolean;
  draw(list: readonly Flyer[], camera: THREE.PerspectiveCamera): void;
}

const BASE = `${MODELS}air/`;
/** metres to where the plain model takes over, and the most drawn with each */
const AWAY = 190;
const MOST = [40, 200];
const ROUND = Math.PI * 2;

/** v turned about an axis through the origin */
const about = (v: V3, axis: Turn[1], c: F, s: F): V3 =>
  axis === 'y'
    ? vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s)))
    : axis === 'x'
      ? vec3(v.x, v.y.mul(c).sub(v.z.mul(s)), v.y.mul(s).add(v.z.mul(c)))
      : vec3(v.x.mul(c).sub(v.y.mul(s)), v.x.mul(s).add(v.y.mul(c)), v.z);
const by = (q: V4, v: V3): V3 => {
  const u = cross(q.xyz, v).mul(2).toVar();
  return v.add(u.mul(q.w)).add(cross(q.xyz, u));
};

function hull(turns: Turn[], map: THREE.Texture, nor: THREE.Texture | null) {
  return (s: V4[]) => {
    const [a, q, e] = s;
    const extra = attribute<'vec4'>('extra', 'vec4');
    const m = new THREE.MeshStandardNodeMaterial();
    m.positionNode = Fn(() => {
      const part = extra.x.add(0.5).floor().toVar();
      const p = positionLocal.toVar() as V3;
      const n = normalLocal.toVar() as V3;
      for (const [k, axis, x, y, z, rate] of turns)
        If(part.equal(k), () => {
          const hub = vec3(x, y, z);
          const ang = e.x.mul(rate);
          const [c, w] = [ang.cos().toVar(), ang.sin().toVar()];
          const o = p.sub(hub).toVar();
          if (axis === 'y') o.y.subAssign(e.z.mul(o.x.mul(o.x).add(o.z.mul(o.z))).mul(0.022));
          p.assign(about(o, axis, c, w).add(hub));
          n.assign(about(n, axis, c, w));
        });
      normalLocal.assign(by(q, n));
      return by(q, p).add(a.xyz);
    })();
    const burnt = varying(a.w);
    const seed = varying(e.y);
    m.colorNode = Fn(() => {
      const c = texture(map, uv()).rgb.mul(seed.mul(0.12).add(0.94)).toVar();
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
}

/** What the eye keeps of blades that have passed. */
function discs(turns: Turn[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const pos: number[] = [];
  const out: number[] = [];
  const N = 40;
  for (const [, axis, x, y, z, , r] of turns)
    for (let i = 0; i < N; i++)
      for (const [t, k] of [
        [0, 0],
        [i, 1],
        [i + 1, 1],
      ]) {
        const [u, v] = [Math.cos((t / N) * ROUND) * r * k, Math.sin((t / N) * ROUND) * r * k];
        if (axis === 'y') pos.push(x + u, y, z + v);
        else if (axis === 'x') pos.push(x, y + u, z + v);
        else pos.push(x + u, y + v, z);
        out.push(k, 0, 0, 0);
      }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('extra', new THREE.Float32BufferAttribute(out, 4));
  return g;
}

const haze = (s: V4[]) => {
  const [a, q, e] = s;
  const m = new THREE.MeshBasicNodeMaterial({
    color: 0x14150f,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  m.positionNode = by(q, positionLocal as V3).add(a.xyz);
  const r = varying(attribute<'vec4'>('extra', 'vec4').x);
  m.opacityNode = smoothstep(0.08, 0.4, r)
    .mul(smoothstep(1, 0.96, r))
    .mul(varying(e.z).oneMinus())
    .mul(0.13);
  return m;
};

/** Draws aircraft of these makes. They load on their own time: nobody has any when a battle opens. */
export function airView(crafts: readonly Craft[]): AirView {
  const group = new THREE.Group();
  const sets = new Map<Craft, { full: Crowd; far: Crowd; disc: Crowd | null }>();

  const load = async () => {
    const shapes = (await (await fetch(`${BASE}aircraft.json`)).json()) as Record<Craft, Shape>;
    for (const craft of crafts) {
      const [g, gf, map, nor] = await Promise.all([
        model(craft, BASE),
        model(`${craft}_far`, BASE),
        picture(craft, true, BASE),
        picture(`${craft}_n`, false, BASE),
      ]);
      const [near, plain] = [g, gf].map((m) => pack([...m.values()][0], ['_part', '_rm']));
      const { turns } = shapes[craft];
      const full = new Crowd(near, hull(turns, map, nor), MOST[0], 3);
      const far = new Crowd(plain, hull(turns, map, null), MOST[1], 3);
      full.mesh.receiveShadow = far.mesh.receiveShadow = far.mesh.castShadow = true;
      group.add(full.mesh, full.shadeWith(plain, hull(turns, map, null)), far.mesh);
      let disc: Crowd | null = null;
      if (turns.length) {
        disc = new Crowd(discs(turns), haze, MOST[0] + MOST[1], 3);
        group.add(disc.mesh);
      }
      sets.set(craft, { full, far, disc });
    }
  };
  load().catch((e: unknown) => console.error('aircraft', e));

  const frustum = new THREE.Frustum();
  const mat = new THREE.Matrix4();
  // Wide enough that the shadow of one just out of the picture still falls into it.
  const ball = new THREE.Sphere(new THREE.Vector3(), 45);
  return {
    group,
    has: (craft) => sets.has(craft),
    draw(list, camera) {
      frustum.setFromProjectionMatrix(
        mat.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
        THREE.WebGPUCoordinateSystem,
      );
      for (const s of sets.values()) for (const c of [s.full, s.far, s.disc]) c?.begin();
      list.forEach((o, i) => {
        const set = sets.get(o.craft);
        ball.center.set(o.x, o.y, o.z);
        if (!set || !frustum.intersectsSphere(ball)) return;
        const row = [
          ...[o.x, o.y, o.z, o.burnt],
          ...[o.q.x, o.q.y, o.q.z, o.q.w],
          ...[o.spin % ROUND, (i * 0.618) % 1, o.still ? 1 : 0, 0],
        ];
        let c = camera.position.distanceTo(ball.center) < AWAY ? set.full : set.far;
        let k = c.next();
        if (k < 0 && c === set.full) k = (c = set.far).next();
        if (k < 0) return;
        c.data.set(row, k);
        const d = set.disc && !o.still ? set.disc.next() : -1;
        if (d >= 0) set.disc!.data.set(row, d);
      });
      for (const s of sets.values()) for (const c of [s.full, s.far, s.disc]) c?.end();
    },
  };
}
