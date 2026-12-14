// Procedural surfaces for the ground and the backdrop city, written in TSL and shaded in world
// space so they need no UVs and no texture downloads: worn asphalt with cracks and repair
// patches, concrete pavement slabs with dirty joints, a packed-earth courtyard, faded road
// paint, and facades for the neighbouring blocks with real window bays and grime. Every
// surface also perturbs its normal from its own height, so the low sun picks out the grain.
// One shared material per look (docs/THREEJS-AMBITIONS.md, rule 2).
import * as THREE from 'three/webgpu';
import {
  abs,
  color,
  float,
  floor,
  fract,
  Fn,
  hash,
  instanceIndex,
  min,
  mix,
  mx_fractal_noise_float,
  mx_noise_float,
  mx_worley_noise_vec2,
  normalView,
  normalWorld,
  positionView,
  positionWorld,
  smoothstep,
  step,
  vec2,
  vec3,
  varying,
} from 'three/tsl';
import { QUALITY } from './quality';

type F = THREE.Node<'float'>;
type V2 = THREE.Node<'vec2'>;

/**
 * A normal bent by the screen-space slope of a procedural height (Mikkelsen's surface
 * gradient bump mapping, as BumpMapNode does for textures).
 */
export const bumped = Fn(([height, strength]: [F, F]) => {
  const h = float(height);
  const dHdxy = vec2(h.dFdx(), h.dFdy()).mul(strength);
  const sx = positionView.dFdx().normalize();
  const sy = positionView.dFdy().normalize();
  const n = normalView;
  const r1 = sy.cross(n);
  const r2 = n.cross(sx);
  const det = sx.dot(r1);
  const grad = det.sign().mul(dHdxy.x.mul(r1).add(dHdxy.y.mul(r2)));
  return det.abs().mul(n).sub(grad).normalize();
});

/** A random value per cell of a 2D grid. */
export function cellHash(cell: V2): F {
  return hash(cell.x.mul(127.1).add(cell.y.mul(311.7)).add(17.3));
}

/** Thin dark lines where Worley cells meet: cracks, where `amount` allows them. */
export function cracks(p: V2, scale: number, width: number, amount: F): F {
  const f = mx_worley_noise_vec2(p.mul(scale));
  const edge = float(1).sub(smoothstep(0, width, f.y.sub(f.x)));
  return edge.mul(amount);
}

function standard(): THREE.MeshStandardNodeMaterial {
  return new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0 });
}

/** ?surf=flat: the plain colour of a surface, for comparing cost. */
function flat(hex: number): THREE.MeshStandardNodeMaterial | null {
  if (QUALITY.surfaces !== 'flat') return null;
  return new THREE.MeshStandardNodeMaterial({ color: hex, roughness: 0.92, metalness: 0 });
}

/** Road asphalt: sun-faded, aggregate grain, cracks, darker repair patches, oil stains. */
export function asphaltMaterial(tint = 1): THREE.MeshStandardNodeMaterial {
  const plain = flat(0x3c3d3e);
  if (plain) return plain;
  const mat = standard();
  const p = positionWorld.xz;
  const fade = mx_fractal_noise_float(p.mul(0.045).add(1.7), 3).mul(0.5).add(0.5);
  const grain = mx_noise_float(p.mul(38).add(0.5));
  // repair patches: some cells of a 2.5 m x 4 m grid get a darker, newer rectangle
  const cellSize = vec2(2.5, 4);
  const cell = floor(p.div(cellSize));
  const local = fract(p.div(cellSize));
  const pick = step(0.86, cellHash(cell));
  const inset = step(0.12, local.x)
    .mul(step(local.x, 0.88))
    .mul(step(0.1, local.y))
    .mul(step(local.y, 0.8));
  const patch = pick.mul(inset);
  const crackZone = smoothstep(0.15, 0.55, mx_noise_float(p.mul(0.08).add(4.1)));
  const crack = cracks(p, 0.7, 0.05, crackZone.mul(float(1).sub(patch)));
  const oil = smoothstep(0.55, 0.8, mx_noise_float(p.mul(0.35).add(9.3))).mul(0.5);
  const base = mix(color(0x2c2d30), color(0x4a4a4b), fade).mul(tint);
  const c = base
    .mul(grain.mul(0.07).add(1))
    .mul(mix(float(1), float(0.72), patch))
    .mul(float(1).sub(oil.mul(0.35)))
    .mul(float(1).sub(crack.mul(0.7)));
  mat.colorNode = c;
  mat.roughnessNode = float(0.93).sub(oil.mul(0.35)).sub(patch.mul(0.06));
  const height = grain.mul(0.4).sub(crack.mul(1.2)).sub(patch.mul(0.15));
  mat.normalNode = bumped(height, float(0.012));
  return mat;
}

/** Concrete pavement slabs, half a metre square, with dirty joints and a few broken ones;
 * the kerb faces read as plain cast concrete. */
export function pavementMaterial(): THREE.MeshStandardNodeMaterial {
  const plain = flat(0x8e8b85);
  if (plain) return plain;
  const mat = standard();
  const p = positionWorld.xz;
  const size = 0.5;
  const cell = floor(p.div(size));
  const local = fract(p.div(size));
  const h = cellHash(cell);
  const edgeDist = min(min(local.x, float(1).sub(local.x)), min(local.y, float(1).sub(local.y)));
  const joint = float(1).sub(smoothstep(0.012, 0.035, edgeDist));
  const broken = step(0.93, h);
  const crack = cracks(p, 3.2, 0.05, broken);
  const dirt = smoothstep(0.35, 0.85, mx_fractal_noise_float(p.mul(0.18).add(2.2), 3).add(0.5));
  const grain = mx_noise_float(p.mul(30).add(7.7));
  const slab = color(0x948f86).mul(h.mul(0.18).add(0.9));
  const top = slab
    .mul(grain.mul(0.05).add(1))
    .mul(mix(float(1), float(0.68), dirt))
    .mul(float(1).sub(joint.mul(0.45)))
    .mul(float(1).sub(crack.mul(0.4)));
  const up = smoothstep(0.6, 0.9, normalWorld.y);
  const kerb = color(0x8f8b84).mul(mx_noise_float(positionWorld.mul(6)).mul(0.06).add(1));
  mat.colorNode = mix(kerb, top, up);
  mat.roughnessNode = float(0.88).add(joint.mul(0.08));
  const height = grain.mul(0.25).sub(joint.mul(1)).sub(crack.mul(0.8)).add(h.mul(0.15));
  mat.normalNode = bumped(height.mul(up), float(0.01));
  return mat;
}

/** The courtyard: packed earth and gravel with tired grass where nobody walks. */
export function courtyardMaterial(): THREE.MeshStandardNodeMaterial {
  const plain = flat(0x77705f);
  if (plain) return plain;
  const mat = standard();
  const p = positionWorld.xz;
  const big = mx_fractal_noise_float(p.mul(0.09).add(3.3), 4).mul(0.5).add(0.5);
  const grass = smoothstep(0.5, 0.72, big);
  const gravel = mx_worley_noise_vec2(p.mul(14)).x;
  const speck = smoothstep(0.05, 0.25, gravel);
  const fine = mx_noise_float(p.mul(25).add(1.1));
  const earth = mix(color(0x6a5f4c), color(0x7f7564), speck).mul(fine.mul(0.08).add(1));
  const turf = mix(color(0x55573a), color(0x6b6a44), mx_noise_float(p.mul(1.3).add(5.5)).add(0.5));
  mat.colorNode = mix(earth, turf, grass);
  mat.roughnessNode = float(0.97);
  mat.normalNode = bumped(float(1).sub(speck).mul(0.6).add(fine.mul(0.3)), float(0.012));
  return mat;
}

/** The ground beyond the block's streets: old asphalt worn through to dirt in places. */
export function outskirtsMaterial(): THREE.MeshStandardNodeMaterial {
  const plain = flat(0x5d5848);
  if (plain) return plain;
  const mat = asphaltMaterial(1.08);
  const p = positionWorld.xz;
  const worn = smoothstep(0.5, 0.8, mx_fractal_noise_float(p.mul(0.09).add(8.8), 3).add(0.5)).mul(
    0.6,
  );
  const dirt = color(0x5f584a).mul(mx_noise_float(p.mul(3).add(2.1)).mul(0.1).add(1));
  mat.colorNode = mix(mat.colorNode as ReturnType<typeof vec3>, dirt, worn);
  return mat;
}

/** Road paint, faded and broken where wheels wear it: dashed centre lines. One instanced
 * mesh for every dash of every road. */
export function roadMarkings(
  roads: [number, number, number, number][],
  skip: number[][],
): THREE.Mesh {
  const dashes: THREE.Matrix4[] = [];
  const dash = 3;
  const gap = 6;
  for (const [x0, z0, x1, z1] of roads) {
    const alongX = x1 - x0 > z1 - z0;
    const len = alongX ? x1 - x0 : z1 - z0;
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    for (let s = gap / 2; s + dash < len; s += dash + gap) {
      const x = alongX ? x0 + s + dash / 2 : cx;
      const z = alongX ? cz : z0 + s + dash / 2;
      if (skip.some(([a, b, c, d]) => x > a - 2 && x < c + 2 && z > b - 2 && z < d + 2)) continue;
      const m = new THREE.Matrix4().makeScale(alongX ? dash : 0.14, 1, alongX ? 0.14 : dash);
      m.setPosition(x, 0.024, z);
      dashes.push(m);
    }
  }
  const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const mat = standard();
  const p = positionWorld.xz;
  const wear = mx_fractal_noise_float(p.mul(2.2).add(6.6), 3).add(0.5);
  mat.colorNode = color(0xc9c4b4).mul(mx_noise_float(p.mul(20).add(3)).mul(0.08).add(1));
  mat.roughnessNode = float(0.8);
  mat.opacityNode = smoothstep(0.32, 0.4, wear);
  mat.alphaTest = 0.5;
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = -2;
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, dashes.length));
  dashes.forEach((m, i) => mesh.setMatrixAt(i, m));
  mesh.count = dashes.length;
  mesh.receiveShadow = true;
  mesh.name = 'road-markings';
  return mesh;
}

/**
 * Facades of the neighbouring blocks: 3 m bays and storeys in world space, each window with
 * a sill and a different state (glass, curtains, boarded, blown out), grime streaking down
 * from the sills, a dirty plinth, a ground floor of shop fronts, and dark roofs. Each
 * building picks its wall colour from render, concrete, brick and yellow stock.
 */
export function backdropFacadeMaterial(): THREE.MeshStandardNodeMaterial {
  const plain = flat(0xc4bcae);
  if (plain) return plain;
  const mat = standard();
  const side = step(0.5, abs(normalWorld.x));
  const along = mix(positionWorld.x, positionWorld.z, side);
  const y = positionWorld.y;
  const bay = floor(along.div(3));
  const storey = floor(y.div(3));
  const u = fract(along.div(3));
  const v = fract(y.div(3));
  const h = cellHash(vec2(bay, storey.add(side.mul(57))));
  const ground = float(1).sub(step(3, y));
  const winU = step(0.24, u).mul(step(u, 0.76));
  const win = winU.mul(step(0.3, v)).mul(step(v, mix(float(0.74), float(0.9), ground)));
  const sill = winU.mul(step(0.25, v)).mul(step(v, 0.3));
  // grime runs down from each sill and fades towards the next storey
  const streakX = smoothstep(0.2, 0.0, abs(u.sub(0.5)).sub(0.22));
  const streak = streakX.mul(smoothstep(0.0, 0.25, v)).mul(
    float(1)
      .sub(smoothstep(0.25, 0.3, v))
      .add(step(v, 0.25)),
  );
  const runs = streak
    .mul(mx_noise_float(vec2(along.mul(4), y.mul(0.6)).add(1.5)).add(0.6))
    .mul(0.25);
  const plinth = float(1)
    .sub(smoothstep(0.3, 1.2, y))
    .mul(0.25);
  const blotch = mx_fractal_noise_float(positionWorld.mul(0.12), 3).mul(0.18);
  const pick = varying(hash(instanceIndex.toFloat().mul(0.731).add(3.1)));
  const paint = mix(
    mix(color(0xbdb6a7), color(0xa9a49a), step(0.25, pick)),
    mix(color(0x9a7d68), color(0xb6a380), step(0.75, pick)),
    step(0.5, pick),
  );
  const wall = paint.mul(float(1).add(blotch).sub(runs).sub(plinth));
  // windows: 0 glass, 1 curtains, 2 boarded, 3 blown out (more of them low down)
  const state = floor(h.mul(4));
  const glass = mix(
    color(0x2a3036),
    color(0x46505a),
    mx_noise_float(positionWorld.mul(0.5)).add(0.5),
  );
  const curtain = color(0x8a7f6a);
  const board = color(0x5a4a38).mul(
    mx_noise_float(vec2(y.mul(14), along.mul(0.5)).add(3))
      .mul(0.15)
      .add(1),
  );
  const hole = color(0x121212);
  const pane = mix(
    mix(glass, curtain, step(0.5, state)),
    mix(board, hole, step(2.5, state)),
    step(1.5, state),
  );
  const roof = step(0.5, normalWorld.y);
  const facade = mix(wall, pane, win).mul(mix(float(1), float(0.85), sill));
  mat.colorNode = mix(facade, color(0x55524d).mul(blotch.add(1)), roof);
  mat.roughnessNode = mix(float(0.92), mix(float(0.25), float(0.9), step(0.5, state)), win);
  const height = win.mul(-1).add(sill.mul(0.6)).add(blotch);
  mat.normalNode = bumped(height.mul(float(1).sub(roof)), float(0.02));
  return mat;
}
