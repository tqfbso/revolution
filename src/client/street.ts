import * as T from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

let seed = 701;
function random() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
}
export function paint(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext('2d')!);
  const t = new T.CanvasTexture(canvas);
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = 2;
  t.wrapS = t.wrapT = T.RepeatWrapping;
  return t;
}
// Layer mineral staining and aggregate at different spatial frequencies.
function masonry(road: boolean) {
  return paint(1024, 1024, (c) => {
    c.fillStyle = road ? '#515457' : '#837f73';
    c.fillRect(0, 0, 1024, 1024);
    if (!road)
      for (let j = 0; j < 24; j++)
        for (let i = -1; i < 6; i++) {
          const x = 170.67 * i + 85.33 * (j % 2),
            y = 42.6667 * j;
          c.fillStyle = 'hsl(' + (14 + random() * 15) + ' 27% ' + (34 + random() * 17) + '%)';
          c.fillRect(x + 1, y + 1, 168, 40);
          c.fillStyle = '#331d1759';
          c.fillRect(x + 1, y + 40, 168, 2);
        }
    for (let i = 0; i < 6200; i++) {
      const r = 1 + Math.pow(random(), 6) * 93;
      c.fillStyle = random() < 0.5 ? '#0a0b0b0b' : '#ffedd109';
      c.beginPath();
      c.ellipse(1024 * random(), 1024 * random(), r * 0.68, r, 0, 0, 7);
      c.fill();
    }
    const im = c.getImageData(0, 0, 1024, 1024);
    for (let k = 0; k < im.data.length; k += 4) {
      const q = (random() - 0.5) * (road ? 58 : 34);
      for (let j = 0; j < 3; j++) im.data[k + j] += q;
    }
    c.putImageData(im, 0, 0);
    if (road)
      for (let j = 0; j < 90; j++) {
        c.strokeStyle = '#181b1d6b';
        c.lineWidth = random() * 1.7;
        c.beginPath();
        let x = random() * 1024,
          y = random() * 1024;
        for (let k = 0; k < 20; k++) {
          c.lineTo(x, y);
          x += random() * 20 - 9;
          y += random() * 16 - 4;
        }
        c.stroke();
      }
  });
}
export function street(scene: T.Scene) {
  const make = (color: number, map?: T.Texture) =>
    new T.MeshStandardMaterial({ color, map: map ?? null, roughness: 0.81 });
  const stone = make(0xb5a28a),
    pale = make(0xd9cbaf),
    iron = make(0x31373a),
    soot = make(0x4d4744),
    painted = make(0x385352),
    brick = make(0xffffff, masonry(false)),
    glass = make(0x37444c),
    lamp = make(0xffcf84);
  lamp.emissive.setHex(0xffa44b);
  lamp.emissiveIntensity = 2;
  glass.metalness = 0.72;
  glass.roughness = 0.19;
  const road = masonry(true);
  road.repeat.set(16, 16);
  const ground = make(0xc2bbb2, road);
  ground.bumpMap = road;
  ground.bumpScale = 0.006;
  ground.roughness = 0.59;
  brick.bumpMap = brick.map;
  brick.bumpScale = 0.012;
  const plane = new T.Mesh(new T.PlaneGeometry(110, 110), ground);
  plane.rotation.x = -Math.PI / 2;
  plane.receiveShadow = true;
  scene.add(plane);
  const pending = new Map<T.Material, T.BufferGeometry[]>();
  function add(m: T.Material, g: T.BufferGeometry) {
    if (!g.index) g.setIndex(Array.from({ length: g.attributes.position.count }, (_, j) => j));
    if (!pending.has(m)) pending.set(m, []);
    pending.get(m)!.push(g);
  }
  function box(
    m: T.Material,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    rz = 0,
  ) {
    add(m, new T.BoxGeometry(w, h, d).rotateZ(rz).translate(x, y, z));
  }
  function rod(m: T.Material, x: number, y: number, z: number, r: number, h: number) {
    add(m, new T.CylinderGeometry(r, r, h, 16).translate(x, y, z));
  }
  function finish(parent: T.Object3D) {
    for (const [m, parts] of pending) {
      const mesh = new T.Mesh(mergeGeometries(parts), m);
      mesh.castShadow = mesh.receiveShadow = true;
      parent.add(mesh);
      for (const g of parts) g.dispose();
    }
    pending.clear();
  }
  for (let j = -13; j <= 13; j++) {
    box(stone, j * 1.42, 0.068, -5.24, 1.41, 0.136, 0.305);
    for (let row = 0; row < 3; row++)
      box(
        random() < 0.35 ? stone : pale,
        j * 1.42 + (row % 2) * 0.71,
        0.053,
        -6.12 - row * 1.42,
        1.406,
        0.146,
        1.407,
      );
  }
  for (let j = -6; j <= 6; j++) box(pale, j * 4, 0.002, 1.5, 2.37, 0.004, 0.105);
  for (let j = 0; j < 36; j++) box(iron, 2.6 + j * 0.023, 0.003, -4.82, 0.012, 0.006, 0.34);
  for (let i = 0; i < 720; i++) {
    const x = random() * 30 - 15,
      z = random() ** 3 * 8 - 5,
      r = 0.007 + random() ** 5 * 0.076;
    add(
      i % 3 ? soot : stone,
      new T.IcosahedronGeometry(r).scale(1, 0.37, 0.81).translate(x, 0.015, z),
    );
  }
  // The curb, lamp standards and overhead lines stay in place when a bay falls.
  for (const x of [-9.7, 5.4, 14]) {
    rod(iron, x, 2.82, -5.67, 0.058, 5.5);
    rod(iron, x, 0.56, -5.67, 0.14, 0.9);
    for (const y of [0.97, 1.02, 5.42]) rod(iron, x, y, -5.67, 0.113, 0.08);
    box(iron, x, 5.48, -5.14, 0.067, 0.082, 1.23);
    box(iron, x, 5.42, -4.65, 0.42, 0.13, 0.795);
    box(lamp, x, 5.33, -4.65, 0.354, 0.064, 0.68);
  }
  for (const z of [-5.65, -5.38, 2.4])
    for (let i = -1; i < 2; i++) {
      const curve = new T.QuadraticBezierCurve3(
        new T.Vector3(-9.7 + i * 15, 5.43, z),
        new T.Vector3(-2 + i * 15, 4.62, z),
        new T.Vector3(5.3 + i * 15, 5.43, z),
      );
      add(iron, new T.TubeGeometry(curve, 24, 0.012, 5, false));
    }
  for (let i = 0; i < 42; i++) {
    const a = i * 0.15,
      x = Math.sin(a) * 34,
      z = Math.cos(a) * 34,
      h = 7 + random() * 24;
    box(i % 2 ? soot : stone, x, h / 2, z, 5.2, h, 6);
    for (let j = 0; j < 3; j++)
      for (let y = 2; y < h; y += 3) box(iron, x + j * 1.46 - 1.5, y, z + 3, 1, 1.75, 0.18);
  }
  finish(scene);
  const brand = paint(1024, 160, (c) => {
    c.fillStyle = '#203735';
    c.fillRect(0, 0, 1024, 160);
    c.strokeStyle = '#cbb887';
    c.lineWidth = 4;
    c.strokeRect(9, 9, 1006, 142);
    c.font = 'bold 93px Georgia, serif';
    c.fillStyle = '#eedab3';
    c.textAlign = 'center';
    c.fillText('V E S P E R', 512, 111);
  });
  const fascia = make(0xffffff, brand);
  const facade = new T.Group();
  facade.position.set(0, 0.14, -8);
  scene.add(facade);
  const floors: T.Group[][] = [];
  for (let i = -3; i <= 3; i++) {
    const stack: T.Group[] = [];
    floors.push(stack);
    for (let j = 0; j < 4; j++) {
      const g = new T.Group();
      stack.push(g);
      facade.add(g);
      g.position.set(i * 3.6, j * 3.3, 0);
      box(soot, 0, 0.092, -2.04, 3.6, 0.184, 4.45);
      box(stone, 0, 1.65, -4.23, 3.6, 3.3, 0.32);
      box(stone, -1.71, 1.65, -2.17, 0.16, 3.3, 4.08);
      box(j ? brick : painted, 0, 1.65, -0.22, 3.59, 3.3, 0.38);
      for (const side of [-1, 1]) {
        const x = side * 0.755;
        const high = j ? 1.92 : 2.38;
        box(iron, x, 1.55, 0.012, 1.255, high + 0.16, 0.118);
        box(random() < 0.12 ? lamp : glass, x, 1.55, 0.083, 1.121, high, 0.048);
        for (const s of [-1, 1]) box(pale, x + s * 0.623, 1.55, 0.099, 0.089, high + 0.14, 0.152);
        box(painted, x, 1.55, 0.13, 0.048, high, 0.056);
        for (const k of [-0.15, 0.48]) box(painted, x, 1.55 + k, 0.135, 1.17, 0.051, 0.065);
        box(pale, x, 1.495 - high / 2, 0.127, 1.43, 0.144, 0.365);
        box(stone, x, 1.7 + high / 2, 0.145, 1.465, 0.184, 0.282);
      }
      for (let k = 0; k < 8; k++)
        box(k % 2 ? pale : stone, -1.642, k * 0.41 + 0.2, 0.065, 0.302, 0.398, 0.264);
      box(stone, 0, 3.162, 0.04, 3.6, 0.27, 0.43);
      box(pale, 0, 3.268, 0.098, 3.6, 0.075, 0.56);
      if (j === 1 || j === 2) {
        box(stone, 0, 0.29, 0.395, 3.05, 0.184, 0.755);
        for (let k = -8; k <= 8; k++) box(iron, k * 0.176, 0.76, 0.74, 0.027, 0.895, 0.029);
        for (const y of [0.5, 1.182]) box(iron, 0, y, 0.74, 2.95, 0.049, 0.045);
      }
      if (j === 0) {
        box(i === 0 ? fascia : painted, 0, 2.92, 0.321, 3.58, 0.546, 0.19);
        for (let k = -5; k <= 5; k++) {
          add(
            k % 2 ? painted : pale,
            new T.BoxGeometry(0.324, 0.046, 1.21).rotateX(0.28).translate(k * 0.325, 2.51, 0.822),
          );
          box(k % 2 ? painted : pale, k * 0.325, 2.28, 1.396, 0.324, 0.16, 0.051);
        }
      }
      if (j === 3) {
        box(iron, 0, 3.56, -2, 3.6, 0.54, 5.07);
        box(brick, 0.66, 4.36, -1.74, 0.69, 1.31, 0.87);
        box(pale, 0.66, 5.04, -1.74, 0.8, 0.16, 0.96);
      }
      finish(g);
    }
  }
  const dust = new T.Group();
  scene.add(dust);
  const smoke = paint(128, 128, (c) => {
    const gradient = c.createRadialGradient(64, 64, 1, 64, 64, 64);
    gradient.addColorStop(0, '#afa495');
    gradient.addColorStop(1, '#afa49500');
    c.fillStyle = gradient;
    c.fillRect(0, 0, 128, 128);
  });
  const clouds = Array.from({ length: 50 }, () => {
    const s = new T.Sprite(
      new T.SpriteMaterial({ map: smoke, transparent: true, depthWrite: false }),
    );
    dust.add(s);
    return { s, x: random() * 14 - 7, z: random() * 4 - 7, r: random() + 0.5, delay: random() };
  });
  const chunks = new T.InstancedMesh(new T.DodecahedronGeometry(1), stone, 360);
  chunks.castShadow = true;
  chunks.receiveShadow = true;
  chunks.frustumCulled = false;
  dust.add(chunks);
  const paths = Array.from({ length: 360 }, () => ({
    x: random() * 14 - 7,
    h: random() * 10 + 1,
    z: random() * 1.2,
    v: random() * 3,
    spin: random() * 7,
    r: 0.05 + random() ** 2 * 0.44,
  }));
  const pose = new T.Object3D();
  dust.visible = false;
  return (t: number, origin = 3) => {
    const delayFor = (i: number) => Math.abs(i - origin) * 0.56;

    dust.visible = t > 0;
    floors.forEach((stack, i) =>
      stack.forEach((g, j) => {
        const delay = delayFor(i) + j * 0.21;
        const a = Math.max(0, t - delay);
        const drop = Math.min(j * 2.83, 4.905 * a * a);
        g.position.y = j * 3.3 - drop;
        g.rotation.x = Math.min(1, a * a) * (0.13 + 0.07 * Math.sin(i * 52 + j));
        g.rotation.z = Math.min(1, a * a) * Math.cos(i * 13 + j) * 0.094;
        g.position.z = Math.min(1, a * 0.9) * (0.82 + Math.sin(j * 2 + i) * 0.48);
        g.scale.y = 1 - 0.86 * Math.min(1, a * a * 1.6);
      }),
    );
    if (!dust.visible) return;
    paths.forEach(({ x, h, z, v, r, spin }, i) => {
      const a = Math.max(0, t - Math.abs(x - (origin - 3) * 3.6) * 0.155 - h * 0.055);
      const fall = Math.sqrt(h / 4.905),
        bounce = Math.max(0, a - fall);
      pose.position.set(
        x + Math.sin(spin) * Math.min(1, a),
        r * 0.64 +
          Math.max(0, h - 4.905 * a * a) +
          Math.abs(Math.sin(9 * bounce)) * Math.exp(-4 * bounce) * 0.85,
        -8 + z + v * Math.min(fall + 0.22, a),
      );
      pose.rotation.set(Math.min(a, fall) * spin, spin, Math.min(a, fall) * 1.6);
      pose.scale.setScalar(a > 0 ? r : 0.0001);
      pose.updateMatrix();
      chunks.setMatrixAt(i, pose.matrix);
    });
    chunks.instanceMatrix.needsUpdate = true;
    for (const p of clouds) {
      const a = Math.max(0, t - p.delay - Math.abs(p.x - (origin - 3) * 3.6) * 0.155);
      p.s.position.set(p.x + a * 0.56, 0.8 + a * 0.64, p.z + a * 0.6);
      p.s.scale.setScalar((2.5 + a * 2) * p.r);
      p.s.material.opacity = Math.min(0.71, a * 2) * Math.max(0, 1 - a / 5);
    }
  };
}
