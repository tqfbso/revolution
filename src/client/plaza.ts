import * as THREE from 'three/webgpu';
import type { Terrain } from './terrain';
import { MAP_CELLS, T_WATER } from '../sim/map';

// Local paving, weathered lane markings and inlaid stone plaza. One shared map for all fronts.
function paving() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1536;
  const c = canvas.getContext('2d')!;
  let seed = 35;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  c.translate(768, 768);
  c.fillStyle = '#454948';
  c.fillRect(-768, -768, 1536, 1536);
  for (let y = -768; y < 768; y += 18)
    for (let x = -768; x < 768; x += 36) {
      const l = 100 + rand() * 15;
      c.fillStyle = 'rgb(' + l + ',' + (l + 1) + ',' + (l - 2) + ')';
      c.fillRect(x + (y % 36 ? 0 : 18), y, 35, 17);
    }
  const arc = (r: number, w: number, color: string) => {
    c.strokeStyle = color;
    c.lineWidth = w;
    c.beginPath();
    c.arc(0, 0, r, 0, 2 * Math.PI);
    c.stroke();
  };
  arc(260, 495, '#b2aa9a88');
  arc(505, 8, '#ddd4bd');
  arc(490, 14, '#575655');
  arc(390, 7, '#dac9a8');
  arc(176, 12, '#6c6961');
  arc(155, 3, '#e6d9b7');
  for (let k = 0; k < 4; k++) {
    c.rotate(Math.PI / 2);
    c.fillStyle = '#aaa598';
    c.fillRect(-106, 508, 212, 264);
    c.fillStyle = '#44484b';
    c.fillRect(-98, 510, 196, 262);
    c.fillStyle = '#e7ddbd';
    for (let j = -85; j < 92; j += 16) c.fillRect(j, 537, 8, 36);
    for (let j = 0; j < 5; j++) c.fillRect(-2, 595 + j * 44, 4, 22);
    for (const x of [-94, 94]) c.fillRect(x, 514, 2, 260);
    c.fillStyle = '#655e58';
    c.fillRect(-24, 177, 48, 310);
    c.fillStyle = '#c5bcaa';
    c.fillRect(-20, 177, 40, 310);
  }
  for (let k = 0; k < 32; k++) {
    c.rotate(Math.PI / 16);
    c.fillStyle = '#605d56';
    c.fillRect(-1, 185, 2, 303);
    c.fillStyle = '#b5aa97';
    c.fillRect(-10, 411, 20, 60);
  }
  for (let j = 0; j < 46; j++) {
    const x = rand() * 1200 - 600,
      y = rand() * 1200 - 600;
    c.save();
    c.translate(x, y);
    c.rotate(rand() * 6);
    for (const offset of [-7, 7]) {
      c.strokeStyle = '#211e1a33';
      c.lineWidth = 4;
      c.beginPath();
      c.moveTo(offset, 0);
      c.quadraticCurveTo(offset, 42, offset + 35, 95);
      c.stroke();
    }
    c.restore();
  }
  const pixels = c.getImageData(0, 0, 1536, 1536);
  for (let k = 0; k < pixels.data.length; k += 4) {
    const x = ((k / 4) % 1536) - 768,
      y = Math.floor(k / 6144) - 768;
    const n = rand() * 34 - 17 + 5 * Math.sin(x / 32) * Math.cos(y / 69);
    for (let j = 0; j < 3; j++) pixels.data[k + j] += n;
    pixels.data[k + 3] = Math.max(0, Math.min(236, 2 * (760 - Math.hypot(x, y)) + n));
  }
  c.putImageData(pixels, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
export function plaza(terrain: Terrain, scene: THREE.Scene, route: number[]) {
  const map = terrain.map;
  const mat = new THREE.MeshStandardMaterial({
    map: paving(),
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    roughness: 0.72,
  });
  for (const t of route) {
    const x = map.townX[t] / 1024,
      z = map.townY[t] / 1024;
    const geo = new THREE.PlaneGeometry(96, 96, 48, 48);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    for (let j = 0; j < pos.count; j++) {
      const a = x + pos.getX(j),
        b = z + pos.getZ(j);
      pos.setXYZ(
        j,
        a,
        terrain.heightAt(a, b) +
          (map.type[(b >> 2) * MAP_CELLS + (a >> 2)] === T_WATER ? -1 : 0.055),
        b,
      );
    }
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.renderOrder = -1;
    scene.add(mesh);
  }
}
