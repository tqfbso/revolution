import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import * as T from 'three';
import {
  pi,
  rng as r,
  paint,
  grain,
  mat,
  batch,
  group,
  shadow,
  metal,
  light,
  glass,
  plane,
  sign,
} from './studio.js';
import { props } from './district.js';
function ground(scene) {
  const road = paint(1024, 1024, (c, w, h) => {
    c.fillStyle = '#666461';
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 5500; i++) {
      c.fillStyle = r() < 0.64 ? '#231f1911' : '#afa6a117';
      const x = r() * w,
        y = r() * h;
      c.beginPath();
      c.ellipse(x, y, 2 + r() ** 5 * 78, 2 + r() ** 5 * 42, 0, 0, pi * 2);
      c.fill();
    }
    for (let i = 0; i < 38; i++) {
      let x = r() * w,
        y = r() * h;
      c.strokeStyle = '#1b19187a';
      c.lineWidth = 0.6 + r() * 1.5;
      c.beginPath();
      c.moveTo(x, y);
      for (let k = 0; k < 18; k++) {
        x += r() * 14 - 5;
        y += r() * 18 - 3;
        c.lineTo(x, y);
      }
      c.stroke();
    }
    grain(c, w, h, 82);
  });
  road.repeat.set(15, 15);
  const asphalt = plane(
    scene,
    road,
    0,
    0,
    0,
    220,
    220,
    0,
    true,
    mat(road, { roughness: 0.46, bumpMap: road, bumpScale: 0.065 }),
  );
  const tile = paint(1024, 1024, (c, w, h) => {
    c.fillStyle = '#524d43';
    c.fillRect(0, 0, w, h);
    for (let j = 0; j < 16; j++)
      for (let i = -1; i < 16; i++) {
        c.fillStyle = 'hsl(36 12% ' + (53 + r() * 16) + '%)';
        c.fillRect(i * 64 + (j % 2) * 32, 64 * j, 62, 62);
      }
    grain(c, w, h, 43);
  });
  tile.repeat.set(2.6, 2.2);
  const paving = mat(tile, { bumpMap: tile, bumpScale: 0.042 });
  const b = batch(scene);
  for (const i of [-1, 1])
    for (const j of [-1, 1]) {
      b(i * 21, 0.068, j * 20, 29, 0.136, 24, 0xdad5c9, paving);
      for (let k = 0; k < 29; k++) b(i * 21 - 14 + k, 0.086, j * 8, 0.985, 0.17, 0.24, 0xaba394);
      for (let k = 0; k < 24; k++)
        for (const x of [6.5, 35.5]) b(i * x, 0.086, j * 20 - 11.5 + k, 0.23, 0.17, 0.98, 0xb8ae9d);
      for (let k = 0; k < 8; k++) {
        b(i * (7.7 + k * 5), 0.014, j * 6.32, 3, 0.01, 0.1, 0xcbbb86);
        b(i * 5.36, 0.014, j * (9 + k * 5), 0.105, 0.014, 3, 0xcbbb86);
      }
      for (let k = 0; k < 9; k++) {
        b(i * 6, 0.018, j * (k * 0.83 + 0.45), 2.05, 0.012, 0.43, 0xd7ceaf);
        b(i * (k * 0.64 + 0.4), 0.018, j * 8, 0.35, 0.012, 2.1, 0xd7ceaf);
      }
    }
  for (const s of [-1, 1]) {
    for (let i = 0; i < 7; i++) b(s * 0.18, 0.012, s * (10 + i * 5), 0.08, 0.012, 4, 0xbfb080);
    for (const z of [-4.81, -3.19]) {
      b(0, 0.014, z, 117, 0.021, 0.22, 0x302d29);
      b(0, 0.031, z, 117, 0.022, 0.095, 0xa19e93, metal);
    }
  }
  for (let i = 0; i < 1650; i++) {
    const x = r() * 82 - 41,
      z = r() * 16 - 8;
    b(
      x,
      0.05,
      z,
      0.02 + r() ** 3 * 0.19,
      0.03 + r() ** 4 * 0.09,
      0.02 + r() * 0.11,
      r() > 0.75 ? 0xa47734 : 0x493f32,
      undefined,
      r() * 4,
    );
  }
  b.finish();
  return asphalt;
}
function tram(scene) {
  const root = group(scene, -15, 0, -4),
    b = batch(root),
    green = 0x20605a,
    cream = 0xe8d8af;
  b(0, 0.54, 0, 11.38, 0.53, 2.38, 0x15191a);
  b(0, 1.25, 0, 12, 1.18, 2.47, green);
  b(0, 2.38, 0, 11.97, 1.2, 2.41, 0x253137, glass);
  b(0, 3, 0, 12.14, 0.32, 2.58, cream);
  b(0, 3.26, 0, 11.91, 0.29, 2.55, 0x797b70);
  b(0, 3.47, 0, 7, 0.27, 1.94, 0x47535a);
  for (let k = -8; k <= 8; k++) b(k * 0.37, 3.65, 0, 0.13, 0.12, 1.69, 0x2e3535);
  for (const s of [-1, 1]) {
    b(0, 1.69, s * 1.24, 12, 0.15, 0.06, cream);
    b(0, 0.9, s * 1.24, 12, 0.066, 0.06, 0xf7b964, metal);
    for (let i = 0; i < 11; i++) b(-5.91 + i * 1.18, 2.36, 1.23 * s, 0.12, 1.24, 0.11, cream);
    b(0, 2.66, s * 1.24, 11.9, 0.055, 0.06, cream);
    for (const i of [-1, 1]) {
      b(i * 4.11, 1.77, 1.26 * s, 1.12, 2.19, 0.09, 0x70553f);
      for (const j of [-1, 1]) b(i * 4.11 + j * 0.26, 2.07, 1.315 * s, 0.42, 1.37, 0.042, 0x1c2a2f);
      for (let j = 0; j < 2; j++)
        b.c(i * (2.68 + j * 1.2), 0.42, s * 1.12, 0.78, 0.18, 0.78, 0x21211f, metal, 0, pi / 2);
      b(s * 6.02, 2.33, i * 1.11, 0.09, 1.15, 0.13, cream);
      b.c(s * 6.07, 1.29, i * 0.77, 0.31, 0.1, 0.31, 0xffffcc, light, 0, 0, pi / 2);
    }
    b(6 * s, 2.29, 0, 0.1, 1.12, 0.092, cream);
    b(s * 6.17, 0.61, 0, 0.44, 0.19, 2.31, 0x242725);
    plane(
      root,
      sign('07     CENTRAL', '#1a2526', '#ffe8c9', 95),
      6.1 * s,
      3,
      0,
      2.22,
      0.3,
      (s * pi) / 2,
    );
    b(1.18 * s, 4.28, 0, 0.1, 2.66, 0.085, 0x262726, metal, 0, 0, -s * 1.02);
    b(1.18 * s, 5.6, 0, 0.09, 2.66, 0.085, 0x232423, metal, 0, 0, s * 1.02);
  }
  plane(root, sign('M E R I D I A N     •     T R A N S I T', '#144b47'), 0, 1.34, 1.29, 5, 0.57);
  b.finish();
  shadow(scene, -15, -4, 18, 4.7);
}
function sedans(scene) {
  const b = batch(scene),
    rubber = 0x18191a,
    chrome = 0x929794;
  const surface = mat(
    paint(256, 256, (c, w, h) => {
      c.fillStyle = '#dedcda';
      c.fillRect(0, 0, w, h);
      const g = c.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#f2ede300');
      g.addColorStop(1, '#352b1fa8');
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);
      for (let i = 0; i < 650; i++) {
        c.fillStyle = '#271a111c';
        c.fillRect(r() * w, h - r() ** 3 * 100, r() * 4, r() * 4);
      }
      grain(c, w, h, 13);
    }),
    { roughness: 0.42, metalness: 0.25 },
  );
  const pane = mat(
    paint(256, 256, (c, w, h) => {
      const g = c.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#546871');
      g.addColorStop(0.47, '#33404a');
      g.addColorStop(0.51, '#1a2327');
      g.addColorStop(1, '#0a1215');
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);
      for (let i = 0; i < 42; i++) {
        c.fillStyle = '#0d151741';
        c.fillRect(i * 7, 60 + r() * 70, 7, 95);
      }
      grain(c, w, h, 10);
    }),
    { roughness: 0.17, metalness: 0.42 },
  );
  for (const [i, { x, z }] of props
    .slice(2)
    .concat([
      { x: -39, z: -6 },
      { x: 39, z: 5 },
      { x: -31, z: -6 },
    ])
    .entries()) {
    const c = [0x9f3e32, 0xd9cdb7, 0x436165, 0x4b5352][i % 4];
    shadow(scene, x, z, 6.25, 3.1);
    const hull = new T.Mesh(new RoundedBoxGeometry(4.27, 0.68, 1.83, 2, 0.16), surface.clone());
    hull.material.color.set(c);
    hull.position.set(x, 0.665, z);
    hull.castShadow = hull.receiveShadow = true;
    scene.add(hull);
    b(x, 0.32, z, 3.83, 0.21, 1.69, rubber);
    b(x - 0.12, 1.53, z, 1.91, 0.11, 1.64, c, surface);
    b(x - 0.07, 1.22, z, 1.8, 0.51, 1.52, 0x1d2221);
    for (const s of [-1, 1]) {
      b(x + 2.12 * s, 0.48, z, 0.14, 0.155, 1.79, chrome, metal);
      b(x + 2.14 * s, 0.747, z, 0.043, 0.28, 0.86, rubber);
      for (let k = -2; k <= 2; k++)
        b(x + s * 2.169, 0.746 + k * 0.05, z, 0.022, 0.012, 0.82, chrome, metal);
      b(x + s * 2.202, 0.495, z, 0.028, 0.12, 0.53, 0xebe4cd);
      b(x - 0.12 + s * 1.132, 1.224, z, 0.064, 0.687, 1.55, 0xffffff, pane, 0, 0, s * 0.691);
      b(x - 0.12, 0.97, z + s * 0.906, 2.82, 0.041, 0.051, chrome, metal);
      b(x - 0.12, 0.53, z + s * 0.925, 2.21, 0.058, 0.035, rubber);
      for (const v of [-1, 1]) {
        const wx = x + 1.36 * s,
          wz = z + v * 0.887;
        b.c(wx, 0.358, wz, 0.753, 0.24, 0.753, rubber, undefined, 0, pi / 2);
        b.c(wx, 0.358, wz + 0.122 * v, 0.491, 0.022, 0.491, chrome, metal, 0, pi / 2);
        b.c(wx, 0.358, wz + 0.137 * v, 0.334, 0.022, 0.334, 0x313536, metal, 0, pi / 2);
        b.c(wx, 0.358, wz + 0.16 * v, 0.145, 0.031, 0.145, chrome, metal, 0, pi / 2);
        b(x + 2.112 * s, 0.728, z + v * 0.631, 0.07, 0.22, 0.39, s < 0 ? 0x932310 : 0xffe5c1);
        b(
          x - 0.12 + s * 1.13,
          1.23,
          z + v * 0.792,
          0.089,
          0.72,
          0.092,
          c,
          surface,
          0,
          0,
          s * 0.694,
        );
        b(x - 0.12 + s * 0.605, 1.23, z + v * 0.824, 1.14, 0.496, 0.028, 0xffffff, pane);
        b(x - 0.12 + s * 0.61, 0.851, z + v * 0.93, 0.19, 0.042, 0.04, chrome, metal);
        b(x - 0.12, 0.679, z + v * 0.922, 0.017, 0.47, 0.013, 0x202326);
      }
      b(x - 0.12, 1.26, z + s * 0.851, 0.063, 0.51, 0.064, rubber);
      b(x + 0.93, 1.05, z + s * 0.997, 0.14, 0.116, 0.23, c, surface);
    }
  }
  b.finish();
}
function trees(scene, spots) {
  const b = batch(scene),
    leaf = new T.PlaneGeometry(1, 1);
  const map = paint(128, 128, (c) => {
    for (let i = 0; i < 160; i++) {
      const a = r() * pi * 2,
        d = r() ** 0.7 * 53;
      c.beginPath();
      c.fillStyle = 'hsl(45 30% ' + (45 + r() * 52) + '%)';
      c.ellipse(64 + Math.sin(a) * d, 64 + Math.cos(a) * d, 3 + r() * 4, 5 + r() * 8, a, 0, pi * 2);
      c.fill();
    }
  });
  const m = mat(map, { alphaTest: 0.42, side: T.DoubleSide });
  const foliage = new T.InstancedMesh(leaf, m, spots.length * 112);
  const node = new T.Object3D();
  let index = 0;
  for (const [x, z] of spots) {
    let h = 4 + r() * 2,
      scale = 0.65 + r() * 0.6;
    shadow(scene, x, z, 6, 6, 0.175);
    b.c(x, h / 2, z, 0.37, h, 0.34, 0x453531);
    const tint = [0xc88226, 0x87923c, 0xa7a44d, 0xcd5d1e][(index / 112) % 4];
    for (let j = 0; j < 7; j++) {
      const a = j * 2.39,
        dx = Math.sin(a),
        dz = Math.cos(a);
      b.c(
        x + dx * 0.73,
        h - 0.86 + r(),
        z + dz * 0.73,
        0.14,
        2.8,
        0.14,
        0x514236,
        undefined,
        a,
        0.57,
      );
      for (let k = 0; k < 16; k++) {
        node.position.set(
          x + dx * 1.56 * scale + (r() - 0.5) * 2.7,
          h + r() * 2.8 * scale - 0.2,
          z + dz * 1.56 * scale + (r() - 0.5) * 2.7,
        );
        node.rotation.set(r() * pi, r() * pi, r() * pi);
        node.scale.setScalar(scale * (1.4 + r() * 1.54));
        node.updateMatrix();
        foliage.setMatrixAt(index, node.matrix);
        foliage.setColorAt(index++, new T.Color(tint).multiplyScalar(0.61 + r()));
      }
    }
  }
  foliage.castShadow = foliage.receiveShadow = true;
  scene.add(foliage);
  b.finish();
}
export function avenue(scene) {
  const asphalt = ground(scene);
  tram(scene);
  sedans(scene);
  const b = batch(scene),
    spots = [];
  for (const s of [-1, 1]) {
    for (const k of [-36, -25, -10, 10, 25, 36]) {
      const x = s * 7.55,
        z = k;
      if (Math.abs(k) > 10) spots.push([x, z]);
      b.c(x, 3.3, z, 0.14, 6.6, 0.14, 0x28312f, metal);
      b.c(x, 0.82, z, 0.29, 1.64, 0.29, 0x272e2d);
      b(x - s * 0.85, 6.58, z, 1.87, 0.12, 0.11, 0x363a37);
      b(x - s * 1.74, 6.5, z, 0.83, 0.14, 0.45, 0xffedc9, light);
      b(x - s * 1.74, 6.61, z, 0.96, 0.13, 0.55, 0x333a36);
    }
    for (const x of [-46, -36, -32, -11, 11, 32, 36, 46]) spots.push([x, 8.95 * s]);
    for (const x of [-40, -27, -7, 7, 27, 40]) {
      b.c(x, 3.45, 7.45 * s, 0.12, 6.9, 0.12, 0x354043);
      b(x, 6.68, 0, 0.027, 0.03, 15, 0x282c2a);
    }
    b(0, 6.25, -4 + s * 0.07, 112, 0.033, 0.034, 0x403732);
  }
  // District clock
  for (let k = 0; k < 4; k++)
    b.c(0, 0.17 + k * 0.26, 1, 4 - k * 0.51, 0.34, 4 - k * 0.51, 0xb7a68b);
  b.c(0, 2.52, 1, 0.77, 3.19, 0.77, 0x36413e, metal);
  b(0, 4.62, 1, 1.7, 1.7, 1.7, 0x244343);
  b(0, 5.54, 1, 2.1, 0.22, 2.1, 0x152927);
  b.s(0, 5.87, 1, 1.71, 0.64, 1.71, 0x927041, metal);
  const clock = paint(256, 256, (c) => {
    c.fillStyle = '#29403d';
    c.fillRect(0, 0, 256, 256);
    c.fillStyle = '#ffe9b7';
    c.beginPath();
    c.arc(128, 128, 118, 0, pi * 2);
    c.fill();
    c.fillStyle = '#181a18';
    c.translate(128, 128);
    for (let i = 0; i < 12; i++) {
      c.rotate(pi / 6);
      c.fillRect(-3, -111, 6, 18);
    }
    c.rotate(1.3);
    c.fillRect(-5, -88, 10, 97);
    c.rotate(2);
    c.fillRect(-6, -59, 12, 64);
  });
  for (let i = 0; i < 4; i++)
    plane(
      scene,
      clock,
      0.86 * Math.sin((i * pi) / 2),
      4.63,
      1 + 0.86 * Math.cos((i * pi) / 2),
      1.59,
      1.59,
      (i * pi) / 2,
    );
  b.finish();
  trees(scene, spots);
  return asphalt;
}
