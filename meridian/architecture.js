import { rng as r, pi, paint, grain, group, batch, mat, plane, shadow, sign } from './studio.js';
const slate = 0x37434a,
  iron = 0x212e30,
  stone = 0xe6d6bb;
const stucco = paint(1024, 1024, (c, w, h) => {
  c.fillStyle = '#eee9df';
  c.fillRect(0, 0, w, h);
  for (let j = 0; j < 24; j++)
    for (let i = -1; i < 9; i++) {
      let x = (i + (j % 2) * 0.5) * 128,
        y = (j * h) / 24;
      c.fillStyle = 'rgba(40,25,13,' + r() * 0.08 + ')';
      c.fillRect(x, y, 128, h / 24);
      c.strokeStyle = '#44393338';
      c.lineWidth = 2;
      c.strokeRect(x, y, 128, h / 24);
    }
  for (let i = 0; i < 2300; i++) {
    c.fillStyle = '#55372009';
    c.fillRect(r() * w, r() * h, 1 + r() * 8, 10 + r() * 340);
  }
  grain(c, w, h, 28);
});
const wall = mat(stucco);
const roof = mat(
  paint(512, 512, (c, w, h) => {
    c.fillStyle = '#adb6c1';
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 18; i++) {
      c.fillStyle = '#444d57';
      c.fillRect((i * w) / 18, 0, 4, h);
      c.fillStyle = '#dadbdd';
      c.fillRect((i * w) / 18 + 4, 0, 2, h);
    }
    grain(c, w, h);
  }),
  { roughness: 0.62 },
);
function facade(n) {
  return mat(
    paint(1024, 1024, (c, w, h) => {
      c.fillStyle = '#e6e4da';
      c.fillRect(0, 0, w, h);
      for (let i = 0; i < n; i++) {
        const x = (i * w) / n,
          a = w / n;
        for (let j = 0; j < 4; j++) {
          const y = j * 256;
          const g = c.createLinearGradient(x, y, x, y + 256);
          g.addColorStop(0, '#060b0f');
          g.addColorStop(0.6, r() > 0.6 ? '#49606c' : '#1b242d');
          g.addColorStop(1, '#151d20');
          c.fillStyle = g;
          c.fillRect(x, y, a, 256);
          if (r() < 0.28) {
            c.fillStyle = r() < 0.45 ? '#ffb063' : '#bc8659';
            c.fillRect(x + 5, y + 5, a - 10, 238);
          }
          for (let k = 0; k < 24; k++) {
            c.fillStyle = 'rgba(232,222,187,' + r() * 0.27 + ')';
            c.fillRect(x + r() ** 2 * a * 0.34, y, 4, 245);
          }
          c.strokeStyle = '#121e21';
          c.lineWidth = 9;
          c.strokeRect(x, y, a, 256);
          c.fillStyle = '#a59c87';
          c.fillRect(x + a * 0.5, y, 5, 256);
          c.fillRect(x, y + 74, a, 6);
          c.fillStyle = '#0004';
          c.fillRect(x, y, a, 26);
        }
      }
      grain(c, w, h, 21);
    }),
  );
}
const win = facade(8);
const palette = [0xe3cba7, 0xb6c6c3, 0xc59a7d, 0xdac6b9, 0x878e8e, 0xbcaf8b];
const trim = [0x843326, 0x204647, 0x224143, 0x8d432a];
function face(parent, width, depth, ry, id, detail) {
  const root = group(parent, 0, 0, 0, ry),
    b = batch(root),
    z = depth / 2,
    n = width === 24 ? 8 : 6,
    step = width / n;
  const tint = palette[id];
  b(0, 9.9, z - 0.24, width, 12, 0.46, tint, wall);
  b(0, 10, z + 0.01, width - 0.1, 11.76, 0.03, 0xffffff, win);
  for (let j = 0; j <= n; j++) {
    const x = j * step - width / 2;
    b(x, 10, z + 0.05, j === 0 || j === n ? 0.64 : 1.25, 12, 0.2, tint, wall);
    if (detail && j > 0 && j < n) b(x, 10, z + 0.19, 0.23, 12, 0.11, stone);
  }
  for (let j = 0; j <= 4; j++) {
    const y = 4 + j * 3;
    b(0, y, z + 0.065, width + 0.18, 0.98, 0.19, tint, wall);
    b(0, y - 0.22, z + 0.2, width + 0.35, 0.16, 0.35, stone);
    if (j === 4 || j === 0 || j === 2) {
      b(0, y + 0.09, z + 0.22, width + 0.58, 0.23, 0.56, stone);
      b(0, y - 0.07, z + 0.2, width + 0.52, 0.085, 0.49, 0x938373);
    }
    if (detail && j < 4)
      for (let k = 0; k < n; k++) {
        const x = (k + 0.5) * step - width / 2;
        b(x, y + 0.52, z + 0.26, 2.06, 0.13, 0.4, stone);
        b(x, y + 2.53, z + 0.2, 2.18, 0.19, 0.36, stone);
        for (const s of [-1, 1]) b(x + 0.91 * s, y + 1.5, z + 0.16, 0.15, 2, 0.17, stone);
        if ((j === 0 || j === 2) && k % 3 !== 0) {
          b(x, y + 0.5, z + 0.52, 2.35, 0.14, 0.98, 0xb2a38e);
          b(x, y + 1.38, z + 1, 2.31, 0.076, 0.07, iron);
          b(x, y + 0.68, z + 1, 2.31, 0.055, 0.05, iron);
          for (let l = -5; l <= 5; l++) b(x + l * 0.22, y + 1, z + 1, 0.038, 0.83, 0.038, iron);
          for (const s of [-1, 1]) b(x + s * 1.1, y + 1.38, z + 0.66, 0.06, 0.07, 0.77, iron);
          if (r() < 0.42) {
            b(x, y + 0.87, z + 0.88, 1.17, 0.37, 0.3, 0x693524);
            for (let i = -2; i <= 2; i++)
              b.s(x + i * 0.22, 1.11 + y, z + 0.88, 0.45, 0.25 + r() * 0.32, 0.4, 0x586034);
          }
        }
      }
  }
  b(0, 17.7, z - 0.7, width + 0.28, 3.9, 0.28, slate, roof, 0, -0.48);
  if (detail)
    for (let j = 0; j < n; j += 2) {
      const x = (j + 1) * step - width / 2;
      b(x, 17.38, z, 1.74, 2.1, 1.23, 0x5a6261);
      b(x, 17.36, z + 0.62, 1.37, 1.57, 0.12, 0x182228);
      b(x, 17.36, z + 0.71, 0.08, 1.58, 0.09, 0xb1ada6);
      b(x, 18.54, z, 1.97, 0.19, 1.67, iron);
    }
  b.finish();
}
function store(parent, width, depth, ry, id, name) {
  const p = group(parent, 0, 0, 0, ry),
    b = batch(p),
    z = depth / 2,
    dark = trim[id % 4];
  for (let i = -3; i <= 3; i++) {
    const x = (i * width) / 7,
      s = width / 7;
    b(x, 3.48, z - 0.2, s, 0.93, 0.56, dark);
    if (i !== 0) {
      b(x, 0.34, z - 0.24, s, 0.68, 0.52, 0x726458);
      b(x, 1.82, z - 0.33, s, 2.38, 0.1, 0x3b5054);
      b(x, 1.77, z - 0.21, 0.11, 2.51, 0.16, dark);
      b(x, 2.51, z - 0.21, s, 0.09, 0.2, dark);
    }
    for (const v of [-1, 1]) b(x + v * s * 0.5, 1.92, z - 0.14, 0.32, 3.85, 0.55, 0x968975);
    if (i !== 0 && id !== 1)
      for (let k = 0; k < 8; k++) {
        let col = k % 2 ? dark : 0xf6e6c9;
        b(x + ((k - 3.5) * s) / 8, 2.85, z + 0.68, s / 8, 0.09, 1.65, col, undefined, 0, 0.3);
        b(x + ((k - 3.5) * s) / 8, 2.45, z + 1.47, s / 8, 0.34, 0.08, col);
      }
  }
  if (name) plane(p, sign(name, '#' + dark.toString(16)), 0, 3.56, z + 0.1, 7.9, 0.87);
  b.finish();
}
export function districtBuildings(scene, game) {
  const outer = group(scene);
  for (const side of [-1, 1])
    for (let k = -3; k <= 3; k++) {
      if (k === 0) continue;
      const x = k * 24 - Math.sign(k) * 12;
      const row = group(outer, x, 0, side * 54, side > 0 ? pi : 0);
      const h = group(row);
      h.scale.y = 0.78 + r() * 0.62;
      const b = batch(h);
      b(0, 9, 0, 24, 18, 18, 0x867d6e, wall);
      b.finish();
      face(h, 24, 19, 0, (k + 5) % 6, false);
      store(h, 24, 19, 0, (k + 6) % 4, '');
    }
  const horizon = batch(scene);
  for (let i = 0; i < 132; i++) {
    const a = r() * pi * 2,
      rad = 90 + r() * 95,
      h = 12 + r() ** 2 * 53;
    horizon(
      Math.sin(a) * rad,
      h * 0.5 - 1,
      Math.cos(a) * rad,
      14 + r() * 12,
      h,
      15,
      0x726f66,
      wall,
    );
  }
  horizon.finish();
  for (const side of [-1, 1])
    for (let k = -1; k <= 1; k++) {
      const row = group(outer, side * 61, 0, k * 24, (-side * pi) / 2);
      const b = batch(row);
      b(0, 8, 0, 24, 16, 18, 0x706451, wall);
      b.finish();
      face(row, 24, 19, 0, k + 3, false);
      store(row, 24, 19, 0, k + 1, '');
    }
  return game.houses.map((h) => {
    const base = group(scene, h.x, 0, h.z, h.z > 0 ? pi : 0),
      upper = group(base),
      shop = group(base),
      inside = group(base);
    const b = batch(upper),
      j = batch(inside);
    for (const i of [0, 1, 2, 3]) {
      const w = i % 2 ? 19 : 24,
        d = i % 2 ? 24 : 19;
      face(upper, w, d, (i * pi) / 2, h.id, i === 0 || i === (h.x * h.z > 0 ? 3 : 1));
      store(shop, w, d, (i * pi) / 2, h.id, h.name);
    }
    b(0, 10, 0, 22.6, 12, 17.8, 0x38332d);
    b(0, 19.34, 0, 21.25, 0.43, 16.35, slate, roof);
    b(0, 19.58, 0, 20, 0.14, 15, 0x675f54, wall);
    for (let k = 0; k < 8; k++) {
      const x = (r() - 0.5) * 17,
        z = (r() - 0.5) * 13;
      if (k % 2) {
        b(x, 19.98, z, 2, 0.66, 1.7, 0x948a78);
        b.c(x, 20.32, z, 1.05, 0.08, 1.05, 0x242421);
      } else {
        b(x, 20.66, z, 1.7, 2.2, 0.8, 0x96674a, wall);
        b(x, 21.84, z, 1.94, 0.22, 1, 0xc3aa8f);
        for (let n = -1; n <= 1; n++) b.c(x + n * 0.53, 22.35, z, 0.32, 0.9, 0.32, 0x874733);
      }
    }
    b.finish();
    j(0, 0.11, 0, 24, 0.22, 19, 0xae8d6c, wall);
    for (let i = -2; i <= 2; i++) {
      j(i * 4, 1.9, -1, 0.52, 3.8, 0.52, stone);
      j(i * 4, 0.8, -5, 3, 1.5, 0.7, 0x523e2c);
      if (i) {
        j(i * 4, 0.65, 5, 2.2, 1, 0.9, 0x835934);
        j(i * 4, 1.18, 5, 2.4, 0.12, 1.2, 0xc5af8e);
      }
    }
    j.finish();
    shadow(scene, h.x, h.z, 42, 35, 0.19);
    const ruin = group(base),
      rocks = batch(ruin);
    for (let i = 0; i < 560; i++) {
      const x = (r() - 0.5) * 23,
        z = r() * 19 - 9 + r() ** 4 * 4 * (Math.abs(x) < 7);
      rocks(
        x,
        0.17 + r() ** 2 * (z > 8 ? 0.9 : 2.9),
        z,
        0.27 + r() * 2.65,
        0.25 + r() * 0.66,
        0.55 + r() * 1.35,
        [0x54493e, 0x7a6351, 0x3e3b35, 0x8b7969][i % 4],
        undefined,
        r() * 3,
        r(),
        r(),
      );
    }
    rocks.finish();
    ruin.visible = false;
    const slabs = [];
    for (let i = 0; i < 5; i++) {
      const slab = group(base),
        s = batch(slab);
      s(0, 0, 0, 23.4, 0.42, 18.5, 0x8b8076, wall);
      s(0, 0.24, 0, 22, 0.13, 18, 0x665d55, wall);
      s.finish();
      slabs.push(slab);
      slab.visible = false;
    }
    let start = -1;
    return (time, far, cut, occluded) => {
      if (!h.fallen) {
        upper.visible = !far && !cut;
        shop.visible = !occluded;
        return;
      }
      if (start < 0) start = time;
      const t = time - start;
      ruin.visible = t > 0.48;
      shop.visible = t < 0.41;
      inside.visible = false;
      upper.visible = t < 1.52;
      upper.position.y = -8 * t * t;
      upper.rotation.z = Math.sign(h.x) * 0.105 * t * t;
      upper.scale.y = Math.max(0.03, 1 - 0.28 * t * t);
      for (const [i, o] of slabs.entries()) {
        const dt = Math.max(0, t - i * 0.095);
        o.visible = t > 0.21;
        o.position.y = Math.max(0.4 + i * 0.47, 3.9 + i * 3.51 - 9.6 * dt * dt);
        o.rotation.x = Math.min(0.145, dt * 0.13);
        o.rotation.z = Math.sin(i * 2) * Math.min(dt * 0.1, 0.085);
        o.position.z = Math.min(1, dt) * i * 0.8;
      }
    };
  });
}
