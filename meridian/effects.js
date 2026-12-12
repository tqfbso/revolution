import * as T from 'three';
import { paint, rng as r, pi, group, batch, metal, plane } from './studio.js';
import { clamp } from './district.js';
function puff() {
  const t = paint(256, 256, (c) => {
    for (let i = 0; i < 1150; i++) {
      const a = r() * pi * 2,
        d = r() ** 0.74 * 103,
        x = 128 + Math.cos(a) * d,
        y = 128 + Math.sin(a) * d,
        size = 7 + r() * 34;
      const g = c.createRadialGradient(x, y, 0, x, y, size);
      const l = 120 + r() * 135;
      g.addColorStop(0, 'rgba(' + l + ',' + l + ',' + l + ',' + 0.24 * (1 - d / 105) + ')');
      g.addColorStop(1, '#ffffff00');
      c.fillStyle = g;
      c.fillRect(x - size, y - size, size * 2, size * 2);
    }
  });
  return t;
}
const smoke = puff(),
  glow = paint(128, 128, (c) => {
    const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'white');
    g.addColorStop(0.14, '#ffdc88ed');
    g.addColorStop(0.35, '#ff702991');
    g.addColorStop(1, '#ff4a0000');
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  });
const burn = paint(256, 256, (c) => {
  for (let i = 0; i < 2500; i++) {
    const a = r() * pi * 2,
      d = r() ** 2 * 113;
    c.fillStyle = '#170f0999';
    c.beginPath();
    c.arc(128 + Math.cos(a) * d, 128 + Math.sin(a) * d, r() ** 4 * 5 + 0.5, 0, 7);
    c.fill();
  }
});
function sprite(scene, hot) {
  const s = new T.Sprite(
    new T.SpriteMaterial({
      map: hot ? glow : smoke,
      transparent: true,
      depthWrite: false,
      blending: hot ? T.AdditiveBlending : T.NormalBlending,
      toneMapped: !hot,
    }),
  );
  scene.add(s);
  return s;
}
export function effects(scene, game) {
  const plumes = [],
    marks = [],
    dust = [],
    rays = [],
    bits = [];
  const box = new T.BoxGeometry(),
    bronze = new T.MeshStandardMaterial({ color: 0x564338 });
  const line = new T.MeshBasicMaterial({
    color: 0xffbc64,
    toneMapped: false,
    transparent: true,
    opacity: 0.93,
  });
  const decal = new T.MeshBasicMaterial({
    map: burn,
    opacity: 0.31,
    transparent: true,
    depthWrite: false,
  });
  function scar(x, z, d) {
    const o = plane(scene, burn, x, 0.062, z, d, d, r() * 6, true, decal);
    marks.push(o);
    if (marks.length > 65) {
      const old = marks.shift();
      scene.remove(old);
      old.geometry.dispose();
    }
  }
  function fire(x, y, z, size) {
    const particles = [];
    for (let i = 0; i < 32; i++) {
      const hot = i < 12,
        o = sprite(scene, hot);
      if (!hot) o.material.color.setScalar(0.045 + 0.13 * r());
      particles.push({ o, hot, f: r(), v: r(), angle: r() * 6 });
    }
    const lamp = new T.PointLight(0xff5c0b, 55 * size, 9 * size);
    lamp.position.set(x, y + 1, z);
    scene.add(lamp);
    plumes.push({ x, y, z, size, particles, lamp });
  }
  fire(-26, 1.05, -8.6, 1.66);
  fire(29, 1, -6, 0.85);
  fire(8, 7, -45, 2);
  for (const [x, z] of [
    [-23, 3],
    [29, -6],
    [12, 5],
    [-31, -6],
    [-5, -7],
    [19, -4],
    [-27, -9],
  ])
    scar(x, z, 4 + r() * 6);
  const debris = batch(scene);
  for (let k = 0; k < 600; k++) {
    const x = r() * 70 - 35,
      z = r() * 15 - 7;
    if (Math.cos(x * 0.33 + z) > 0.12) continue;
    const a = 0.05 + r() ** 5 * 0.61;
    debris(
      x,
      a * 0.18,
      z,
      a,
      0.46 * a,
      0.83 * a,
      k % 2 ? 0x514336 : 0x917361,
      undefined,
      r() * 4,
      r() * 0.51,
    );
  }
  debris.finish();
  for (let i = 0; i < 170; i++) {
    const o = new T.Mesh(box, bronze);
    o.visible = false;
    o.castShadow = true;
    scene.add(o);
    bits.push(o);
  }
  const take = (arr) => {
    const item = arr.shift();
    arr.push(item);
    item.visible = true;
    return item;
  };
  for (let i = 0; i < 46; i++) {
    const o = new T.Mesh(box, line);
    o.visible = false;
    scene.add(o);
    rays.push(o);
  }
  for (let i = 0; i < 95; i++) {
    const o = sprite(scene, false);
    o.visible = false;
    dust.push(o);
  }
  function burst(x, y, z, n, size) {
    for (let i = 0; i < n; i++) {
      const o = take(dust);
      o.position.set(x + (r() - 0.5) * size * 2, y + r() * size, z + (r() - 0.5) * size);
      o.userData = {
        life: 1,
        rad: size * (1 + r()),
        rate: (0.6 + r() * 0.25) / size,
        dx: r() * 2 - 1,
        dz: r() * 2 - 1,
      };
      o.material.rotation = r() * 6;
      o.material.color.set(0xd2be9f);
    }
  }
  function trigger(e) {
    if (e.type === 'clash') {
      const o = take(rays),
        end = new T.Vector3(e.tx + r() * 2 - 1, 0.6 + r(), e.tz + r() * 2 - 1);
      o.position.set(e.x + r() - 0.5, 1.24, e.z + r() - 0.5);
      o.lookAt(end);
      o.userData = { start: o.position.clone(), end, t: 0 };
      o.scale.set(0.037, 0.037, Math.min(2.65, o.position.distanceTo(end) * 0.66));
      if (r() < 0.48) burst(end.x, 0.24, end.z, 2, 0.65);
      if (r() < 0.12) scar(end.x, end.z, 2.4);
    }
    if (e.type === 'impact' || e.type === 'fall') {
      const big = e.type === 'fall',
        x = e.x,
        z = e.z;
      burst(x, big ? 1 : 4, z, big ? 64 : 11, big ? 6 : 2);
      scar(x, z, 10);
      if (big) {
        if (e.id === 0) plumes[0].y = 0.55;
        fire(x + 2, 2, z, 1.06);
      }
      for (let i = 0; i < (big ? 135 : 21); i++) {
        const o = take(bits);
        o.position.set(x + (r() - 0.5) * (big ? 19 : 4), r() * (big ? 13 : 6) + 2, z);
        o.userData = {
          v: new T.Vector3(r() * 8 - 4, r() * 5, Math.sign(-z) * r() * (big ? 5 : 3)),
          age: 0,
        };
        o.scale.setScalar(0.07 + r() * (big ? 0.63 : 0.24));
      }
    }
  }
  const flags = game.sites.map((site) => {
    const p = group(scene, site.x, 0, site.z),
      b = batch(p);
    b.c(0, 2.24, 0, 0.077, 4.48, 0.077, 0x93918a, metal);
    b.c(0, 0.29, 0, 0.43, 0.58, 0.43, 0x454134);
    b.finish();
    const flag = new T.Mesh(
      new T.PlaneGeometry(1.84, 1.1, 14, 4).translate(0.92, 3.84, 0),
      new T.MeshStandardMaterial({ side: T.DoubleSide }),
    );
    p.add(flag);
    return flag;
  });
  return {
    trigger,
    frame(t, dt) {
      for (const [i, f] of flags.entries()) {
        const pos = f.geometry.attributes.position;
        for (let j = 0; j < pos.count; j++)
          pos.setZ(j, 0.12 * pos.getX(j) * Math.sin(t * 4 - pos.getX(j) * 4 + pos.getY(j)));
        pos.needsUpdate = true;
        f.geometry.computeVertexNormals();
        f.material.color.set([0xebe2cb, 0xe23322, 0x1c73cf][game.sites[i].owner + 1]);
      }
      for (const { x, y, z, particles, size, lamp } of plumes) {
        lamp.intensity = size * (56 + 21 * Math.sin(t * 16));
        for (const { o, hot, f, v, angle } of particles) {
          const a = (t * (hot ? 1.32 : 0.127) * (1 + v * 0.44) + f) % 1;
          const w = hot ? (1.45 + v) * (1 - 0.75 * a) : 3.6 + a * 8.9;
          o.position.set(
            x + size * (Math.sin(angle + t * 0.53) * v * 1.22 + (hot ? 0.61 : a * 5.6) * a),
            y + size * a * (hot ? 2.9 : 10),
            z + size * (v - 0.5) * 2.25,
          );
          o.scale.set(w * size, w * size * (hot ? 2.1 : 1), 1);
          o.material.rotation = angle + t * 0.15;
          o.material.opacity = (hot ? 0.99 : 0.88) * (1 - a ** 1.7);
        }
      }
      for (const o of dust)
        if (o.visible) {
          const a = o.userData;
          a.life -= dt * a.rate;
          o.visible = a.life > 0;
          o.scale.setScalar(a.rad * (2.3 - a.life));
          o.position.x += a.dx * dt * 1.8;
          o.position.y += dt * 0.88;
          o.position.z += a.dz * dt * 1.7;
          o.material.opacity = clamp(a.life, 0, 0.77);
        }
      for (const o of rays)
        if (o.visible) {
          const a = o.userData;
          a.t += dt * 5.7;
          o.position.lerpVectors(a.start, a.end, a.t);
          o.visible = a.t < 1;
        }
      for (const o of bits)
        if (o.visible && o.userData.age < 5) {
          const a = o.userData;
          a.age += dt;
          a.v.y -= 15 * dt;
          o.position.addScaledVector(a.v, dt);
          if (o.position.y < 0.13) {
            o.position.y = 0.13;
            a.v.multiplyScalar(0.34);
            a.v.y *= -1;
            if (a.v.y < 1) a.age = 6;
          }
          o.rotation.x += dt * 4;
          o.rotation.y += dt * 6;
        }
    },
  };
}
