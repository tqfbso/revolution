import * as THREE from 'three/webgpu';
import raw from './landmarks.json?raw';
import { chapters } from '../sim/campaign';
import { fromFx } from '../sim/fixed';
import { MAP_SIZE, MAP_CELLS, S_BUILDING, type GameMap } from '../sim/map';
import type { Ruin } from './structures';

// Baked in Blender. Each solid has its own colour, LOD flag, millimetre vertices
// and polygons prefixed by vertex count. All solids share one draw per landmark.
type Solid = [number, number, number[], number];
const { models, polygons }: { models: Solid[][]; polygons: number[][] } = JSON.parse(raw);
export const names = ['Meridian Exchange', 'Union Terminal', 'Pearl Hotel'];
const eaves = [9, 6, 21];
const frac = (x: number) => x - Math.floor(x);
const random = (k: number) => frac(Math.sin(78.728 * k + 4.46) * 15879);
export function sites(m: GameMap) {
  const picks = new Map<number, number>();
  const route = chapters.find((ch) => ch.map === m.layout)?.route ?? [];
  const cell = MAP_SIZE / MAP_CELLS;
  route.forEach((t, j) => {
    let best = Infinity,
      id = -1;
    const model = (j + (m.layout === 'kowloon' ? 2 : m.layout === 'euro' ? 1 : 0)) % 3;
    for (let s = 0; s < m.structCount; s++) {
      if (m.sKind[s] !== S_BUILDING || picks.has(s) || m.sFloors[s] < 1) continue;
      const w = m.sW[s] * cell,
        d = m.sH[s] * cell;
      const dist = Math.hypot(
        m.sX[s] * cell + w / 2 - fromFx(m.townX[t]),
        m.sY[s] * cell + d / 2 - fromFx(m.townY[t]),
      );
      const score =
        dist +
        17 * Math.abs(Math.log(w / d / 1.3)) +
        12 * Math.abs(m.sFloors[s] - [4, 3, 8][model]) +
        Math.abs(w - 18) +
        Math.abs(d - 14);
      if (score < best) {
        best = score;
        id = s;
      }
    }
    if (id >= 0) picks.set(id, model);
  });
  return picks;
}
interface Island {
  begin: number;
  end: number;
  center: THREE.Vector3;
  extent: THREE.Vector3;
  start: number;
  duration: number;
  spin: THREE.Euler;
  shift: THREE.Vector3;
  seed: number;
  floor: number;
  glass: boolean;
}
export class Landmark {
  readonly geometry = new THREE.BufferGeometry();
  readonly islands: Island[] = [];
  readonly roof: number;
  private rest: Float32Array;
  private normals: Float32Array;
  private colors: Float32Array;
  private sheen: Float32Array;
  private finish = -1;
  private clock = 0;
  constructor(
    public model: number,
    readonly width = 24,
    readonly depth = 18,
    readonly height = eaves[model],
    low = false,
  ) {
    const pos: number[] = [],
      rgb: number[] = [],
      gloss: number[] = [],
      indices: number[] = [];
    const paint = new THREE.Color();
    const scale = new THREE.Vector3(width / 24, height / eaves[model], depth / 18);
    const vertex = new THREE.Vector3(),
      bounds = new THREE.Box3();
    for (const [ink, detail, points, poly] of models[model]) {
      if (detail && low) continue;
      const faces = polygons[poly];
      const begin = pos.length / 3;
      const seed = random(begin);
      const glass = ink === 0x244555 || ink === 0xffc775 || ink === 0x66959d;
      paint.setHex(ink).multiplyScalar(0.89 + 0.11 * seed);
      bounds.makeEmpty();
      for (let i = 0; i < points.length; i += 3)
        bounds.expandByPoint(vertex.fromArray(points, i).multiplyScalar(0.001).multiply(scale));
      const center = bounds.getCenter(new THREE.Vector3()),
        extent = bounds.getSize(new THREE.Vector3()).multiplyScalar(0.5);
      for (let j = 0; j < faces.length;) {
        const count = faces[j++],
          first = pos.length / 3;
        for (let f = 0; f < count; f++) {
          vertex
            .fromArray(points, faces[j++] * 3)
            .multiplyScalar(0.001)
            .multiply(scale);
          pos.push(vertex.x, vertex.y, vertex.z);
          rgb.push(paint.r, paint.g, paint.b);
          gloss.push(ink === 0xffc775 || ink === 0xeb4c39 ? 0.9 : glass ? 1 : 0.05);
          if (f >= 2) indices.push(first, first + f - 1, first + f);
        }
      }
      this.islands.push({
        begin,
        end: pos.length / 3,
        center,
        extent,
        seed,
        glass,
        start: Infinity,
        duration: 0,
        spin: new THREE.Euler(),
        shift: new THREE.Vector3(),
        floor: 0,
      });
    }
    const g = this.geometry;
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3));
    g.setAttribute('gloss', new THREE.Float32BufferAttribute(gloss, 1));
    for (const a of ['sign', 'surf', 'uv']) {
      const n = a === 'uv' ? 2 : 1;
      g.setAttribute(a, new THREE.BufferAttribute(new Float32Array(gloss.length * n), n));
    }
    g.setIndex(indices);
    g.computeVertexNormals();
    g.computeBoundingBox();
    g.computeBoundingSphere();
    this.roof = g.boundingBox!.max.y;
    this.sheen = Float32Array.from(gloss);
    this.rest = Float32Array.from(pos);
    this.normals = Float32Array.from(g.attributes.normal.array);
    this.colors = Float32Array.from(rgb);
  }
  private release(p: Island, at: number, vertical: boolean) {
    if (p.start !== Infinity) return;
    const { center: c, extent: b, seed: r } = p;
    const lateral = vertical ? 0.12 : 1;
    p.start = at + 0.34 * (vertical ? c.y / this.roof : 1 - c.y / this.roof) + 0.22 * r;
    // Put the broadest face down, then calculate ground contact from the oriented bounds.
    const rx = b.z < b.y && b.z <= b.x ? Math.PI / 2 : 0,
      rz = b.x < b.y && b.x < b.z ? Math.PI / 2 : 0;
    p.spin.set(
      rx + (r - 0.5) * 0.32,
      (random(p.begin + 1) - 0.5) * 1.6,
      rz + (random(p.begin + 2) - 0.5) * 0.32,
      'YXZ',
    );
    const a = new THREE.Matrix4().makeRotationFromEuler(p.spin).elements;
    p.floor = Math.abs(a[1]) * b.x + Math.abs(a[5]) * b.y + Math.abs(a[9]) * b.z + 0.04 + 0.24 * r;
    p.shift.set(
      (c.x * 0.28 + (r - 0.5) * 4) * lateral,
      p.floor - c.y,
      (c.z * 0.3 + (random(p.begin + 4) - 0.5) * 4) * lateral,
    );
    p.duration = Math.sqrt((2 * Math.max(0.1, c.y - p.floor)) / 9.81);
    this.finish = Math.max(this.finish, p.start + p.duration + 0.65);
  }
  damage(
    state: number,
    scar: Ruin | null,
    floors: number,
    holes: number,
    vertical: boolean,
    at = this.clock,
  ) {
    for (const p of this.islands) {
      const c = p.center,
        x = c.x / this.width + 0.5,
        z = c.z / this.depth + 0.5;
      // The clock, hands, bezel and dome all depend on the same central
      // pier. Sampling each face separately could leave one hanging in space.
      const tower =
        this.model === 0 &&
        c.y > this.height &&
        Math.abs(x - 0.5) < 0.13 &&
        Math.abs(z - 0.5) < 0.18;
      const k = scar
        ? Math.min(scar.gz - 1, Math.max(0, Math.floor((tower ? 0.5 : z) * scar.gz))) * scar.gx +
          Math.min(scar.gx - 1, Math.max(0, Math.floor((tower ? 0.5 : x) * scar.gx)))
        : 0;
      const level = scar?.loss[k] ?? 0;
      const face = Math.abs(x - 0.5) > Math.abs(z - 0.5) ? (x > 0.5 ? 1 : 3) : z > 0.5 ? 2 : 0;
      const gap =
        holes & (1 << face) &&
        c.y < this.height * 0.36 &&
        Math.abs((face % 2 ? z : x) - 0.5) < 0.15;
      const lost = level > 0 && c.y >= this.height * (1 - Math.max(0, level - 1) / floors);
      const shattered = p.glass && p.seed < (scar?.hit[k] ?? 0) * 0.88;
      if (state === 2 || gap || lost || shattered || (state === 4 && c.y > this.height / floors))
        this.release(p, at, vertical);
    }
  }
  update(dt: number) {
    if (dt <= 0) return;
    if (this.clock <= this.finish) this.sample(this.clock + dt);
    else this.clock += dt;
  }
  sample(time: number) {
    this.clock = time;
    const attr = this.geometry.attributes,
      point = new THREE.Vector3(),
      rotation = new THREE.Quaternion(),
      unit = new THREE.Quaternion();
    for (const p of this.islands) {
      if (p.start === Infinity) continue;
      const t = Math.max(0, time - p.start),
        q = Math.min(1, t / p.duration),
        after = Math.max(0, t - p.duration);
      const bounce =
        after < 0.6
          ? Math.abs(Math.sin(after * 10.472)) * Math.exp(-after * 6) * Math.min(1.6, p.duration)
          : 0;
      const x = p.center.x + p.shift.x * q,
        z = p.center.z + p.shift.z * q,
        y = p.center.y + p.shift.y * q * q + bounce;
      rotation.setFromEuler(p.spin).slerp(unit, 1 - q * q);
      for (let v = p.begin; v < p.end; v++) {
        point
          .fromArray(this.rest, v * 3)
          .sub(p.center)
          .applyQuaternion(rotation);
        attr.position.setXYZ(v, x + point.x, y + point.y, z + point.z);
        point.fromArray(this.normals, v * 3).applyQuaternion(rotation);
        attr.normal.setXYZ(v, point.x, point.y, point.z);
        point.fromArray(this.colors, v * 3).multiplyScalar(1 - 0.67 * q);
        attr.color.setXYZ(v, point.x, point.y, point.z);
        attr.gloss.setX(v, q > 0 ? 0 : this.sheen[v]);
      }
    }
    attr.gloss.needsUpdate =
      attr.position.needsUpdate =
      attr.normal.needsUpdate =
      attr.color.needsUpdate =
        true;
  }
}
