/* global document */
import * as T from 'three';
import { random } from './district.js';
export const rng = random(98122),
  pi = Math.PI;
export function paint(w, h, fn) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  fn(g, w, h);
  const map = new T.CanvasTexture(c);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}
export function grain(c, w, h, str = 28) {
  const im = c.getImageData(0, 0, w, h),
    data = im.data;
  for (let j = 0; j < data.length; j += 4) {
    const r = (rng() - 0.5) * str;
    for (let i = j; i < j + 3; i++) data[i] += r;
  }
  c.putImageData(im, 0, 0);
}
export function mat(map, opt = {}) {
  return new T.MeshStandardMaterial({ map, roughness: 0.85, ...opt });
}
const cube = new T.BoxGeometry(),
  cyl = new T.CylinderGeometry(0.5, 0.5, 1, 12),
  ball = new T.IcosahedronGeometry(0.5, 1),
  defaultMat = mat(null);
export const group = (parent, x = 0, y = 0, z = 0, ry = 0) => {
  const g = new T.Group();
  g.position.set(x, y, z);
  g.rotation.y = ry;
  parent.add(g);
  return g;
};
const obj = new T.Object3D(),
  color = new T.Color();
export function batch(parent) {
  const batches = new Map();
  function add(geo, x, y, z, w, h, d, col, m = defaultMat, ry = 0, rx = 0, rz = 0) {
    let key = geo.id + '-' + m.id;
    if (!batches.has(key)) batches.set(key, { geo, m, a: [] });
    obj.position.set(x, y, z);
    obj.scale.set(w, h, d);
    obj.rotation.set(rx, ry, rz, 'YXZ');
    obj.updateMatrix();
    batches.get(key).a.push([obj.matrix.clone(), color.set(col).clone()]);
  }
  const b = (...a) => add(cube, ...a);
  b.c = (...a) => add(cyl, ...a);
  b.s = (...a) => add(ball, ...a);
  b.finish = () => {
    for (const { geo, m, a } of batches.values()) {
      const mesh = new T.InstancedMesh(geo, m, a.length);
      a.forEach(([mx, c], i) => {
        mesh.setMatrixAt(i, mx);
        mesh.setColorAt(i, c);
      });
      mesh.castShadow = mesh.receiveShadow = true;
      parent.add(mesh);
    }
    batches.clear();
  };
  return b;
}
export function plane(parent, map, x, y, z, w, h, ry = 0, flat = false, m = null) {
  const o = new T.Mesh(new T.PlaneGeometry(w, h), m || mat(map));
  o.position.set(x, y, z);
  o.rotation.set(flat ? -pi / 2 : 0, ry, 0, 'YXZ');
  o.receiveShadow = true;
  parent.add(o);
  return o;
}
export const shade = paint(128, 128, (c) => {
  const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, '#0d0705cc');
  g.addColorStop(0.56, '#0d070574');
  g.addColorStop(1, '#0d070500');
  c.fillStyle = g;
  c.fillRect(0, 0, 128, 128);
});
const contact = new T.MeshBasicMaterial({ map: shade, transparent: true, depthWrite: false });
export const shadow = (p, x, z, w, d, y = 0.025) =>
  plane(p, shade, x, y, z, w, d, 0, true, contact);
export const metal = mat(null, { roughness: 0.42, metalness: 0.55 });
export const glass = mat(null, { roughness: 0.18, metalness: 0.38 });
export const light = new T.MeshBasicMaterial({ color: 0xffdc99 });
export function sign(str, bg = '#173735', fg = '#ffe8b9', size = 74) {
  return paint(1024, 128, (c, w, h) => {
    c.fillStyle = bg;
    c.fillRect(0, 0, w, h);
    c.fillStyle = fg;
    c.strokeStyle = fg;
    c.lineWidth = 2;
    c.strokeRect(6, 6, w - 12, h - 12);
    c.textAlign = 'center';
    c.font = 'bold ' + size + 'px Georgia,serif';
    c.fillText(str, 512, 90, 955);
    grain(c, w, h, 20);
  });
}
