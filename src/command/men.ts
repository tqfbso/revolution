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
import { Crowd, pack } from './crowd';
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
const FAR = 170;
/** the most of one side drawn with each of the three models; who finds no room gets the next */
const MOST = [90, 420, 4000];

export interface MenView {
  group: THREE.Group;
  clips: Record<Pose, Clip>;
  frame(f: Figure): number;
  draw(list: readonly Figure[], camera: THREE.PerspectiveCamera): void;
}

export async function menView(): Promise<MenView> {
  const [info, raw, ...geos] = await Promise.all([
    fetch(`${BASE}moves.json`).then((r) => r.json()) as Promise<{
      bones: number;
      frames: number;
      clips: Record<Pose, Clip>;
    }>,
    fetch(`${BASE}moves.bin`).then((r) => r.arrayBuffer()),
    model('ours'),
    model('theirs'),
    model('ours_far'),
    model('theirs_far'),
    model('ours_tiny'),
    model('theirs_tiny'),
  ]);
  const pics = await Promise.all([
    picture('ours', true),
    picture('theirs', true),
    picture('ours_n', false),
    picture('theirs_n', false),
  ]);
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
      const o = turn(vec4(positionLocal, 1)).toVar();
      // The higher up, the further over; and on a slope he lies along it.
      const over = vec3(o.y.mul(e.x), o.x.mul(e.z).add(o.z.mul(e.w)), o.y.mul(e.y));
      return o.add(over).mul(on).add(a.xyz);
    });
    m.positionNode = place();
    const seed = varying(c.y);
    const map = texture(pics[side], uv());
    m.colorNode = Fn(() => {
      const t = map.rgb.toVar();
      // No two uniforms are washed, worn or muddied the same.
      const k = seed.mul(43.7).fract();
      const mud = smoothstep(-0.2, 0.7, fbm(uv().mul(5).add(seed.mul(31))));
      t.mulAssign(k.mul(0.3).add(1.0));
      return mix(t, vec3(0.115, 0.095, 0.07), mud.mul(0.22));
    })();
    const rm = varying(float(attribute<'float'>('_rm', 'float')));
    m.roughnessNode = rm.floor().div(100).clamp(0.3, 1);
    m.metalnessNode = float(0);
    if (near) {
      m.normalMap = pics[2 + side];
      m.normalScale.set(0.9, 0.9);
    }
    return m;
  };
  const group = new THREE.Group();
  const crowds: Crowd[] = [];
  const names = ['ours', 'theirs', 'ours_far', 'theirs_far', 'ours_tiny', 'theirs_tiny'];
  const shapes = geos.map((g, i) => {
    const geo = g.get(names[i]) ?? [...g.values()][0];
    return pack(geo, ['_part', '_bones']);
  });
  shapes.forEach((geo, i) => {
    const c = new Crowd(geo, look(i % 2, i < 2), MOST[i >> 1], 4);
    const rm = geo.getAttribute('_rm');
    c.mesh.geometry.setAttribute('_rm', rm);
    c.mesh.castShadow = c.mesh.receiveShadow = true;
    crowds.push(c);
    group.add(c.mesh);
    // The shadow is the next plainer model's.
    if (i < 4) {
      const s = c.shadeWith(shapes[i + 2], look(i, false));
      s.geometry.setAttribute('_rm', shapes[i + 2].getAttribute('_rm'));
      group.add(s);
    }
  });

  const { clips } = info;
  const frames = (f: Figure): [number, number, number] => {
    const c = clips[f.pose];
    let t = f.at * c.fps;
    if (c.loop) t %= c.n;
    else t = Math.min(t, c.n - 1);
    const i = Math.floor(t);
    const j = c.loop ? (i + 1) % c.n : Math.min(i + 1, c.n - 1);
    return [c.at + i, c.at + j, t - i];
  };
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
        for (let l = away < NEAR ? 0 : away < FAR ? 1 : 2; l < 3 && k < 0; l++)
          k = (c = crowds[f.side + l * 2]).next();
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
      for (const c of crowds) c.end();
    },
  };
}
