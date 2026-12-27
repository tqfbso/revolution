// The ground: the surveyed hills with what lies on them painted from the survey's outlines into
// two pictures (a fine one round the bridge, a coarse one for the whole 4 km), then given its
// grass, mud, wet asphalt and setts in the shader. The river and the bridges are here too.
import * as THREE from 'three/webgpu';
import {
  attribute,
  cameraPosition,
  clamp,
  color,
  float,
  Fn,
  If,
  mix,
  normalWorldGeometry,
  positionWorld,
  smoothstep,
  texture,
  time,
  transformNormalToView,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { fbm, grain, noise, slope, worleyNoise } from '../client/noisetex';
import type { Plots } from './plots';
import { LAND, NEAR, STEP, VERTS, WATER, WIDE, type Bridge, type Town } from './town';
import { season, snow, snowed } from './weather';

type F = THREE.Node<'float'>;
type V2 = THREE.Node<'vec2'>;
type V3 = THREE.Node<'vec3'>;

/** Paints what lies on the ground. `base`: red asphalt, green bare earth, blue field (then green
 * is the way it is ploughed). `more`: red road paint, green flags and setts, blue shade. */
function paint(
  town: Town,
  half: number,
  size: number,
  cx: number,
  cz: number,
  fine: boolean,
  plots?: Plots,
) {
  const make = () => {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d')!;
    g.fillStyle = '#000';
    g.fillRect(0, 0, size, size);
    g.lineCap = g.lineJoin = 'round';
    return g;
  };
  const k = size / (2 * half);
  const X = (x: number) => (x - cx + half) * k;
  const Z = (z: number) => (z - cz + half) * k;
  const trace = (g: CanvasRenderingContext2D, p: number[], shut: boolean) => {
    g.beginPath();
    for (let i = 0; i < p.length; i += 2)
      if (i) g.lineTo(X(p[i]), Z(p[i + 1]));
      else g.moveTo(X(p[i]), Z(p[i + 1]));
    if (shut) g.closePath();
  };
  const base = make();
  const more = make();
  const f = town.file;
  for (const r of f.land) {
    const [kind, variant, turn] = r;
    const p = town.line(r, 3);
    let c = '#000';
    if (kind === LAND.field) c = `rgb(0,${turn * 4},${150 + variant * 20})`;
    else if (kind === LAND.yard) c = 'rgb(0,70,0)';
    else if (kind === LAND.works) c = 'rgb(20,215,0)';
    else if (kind === LAND.wood || kind === LAND.grove) c = 'rgb(0,120,0)';
    trace(base, p, true);
    base.fillStyle = c;
    base.fill();
  }
  if (fine) {
    // Yards beaten bare close to the walls.
    base.save();
    base.filter = `blur(${2.2 * k}px)`;
    base.fillStyle = 'rgba(0,190,0,0.85)';
    base.beginPath();
    for (const h of town.houses) {
      if (Math.abs(h.x - cx) > half + 40 || Math.abs(h.z - cz) > half + 40) continue;
      outline(base, h, 1.6);
    }
    base.fill();
    base.restore();
    for (const [x, z, a, b, turn] of plots?.beds ?? []) {
      base.fillStyle = 'rgb(0,255,0)';
      base.save();
      base.translate(X(x), Z(z));
      base.rotate(turn);
      base.fillRect(-b * k, -a * k, 2 * b * k, 2 * a * k);
      base.restore();
    }
    for (const { p, wide, paved } of plots?.paths ?? []) {
      const g = paved ? more : base;
      trace(g, p, false);
      g.lineCap = 'butt';
      g.strokeStyle = paved ? 'rgb(0,225,0)' : 'rgb(0,235,0)';
      g.lineWidth = wide * k;
      g.stroke();
      g.lineCap = 'round';
    }
  }
  function outline(
    g: CanvasRenderingContext2D,
    h: { x: number; z: number; hl: number; hw: number; c: number; s: number },
    more_: number,
  ) {
    let first = true;
    for (const [a, b] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      const l = a * (h.hl + more_);
      const w = b * (h.hw + more_);
      const px = X(h.x + l * h.c - w * h.s);
      const pz = Z(h.z + l * h.s + w * h.c);
      if (first) g.moveTo(px, pz);
      else g.lineTo(px, pz);
      first = false;
    }
    g.closePath();
  }
  for (const r of f.rails) {
    trace(base, town.line(r), false);
    base.strokeStyle = 'rgb(0,255,0)';
    base.lineWidth = 5 * k;
    base.stroke();
  }
  const roads = [...f.roads].sort((a, b) => b[0] - a[0]);
  const width = (r: number[]) => (r[1] / 10) * 2;
  if (fine)
    for (const r of roads) {
      if (r[0] > 2) continue;
      trace(more, town.line(r, 2), false);
      more.strokeStyle = 'rgb(0,255,0)';
      more.lineWidth = (width(r) + 3.6) * k;
      more.stroke();
    }
  for (const q of [...f.squares, ...f.paved]) {
    trace(more, town.line(q), true);
    more.fillStyle = 'rgb(0,255,0)';
    more.fill();
  }
  for (const r of roads) {
    const p = town.line(r, 2);
    trace(base, p, false);
    base.strokeStyle = r[0] < 4 ? 'rgb(255,0,0)' : r[0] === 4 ? 'rgb(0,235,0)' : 'rgb(0,150,0)';
    base.lineWidth = Math.max(1.2, width(r) * k);
    base.stroke();
    if (r[0] < 4) {
      more.strokeStyle = '#000';
      more.lineWidth = width(r) * k;
      trace(more, p, false);
      more.stroke();
    }
  }
  if (fine) {
    for (const r of roads) {
      if (r[0] > 1) continue;
      const p = town.line(r, 2);
      more.strokeStyle = 'rgb(210,0,0)';
      more.lineCap = 'butt';
      more.lineWidth = 0.14 * k;
      more.setLineDash([3 * k, 4.5 * k]);
      trace(more, p, false);
      more.stroke();
      more.setLineDash([]);
    }
    more.globalCompositeOperation = 'lighter';
    more.filter = `blur(${1.5 * k}px)`;
    more.fillStyle = 'rgb(0,0,235)';
    more.beginPath();
    for (const h of town.houses) {
      if (Math.abs(h.x - cx) > half + 40 || Math.abs(h.z - cz) > half + 40) continue;
      outline(more, h, 0.7);
    }
    more.fill();
  }
  const tex = (g: CanvasRenderingContext2D) => {
    const t: THREE.Texture = new THREE.CanvasTexture(g.canvas);
    t.flipY = false;
    t.colorSpace = THREE.NoColorSpace;
    t.anisotropy = 8;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    // It never changes again: once the graphics card has it, the drawing is only weight.
    t.onUpdate = () => {
      t.onUpdate = null;
      t.image = { width: size, height: size };
      g.canvas.width = g.canvas.height = 0;
    };
    return t;
  };
  return { base: tex(base), more: tex(more), half, cx, cz };
}

/** Shell holes and burnt ground, painted while the battle runs. */
export interface Scars {
  crater(x: number, z: number, r: number): void;
  /** Ground worn bare by those who work there: a yard of half sizes hw and hl turned by yaw, and the
   * way out in front of it, `out` metres long and `wide` wide (0: a path, else wheel tracks). */
  tread(x: number, z: number, yaw: number, hw: number, hl: number, out: number, wide: number): void;
}

/** Trodden earth with gravel in it, the same on the ground and under a building. */
export function trodden(small: F, mid: F): V3 {
  const c = mix(color(0x564c3b), color(0x6d6554), smoothstep(-0.45, 0.6, small));
  return mix(c, color(0x443829), smoothstep(0.15, 0.75, mid).mul(0.55));
}

export function ground(
  town: Town,
  renderer: THREE.WebGPURenderer,
  plots: Plots,
): { group: THREE.Group; scars: Scars } {
  const group = new THREE.Group();
  const fine = paint(town, NEAR, 4096, 0, 0, true, plots);
  const wide = paint(town, WIDE / 2, 2048, town.mid.x, town.mid.z, false);

  // Scars: a small picture over the middle, blackened as shells fall. It is kept in plain numbers,
  // and only the patch round a new hole goes to the graphics card.
  const SCAR = 4096;
  const PATCH = 64;
  const YARD = 192;
  const plain = (n: number) => {
    const t = new THREE.DataTexture(new Uint8Array(n * n * 4), n, n);
    t.minFilter = t.magFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    return t;
  };
  const scarTex = plain(SCAR);
  const patch = plain(PATCH);
  const yard = plain(YARD);
  const corner = new THREE.Vector2();
  const SH = NEAR;

  const at = (t: ReturnType<typeof paint>, p: V2) =>
    p
      .sub(vec2(t.cx, t.cz))
      .div(t.half * 2)
      .add(0.5);

  const mat = new THREE.MeshStandardNodeMaterial();
  const steep = slope(positionWorld.xz.mul(0.9), 'fbm').toVar();
  const surface = Fn(() => {
    const p = positionWorld.xz;
    const inside = smoothstep(NEAR - 30, NEAR - 60, p.x.abs().max(p.y.abs()));
    // The survey's straight edges, frayed.
    const fray = steep.xy.mul(0.14);
    const b1 = texture(fine.base, at(fine, p.add(fray)));
    const b2 = texture(wide.base, at(wide, p.add(fray.mul(5))));
    // What was ploughed and walked wanders a stride or two either way; asphalt does not.
    const wander = grain(p.mul(0.05)).xy.mul(1.7).add(fray);
    const b3 = texture(fine.base, at(fine, p.add(wander)));
    const b = mix(b2, vec4(b1.r, b3.g, b3.b, b1.a), inside).toVar();
    const m = texture(fine.more, at(fine, p)).mul(inside);
    const scar = texture(scarTex, p.div(SH * 2).add(0.5)).mul(
      smoothstep(SH - 5, SH - 25, p.x.abs().max(p.y.abs())),
    );
    const dist = positionWorld.sub(cameraPosition).length();
    const close = smoothstep(260, 60, dist);

    const wide_ = grain(p.mul(0.02)).toVar();
    const big = wide_.g;
    const mid = fbm(p.mul(0.13)).toVar();
    // From high up a stride-wide blotch is a speckle, and a puddle a stain: both fade.
    const calm = smoothstep(330, 80, dist).toVar();
    const small = fbm(p.mul(0.9)).mul(calm.mul(0.75).add(0.25)).toVar();
    // Grit, leaves and setts come out of one fetch.
    const fleck = grain(p.mul(3.25)).toVar();
    const grit = fleck.g.mul(0.8).mul(close).toVar();

    // Grass that has stopped growing: olive, straw, dead stalks, and wet earth showing.
    const grass = mix(
      color(0x4b523a),
      color(0x65644a),
      smoothstep(-0.5, 0.7, big.add(mid.mul(0.5))),
    ).toVar();
    grass.assign(mix(grass, color(0x465034), smoothstep(0.1, 0.8, mid.sub(big.mul(0.4)))));
    grass.assign(mix(grass, color(0x77705c), smoothstep(0.3, 0.9, small).mul(0.3)));
    grass.mulAssign(small.mul(0.1).add(grit.mul(0.1)).add(1));
    const wetEarth = mix(color(0x4a3d2d), color(0x5f5040), smoothstep(-0.6, 0.6, small)).toVar();
    wetEarth.assign(mix(wetEarth, color(0x36302a), smoothstep(0.2, 0.7, mid).mul(0.6)));
    wetEarth.mulAssign(grit.mul(0.22).add(1));
    // Leaves blown into drifts.
    const w = fleck.b;
    const drift = smoothstep(0.15, 0.7, fbm(p.mul(0.055).add(9.1)).add(mid.mul(0.3)));
    const leaf = smoothstep(0.1, 0.05, w)
      .mul(drift)
      .mul(close.mul(0.75).add(0.1))
      .mul(b.b.lessThan(0.3).select(1, 0))
      .toVar();

    const field = smoothstep(0.5, 0.57, b.b);
    const bare = b.g.mul(field.oneMinus());
    const mud = smoothstep(0.28, 0.62, bare.add(mid.mul(0.16)).add(small.mul(0.1)));
    const c = mix(grass, wetEarth, mud.mul(0.92)).toVar();

    // Fields: furrows along the plough, stubble, or winter wheat just through.
    const a = b.g.mul((255 / 256) * Math.PI);
    const along = p.x.mul(a.sin().negate()).add(p.y.mul(a.cos()));
    const furrow = along
      .mul(2.6)
      .add(mid.mul(0.8))
      .sin()
      .mul(smoothstep(420, 120, dist))
      .toVar();
    const which = b.b.mul(255).sub(150).div(20);
    const plough = wetEarth.mul(furrow.mul(0.16).add(0.92));
    const stubble = mix(color(0x857650), color(0x65583c), furrow.mul(0.5).add(0.5));
    const wheat = mix(
      wetEarth,
      color(0x4d5a33),
      furrow.mul(0.35).add(0.55).add(mid.mul(0.2)).clamp(0, 1),
    );
    const crop = mix(
      mix(stubble, plough, smoothstep(0.4, 0.6, which)),
      wheat,
      smoothstep(2.4, 2.6, which),
    );
    c.assign(mix(c, crop.mul(big.mul(0.12).add(1)), field));

    // Setts and flagstones.
    const joint = mix(
      float(0.72),
      smoothstep(0.02, 0.11, fleck.a.sqrt().sub(fleck.b.sqrt())),
      close,
    );
    const sett = mix(color(0x56534d), color(0x85817a), joint).mul(small.mul(0.18).add(0.98));
    const flags = m.g.mul(
      smoothstep(-0.9, -0.3, mid.add(small.mul(0.5)))
        .mul(0.35)
        .add(0.65),
    );
    c.assign(mix(c, sett, flags));

    if (season.snow) {
      // It lies on everything, thin on ploughed ridges and where the wind has been, grey under
      // trees and gone at the foot of the walls.
      const thin = mid.mul(0.5).add(small.mul(0.55)).add(big.mul(0.35));
      // A wood has no edge: its floor is looked up some way off, here one way and there another.
      const astray = vec2(mid.add(small.mul(0.5)), big.add(small.mul(-0.5))).mul(9);
      const wood = texture(wide.base, at(wide, p.add(astray))).g;
      const under = smoothstep(0.42, 0.47, wood)
        .mul(smoothstep(0.53, 0.48, wood))
        .mul(field.oneMinus());
      // Each field its own: smooth over winter wheat, clods and stubble coming through elsewhere.
      const rough = which.mul(1.7).add(0.6).sin().mul(0.2).add(0.24).mul(field);
      const lies = smoothstep(-0.95, -0.5, thin.add(furrow.mul(field).mul(0.2)).sub(rough))
        .mul(mud.mul(field.oneMinus()).mul(0.5).oneMinus())
        .mul(under.mul(smoothstep(-0.35, 0.35, thin).mul(0.55)).oneMinus())
        .mul(flags.mul(0.7).oneMinus())
        .mul(smoothstep(0.35, 0.85, m.b).mul(0.7).oneMinus());
      const white = snow(mid.mul(0.6).add(big.mul(0.5)).add(furrow.mul(field).mul(0.35)));
      c.assign(mix(c, white.mul(grit.mul(0.05).add(1)), lies.mul(0.95)));
      leaf.mulAssign(0.12);
    }

    // Asphalt: old, patched, wet in the hollows, muddy at the edges.
    const road = smoothstep(0.4, 0.6, b.r);
    const patch = smoothstep(0.2, 0.5, wide_.r);
    const tar = mix(color(0x464442), color(0x373634), patch.mul(calm.mul(0.6).add(0.4))).toVar();
    tar.mulAssign(small.mul(0.13).add(grit.mul(0.1)).add(1));
    const crack = float(0).toVar();
    If(road.mul(close).greaterThan(0), () => {
      const slab = worleyNoise(p.mul(0.3).add(mid.mul(0.12)));
      crack.assign(
        smoothstep(0.03, 0.004, slab.y.sqrt().sub(slab.x.sqrt()))
          .mul(close)
          .mul(smoothstep(-0.2, 0.4, big))
          .mul(0.5),
      );
    });
    tar.assign(mix(tar, color(0x1f1f1f), crack));
    tar.assign(mix(tar, color(0xa8a69c), m.r.mul(smoothstep(-0.7, 0.3, small)).mul(0.8)));
    const dirt = smoothstep(0.98, 0.55, b.r)
      .add(smoothstep(0.35, 0.9, mid).mul(0.55))
      .clamp(0, 1);
    tar.assign(mix(tar, wetEarth.mul(1.15), dirt.mul(0.55)));
    if (season.snow)
      // Slush pushed to the sides, and left between the wheel tracks.
      tar.assign(
        mix(
          tar,
          color(0x8d9298).mul(small.mul(0.16).add(1)),
          smoothstep(0.96, 0.66, b.r)
            .mul(0.85)
            .max(smoothstep(0.05, 0.75, mid.add(small.mul(0.5))).mul(0.5)),
        ),
      );
    c.assign(mix(c, tar, road));
    c.assign(
      mix(c, mix(color(0x6a4a27), color(0x80602f), fleck.r.mul(0.5).add(0.5)), leaf.mul(0.85)),
    );

    // Where people and wheels have worn it bare.
    const worn = smoothstep(0.3, 0.62, scar.b.add(small.mul(0.16).add(mid.mul(0.12)).mul(scar.b)));
    c.assign(
      mix(
        c,
        trodden(small, mid).mul(grit.mul(0.16).add(1)),
        worn.mul(road.mul(0.7).oneMinus()).mul(0.96),
      ),
    );
    // Where shells have fallen: turned earth, then soot.
    c.assign(
      mix(c, wetEarth.mul(0.8), smoothstep(0.1, 0.5, scar.r.add(small.mul(0.12).mul(scar.r)))),
    );
    c.mulAssign(scar.g.mul(0.72).oneMinus());
    c.mulAssign(m.b.mul(0.42).oneMinus());

    // Standing water.
    const wet = smoothstep(
      0.34,
      0.62,
      fbm(p.mul(0.21).add(3.3)).add(road.mul(0.12)).add(mud.mul(0.05)),
    );
    const pool = wet
      .mul(road.add(mud.mul(0.6)).clamp(0, 1))
      .mul(m.b.oneMinus())
      .mul(field.oneMinus())
      .mul(calm.mul(0.8).add(0.2));
    c.mulAssign(pool.mul(0.26).oneMinus());
    // Paving is even: under 0.68 the clods and hollows below leave it alone.
    const rough = mix(
      mix(mix(float(0.97), float(0.86), mud), float(0.66), flags),
      mix(float(0.72), float(0.62), patch),
      road,
    );
    return vec4(c, mix(rough, float(0.13), pool.mul(0.92)));
  });
  const s = surface().toVar();
  mat.colorNode = s.rgb;
  mat.roughnessNode = s.a;
  mat.metalnessNode = float(0);
  mat.normalNode = Fn(() => {
    const k = smoothstep(260, 60, positionWorld.sub(cameraPosition).length()).mul(
      smoothstep(0.68, 0.9, s.a),
    );
    // Clods and hollows: 7 cm over a stride, 2 cm over a hand.
    const d = steep.xy
      .mul(0.075 * 0.9)
      .add(slope(positionWorld.xz.mul(5), 'noise').zw.mul(0.016 * 5));
    return transformNormalToView(
      normalWorldGeometry.add(vec3(d.x.negate(), 0, d.y.negate()).mul(k)).normalize(),
    );
  })();
  mat.envMapIntensity = 1;

  // ---- the hills, finer near the bridge
  const H = town.heights;
  const N = VERTS;
  const TILE = (VERTS - 1) / 8;
  const pos: number[] = [];
  const nor: number[] = [];
  const idx: number[] = [];
  const vert = new Map<number, number>();
  const px = (i: number) => i * STEP - WIDE / 2 + town.mid.x;
  const pz = (j: number) => j * STEP - WIDE / 2 + town.mid.z;
  const v = (i: number, j: number): number => {
    const key = j * N + i;
    let q = vert.get(key);
    if (q === undefined) {
      q = pos.length / 3;
      pos.push(px(i), H[key], pz(j));
      const l = H[j * N + Math.max(0, i - 1)];
      const r = H[j * N + Math.min(N - 1, i + 1)];
      const u = H[Math.max(0, j - 1) * N + i];
      const d = H[Math.min(N - 1, j + 1) * N + i];
      const n = new THREE.Vector3(l - r, 2 * STEP, u - d).normalize();
      nor.push(n.x, n.y, n.z);
      vert.set(key, q);
    }
    return q;
  };
  const chunks: THREE.BufferGeometry[] = [];
  const flush = () => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setIndex([...idx]);
    chunks.push(g);
    pos.length = nor.length = idx.length = 0;
    vert.clear();
  };
  for (let tj = 0; tj < 8; tj++)
    for (let ti = 0; ti < 8; ti++) {
      const i0 = ti * TILE;
      const j0 = tj * TILE;
      const off = Math.max(Math.abs(px(i0 + TILE / 2)), Math.abs(pz(j0 + TILE / 2)));
      // As fine as the rules have it wherever anything can stand.
      const st = off - (TILE / 2) * STEP < NEAR ? 1 : 2;
      for (let j = j0; j < j0 + TILE; j += st)
        for (let i = i0; i < i0 + TILE; i += st) {
          const a = v(i, j);
          const b = v(i + st, j);
          const c = v(i, j + st);
          const d = v(i + st, j + st);
          idx.push(a, c, b, b, c, d);
        }
      // A hanging edge hides the seam between fine and coarse.
      const rim: [number, number][] = [];
      for (let i = i0; i < i0 + TILE; i += st) rim.push([i, j0]);
      for (let j = j0; j < j0 + TILE; j += st) rim.push([i0 + TILE, j]);
      for (let i = i0 + TILE; i > i0; i -= st) rim.push([i, j0 + TILE]);
      for (let j = j0 + TILE; j > j0; j -= st) rim.push([i0, j]);
      rim.forEach((r, k) => {
        const [i, j] = r;
        const [ni, nj] = rim[(k + 1) % rim.length];
        const a = v(i, j);
        const b = v(ni, nj);
        const at0 = pos.length / 3;
        pos.push(px(i), pos[a * 3 + 1] - 7, pz(j), px(ni), pos[b * 3 + 1] - 7, pz(nj));
        nor.push(0, 1, 0, 0, 1, 0);
        idx.push(a, b, at0, b, at0 + 1, at0);
      });
      flush();
    }
  for (const g of chunks) {
    const mesh = new THREE.Mesh(g, mat);
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  group.add(country(town), river(town));
  for (const b of town.bridges) group.add(bridge(town, b, b === town.bridges[1]));

  return {
    group,
    scars: {
      crater(x, z, r) {
        const k = SCAR / (SH * 2);
        const left = Math.round((x + SH) * k) - PATCH / 2;
        const top = Math.round((z + SH) * k) - PATCH / 2;
        if (Math.min(left, top) < 0 || Math.max(left, top) > SCAR - PATCH) return;
        const all = scarTex.image.data as Uint8Array;
        const add = (i: number, j: number, c: number, v: number) => {
          if (i < 0 || j < 0 || i >= PATCH || j >= PATCH) return;
          const o = ((top + j) * SCAR + left + i) * 4 + c;
          all[o] = Math.min(255, all[o] + v);
        };
        const mid = PATCH / 2;
        /** soft round stains, one over the other: 0 burnt, 1 thrown earth */
        const blot = (rad: number, c: number, v: number, n: number) => {
          for (let i = 0; i < n; i++) {
            const a = Math.random() * 6.28;
            const d = Math.random() * rad * 0.45 * k;
            const q = rad * (0.5 + Math.random() * 0.6) * k;
            const [u, w] = [mid + Math.cos(a) * d, mid + Math.sin(a) * d];
            for (let t = Math.floor(w - q); t <= w + q; t++)
              for (let e = Math.floor(u - q); e <= u + q; e++) {
                const f = 1 - Math.hypot(e + 0.5 - u, t + 0.5 - w) / q;
                // Fades like a gradient to nothing: in colour and in strength both.
                if (f > 0) add(e, t, c, v * f * f);
              }
          }
        };
        blot(r, 0, 150, 5);
        blot(r * 1.3, 1, 70, 6);
        for (let i = 0; i < 26; i++) {
          // clods and streaks thrown out
          const a = Math.random() * 6.28;
          const d = r * (0.8 + Math.random() * 1.9) * k;
          const [red, green] = [60 + Math.random() * 90, Math.random() * 60];
          const wide = Math.min(1, (0.12 + Math.random() * 0.3) * k) * 0.8;
          for (let s = d; s <= d * 1.18; s++) {
            const [u, w] = [Math.floor(mid + Math.cos(a) * s), Math.floor(mid + Math.sin(a) * s)];
            add(u, w, 0, red * wide);
            add(u, w, 1, green * wide);
          }
        }
        const small = patch.image.data as Uint8Array;
        for (let j = 0; j < PATCH; j++) {
          const o = ((top + j) * SCAR + left) * 4;
          small.set(all.subarray(o, o + PATCH * 4), j * PATCH * 4);
        }
        patch.needsUpdate = true;
        renderer.copyTextureToTexture(patch, scarTex, null, corner.set(left, top));
      },
      tread(x, z, yaw, hw, hl, out, wide) {
        const k = SCAR / (SH * 2);
        const left = Math.round((x + SH) * k) - YARD / 2;
        const top = Math.round((z + SH) * k) - YARD / 2;
        if (Math.min(left, top) < 0 || Math.max(left, top) > SCAR - YARD) return;
        const all = scarTex.image.data as Uint8Array;
        const small = yard.image.data as Uint8Array;
        const [sn, cs] = [Math.sin(yaw), Math.cos(yaw)];
        for (let j = 0; j < YARD; j++)
          for (let i = 0; i < YARD; i++) {
            const dx = (left + i + 0.5) / k - SH - x;
            const dz = (top + j + 0.5) / k - SH - z;
            // In the yard's own axes: u across, v out of its front.
            const u = dx * cs - dz * sn;
            const v = dx * sn + dz * cs;
            const e = Math.hypot(
              Math.max(0, Math.abs(u) - hw + 1),
              Math.max(0, Math.abs(v) - hl + 1),
            );
            let f = 1 - Math.max(0, e - 0.6) / 4;
            if (v > 0 && out > 0) {
              // The way out bends a little and wears thin.
              const s = v - hl;
              const w = u - Math.sin(s * 0.16) * 0.9;
              const off = wide ? Math.abs(Math.abs(w) - wide / 2) / 0.62 : Math.abs(w) / 1.1;
              const far = 1 - Math.max(0, s) / out;
              const near = Math.max(0, Math.min(1, 1.45 - off * 0.75));
              if (s > -2 && far > 0) f = Math.max(f, near * Math.min(1, far * 1.7));
            }
            const o = ((top + j) * SCAR + left + i) * 4;
            all[o + 2] = Math.max(all[o + 2], Math.round(Math.min(1, Math.max(0, f)) * 235));
          }
        for (let j = 0; j < YARD; j++) {
          const o = ((top + j) * SCAR + left) * 4;
          small.set(all.subarray(o, o + YARD * 4), j * YARD * 4);
        }
        yard.needsUpdate = true;
        renderer.copyTextureToTexture(yard, scarTex, null, corner.set(left, top));
      },
    },
  };
}

/** The country beyond the map, out to the hills on the horizon. */
function country(town: Town): THREE.Mesh {
  const n = town.farSide;
  const g = new THREE.BufferGeometry();
  const p = new Float32Array(n * n * 3);
  const step = 18000 / (n - 1);
  const { x: cx, z: cz } = town.mid;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      const x = cx - 9000 + i * step;
      const z = cz - 9000 + j * step;
      const inside = Math.max(Math.abs(x - cx), Math.abs(z - cz)) < WIDE / 2 + step * 0.4;
      p[k * 3] = x;
      p[k * 3 + 1] = town.far[k] - (inside ? 40 : 1);
      p[k * 3 + 2] = z;
    }
  const idx: number[] = [];
  for (let j = 0; j < n - 1; j++)
    for (let i = 0; i < n - 1; i++) {
      const a = j * n + i;
      idx.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
    }
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 1 });
  m.colorNode = Fn(() => {
    const q = positionWorld.xz;
    const f = worleyNoise(q.mul(0.0042).add(noise(q.mul(0.004)).mul(0.3))).x;
    const c = mix(color(0x62603f), color(0x7a6d4b), smoothstep(0.1, 0.5, f));
    const wood = smoothstep(0.05, 0.25, fbm(q.mul(0.0014)));
    if (season.snow) return mix(snow(f.mul(2).sub(1)), color(0x3c4540), wood);
    return mix(c, color(0x333a2c), wood);
  })();
  return new THREE.Mesh(g, m);
}

/** The river: nearly still, the colour of the sky it lies under. */
function river(town: Town): THREE.Group {
  const g = new THREE.Group();
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
  m.colorNode = mix(
    color(0x20272a),
    color(0x2c3029),
    fbm(positionWorld.xz.mul(0.02)).mul(0.5).add(0.5),
  );
  m.roughnessNode = fbm(positionWorld.xz.mul(0.012).add(vec2(time.mul(0.006), 0)))
    .mul(0.05)
    .add(0.11);
  m.normalNode = Fn(() => {
    const p = positionWorld.xz;
    const t = time;
    const d = positionWorld.sub(cameraPosition).length();
    const w = (q: V2) =>
      fbm(q.mul(0.32).add(vec2(t.mul(0.05), t.mul(0.03))))
        .mul(0.028)
        .add(noise(q.mul(1.3).add(vec2(t.mul(-0.1), t.mul(0.14)))).mul(0.005));
    const e = 0.3;
    const h0 = w(p);
    const k = smoothstep(420, 20, d).mul(0.75).add(0.05);
    return transformNormalToView(
      vec3(h0.sub(w(p.add(vec2(e, 0)))).div(e), 1, h0.sub(w(p.add(vec2(0, e)))).div(e))
        .mul(vec3(k, 1, k))
        .normalize(),
    );
  })();
  if (town.file.river.length) {
    const plane = new THREE.PlaneGeometry(WIDE, WIDE);
    plane.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(plane, m);
    mesh.position.set(town.mid.x, WATER, town.mid.z);
    mesh.receiveShadow = true;
    g.add(mesh);
  }
  // In winter the ponds are ice, swept bare here and there by the wind.
  const ice = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
  const blown = fbm(positionWorld.xz.mul(0.09).add(noise(positionWorld.xz.mul(0.05)).mul(0.6)));
  const bare = smoothstep(-0.05, -0.5, blown);
  ice.colorNode = mix(snow(blown), color(0x6d7d85), bare.mul(0.75));
  ice.roughnessNode = bare.mul(-0.6).add(0.95);
  for (const r of town.file.ponds) {
    const p = town.line(r, 1);
    const sh = new THREE.Shape();
    for (let i = 0; i < p.length; i += 2)
      if (i) sh.lineTo(p[i], -p[i + 1]);
      else sh.moveTo(p[i], -p[i + 1]);
    const pg = new THREE.ShapeGeometry(sh);
    pg.rotateX(-Math.PI / 2);
    const pm = new THREE.Mesh(pg, season.snow ? ice : m);
    pm.receiveShadow = season.snow;
    pm.position.y = (r[0] / 32) * 2;
    g.add(pm);
  }
  return g;
}

/** Concrete, stone and steel, coloured by vertex, weathered in the shader. */
let plainMat: THREE.MeshStandardNodeMaterial | null = null;
export function plain(): THREE.MeshStandardNodeMaterial {
  if (plainMat) return plainMat;
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.88 });
  m.colorNode = Fn(() => {
    const base = varying(attribute<'vec3'>('color', 'vec3'));
    const q = positionWorld;
    const streak = fbm(vec2(q.x.add(q.z).mul(1.7), q.y.mul(0.35)));
    const grime = fbm(vec2(q.x.add(q.y.mul(0.7)), q.z.sub(q.y.mul(0.5))).mul(0.8));
    const top = clamp(normalWorldGeometry.y, 0, 1);
    return base
      .mul(streak.mul(0.18).add(0.95))
      .mul(grime.mul(0.16).add(1))
      .mul(top.mul(0.1).add(0.95));
  })();
  snowed(m, 0.75);
  return (plainMat = m);
}

/** A box with a colour on its vertices, turned about y, for merging. */
export function block(
  x: number,
  y: number,
  z: number,
  sx: number,
  sy: number,
  sz: number,
  col: number,
  turn = 0,
): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(sx, sy, sz);
  g.deleteAttribute('uv');
  if (turn) g.rotateY(turn);
  g.translate(x, y, z);
  return tinted(g, col);
}
export function tinted(g: THREE.BufferGeometry, col: number): THREE.BufferGeometry {
  const c = new THREE.Color(col);
  const n = g.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

function bridge(town: Town, b: Bridge, old: boolean): THREE.Group {
  const parts: THREE.BufferGeometry[] = [];
  const L = b.hl * 2;
  const W = b.hw * 2;
  const stone = old ? 0x777063 : 0x8a8984;
  const dark = old ? 0x5f594e : 0x6d6d69;
  // The deck sits a hand above the banks' ground, its surface level with `deck`.
  parts.push(block(0, -0.55, 0, L, 1.1, W, stone));
  for (const s of [-1, 1]) {
    parts.push(block(0, 0.08, s * (b.hw - 0.9), L, 0.16, 1.8, 0x7b7a75));
    if (old) {
      parts.push(block(0, 0.55, s * (b.hw - 0.2), L, 1.1, 0.42, stone));
      parts.push(block(0, 1.14, s * (b.hw - 0.2), L, 0.12, 0.56, dark));
    } else {
      parts.push(block(0, 0.25, s * (b.hw - 0.12), L, 0.5, 0.28, stone));
      for (let i = 0; i <= L / 2; i++)
        parts.push(block(-b.hl + i * 2, 0.75, s * (b.hw - 0.12), 0.07, 0.6, 0.07, 0x3e4648));
      for (const y of [0.72, 1.05])
        parts.push(block(0, y, s * (b.hw - 0.12), L, 0.06, 0.06, 0x3e4648));
    }
    parts.push(block(0, -1.35, s * (b.hw - 2.2), L - 6, 0.9, 1.1, dark));
  }
  const spans = old ? 6 : 4;
  for (let i = 1; i < spans; i++) {
    const x = -b.hl + (L * i) / spans;
    if (town.ground(b.x + x * b.c, b.z + x * b.s) > WATER + 1.5) continue;
    parts.push(block(x, -4, 0, old ? 3.4 : 1.8, 6, W * 0.86, dark));
    parts.push(block(x, -1.2, 0, old ? 4 : 2.6, 0.7, W * 0.92, stone));
    if (old)
      for (const s of [-1, 1]) {
        const c = new THREE.CylinderGeometry(1.7, 1.7, 5.4, 8);
        c.deleteAttribute('uv');
        c.translate(x, -4.2, s * W * 0.43);
        parts.push(tinted(c, dark));
      }
  }
  const g = new THREE.Group();
  const body = new THREE.Mesh(mergeGeometries(parts), plain());
  body.castShadow = body.receiveShadow = true;
  g.add(body);
  const top = new THREE.PlaneGeometry(L, W - 3.4, 1, 1);
  top.rotateX(-Math.PI / 2);
  top.translate(0, 0.02, 0);
  const tm = new THREE.MeshStandardNodeMaterial();
  const pool = Fn(() => smoothstep(0.3, 0.6, fbm(positionWorld.xz.mul(0.21).add(3.3))))();
  tm.colorNode = Fn(() => {
    const p = positionWorld.xz;
    const across = varying(attribute<'vec3'>('position', 'vec3'));
    const c = color(0x434448)
      .mul(fbm(p.mul(0.9)).mul(0.14).add(1))
      .toVar();
    const dash = smoothstep(0.1, 0.06, across.z.abs()).mul(
      across.x.mul(0.133).fract().lessThan(0.4).select(1, 0),
    );
    c.assign(mix(c, color(0xa5a39a), dash.mul(old ? 0 : 0.7)));
    c.assign(mix(c, color(0x55493a), smoothstep(0.1, 0.8, fbm(p.mul(0.16))).mul(0.5)));
    return c.mul(pool.mul(0.4).oneMinus());
  })();
  tm.roughnessNode = mix(float(0.66), float(0.13), pool);
  const road = new THREE.Mesh(top, tm);
  road.receiveShadow = true;
  g.add(road);
  g.position.set(b.x, b.deck, b.z);
  g.rotation.y = -Math.atan2(b.s, b.c);
  return g;
}
