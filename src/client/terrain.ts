import { weathered, weatheredRoughness } from './weather';
import * as THREE from 'three/webgpu';
import {
  attribute,
  cameraViewMatrix,
  color,
  dot,
  float,
  floor,
  fract,
  hash,
  instanceIndex,
  mix,
  mod,
  normalWorld,
  positionView,
  positionWorld,
  smoothstep,
  step,
  texture,
  time,
  vec2,
  vec3,
} from 'three/tsl';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { fromFx } from '../sim/fixed';
import {
  CLASS_VEHICLE,
  MAP_CELLS,
  MAP_SIZE,
  MAX_STRUCTS,
  S_BRIDGE,
  T_CLIFF,
  T_FOREST,
  T_OPEN,
  T_WATER,
  WATER_LEVEL,
  type GameMap,
} from '../sim/map';
import { SHAPE } from '../sim/heartland';
import type { Fog } from './fog';
import { Land, type Prop } from './land';
import { HK_POOL, hkCells } from '../sim/kowloon';
import type { Look } from './look';
import {
  HeartlandLand,
  Relief,
  Woods,
  farCountry,
  heartlandGround,
  heartlandGroundLow,
  ponds,
  railway,
} from './heartland';

// Draws the sim's map (src/sim/map.ts): the ground mesh, a water surface, and instanced
// trees on forest cells. Heights are the sim's integers as floats. The ground is one
// material that blends four surfaces (grass, earth, rock, asphalt) by weights stored in
// the vertices, plus a texture of wear that the battle writes into as it goes.

const GRID = MAP_CELLS;
const CELL = MAP_SIZE / GRID;
const VERTS = GRID + 1;
// Cells per side of one tree batch (256 m), so off-screen forest is culled. Each batch is a
// draw call, two with shadows: 128 m squares made 128 of them.
const TREE_CHUNK = 64;
const TREES_PER_CELL = 2;
/** Texels per side of the wear texture: one every 2 world units. */
const WEAR = MAP_SIZE / 2;
const WEAR_SCALE = WEAR / MAP_SIZE;

function hash2(x: number, y: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

function paint(g: THREE.BufferGeometry, y: number, colour: number): THREE.BufferGeometry {
  g.translate(0, y, 0);
  g.deleteAttribute('uv');
  const c = new THREE.Color(colour);
  const n = g.getAttribute('position').count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(colors, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

/**
 * Light a crown as one mass of leaves and not as a few balls (Revolution II): every vertex
 * above `from` takes a normal that points out from the middle of the crown and a good way
 * up, so the top catches the sun, the flanks fall away softly and no facet shows. Its
 * colour runs from dark under the crown to light on top, with a little of its own in each.
 */
export function crown(g: THREE.BufferGeometry, from: number, cy: number, top: number): void {
  g.computeVertexNormals();
  const p = g.getAttribute('position');
  const n = g.getAttribute('normal');
  const c = g.getAttribute('color');
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    if (y < from) continue;
    v.set(p.getX(i), (y - cy) * 1.25, p.getZ(i)).normalize();
    v.y += 0.55;
    v.normalize();
    n.setXYZ(i, v.x, v.y, v.z);
    const t = Math.min(1, Math.max(0, (y - from) / (top - from)));
    const r = Math.hypot(p.getX(i), p.getZ(i));
    // Darker low down and deep inside, lighter where the sky reaches.
    const k =
      (0.5 + 0.62 * t) *
      (0.9 + 0.1 * Math.min(1, r)) *
      (0.97 + 0.06 * hash2(Math.round(p.getX(i) * 91), Math.round(y * 53 + p.getZ(i) * 37)));
    c.setXYZ(i, c.getX(i) * k, c.getY(i) * k, c.getZ(i) * k);
  }
}

/** A spruce about 9 m tall: trunk and four drooping tiers. */
function conifer(): THREE.BufferGeometry {
  const g = mergeGeometries([
    paint(new THREE.CylinderGeometry(0.12, 0.24, 2.4, 5, 1, true), 1.2, 0x3f3428),
    paint(new THREE.ConeGeometry(2.0, 3.6, 7, 1, true), 3.1, 0x2f4428),
    paint(new THREE.ConeGeometry(1.5, 3.3, 7, 1, true), 5.2, 0x364b2d),
    paint(new THREE.ConeGeometry(0.9, 3.0, 6, 1, true), 7.2, 0x425738),
  ]);
  crown(g, 1.45, 3.5, 8.8);
  return g;
}

/** A broadleaf tree about 8 m tall: a trunk under a broad, lumpy crown. */
function broadleaf(fine = false): THREE.BufferGeometry {
  const blob = (r: number, x: number, y: number, z: number, colour: number) => {
    // Seen from close, the two big lumps that make the outline are rounder.
    const detail = fine && r > 1.58 ? 1 : 0;
    // Indexed, like the trunk it is merged with.
    const g = mergeVertices(new THREE.IcosahedronGeometry(r, detail));
    g.deleteAttribute('normal');
    g.deleteAttribute('uv');
    // A crown is lumpy, not a ball.
    const q = g.getAttribute('position');
    for (let i = 0; i < q.count; i++) {
      const jag =
        Math.sin(q.getX(i) * 51.3 + q.getY(i) * 17.7 + q.getZ(i) * 93.1 + r * 7) * 43758.5;
      const k =
        1 +
        0.2 * Math.sin(q.getX(i) * 5.1 + q.getY(i) * 3.3 + q.getZ(i) * 4.7 + x * 3) +
        (detail ? 0.16 * (jag - Math.floor(jag) - 0.5) : 0);
      q.setXYZ(i, q.getX(i) * k, q.getY(i) * k, q.getZ(i) * k);
    }
    g.scale(1, 0.78, 1);
    g.translate(x, 0, z);
    return paint(g, y, colour);
  };
  const withNormals = (part: THREE.BufferGeometry) => {
    part.computeVertexNormals();
    return part;
  };
  const g = mergeGeometries(
    [
      paint(new THREE.CylinderGeometry(0.16, 0.3, 3.0, 5, 1, true), 1.5, 0x3a3026),
      blob(2.2, 0, 4.6, 0, 0x3b4b27),
      blob(1.6, 1.4, 5.3, 0.7, 0x405029),
      blob(1.55, -1.3, 4.9, -0.9, 0x374625),
      blob(1.45, 0.3, 6.2, -0.7, 0x44552b),
    ].map(withNormals),
  );
  crown(g, 3.05, 4.6, 7.4);
  return g;
}

export class Terrain {
  readonly mesh: THREE.Object3D;
  readonly water: THREE.Mesh;
  readonly trees = new THREE.Group();
  private readonly heights = new Float32Array(VERTS * VERTS);
  /** Per structure: 1 while it is a standing bridge, whose deck units then stand on. */
  readonly bridgeUp = new Uint8Array(MAX_STRUCTS);
  /** How worn the ground is, 0..255 per texel: tracks, churned mud, shell-torn earth. */
  private readonly wear = new Uint8Array(WEAR * WEAR);
  private readonly wearTexture: THREE.DataTexture;
  private wearDirty = false;
  private wearAge = 0;
  /** Fields, roads and yards, and the small things that stand on them (rich looks only). */
  readonly land: { readonly props: Prop[] } | null;
  /** Set on the map of a real place, which is drawn by heartland.ts. */
  private relief: Relief | null = null;
  private woods: Woods | null = null;

  constructor(
    readonly map: GameMap,
    private readonly fog: Fog,
    private readonly look: Look,
  ) {
    const shadows = look.shadows;
    for (let k = 0; k < VERTS * VERTS; k++) this.heights[k] = fromFx(map.heights[k]);
    this.wearTexture = new THREE.DataTexture(this.wear, WEAR, WEAR, THREE.RedFormat);
    this.wearTexture.magFilter = this.wearTexture.minFilter = THREE.LinearFilter;
    this.water = new THREE.Mesh(
      new THREE.PlaneGeometry(MAP_SIZE, MAP_SIZE).rotateX(-Math.PI / 2),
      this.waterMaterial(),
    );
    this.water.position.set(MAP_SIZE / 2, fromFx(WATER_LEVEL), MAP_SIZE / 2);
    this.water.receiveShadow = shadows;
    if (map.layout === 'heartland') {
      this.wearTexture.needsUpdate = true;
      const land = new HeartlandLand(map);
      this.land = land;
      this.mesh = this.buildHeartland(land, shadows);
      return;
    }
    const land = look.rich ? new Land(map, this.heights, 4096) : null;
    this.land = land;
    this.layTracks(land);
    land?.finish();
    this.wearTexture.needsUpdate = true;

    const positions = new Float32Array(VERTS * VERTS * 3);
    const colors = new Float32Array(VERTS * VERTS * 3);
    // Per vertex: how much of it is earth, rock, asphalt, and how wet it is.
    const splat = new Float32Array(VERTS * VERTS * 4);
    const low = new THREE.Color(look.rich ? 0x42552f : 0x4b5a39);
    const mid = new THREE.Color(look.rich ? 0x586a39 : 0x6a7549);
    const high = new THREE.Color(look.rich ? 0x7a7c4e : 0x8b8863);
    // Packed earth in the settlements, a paved road along the main street onto the bridge.
    const built = (i: number, j: number) => {
      if (map.streets.length > 0) {
        // The city: its streets are cells of the map.
        const r = i < GRID && j < GRID ? map.road[j * GRID + i] : 0;
        return r === 1 ? 2 : r;
      }
      let n = 0;
      for (let t = 0; t < map.townCount; t++) {
        const dx = i * CELL - map.townX[t] / 1024;
        const dz = j * CELL - map.townY[t] / 1024;
        const r = map.townR[t] / 1024 - 10;
        if (Math.abs(dz) < 7 && Math.abs(dx) < r + 22) return 2;
        if (Math.abs(dx) < r && Math.abs(dz) < r) n = 1;
      }
      return n;
    };
    const floor = new THREE.Color(0x374029);
    const c = new THREE.Color();
    const typeAt = (i: number, j: number) =>
      i < 0 || j < 0 || i >= GRID || j >= GRID ? T_OPEN : map.type[j * GRID + i];
    const water = fromFx(WATER_LEVEL);
    for (let j = 0; j < VERTS; j++) {
      for (let i = 0; i < VERTS; i++) {
        const k = j * VERTS + i;
        const h = this.heights[k];
        positions[3 * k] = i * CELL;
        positions[3 * k + 1] = h;
        positions[3 * k + 2] = j * CELL;
        // A vertex takes its surface from the four cells that share it.
        let cliff = 0;
        let forest = 0;
        let wet = 0;
        for (let q = 0; q < 4; q++) {
          const t = typeAt(i - (q & 1), j - (q >> 1));
          if (t === T_CLIFF) cliff++;
          else if (t === T_FOREST) forest++;
          else if (t === T_WATER) wet++;
        }
        const t = THREE.MathUtils.clamp((h + 2) / 14, 0, 1);
        if (t < 0.5) c.copy(low).lerp(mid, t * 2);
        else c.copy(mid).lerp(high, (t - 0.5) * 2);
        if (forest > 0) c.lerp(floor, forest / 4);
        const speckle = 0.94 + 0.12 * hash2(i * 7 + 3, j * 13 + 5);
        colors[3 * k] = c.r * speckle;
        colors[3 * k + 1] = c.g * speckle;
        colors[3 * k + 2] = c.b * speckle;
        // With the rich look the streets and yards are drawn by `Land`, much more finely.
        const town = h > 0.2 && !look.rich ? built(i, j) : 0;
        // Bare earth: yards, the river banks and bed, a little under the trees.
        let earth = town === 1 ? 0.5 : 0;
        earth = Math.max(earth, THREE.MathUtils.clamp((0.75 - h) / 0.9, 0, 1), wet / 4);
        earth = Math.max(earth, forest * 0.09);
        splat[4 * k] = earth;
        splat[4 * k + 1] = Math.min(1, cliff / 2);
        splat[4 * k + 2] = town === 2 ? 1 : 0;
        splat[4 * k + 3] = THREE.MathUtils.clamp((water + 0.75 - h) / 0.9, 0, 1);
      }
    }
    const indices = new Uint32Array(GRID * GRID * 6);
    let q = 0;
    for (let j = 0; j < GRID; j++) {
      for (let i = 0; i < GRID; i++) {
        const a = j * VERTS + i;
        const b = a + 1;
        const d = a + VERTS;
        const e = d + 1;
        indices[q++] = a;
        indices[q++] = d;
        indices[q++] = b;
        indices[q++] = b;
        indices[q++] = d;
        indices[q++] = e;
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.setAttribute('splat', new THREE.BufferAttribute(splat, 4));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    geometry.computeVertexNormals();
    this.mesh = new THREE.Mesh(geometry, this.groundMaterial(land));
    this.mesh.matrixAutoUpdate = false;
    this.mesh.receiveShadow = shadows;

    this.buildTrees(shadows);
    this.mesh.add(this.surround());
  }

  /** The map of a real place: relief in squares, painted land, ponds, rails, the horizon. */
  private buildHeartland(land: HeartlandLand, shadows: boolean): THREE.Object3D {
    const { map, look, fog } = this;
    const wet = new Float32Array(VERTS * VERTS);
    const water = fromFx(WATER_LEVEL);
    for (let j = 0; j < VERTS; j++) {
      for (let i = 0; i < VERTS; i++) {
        let n = 0;
        for (let q = 0; q < 4; q++) {
          const a = i - (q & 1);
          const b = j - (q >> 1);
          if (a >= 0 && b >= 0 && a < GRID && b < GRID && map.type[b * GRID + a] === T_WATER) n++;
        }
        const k = j * VERTS + i;
        const low = THREE.MathUtils.clamp((water + 0.9 - this.heights[k]) / 1.0, 0, 1);
        wet[k] = Math.max(n / 4, low);
      }
    }
    const material = look.rich
      ? heartlandGround(land, this.wearTexture, look, fog)
      : heartlandGroundLow(land, this.wearTexture, fog);
    this.relief = new Relief(this.heights, wet, material, shadows);
    const heightAt = (x: number, z: number) => this.groundAt(x, z);
    const group = this.relief.group;
    group.add(farCountry(this.heights, look, fog));
    group.add(ponds(heightAt, (x, z) => land.piped(x, z), look, fog));
    group.add(railway(heightAt, look, fog));
    const shapes = { spruce: conifer(), leafy: broadleaf(), fine: broadleaf(true) };
    this.woods = new Woods(map, heightAt, shapes, this.treeMaterial(), T_FOREST, look);
    this.trees.add(this.woods.group);
    return group;
  }

  /**
   * The country beyond the edge of the map: four plain sheets of grass at the height of the
   * map's rim, so that the world does not end in a void. Nothing ever goes there.
   */
  private surround(): THREE.Mesh {
    let rim = 0;
    for (let i = 0; i < VERTS; i++) {
      rim += this.heights[i] + this.heights[(VERTS - 1) * VERTS + i];
      rim += this.heights[i * VERTS] + this.heights[i * VERTS + VERTS - 1];
    }
    rim = rim / (4 * VERTS) - 0.4;
    const far = 2600;
    const sheet = (x0: number, z0: number, x1: number, z1: number) => {
      const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2);
      g.translate((x0 + x1) / 2, rim, (z0 + z1) / 2);
      return g;
    };
    const geometry = mergeGeometries([
      sheet(-far, -far, MAP_SIZE + far, 0),
      sheet(-far, MAP_SIZE, MAP_SIZE + far, MAP_SIZE + far),
      sheet(-far, 0, 0, MAP_SIZE),
      sheet(MAP_SIZE, 0, MAP_SIZE + far, MAP_SIZE),
    ]);
    const m = new THREE.MeshLambertNodeMaterial();
    const xz = positionWorld.xz;
    const patches = texture(this.look.tex.noise, xz.div(420)).r.mul(0.5).add(0.72);
    m.colorNode = weathered(color(this.look.rich ? 0x4f6034 : 0x5a6641).mul(patches)).mul(
      this.fog.shade(),
    );
    const mesh = new THREE.Mesh(geometry, m);
    mesh.matrixAutoUpdate = false;
    return mesh;
  }

  /** Everything in the world is darkened by the fog of war texture (and the clouds). */
  private groundMaterial(painted: Land | null): THREE.Material {
    const shade = this.fog.shade();
    const tone = attribute('color', 'vec3');
    const xz = positionWorld.xz;
    const wear = texture(this.wearTexture, xz.div(MAP_SIZE)).r;
    if (!this.look.rich) {
      // Low quality: flat colours, as the game looked before the realism pass.
      const m = new THREE.MeshLambertNodeMaterial();
      const sp = attribute('splat', 'vec4');
      const base = mix(
        mix(mix(tone, color(0x5d5340), sp.x.max(wear)), color(0x5c5850), sp.y),
        color(0x45443f),
        sp.z,
      );
      m.colorNode = weathered(base).mul(shade);
      return m;
    }
    const tex = this.look.tex;
    const sp = attribute('splat', 'vec4');
    const G = texture(tex.grass, xz.div(6.5));
    const D = texture(tex.dirt, xz.div(8.5));
    // Rock is sampled sliding with height, so cliff faces do not smear.
    const R = texture(tex.rock, xz.add(positionWorld.y.mul(0.8)).div(13));
    const P = texture(tex.paved, xz.div(this.look.rich ? 5.5 : 10));
    // Broad patches a field or two across: drier grass, thin soil, bare ground.
    const macro = texture(tex.noise, xz.div(210));
    type F = THREE.Node<'float'>;
    const sharp = (w: F, h: F) => smoothstep(0.38, 0.62, w.add(h.sub(0.5).mul(0.6)));
    const patch = texture(tex.noise, xz.div(47));
    const bare = macro.b.sub(0.63).max(0).mul(1.6).add(patch.g.sub(0.5).mul(0.45));
    const breakUp = D.b.add(float(1).sub(G.b)).mul(0.5);
    const wEarth = sharp(sp.x.add(bare).clamp(0, 1), breakUp);
    // What the battle has churned up lies on top of everything, roads included.
    const wWorn = sharp(wear.mul(1.1).clamp(0, 1), breakUp);
    const wRock = sharp(sp.y, R.b);
    const land = painted!;
    const where = xz.div(MAP_SIZE);
    const field = texture(land.fields, where);
    const mark = texture(land.marks, where);
    // Hard surfaces (streets, yards) take the paving's grain; shade under trees does not.
    const wPaved = smoothstep(0.5, 0.9, mark.a);
    const dry = mix(tone, tone.mul(vec3(1.14, 1.04, 0.8)), macro.g.mul(macro.r).mul(1.8).min(1));
    const grass = dry
      .mul(G.b.mul(0.9).add(0.55))
      .mul(macro.r.mul(0.5).add(patch.r.mul(0.3)).add(0.62));
    // Revolution II: no lawn is one green. Lush and thin patches a few paces across, weedy
    // clumps, and the whole a little less acid under the warm sun.
    const lush = texture(tex.noise, xz.div(23)).g;
    const weeds = texture(tex.noise, xz.div(7.3)).r;
    const meadow0 = grass
      .mul(mix(vec3(0.8, 0.86, 0.66), vec3(1.1, 1.04, 0.98), smoothstep(0.3, 0.7, lush)))
      .mul(weeds.mul(0.55).add(0.72));
    const grey = dot(meadow0, vec3(0.3, 0.6, 0.1));
    const meadow1 = mix(vec3(grey), meadow0, 0.86).mul(vec3(0.93, 0.97, 0.95));
    // Open country is a patchwork even where nobody farms it: stands of long dark grass,
    // stretches gone to straw, and drifts of flowers, cream here and yellow there, that
    // show as single specks from close and as a faint wash from high up.
    const tall = smoothstep(0.5, 0.66, texture(tex.noise, xz.div(97).add(0.23)).r);
    const straw = smoothstep(0.56, 0.74, texture(tex.noise, xz.div(163).add(0.61)).g).mul(
      float(1).sub(tall),
    );
    const meadow2 = mix(
      meadow1.mul(mix(vec3(1.14, 1.13, 1.08), vec3(0.9, 0.96, 0.78), tall)),
      vec3(0.47, 0.43, 0.25).mul(G.b.mul(0.8).add(0.6)),
      straw.mul(0.55),
    );
    const drift = smoothstep(0.55, 0.7, texture(tex.noise, xz.div(71).add(0.4)).b);
    const speck = smoothstep(0.71, 0.76, texture(tex.noise, xz.div(2.3)).a);
    const petal = mix(
      vec3(0.6, 0.6, 0.47),
      vec3(0.72, 0.56, 0.1),
      step(0.5, texture(tex.noise, xz.div(211).add(0.7)).g),
    );
    const close = float(1).sub(smoothstep(110, 240, positionView.z.negate()));
    const meadow = mix(meadow2, petal, drift.mul(mix(float(0.07), speck.mul(0.5), close)));
    // Wet earth is darker; so is earth that tracks have churned.
    const damp = sp.w.max(wear.mul(0.6));
    const wEarthAll = wEarth.max(wWorn);
    const earth = color(0x574f43)
      .mul(D.b.mul(0.9).add(0.55))
      .mul(mix(float(1), float(0.55), damp));
    const rock = color(0x6d675d).mul(R.b.mul(0.9).add(0.55));
    // Fields lie in the grass , streets on it all.
    const sown = mix(meadow, field.rgb.mul(G.b.mul(0.7).add(0.68)), field.a);
    const natural = mix(mix(sown, earth, wEarth), rock, wRock);
    // Paving (Revolution II): slabs laid in bond, each its own shade, with dark joints. Too
    // fine for the painted picture, so it is drawn here, and fades out before it could
    // shimmer from high up. Asphalt, kerbs and paint are told from paving by how light they are.
    const lum = dot(mark.rgb, vec3(0.3, 0.6, 0.1));
    const isPave = smoothstep(0.125, 0.165, lum)
      .mul(float(1).sub(smoothstep(0.3, 0.34, lum)))
      .mul(wPaved);
    const sv = xz.y.div(0.62);
    const row = floor(sv);
    const su = xz.x.div(0.94).add(mod(row, 2).mul(0.5));
    const edge = (f: F) => smoothstep(0.0, 0.06, f).mul(float(1).sub(smoothstep(0.94, 1.0, f)));
    const joint = float(1).sub(edge(fract(su)).mul(edge(fract(sv))));
    const slab = hash(floor(su).add(row.mul(57.31)))
      .mul(0.16)
      .add(0.92);
    const near = float(1).sub(smoothstep(70, 170, positionView.z.negate()));
    const paving = mix(float(1), slab.mul(float(1).sub(joint.mul(0.26))), isPave.mul(near));
    const made = mix(
      natural,
      mark.rgb.mul(mix(float(1), P.b.mul(0.7).add(0.65), wPaved)).mul(paving),
      mark.a,
    );
    const albedo = mix(made, earth, wWorn);
    const detail = mix(mix(mix(mix(G, D, wEarth), R, wRock), P, wPaved), D, wWorn);
    const m = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
    // Snow lies thin where wheels and boots have been, and on the streets.
    m.colorNode = weathered(albedo, wWorn.max(wPaved)).mul(shade);
    m.roughnessNode = weatheredRoughness(detail.a.sub(damp.mul(wEarthAll).mul(0.3)).clamp(0.25, 1));
    // The texture's slopes tilt the surface normal: its u runs east, its v south.
    const tilt = detail.xy.mul(2).sub(1);
    const n = normalWorld.add(vec3(tilt.x, 0, tilt.y).mul(0.9)).normalize();
    m.normalNode = cameraViewMatrix.transformDirection(n);
    return m;
  }

  private waterMaterial(): THREE.Material {
    const shade = this.fog.shade();
    if (!this.look.rich) {
      const flat = new THREE.MeshStandardNodeMaterial({
        roughness: 0.18,
        metalness: 0,
        transparent: true,
        opacity: 0.8,
      });
      flat.colorNode = color(0x2c4347).mul(shade);
      return flat;
    }
    // The depth of the water under each pixel, from a texture of the ground heights.
    let lo = Infinity;
    let hi = -Infinity;
    for (const h of this.heights) {
      if (h < lo) lo = h;
      if (h > hi) hi = h;
    }
    const px = new Uint8Array(VERTS * VERTS);
    for (let k = 0; k < px.length; k++)
      px[k] = Math.round(((this.heights[k] - lo) / (hi - lo)) * 255);
    const bed = new THREE.DataTexture(px, VERTS, VERTS, THREE.RedFormat);
    bed.magFilter = bed.minFilter = THREE.LinearFilter;
    bed.needsUpdate = true;
    const xz = positionWorld.xz;
    const ground = texture(bed, xz.add(CELL / 2).div(MAP_SIZE + CELL))
      .r.mul(hi - lo)
      .add(lo);
    const depth = float(fromFx(WATER_LEVEL)).sub(ground);
    const tex = this.look.tex;
    // Two layers of ripples sliding over each other, carried south by the current.
    const a = texture(tex.water, xz.div(9).add(vec2(time.mul(0.012), time.mul(0.05))));
    const b = texture(tex.water, xz.div(4.3).add(vec2(time.mul(-0.02), time.mul(0.085))));
    const tilt = a.xy.add(b.xy).sub(1);
    const m = new THREE.MeshStandardNodeMaterial({ metalness: 0, transparent: true });
    const deep = smoothstep(0, 2.2, depth);
    // Silt-laden in the shallows, dark green-brown in the channel, a pale line at the bank.
    // The sky lies on it: more of it where the ripples tilt toward the eye, so the surface
    // moves, and the river reads as water from high above instead of as a dark ditch.
    const sky = this.look.night ? color(0x1a2535) : color(0x8196a3);
    const sheen = a.b.mul(b.b).mul(1.6).add(tilt.x.add(tilt.y).mul(0.35)).clamp(0, 1);
    const body = mix(mix(color(0x4a4d3a), color(0x1c2f34), deep), sky, sheen.mul(0.34).add(0.08));
    const foam = float(1)
      .sub(smoothstep(0.02, 0.16, depth))
      .mul(a.b.add(b.b).mul(0.5).add(0.3));
    const surface = mix(body, color(0xa9ab9c), foam.mul(0.3)).mul(shade);
    const opacity = smoothstep(-0.02, 0.9, depth).mul(0.5).add(0.42).add(foam.mul(0.2)).min(0.94);
    m.colorNode = surface;
    m.opacityNode = opacity;
    m.roughnessNode = float(0.09).add(foam.mul(0.4));
    m.normalNode = cameraViewMatrix.transformDirection(
      vec3(tilt.x.mul(0.33), 1, tilt.y.mul(0.33)).normalize(),
    );
    if (this.map.layout === 'kowloon') {
      // Kowloon's swimming pools: clear water over pale tiles, not the harbour's.
      const cells = hkCells();
      const px = new Uint8Array(GRID * GRID);
      for (let c = 0; c < px.length; c++) px[c] = cells[c] === HK_POOL ? 255 : 0;
      const pools = new THREE.DataTexture(px, GRID, GRID, THREE.RedFormat);
      pools.magFilter = pools.minFilter = THREE.LinearFilter;
      pools.needsUpdate = true;
      const pool = texture(pools, xz.div(MAP_SIZE)).r;
      m.colorNode = mix(
        surface,
        mix(color(0x86cfd6), sky, sheen.mul(0.3)).mul(shade),
        pool.mul(0.9),
      );
      m.opacityNode = mix(opacity, float(0.5), pool);
    }
    return m;
  }

  /**
   * Cart tracks from each headquarters to the settlements on its bank, worn into the ground
   * before the game starts. Cosmetic: they follow the easy ground but give no speed.
   */
  private layTracks(land: Land | null): void {
    const map = this.map;
    const pass = map.natural[CLASS_VEHICLE];
    if (!pass || map.startX[0] < 0) return;
    const N = GRID;
    const dist = new Float32Array(N * N);
    const from = new Int32Array(N * N);
    // The city has its roads already.
    if (this.map.streets.length > 0) return;
    for (let side = 0; side < map.startX.length; side++) {
      if (side >= 2 && map.startX[side] < 0) continue;
      const sx = Math.min(N - 1, map.startX[side] + 3);
      const sy = Math.min(N - 1, map.startY[side] + 6);
      const start = sy * N + sx;
      dist.fill(Infinity);
      from.fill(-1);
      dist[start] = 0;
      // Dijkstra over the cells with a binary heap of (distance, cell) pairs.
      const heap: number[] = [0, start];
      const push = (d: number, c: number) => {
        let i = heap.length;
        heap.push(d, c);
        while (i > 0) {
          const p = (((i >> 1) - 1) >> 1) << 1;
          if (heap[p] <= d) break;
          heap[i] = heap[p];
          heap[i + 1] = heap[p + 1];
          i = p;
        }
        heap[i] = d;
        heap[i + 1] = c;
      };
      const pop = () => {
        const c = heap[1];
        const d = heap[heap.length - 2];
        const cell = heap[heap.length - 1];
        heap.length -= 2;
        const n = heap.length;
        if (n > 0) {
          let i = 0;
          for (;;) {
            let k = 2 * i + 2;
            if (k >= n) break;
            if (k + 2 < n && heap[k + 2] < heap[k]) k += 2;
            if (heap[k] >= d) break;
            heap[i] = heap[k];
            heap[i + 1] = heap[k + 1];
            i = k;
          }
          heap[i] = d;
          heap[i + 1] = cell;
        }
        return c;
      };
      while (heap.length > 0) {
        const d0 = heap[0];
        const c = pop();
        if (d0 > dist[c]) continue;
        const cx = c % N;
        const cy = (c - cx) / N;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const x = cx + dx;
            const y = cy + dy;
            if (x < 1 || y < 1 || x >= N - 1 || y >= N - 1) continue;
            const o = y * N + x;
            if (pass[o] === 0) continue;
            // Tracks keep to level ground and wander a little, as real ones do.
            const slope = Math.abs(this.heights[y * VERTS + x] - this.heights[cy * VERTS + cx]);
            const step =
              (dx !== 0 && dy !== 0 ? 1.414 : 1) * (pass[o] + slope * 2.5 + hash2(x, y) * 0.9);
            if (d0 + step < dist[o]) {
              dist[o] = d0 + step;
              from[o] = c;
              push(d0 + step, o);
            }
          }
        }
      }
      for (let t = 0; t < map.townCount; t++) {
        const tx = map.townX[t] / 1024;
        const hq = map.startX[side] * CELL;
        // Only to the settlements nearer this headquarters than the other one.
        const ty0 = map.townY[t] / 1024;
        const near = (k: number) =>
          Math.hypot(tx - map.startX[k] * CELL, ty0 - map.startY[k] * CELL);
        if (near(side) > near(1 - side)) continue;
        // Aim for the outer end of the main street.
        const out = hq < tx ? -1 : 1;
        const ex = Math.round((tx + out * (map.townR[t] / 1024 + 8)) / CELL);
        const ey = Math.round(map.townY[t] / 1024 / CELL);
        let c = Math.min(N - 1, Math.max(0, ey)) * N + Math.min(N - 1, Math.max(0, ex));
        if (!Number.isFinite(dist[c])) continue;
        const pts: number[] = [];
        for (let guard = 0; c >= 0 && guard < 4000; guard++) {
          if (guard % 3 === 0 || from[c] < 0)
            pts.push(((c % N) + 0.5) * CELL, (Math.floor(c / N) + 0.5) * CELL);
          c = from[c];
        }
        const line = smoothLine(smoothLine(pts));
        this.strokeTrack(line);
        land?.road(line);
      }
    }
  }

  private strokeTrack(pts: number[]): void {
    for (let k = 0; k + 3 < pts.length; k += 2) {
      const len = Math.hypot(pts[k + 2] - pts[k], pts[k + 3] - pts[k + 1]);
      const steps = Math.max(1, Math.ceil(len));
      for (let s = 0; s < steps; s++) {
        const f = s / steps;
        this.stamp(
          pts[k] + (pts[k + 2] - pts[k]) * f,
          pts[k + 1] + (pts[k + 3] - pts[k + 1]) * f,
          1.5,
          this.land ? 26 : 70,
          this.land ? 90 : 175,
        );
      }
    }
  }

  /**
   * Wear the ground around world point (x, z): `amount` (of 255) is added at the centre,
   * fading to nothing at `radius`, and never beyond `cap`.
   */
  stamp(x: number, z: number, radius: number, amount: number, cap = 255): void {
    const r = radius * WEAR_SCALE;
    const cx = x * WEAR_SCALE - 0.5;
    const cy = z * WEAR_SCALE - 0.5;
    const x0 = Math.max(0, Math.floor(cx - r));
    const x1 = Math.min(WEAR - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r));
    const y1 = Math.min(WEAR - 1, Math.ceil(cy + r));
    const wear = this.wear;
    for (let y = y0; y <= y1; y++) {
      for (let xx = x0; xx <= x1; xx++) {
        const d = Math.hypot(xx - cx, y - cy) / (r + 0.5);
        if (d >= 1) continue;
        const k = y * WEAR + xx;
        if (wear[k] >= cap) continue;
        wear[k] = Math.min(cap, wear[k] + amount * (1 - d * d));
        this.wearDirty = true;
      }
    }
  }

  /** Send the wear to the graphics card, at most twice a second. */
  update(dt: number): void {
    this.wearAge += dt;
    if (!this.wearDirty || this.wearAge < 0.5) return;
    this.wearAge = 0;
    this.wearDirty = false;
    this.wearTexture.needsUpdate = true;
  }

  /** Where the trees of each forest cell are: the mesh and the first of its instances. */
  private readonly treeAt = new Map<number, { mesh: THREE.InstancedMesh; at: number }>();

  /** Engineers felled the trees on `cell`: they are gone from the picture. */
  fell(cell: number): void {
    this.woods?.fell(cell);
    const rec = this.treeAt.get(cell);
    if (!rec) return;
    this.treeAt.delete(cell);
    const none = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let k = 0; k < TREES_PER_CELL; k++) rec.mesh.setMatrixAt(rec.at + k, none);
    rec.mesh.instanceMatrix.needsUpdate = true;
  }

  /** Each batch of broadleaf trees and the middle of its ground, for `treeDetail`. */
  private readonly leafy: { mesh: THREE.InstancedMesh; x: number; z: number; fine: boolean }[] = [];
  private leafShapes: [THREE.BufferGeometry, THREE.BufferGeometry] | null = null;

  /**
   * Broadleaf crowns near the camera are drawn rounder (four times the faces); from further
   * off the plain ones look the same. `x, y, z` is where the camera is.
   */
  treeDetail(x: number, y: number, z: number): void {
    this.relief?.detail(x, y, z);
    this.woods?.detail(x, y, z, this.look.rich);
    if (!this.leafShapes || !this.look.rich) return;
    for (const b of this.leafy) {
      // To the nearest edge of the batch's square of ground.
      const half = (TREE_CHUNK * CELL) / 2;
      const d = Math.hypot(
        Math.max(0, Math.abs(b.x - x) - half),
        y,
        Math.max(0, Math.abs(b.z - z) - half),
      );
      const fine = b.fine ? d < 150 : d < 130;
      if (fine === b.fine) continue;
      b.fine = fine;
      b.mesh.geometry = this.leafShapes[fine ? 1 : 0];
    }
  }

  private treeMaterial(): THREE.Material {
    // Trees are many and small on screen: the cheap lighting model is enough for them.
    const material = new THREE.MeshLambertNodeMaterial();
    // No two trees quite the same green: some darker, some turning toward olive. And within
    // a crown, clumps of leaves in light and in shade (a mottle the size of a branch).
    const tone = hash(instanceIndex);
    const vary = tone.mul(0.32).add(0.7);
    const olive = mix(vec3(1, 1, 1), vec3(1.16, 1.02, 0.72), hash(instanceIndex.add(7919)).pow(3));
    let leaves: THREE.Node<'vec3'> = attribute('color', 'vec3').mul(vary).mul(olive);
    if (this.look.rich) {
      const clump = texture(
        this.look.tex.noise,
        positionWorld.xz.add(positionWorld.y.mul(0.7)).div(5.5),
      ).g;
      // And leaves within the clump: a fine speckle, so no face of a crown is one flat green.
      const twigs = texture(this.look.tex.noise, positionWorld.xz.add(positionWorld.y).div(1.15)).a;
      leaves = leaves.mul(clump.mul(0.7).add(0.68)).mul(twigs.mul(0.5).add(0.76));
    }
    material.colorNode = weathered(leaves).mul(this.fog.shade());
    // Shadows are looked up a step outside the crown (see clutter.ts): no facets in shade.
    material.receivedShadowPositionNode = positionWorld.add(normalWorld.mul(3.4));
    return material;
  }

  private buildTrees(shadows: boolean): void {
    const kinds = [conifer(), broadleaf()];
    this.leafShapes = [kinds[1], broadleaf(true)];
    const material = this.treeMaterial();
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const p = new THREE.Vector3();
    const scale = new THREE.Vector3();
    for (let cj = 0; cj < GRID; cj += TREE_CHUNK) {
      for (let ci = 0; ci < GRID; ci += TREE_CHUNK) {
        // Broadleaf woods on the low ground and by the water, spruce higher up.
        const cells: number[][] = [[], []];
        for (let j = cj; j < cj + TREE_CHUNK; j++) {
          for (let i = ci; i < ci + TREE_CHUNK; i++) {
            if (this.map.type[j * GRID + i] !== T_FOREST) continue;
            const h = this.heights[j * VERTS + i];
            // Kowloon's woods are subtropical: banyans and camphors, never a spruce.
            const leafy =
              this.map.layout === 'kowloon' ||
              h + (hash2(i >> 3, j >> 3) - 0.5) * 6 + (hash2(i, j) - 0.5) * 3 < 4.2;
            cells[leafy ? 1 : 0].push(j * GRID + i);
          }
        }
        for (let kind = 0; kind < 2; kind++) {
          if (cells[kind].length === 0) continue;
          const mesh = new THREE.InstancedMesh(
            kinds[kind],
            material,
            cells[kind].length * TREES_PER_CELL,
          );
          let n = 0;
          for (const cell of cells[kind]) {
            this.treeAt.set(cell, { mesh, at: n });
            const i = cell % GRID;
            const j = (cell - i) / GRID;
            for (let k = 0; k < TREES_PER_CELL; k++) {
              const x = (i + 0.1 + 0.8 * hash2(cell * 3 + k, 11)) * CELL;
              const z = (j + 0.1 + 0.8 * hash2(cell * 3 + k, 29)) * CELL;
              const s = 0.7 + 0.55 * hash2(cell * 3 + k, 47);
              p.set(x, this.heightAt(x, z) - 0.05, z);
              q.setFromAxisAngle(up, hash2(cell * 3 + k, 61) * Math.PI * 2);
              scale.set(s, s * (0.9 + 0.3 * hash2(cell * 3 + k, 83)), s);
              mesh.setMatrixAt(n++, m.compose(p, q, scale));
            }
          }
          mesh.computeBoundingSphere();
          mesh.matrixAutoUpdate = false;
          mesh.castShadow = shadows;
          mesh.receiveShadow = shadows && this.look.rich;
          this.trees.add(mesh);
          if (kind === 1) {
            const half = (TREE_CHUNK * CELL) / 2;
            this.leafy.push({ mesh, x: ci * CELL + half, z: cj * CELL + half, fine: false });
          }
        }
      }
    }
  }

  /** Bilinear terrain height at world (x, z). */
  heightAt(x: number, z: number): number {
    const gx = Math.min(Math.max(x / CELL, 0), GRID - 0.0001);
    const gz = Math.min(Math.max(z / CELL, 0), GRID - 0.0001);
    const i = Math.floor(gx);
    const j = Math.floor(gz);
    const s = this.map.structAt[j * GRID + i];
    if (s >= 0 && this.bridgeUp[s] === 1) {
      const m = this.map;
      const q = m.shapes;
      if (q) {
        const turn = (q[s * SHAPE + 4] / 1024) * Math.PI;
        const u =
          (x - q[s * SHAPE] / 8) * Math.cos(turn) + (z - q[s * SHAPE + 1] / 8) * Math.sin(turn);
        const half = q[s * SHAPE + 2] / 16;
        return m.sBase[s] / 1024 + this.deckSlope(s) * Math.min(half, Math.max(-half, u));
      }
      const t = Math.min(Math.max((gx - m.sX[s]) / m.sW[s], 0), 1);
      return (m.sBase[s] + (m.sEast[s] - m.sBase[s]) * t) / 1024;
    }
    return this.groundAt(x, z);
  }

  /**
   * How the deck of a surveyed bridge rises along its length `s`, from the lengths before
   * and after it (they follow each other in the list of structures).
   */
  deckSlope(s: number): number {
    const m = this.map;
    const q = m.shapes;
    if (!q) return 0;
    const same = (a: number) =>
      a >= 0 &&
      a < m.structCount &&
      m.sKind[a] === S_BRIDGE &&
      q[a * SHAPE + 4] === q[s * SHAPE + 4] &&
      Math.hypot(q[a * SHAPE] - q[s * SHAPE], q[a * SHAPE + 1] - q[s * SHAPE + 1]) < 8 * 16;
    const a = same(s - 1) ? s - 1 : s;
    const b = same(s + 1) ? s + 1 : s;
    if (a === b) return 0;
    const turn = (q[s * SHAPE + 4] / 1024) * Math.PI;
    const run =
      ((q[b * SHAPE] - q[a * SHAPE]) * Math.cos(turn) +
        (q[b * SHAPE + 1] - q[a * SHAPE + 1]) * Math.sin(turn)) /
      8;
    return (m.sBase[b] - m.sBase[a]) / 1024 / run;
  }

  /** The height of the ground alone, whatever bridge stands over it. */
  groundAt(x: number, z: number): number {
    const gx = Math.min(Math.max(x / CELL, 0), GRID - 0.0001);
    const gz = Math.min(Math.max(z / CELL, 0), GRID - 0.0001);
    const i = Math.floor(gx);
    const j = Math.floor(gz);
    const fx = gx - i;
    const fz = gz - j;
    const k = j * VERTS + i;
    const h = this.heights;
    const top = h[k] + (h[k + 1] - h[k]) * fx;
    const bottom = h[k + VERTS] + (h[k + VERTS + 1] - h[k + VERTS]) * fx;
    return top + (bottom - top) * fz;
  }

  /** Where a ray hits the ground, or null if it leaves the map. Ray-marches the heightfield. */
  raycast(origin: THREE.Vector3, dir: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 | null {
    if (dir.y >= -1e-4) return null;
    const maxT = (origin.y + 40) / -dir.y;
    const stepT = 2;
    let prevT = 0;
    for (let t = 0; t <= maxT; t += stepT) {
      const y = origin.y + dir.y * t;
      if (y <= this.heightAt(origin.x + dir.x * t, origin.z + dir.z * t)) {
        let lo = prevT;
        let hi = t;
        for (let k = 0; k < 12; k++) {
          const m = (lo + hi) / 2;
          const my = origin.y + dir.y * m;
          if (my <= this.heightAt(origin.x + dir.x * m, origin.z + dir.z * m)) hi = m;
          else lo = m;
        }
        out.copy(dir).multiplyScalar(hi).add(origin);
        if (out.x < 0 || out.z < 0 || out.x > MAP_SIZE || out.z > MAP_SIZE) return null;
        return out;
      }
      prevT = t;
    }
    return null;
  }
}

/** One pass of corner cutting over a line of (x, z) pairs: rounds the bends. */
function smoothLine(pts: number[]): number[] {
  if (pts.length < 6) return pts;
  const out = [pts[0], pts[1]];
  for (let k = 0; k + 3 < pts.length; k += 2) {
    out.push(
      pts[k] * 0.75 + pts[k + 2] * 0.25,
      pts[k + 1] * 0.75 + pts[k + 3] * 0.25,
      pts[k] * 0.25 + pts[k + 2] * 0.75,
      pts[k + 1] * 0.25 + pts[k + 3] * 0.75,
    );
  }
  out.push(pts[pts.length - 2], pts[pts.length - 1]);
  return out;
}
