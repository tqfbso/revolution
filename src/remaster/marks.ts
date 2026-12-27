// What is painted and laid along the streets: the broken line down the middle, crossings
// at the junctions, lines to stop at, and the kerb between the road and the pavement. The
// ground is painted at a metre and a half to the point, far too coarse for any of it, so these are
// thin strips lying on it.
import * as THREE from 'three/webgpu';
import {
  attribute,
  cameraPosition,
  color,
  float,
  mix,
  mx_noise_float,
  positionWorld,
  smoothstep,
} from 'three/tsl';
import { season } from './command/weather';
import type { Town } from './command/town';

interface Road {
  x: number;
  z: number;
  /** the way it runs, one of them 0 */
  dx: number;
  dz: number;
  long: number;
  half: number;
}

const LANE = 0.16;
const STRIPE = 0.55;
const KERB = 0.32;

export function marks(town: Town): THREE.Mesh {
  const roads: Road[] = [];
  for (const [kind, w, x0, z0, x1, z1] of town.file.roads) {
    // In the country there is neither kerb nor paint.
    if (kind > 2) continue;
    const long = Math.hypot(x1 - x0, z1 - z0);
    if (long < 1) continue;
    const [dx, dz] = [(x1 - x0) / long, (z1 - z0) / long];
    roads.push({ x: x0, z: z0, dx, dz, long, half: w / 10 });
  }

  const pos: number[] = [];
  const nor: number[] = [];
  const kind: number[] = [];
  const idx: number[] = [];
  /** a strip round (x, z), `l` long along (dx, dz) and `w` wide */
  const strip = (
    x: number,
    z: number,
    dx: number,
    dz: number,
    l: number,
    w: number,
    stone: number,
  ) => {
    const at = pos.length / 3;
    for (const [a, b] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      const px = x + (dx * a * l - dz * b * w) / 2;
      const pz = z + (dz * a * l + dx * b * w) / 2;
      pos.push(px, town.height(px, pz) + 0.04, pz);
      nor.push(0, 1, 0);
      kind.push(stone);
    }
    idx.push(at, at + 2, at + 1, at, at + 3, at + 2);
  };
  /** how far a place is outside every other road: less than 0 on one */
  const clear = (x: number, z: number, me: Road) => {
    let d = 1e9;
    for (const r of roads) {
      if (r === me) continue;
      const u = (x - r.x) * r.dx + (z - r.z) * r.dz;
      const v = Math.abs((z - r.z) * r.dx - (x - r.x) * r.dz);
      d = Math.min(d, Math.max(v, -u, u - r.long) - r.half);
      if (d < 0) return d;
    }
    return d;
  };

  for (const r of roads) {
    const at = (u: number, v: number): [number, number] => [
      r.x + r.dx * u - r.dz * v,
      r.z + r.dz * u + r.dx * v,
    ];
    // Stones of five metres, so they follow the ground, and stop where a side street comes in.
    for (let u = 1; u + 1 < r.long; u += 2)
      for (const side of [-1, 1]) {
        const [x, z] = at(u, side * (r.half - KERB / 2));
        if (clear(x, z, r) > 0) strip(x, z, r.dx, r.dz, 2, KERB, 1);
      }
    for (let u = 4; u < r.long - 4; u += 8) {
      const [x, z] = at(u, 0);
      if (clear(x, z, r) > 7) strip(x, z, r.dx, r.dz, 3, LANE, 0);
    }
    // Every other street it meets, once from each side.
    for (const o of roads) {
      if (o === r || Math.abs(o.dx * r.dx + o.dz * r.dz) > 0.5) continue;
      const u = (o.x - r.x) * r.dx + (o.z - r.z) * r.dz;
      const v = (r.x - o.x) * o.dx + (r.z - o.z) * o.dz;
      if (v < -o.half || v > o.long + o.half) continue;
      for (const side of [-1, 1]) {
        const c = u + side * (o.half + 3);
        if (c < 5 || c > r.long - 5) continue;
        if (clear(...at(c, 0), r) < 1) continue;
        for (let s = -r.half + 1.2; s < r.half - 1; s += STRIPE * 2)
          strip(...at(c, s), r.dx, r.dz, 3.2, STRIPE, 0);
        // The line to stop at, for those who drive towards the junction.
        strip(...at(c + side * 3.2, side * (r.half / 2)), -r.dz, r.dx, r.half - 1, 0.35, 0);
      }
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('stone', new THREE.Float32BufferAttribute(kind, 1));
  g.setIndex(idx);
  const mat = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false });
  const stone = attribute<'float'>('stone', 'float');
  const p = positionWorld.xz;
  const worn = mx_noise_float(p.mul(0.35)).add(mx_noise_float(p.mul(2.6)).mul(0.6));
  mat.colorNode = mix(color(0xb3b0a4), color(0x9a968b), stone).mul(worn.mul(0.12).add(0.95));
  const near = smoothstep(900, 350, positionWorld.sub(cameraPosition).length());
  // Paint is worn off by wheels, stones are only dirty; and both lie under the snow.
  const paint = smoothstep(-0.75, 0.15, worn).mul(season.snow ? 0.12 : 0.72);
  mat.opacityNode = mix(paint, float(season.snow ? 0.35 : 0.9), stone).mul(near);
  mat.roughness = 0.85;
  mat.metalness = 0;
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = mat.polygonOffsetUnits = -2;
  const mesh = new THREE.Mesh(g, mat);
  mesh.receiveShadow = true;
  mesh.name = 'marks';
  return mesh;
}
