// Surfaces for the Blender buildings. The art pipeline exports flat colours per material
// (brick, render, plaster, concrete, frame, roofing, metal) and no UVs; here each becomes a
// node material shaded in world space: brick courses in running bond with mortar joints and
// a different shade per brick, render that has fallen away in patches to show the brick
// behind it, stained interior plaster with a dirty skirting band, board-marked concrete,
// bitumen roofing in strips, worn paint on frames and metal. All of it is dirtier near the
// ground and streaked where rain runs. The detail fades to its average with distance (by
// its own screen-space size), so walls do not shimmer from the command view.
// Shared per source material, so every building still draws one material per look.
import * as THREE from 'three/webgpu';
import {
  abs,
  float,
  floor,
  fract,
  fwidth,
  max,
  mix,
  normalWorld,
  positionWorld,
  smoothstep,
  step,
  uniform,
  vec2,
  vec3,
} from 'three/tsl';
import { bumped, cellHash } from './surfaces';
import { fbm, noise, worleyNoise } from './noisetex';
import { QUALITY } from './quality';

type F = THREE.Node<'float'>;
type C = THREE.Node<'vec3'>;

/** A constant colour as a vec3 node. */
function rgb(hex: number): C {
  const c = new THREE.Color(hex);
  return vec3(c.r, c.g, c.b);
}

/** Storey height in metres (src/sim/block.ts WALL is 3000 mm). */
const STOREY = 3;

/** Wall coordinates: u runs along the wall, v up it; for floors and roofs, u and v are x, z. */
function wallCoords() {
  const sideX = step(0.5, abs(normalWorld.x));
  const flat = step(0.7, abs(normalWorld.y));
  const along = mix(positionWorld.x, positionWorld.z, sideX);
  const u = mix(along, positionWorld.x, flat);
  const v = mix(positionWorld.y, positionWorld.z, flat);
  return { u, v, flat };
}

/** 1 when a pattern with this cell size is well resolved on screen, 0 when it would alias. */
function detail(u: F, v: F, cell: number): F {
  const fw = max(fwidth(u), fwidth(v)).div(cell);
  return float(1).sub(smoothstep(0.25, 0.7, fw));
}

/** Weathering shared by the exterior: splash-back dirt low down, rain streaks, soot. */
function weather(u: F, v: F): F {
  const splash = float(1)
    .sub(smoothstep(0.0, 0.9, positionWorld.y))
    .mul(0.3);
  const streaks = smoothstep(0.55, 0.85, noise(vec2(u.mul(3.5), v.mul(0.25)).add(2.4)))
    .mul(smoothstep(0.2, 0.7, noise(vec2(u.mul(0.4), v.mul(0.4)).add(6.1)).add(0.5)))
    .mul(0.22);
  const soot = fbm(vec2(u.mul(0.15), v.mul(0.2)).add(1.3)).mul(0.12);
  return float(1).sub(splash).sub(streaks).add(soot);
}

/** Brick courses in running bond: per-brick shade, recessed mortar. */
function brick(base: C, u: F, v: F) {
  const bw = 0.26;
  const bh = 0.075;
  const row = floor(v.div(bh));
  const offset = fract(row.mul(0.5)).mul(bw);
  const col = floor(u.add(offset).div(bw));
  const lu = fract(u.add(offset).div(bw));
  const lv = fract(v.div(bh));
  const h = cellHash(vec2(col, row));
  const mortar = float(1).sub(
    step(0.04, lu).mul(step(lu, 0.96)).mul(step(0.13, lv)).mul(step(lv, 0.87)),
  );
  const shade = h
    .mul(0.28)
    .add(0.86)
    .mul(mix(float(1), float(0.7), step(0.93, h)));
  const grain = noise(vec2(u.mul(18), v.mul(18)).add(0.7))
    .mul(0.07)
    .add(1);
  const d = detail(u, v, bh);
  const c = mix(base.mul(shade).mul(grain), rgb(0x7d776c), mortar);
  const avg = mix(base, rgb(0x7d776c), float(0.2));
  return {
    color: mix(avg, c, d),
    height: float(1).sub(mortar).mul(d).add(grain.sub(1).mul(2)),
    mortar,
  };
}

/** Rough render, fallen away in patches where the brick behind shows. */
function render(base: C, u: F, v: F) {
  const lumps = fbm(vec2(u.mul(6), v.mul(6)).add(3.3));
  // only on walls: a water tank or a parapet top does not shed its render
  const flaking = fbm(vec2(u.mul(0.35), v.mul(0.45)).add(8.1)).add(0.5);
  const onWall = float(1).sub(step(0.7, abs(normalWorld.y)));
  const spall = smoothstep(0.7, 0.75, flaking).mul(onWall);
  const b = brick(rgb(0x5b3a2c), u, v);
  const stucco = base.mul(lumps.mul(0.08).add(1)).mul(
    noise(vec2(u.mul(0.6), v.mul(0.6)).add(4.4))
      .mul(0.08)
      .add(1),
  );
  // a darker rim where the render breaks
  const rim = smoothstep(0.62, 0.7, flaking).mul(onWall).sub(spall);
  return {
    color: mix(stucco.mul(float(1).sub(rim.mul(0.3))), b.color, spall),
    height: mix(lumps.mul(0.4).add(0.6), b.height.mul(0.5), spall),
  };
}

function plaster(base: C, u: F, v: F) {
  const storeyV = fract(v.div(STOREY)).mul(STOREY);
  const skirting = float(1)
    .sub(smoothstep(0.05, 0.35, storeyV))
    .mul(0.18);
  const stains = smoothstep(0.5, 0.85, fbm(vec2(u.mul(0.5), v.mul(0.5)).add(5.2)).add(0.5)).mul(
    0.14,
  );
  const fine = noise(vec2(u.mul(9), v.mul(9)).add(1.9));
  return {
    color: base.mul(float(1).sub(skirting).sub(stains)).mul(fine.mul(0.04).add(1)),
    height: fine.mul(0.3),
  };
}

function concrete(base: C, u: F, v: F) {
  const bu = fract(u.div(1.2));
  const bv = fract(v.div(0.3));
  const boards = float(1)
    .sub(smoothstep(0.0, 0.02, bv).mul(smoothstep(1, 0.98, bv)))
    .add(float(1).sub(smoothstep(0, 0.01, bu)))
    .mul(detail(u, v, 0.3))
    .mul(0.5);
  const pores = smoothstep(0.08, 0.0, worleyNoise(vec2(u, v).mul(25)).x).mul(detail(u, v, 0.04));
  const tone = fbm(vec2(u.mul(0.8), v.mul(0.8)).add(2.2))
    .mul(0.12)
    .add(1);
  return {
    color: base.mul(tone).mul(float(1).sub(boards.mul(0.12)).sub(pores.mul(0.25))),
    height: boards.negate().sub(pores),
  };
}

function roofing(base: C, u: F, v: F) {
  const strip = fract(u.div(1));
  const seam = float(1).sub(smoothstep(0.0, 0.03, strip).mul(smoothstep(1, 0.97, strip)));
  const ponding = smoothstep(0.55, 0.8, fbm(vec2(u.mul(0.12), v.mul(0.12)).add(9.9)).add(0.5));
  const gravel = smoothstep(0.15, 0.0, worleyNoise(vec2(u, v).mul(30)).x).mul(detail(u, v, 0.03));
  const c = base
    .mul(float(1).add(seam.mul(0.25)))
    .add(ponding.mul(0.025))
    .add(gravel.mul(0.05));
  return { color: c, height: seam.mul(0.6).add(gravel.mul(0.4)), ponding };
}

const cache = new Map<string, THREE.MeshStandardNodeMaterial>();

/** The node material that replaces one of the art's materials, shared per source. */
export function buildingSurface(src: THREE.Material): THREE.Material {
  const std = src as THREE.MeshStandardMaterial;
  if (!std.isMeshStandardMaterial || QUALITY.surfaces === 'flat') return src;
  const key = `${std.name}|${std.color.getHexString()}|${std.roughness}|${std.side}`;
  let out = cache.get(key);
  if (out) return out;
  out = new THREE.MeshStandardNodeMaterial({
    roughness: std.roughness,
    metalness: std.metalness,
    side: std.side,
  });
  out.name = std.name;
  const base = uniform(new THREE.Vector3(std.color.r, std.color.g, std.color.b));
  const { u, v, flat } = wallCoords();
  const outside = weather(u, v);
  let col: C;
  let height: F;
  let rough: F = float(std.roughness);
  let bump = 0.012;
  switch (std.name) {
    case 'brick': {
      const b = brick(base, u, v);
      col = b.color.mul(outside);
      height = b.height;
      rough = float(0.9).add(b.mortar.mul(0.05));
      break;
    }
    case 'render': {
      const r = render(base, u, v);
      col = r.color.mul(outside);
      height = r.height;
      break;
    }
    case 'plaster': {
      const p = plaster(base, u, v);
      col = p.color;
      height = p.height;
      bump = 0.006;
      break;
    }
    case 'concrete': {
      const c = concrete(base, u, v);
      col = c.color.mul(mix(outside, float(1), flat));
      height = c.height;
      break;
    }
    case 'roofing': {
      const r = roofing(base, u, v);
      col = r.color;
      height = r.height;
      rough = float(0.95).sub(r.ponding.mul(0.3));
      break;
    }
    case 'frame':
    case 'metal':
    case 'paint':
    case 'wood':
    case 'cloth':
    case 'paper':
    case 'card':
    case 'sign_red':
    case 'sign_blue':
    case 'sign_green': {
      const wear = smoothstep(0.72, 0.9, fbm(vec2(u, v).mul(3)).add(0.5));
      const rust = rgb(
        std.name === 'wood' || std.name === 'cloth' || std.name === 'card' ? 0x2e2a24 : 0x5a3a26,
      );
      const amount = std.name === 'metal' ? 0.3 : std.name === 'frame' ? 0.2 : 0.12;
      col = mix(base, rust, wear.mul(amount))
        .mul(outside)
        .mul(noise(vec2(u, v).mul(12)).mul(0.06).add(1));
      rough = float(std.roughness).add(wear.mul(0.2));
      height = wear.mul(0.3);
      bump = 0.004;
      break;
    }
    default:
      return src;
  }
  out.colorNode = col;
  out.roughnessNode = rough;
  out.normalNode = bumped(height, float(bump));
  cache.set(key, out);
  return out;
}

/** Swap the art's flat materials on every mesh under `root` for the surfaced ones. */
export function surfaceBuilding(root: THREE.Object3D): void {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.material = Array.isArray(mesh.material)
      ? mesh.material.map(buildingSurface)
      : buildingSurface(mesh.material);
  });
}
