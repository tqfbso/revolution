// The infantry on screen. A man's pose is a row of bone matrices in one picture (art/command/
// moves.py), looked up in the vertex shader, so a company costs no more to move than one man.
import * as THREE from 'three/webgpu';
import {
  attribute,
  float,
  Fn,
  int,
  ivec2,
  mix,
  normalLocal,
  positionLocal,
  smoothstep,
  texture,
  textureLoad,
  uv,
  varying,
  vec3,
  vec4,
} from 'three/tsl';
import { fbm } from '../client/noisetex';
import { Crowd, Edge, pack } from './crowd';
import { BASE, model, picture } from './models';

type F = THREE.Node<'float'>;

export interface Clip {
  at: number;
  n: number;
  fps: number;
  loop: boolean;
  speed: number;
}
export type Pose =
  | 'idle'
  | 'walk'
  | 'run'
  | 'stalk'
  | 'crawl'
  | 'kneel'
  | 'aim'
  | 'aimk'
  | 'prone'
  | 'fire'
  | 'firek'
  | 'firep'
  | 'reload'
  | 'tube'
  | 'fall'
  | 'back'
  | 'jog'
  | 'shift'
  | 'drop'
  | 'getup'
  | 'kdrop'
  | 'kget'
  | 'signal';

/** What the drawing needs to know of a man. */
export interface Figure {
  side: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** metres a second, as drawn */
  vx: number;
  vz: number;
  /** how far he leans, to the world's x and z, for each metre of height */
  leanX: number;
  leanZ: number;
  /** 1 when he lies down, and the rise of the ground under him to x and z, measured at `rest` */
  lying: number;
  slopeX: number;
  slopeZ: number;
  restX: number;
  restZ: number;
  /** not drawn yet */
  fresh: boolean;
  pose: Pose;
  /** seconds into the pose */
  at: number;
  /** the frame he was in when the pose changed, and the seconds since */
  from: number;
  since: number;
  /** seconds to pass from that frame into this pose */
  fade: number;
  /** bits of the parts he carries */
  kit: number;
  seed: number;
  hidden: boolean;
  /** the tick of his last round */
  fired?: number;
}

/** metres to where a man gets the plain model, and the plainest, of a few pixels */
const NEAR = 60;
/** They are drawn larger than life beside the houses: from as high up as this game is played, men
 * of their true size are specks, and the pace the rules give them would be a sprinter's. */
export const GROWN = 1.2;
const FAR = 170;
/** the most of one side drawn with each of the three models; who finds no room gets the next */
const MOST = [90, 420, 4000];
/** the most of all sides together drawn in full, more or less */
const FULL = 110;

export interface MenView {
  group: THREE.Group;
  clips: Record<Pose, Clip>;
  frame(f: Figure): number;
  draw(list: readonly Figure[], camera: THREE.PerspectiveCamera): void;
}

/** the models of the men there are, made by art/command/soldier.py */
export type Look = 'ours' | 'theirs' | 'rebels';

/** What people came in, as it is dyed: jackets, jeans, and the band by which a side knows its own.
 * Their models are grey there, marked by a roughness of their own. */
const JACKET = 97;
const JEANS = 96;
const BAND = 94;
const JACKETS = [
  [0x4b4e36, 0x5f4d3a, 0x776a50, 0x555b4e, 0x36414e, 0x675a44, 0x5f5e5a],
  [0x3b3d3a, 0x4a3a2e, 0x4a4f38, 0x2e3645, 0x5a3b33, 0x33342f, 0x55503f],
];
const TROUSERS = [
  [0x414c5a, 0x675e4a, 0x535d68, 0x463b30, 0x4c4d3a],
  [0x323a45, 0x2b2b2d, 0x463b30, 0x414c5a, 0x3a3a30],
];
const BANDS = [0x3d5f80, 0x8c3a30];

/** One of these colours, by a number from 0 to 1, over the grey the model has there. */
const dye = (from: readonly number[], by: F): THREE.Node<'vec3'> => {
  const of = (i: number) => {
    const c = new THREE.Color(from[i]).multiplyScalar(1 / 0.38);
    return vec3(c.r, c.g, c.b);
  };
  let out: THREE.Node<'vec3'> = of(0);
  for (let i = 1; i < from.length; i++)
    out = by.greaterThan(i / from.length).select(of(i), out) as THREE.Node<'vec3'>;
  return out;
};

/** `names`: what the men of each army are dressed as. */
export async function menView(names: readonly Look[]): Promise<MenView> {
  const N = names.length;
  const each = [...new Set(names)];
  const of = <T>(all: readonly T[], at: number) => names.map((n) => all[at + each.indexOf(n)]);
  const [info, raw, ...loaded] = await Promise.all([
    fetch(`${BASE}moves.json`).then((r) => r.json()) as Promise<{
      bones: number;
      frames: number;
      clips: Record<Pose, Clip>;
    }>,
    fetch(`${BASE}moves.bin`).then((r) => r.arrayBuffer()),
    ...['', '_far', '_tiny'].flatMap((end) => each.map((n) => model(n + end))),
  ]);
  const drawn = await Promise.all([
    ...each.map((n) => picture(n, true)),
    ...each.map((n) => picture(`${n}_n`, false)),
  ]);
  // One of each kind for a side, though several may share it.
  const pics = [...of(drawn, 0), ...of(drawn, each.length)];
  const poses = new THREE.DataTexture(
    new Uint16Array(raw),
    info.bones * 3,
    info.frames,
    THREE.RGBAFormat,
    THREE.HalfFloatType,
  );
  poses.needsUpdate = true;

  const look = (side: number, near: boolean) => (s: THREE.Node<'vec4'>[]) => {
    const [a, b, c, e] = s;
    const m = new THREE.MeshStandardNodeMaterial();
    const extra = attribute<'vec4'>('extra', 'vec4');
    const place = Fn(() => {
      const part = extra.x.add(0.5).floor();
      // Is this part among what he carries?
      const has = c.z.div(part.exp2()).floor().mod(2);
      const on = part.lessThan(0.5).select(1, has);
      const row = (frame: F, bone: F, k: number) =>
        textureLoad(poses, ivec2(int(bone.mul(3).add(k)), int(frame)));
      const pose = (bone: F) => {
        const r = (k: number) =>
          mix(mix(row(b.x, bone, k), row(b.y, bone, k), b.z), row(b.w, bone, k), c.x);
        return [r(0), r(1), r(2)];
      };
      const p = pose(extra.y.add(0.5).floor());
      const q = pose(extra.z.add(0.5).floor());
      const w = extra.w;
      const r = [0, 1, 2].map((k) => mix(q[k], p[k], w).toVar());
      const turn = (v: THREE.Node<'vec4'>) => {
        const o = vec3(r[0].dot(v), r[1].dot(v), r[2].dot(v)).toVar();
        const cs = a.w.cos();
        const sn = a.w.sin();
        return vec3(o.x.mul(cs).add(o.z.mul(sn)), o.y, o.z.mul(cs).sub(o.x.mul(sn)));
      };
      const n = turn(vec4(normalLocal, 0)).toVar();
      normalLocal.assign(n);
      const o = turn(vec4(positionLocal, 1)).mul(GROWN).toVar();
      // The higher up, the further over; and on a slope he lies along it.
      const over = vec3(o.y.mul(e.x), o.x.mul(e.z).add(o.z.mul(e.w)), o.y.mul(e.y));
      return o.add(over).mul(on).add(a.xyz);
    });
    m.positionNode = place();
    const seed = varying(c.y);
    const map = texture(pics[side], uv());
    const rough = attribute<'float'>('_rm', 'float');
    const own = names[side] === 'rebels';
    const code = rough.add(0.05).floor();
    const dyed = varying(
      code
        .equal(JACKET)
        .select(
          dye(JACKETS[side % 2], c.y.mul(17.3).fract()),
          code
            .equal(JEANS)
            .select(
              dye(TROUSERS[side % 2], c.y.mul(29.9).fract()),
              code.equal(BAND).select(dye([BANDS[side % 2]], c.y), vec3(1)),
            ),
        ),
    );
    m.colorNode = Fn(() => {
      const t = (own ? map.rgb.mul(dyed) : map.rgb).toVar();
      // No two uniforms are washed, worn or muddied the same.
      const k = seed.mul(43.7).fract();
      const mud = smoothstep(-0.2, 0.7, fbm(uv().mul(5).add(seed.mul(31))));
      t.mulAssign(k.mul(0.3).add(1.0));
      return mix(t, vec3(0.115, 0.095, 0.07), mud.mul(0.22));
    })();
    const rm = varying(float(rough));
    m.roughnessNode = rm.floor().div(100).clamp(0.3, 1);
    m.metalnessNode = float(0);
    if (near) {
      m.normalMap = pics[N + side];
      m.normalScale.set(0.9, 0.9);
    }
    return m;
  };
  const group = new THREE.Group();
  const crowds: Crowd[] = [];
  const packed = loaded.map((g) => pack([...g.values()][0], ['_part', '_bones']));
  const shapes = [0, 1, 2].flatMap((l) => of(packed, l * each.length));
  shapes.forEach((geo, i) => {
    const c = new Crowd(geo, look(i % N, i < N), MOST[Math.floor(i / N)], 4);
    const rm = geo.getAttribute('_rm');
    c.mesh.geometry.setAttribute('_rm', rm);
    c.mesh.castShadow = c.mesh.receiveShadow = true;
    crowds.push(c);
    group.add(c.mesh);
    // The shadow is the next plainer model's.
    if (i < 2 * N) {
      const s = c.shadeWith(shapes[i + N], look(i % N, false));
      s.geometry.setAttribute('_rm', shapes[i + N].getAttribute('_rm'));
      group.add(s);
    }
  });

  const { clips } = info;
  for (const c of Object.values(clips)) c.speed *= GROWN;
  const frames = (f: Figure): [number, number, number] => {
    const c = clips[f.pose];
    let t = f.at * c.fps;
    if (c.loop) t %= c.n;
    else t = Math.min(t, c.n - 1);
    const i = Math.floor(t);
    const j = c.loop ? (i + 1) % c.n : Math.min(i + 1, c.n - 1);
    return [c.at + i, c.at + j, t - i];
  };
  const edge = new Edge(NEAR, FULL, 24);
  const frustum = new THREE.Frustum();
  const mat = new THREE.Matrix4();
  const ball = new THREE.Sphere(new THREE.Vector3(), 6);
  return {
    group,
    clips,
    frame: (f) => frames(f)[0],
    draw(list, camera) {
      frustum.setFromProjectionMatrix(
        mat.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
        THREE.WebGPUCoordinateSystem,
      );
      for (const c of crowds) c.begin();
      const zoom = Math.tan((camera.fov * Math.PI) / 360) / Math.tan(Math.PI / 12);
      for (const f of list) {
        if (f.hidden) continue;
        ball.center.set(f.x, f.y + 1, f.z);
        if (!frustum.intersectsSphere(ball)) continue;
        const away = camera.position.distanceTo(ball.center) * zoom;
        let c = crowds[f.side];
        let k = -1;
        edge.see(away);
        for (let l = away < edge.at ? 0 : away < FAR ? 1 : 2; l < 3 && k < 0; l++)
          k = (c = crowds[f.side + l * N]).next();
        if (k < 0) continue;
        const [i, j, t] = frames(f);
        const fade = Math.max(0, 1 - f.since / f.fade);
        const d = c.data;
        d[k] = f.x;
        d[k + 1] = f.y;
        d[k + 2] = f.z;
        d[k + 3] = f.yaw;
        d[k + 4] = i;
        d[k + 5] = j;
        d[k + 6] = t;
        d[k + 7] = f.from;
        d[k + 8] = fade * fade * (3 - 2 * fade);
        d[k + 9] = f.seed;
        d[k + 10] = f.kit;
        d[k + 11] = 0;
        d[k + 12] = f.leanX;
        d[k + 13] = f.leanZ;
        d[k + 14] = f.slopeX * f.lying;
        d[k + 15] = f.slopeZ * f.lying;
      }
      edge.settle();
      for (const c of crowds) c.end();
    },
  };
}
