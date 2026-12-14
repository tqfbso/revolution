// The field battle's grey-box world: the ground coloured by what grows on it, hedges, walls,
// woods, the orchard, the farm and the hamlet. No art pass: shapes and values that read at a
// kilometre and at the feet of a squad. Simulation x (east), y (north) are three's x and -z.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Merge parts whether or not they are indexed. */
function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  return mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)));
}
import {
  CELL,
  type FieldMap,
  groundAt,
  HALF,
  N,
  T_BUILDING,
  T_CROP,
  T_HEDGE,
  T_ORCHARD,
  T_ROAD,
  T_WALL,
  T_WOOD,
} from '../sim/field/map';

/** ground height in metres at sim metres (x, y) */
export function heightAt(map: FieldMap, x: number, y: number): number {
  return groundAt(map, Math.round(x * 1000), Math.round(y * 1000)) / 1000;
}

export interface World {
  group: THREE.Group;
  ground: THREE.Mesh;
  /** roofs by building index, hidden when your men are inside */
  roofs: THREE.Object3D[];
}

function rand(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

const GRASS = new THREE.Color(0x6f7650);
const CROP = new THREE.Color(0x9d9360);
const ROAD = new THREE.Color(0x8a8172);
const WOODFLOOR = new THREE.Color(0x46482f);
const ORCHARD = new THREE.Color(0x667046);
const HEDGEFOOT = new THREE.Color(0x4f5a35);
const YARD = new THREE.Color(0x8b8473);

export function buildWorld(map: FieldMap): World {
  const group = new THREE.Group();
  const roofs: THREE.Object3D[] = [];

  // ---- ground: a vertex per 5 m, coloured by cell, with a little variation per field ----
  const seg = N; // 240 segments, 241 vertices a side
  const geo = new THREE.PlaneGeometry((2 * HALF) / 1000, (2 * HALF) / 1000, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const r = rand(7);
  const c = new THREE.Color();
  for (let k = 0; k < pos.count; k++) {
    const x = pos.getX(k);
    const y = -pos.getZ(k);
    pos.setY(k, heightAt(map, x, y));
    const i = Math.min(N - 1, Math.max(0, Math.floor((x * 1000 + HALF) / CELL)));
    const j = Math.min(N - 1, Math.max(0, Math.floor((y * 1000 + HALF) / CELL)));
    const t = map.type[j * N + i];
    if (t === T_CROP) {
      c.copy(CROP);
      // furrows
      const stripe = Math.floor(x / 3) % 2 === 0 ? 0.94 : 1.04;
      c.multiplyScalar(stripe);
    } else if (t === T_ROAD) c.copy(ROAD);
    else if (t === T_WOOD) c.copy(WOODFLOOR);
    else if (t === T_ORCHARD) c.copy(ORCHARD);
    else if (t === T_HEDGE) c.copy(HEDGEFOOT);
    else if (t === T_BUILDING || t === T_WALL) c.copy(YARD);
    else {
      c.copy(GRASS);
      // each field a slightly different green
      const f = Math.floor((x + 600) / 160) * 7 + Math.floor((y + 600) / 140) * 13;
      c.offsetHSL(((f % 5) - 2) * 0.006, ((f % 3) - 1) * 0.03, ((f % 4) - 1.5) * 0.012);
    }
    c.offsetHSL(0, 0, (r() - 0.5) * 0.025);
    colors[k * 3] = c.r;
    colors[k * 3 + 1] = c.g;
    colors[k * 3 + 2] = c.b;
  }
  // the yard inside the farm walls is beaten earth
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const ground = new THREE.Mesh(
    geo,
    new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.95 }),
  );
  ground.receiveShadow = true;
  ground.name = 'ground';
  group.add(ground);

  // the country goes on past the map's edge
  const skirt = new THREE.Mesh(
    new THREE.RingGeometry(840, 5000, 4, 1, Math.PI / 4).rotateX(-Math.PI / 2),
    new THREE.MeshStandardNodeMaterial({ color: GRASS.clone().multiplyScalar(0.92), roughness: 1 }),
  );
  skirt.position.y = -1;
  group.add(skirt);
  const apron = new THREE.Mesh(
    new THREE.PlaneGeometry(1700, 1700).rotateX(-Math.PI / 2),
    new THREE.MeshStandardNodeMaterial({ color: GRASS.clone().multiplyScalar(0.92), roughness: 1 }),
  );
  apron.position.y = -1.5;
  group.add(apron);

  // ---- hedges and walls: boxes along their lines ----
  const strip = (pts: number[], width: number, height: number, color: number, jitter: number) => {
    const parts: THREE.BufferGeometry[] = [];
    const rr = rand(pts.length * 31 + Math.round(pts[0]));
    for (let k = 0; k + 3 < pts.length; k += 2) {
      const ax = pts[k] / 1000;
      const ay = pts[k + 1] / 1000;
      const bx = pts[k + 2] / 1000;
      const by = pts[k + 3] / 1000;
      const len = Math.hypot(bx - ax, by - ay);
      const pieces = Math.max(1, Math.round(len / 6));
      for (let p = 0; p < pieces; p++) {
        const t0 = p / pieces;
        const t1 = (p + 1) / pieces;
        const mx = ax + (bx - ax) * (t0 + t1) * 0.5;
        const my = ay + (by - ay) * (t0 + t1) * 0.5;
        const h = height * (1 + (rr() - 0.5) * jitter);
        const w = width * (1 + (rr() - 0.5) * jitter);
        const box = new THREE.BoxGeometry(len / pieces + (jitter ? 0.6 : 0.02), h, w);
        box.rotateY(Math.atan2(by - ay, bx - ax));
        box.translate(mx, heightAt(map, mx, my) + h / 2 - 0.1, -my);
        parts.push(box);
      }
    }
    const merged = mergeGeometries(parts);
    const mesh = new THREE.Mesh(
      merged,
      new THREE.MeshStandardNodeMaterial({ color, roughness: 0.95 }),
    );
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  };
  for (const h of map.hedges) group.add(strip(h.pts, 1.8, 2.6, 0x3e4a2a, 0.35));
  for (const w of map.walls) group.add(strip(w, 0.45, 1.9, 0x9a958a, 0));

  // ---- woods and the orchard: instanced trees on their cells ----
  const treeGeo = merge([
    new THREE.CylinderGeometry(0.25, 0.35, 4, 5).translate(0, 2, 0),
    new THREE.ConeGeometry(3.2, 11, 7).translate(0, 9, 0),
  ]);
  const treeTop = new THREE.IcosahedronGeometry(2.4, 0).translate(0, 4, 0);
  const fruitGeo = merge([
    new THREE.CylinderGeometry(0.15, 0.2, 2.2, 5).translate(0, 1.1, 0),
    treeTop,
  ]);
  const woodCells: number[] = [];
  const orchardCells: number[] = [];
  for (let k = 0; k < N * N; k++) {
    if (map.type[k] === T_WOOD) woodCells.push(k);
    else if (map.type[k] === T_ORCHARD) orchardCells.push(k);
  }
  const rt = rand(99);
  const plant = (
    cells: number[],
    geom: THREE.BufferGeometry,
    color: number,
    perCell: number,
    scaleVar: number,
  ) => {
    const count = cells.length * perCell;
    const mesh = new THREE.InstancedMesh(
      geom,
      new THREE.MeshStandardNodeMaterial({ color, roughness: 0.9 }),
      count,
    );
    const mtx = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const p = new THREE.Vector3();
    const col = new THREE.Color();
    let n = 0;
    for (const cell of cells)
      for (let t = 0; t < perCell; t++) {
        const x = ((cell % N) * CELL - HALF) / 1000 + rt() * 5;
        const y = (Math.floor(cell / N) * CELL - HALF) / 1000 + rt() * 5;
        const sc = 1 - scaleVar / 2 + rt() * scaleVar;
        p.set(x, heightAt(map, x, y) - 0.2, -y);
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rt() * 6.28);
        s.set(sc, sc * (0.85 + rt() * 0.3), sc);
        mtx.compose(p, q, s);
        mesh.setMatrixAt(n, mtx);
        col.setHex(color).offsetHSL((rt() - 0.5) * 0.03, 0, (rt() - 0.5) * 0.08);
        mesh.setColorAt(n, col);
        n++;
      }
    mesh.count = n;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  };
  // about one tree per 12 m² in the woods: two per 25 m² cell plus gaps
  group.add(plant(woodCells, treeGeo, 0x3f5232, 2, 0.6));
  group.add(plant(orchardCells, fruitGeo, 0x56663a, 1, 0.3));

  // ---- buildings: walls and a pitched roof ----
  const wallMat = new THREE.MeshStandardNodeMaterial({ color: 0xc9c2b4, roughness: 0.9 });
  const roofMat = new THREE.MeshStandardNodeMaterial({ color: 0x7a4a3a, roughness: 0.8 });
  for (const b of map.buildings) {
    const x = b.x / 1000;
    const y = b.y / 1000;
    const hx = b.hx / 1000;
    const hy = b.hy / 1000;
    const h = b.h / 1000;
    const base = heightAt(map, x, y) - 0.5;
    const body = new THREE.Mesh(new THREE.BoxGeometry(hx * 2, h + 0.5, hy * 2), wallMat);
    body.position.set(x, base + (h + 0.5) / 2, -y);
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);
    // ridge along the long side
    const along = hx >= hy;
    const span = along ? hy : hx;
    const len = (along ? hx : hy) * 2 + 0.8;
    const rise = span * 0.75;
    const shape = new THREE.Shape();
    shape.moveTo(-span - 0.4, 0);
    shape.lineTo(span + 0.4, 0);
    shape.lineTo(0, rise);
    shape.closePath();
    const roofGeo = new THREE.ExtrudeGeometry(shape, { depth: len, bevelEnabled: false });
    roofGeo.translate(0, 0, -len / 2);
    if (along) roofGeo.rotateY(Math.PI / 2);
    const roof = new THREE.Mesh(roofGeo, roofMat);
    roof.position.set(x, base + h + 0.5, -y);
    roof.castShadow = true;
    group.add(roof);
    roofs.push(roof);
    // dark windows so the houses read as houses
    const winMat = new THREE.MeshBasicNodeMaterial({ color: 0x2a2b2a });
    const wins = Math.max(1, Math.floor((hx * 2) / 4));
    for (let k = 0; k < wins; k++) {
      const wx = x - hx + (k + 0.5) * ((hx * 2) / wins);
      for (const side of [-1, 1]) {
        const w = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.3), winMat);
        w.position.set(wx, base + h * 0.55, -(y + side * (hy + 0.02)));
        if (side === 1) w.rotation.y = Math.PI;
        group.add(w);
      }
    }
  }
  return { group, ground, roofs };
}

/** A flat outline rectangle draped over the ground (objective, deploy zone). */
export function groundRect(
  map: FieldMap,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: number,
  opacity: number,
  fill = false,
): THREE.Object3D {
  const pts: THREE.Vector3[] = [];
  const edge = (ax: number, ay: number, bx: number, by: number) => {
    const n = Math.max(2, Math.ceil(Math.hypot(bx - ax, by - ay) / 10));
    for (let k = 0; k < n; k++) {
      const x = ax + ((bx - ax) * k) / n;
      const y = ay + ((by - ay) * k) / n;
      pts.push(new THREE.Vector3(x, heightAt(map, x, y) + 0.6, -y));
    }
  };
  edge(x0, y0, x1, y0);
  edge(x1, y0, x1, y1);
  edge(x1, y1, x0, y1);
  edge(x0, y1, x0, y0);
  pts.push(pts[0].clone());
  const line = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(pts),
    new THREE.LineBasicNodeMaterial({ color, transparent: true, opacity }),
  );
  if (!fill) return line;
  const g = new THREE.Group();
  g.add(line);
  const nx = Math.ceil((x1 - x0) / 10);
  const ny = Math.ceil((y1 - y0) / 10);
  const plane = new THREE.PlaneGeometry(x1 - x0, y1 - y0, nx, ny);
  plane.rotateX(-Math.PI / 2);
  const p = plane.attributes.position as THREE.BufferAttribute;
  for (let k = 0; k < p.count; k++) {
    const x = p.getX(k) + (x0 + x1) / 2;
    const y = -p.getZ(k) + (y0 + y1) / 2;
    p.setXYZ(k, x, heightAt(map, x, y) + 0.4, -y);
  }
  const mesh = new THREE.Mesh(
    plane,
    new THREE.MeshBasicNodeMaterial({
      color,
      transparent: true,
      opacity: opacity * 0.18,
      depthWrite: false,
    }),
  );
  g.add(mesh);
  return g;
}
