import * as THREE from 'three/webgpu';
import { MAP_SIZE } from '../sim/map';
import type { Terrain } from './terrain';

// A single terrain-conforming decal. No extra obstacles or changes to pathfinding.
export function stagingArea(terrain: Terrain, scene: THREE.Scene) {
  const { map } = terrain;
  const x = map.startX[0] * 4 + 6,
    z = map.startY[0] * 4 + 6;
  const sign = x < MAP_SIZE / 2 ? 1 : -1;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const c = canvas.getContext('2d')!;
  let state = 356;
  const random = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
  c.fillStyle = '#34393d';
  c.fillRect(50, 60, 410, 890);
  c.fillRect(410, 280, 565, 165);
  c.fillRect(410, 680, 565, 210);
  for (let j = 0; j < 16; j++)
    for (let i = 0; i < 16; i++) {
      c.fillStyle = 'rgba(199,198,178,' + (0.29 + random() * 0.12) + ')';
      const px = i * 64,
        py = j * 64;
      if (
        (i >= 1 && i <= 6 && j >= 1 && j <= 13) ||
        (i >= 7 && i <= 14 && ((j >= 5 && j <= 6) || (j >= 11 && j <= 13)))
      )
        c.fillRect(px, py, 63, 63);
    }
  c.strokeStyle = '#dcb557';
  c.lineWidth = 4;
  c.strokeRect(82, 84, 346, 784);
  c.strokeRect(144, 145, 220, 220);
  c.setLineDash([25, 18]);
  for (const y of [387, 799]) {
    c.beginPath();
    c.moveTo(245, y);
    c.lineTo(956, y);
    c.stroke();
  }
  c.setLineDash([]);
  c.strokeStyle = '#e5dfbf';
  for (let k = 0; k < 7; k++) c.strokeRect(90 + 54 * k, 638, 52, 119);
  c.fillStyle = '#ebddba';
  c.font = 'bold 60px sans-serif';
  c.fillText('HQ   01', 146, 522);
  for (let j = 0; j < 12; j++) {
    c.fillStyle = '#e5ac32';
    c.fillRect(111 + j * 24, 551, 12, 24);
  }
  c.globalCompositeOperation = 'source-atop';
  for (let i = 0; i < 210; i++) {
    const x = random() * 1024,
      y = random() * 1024;
    const g = c.createRadialGradient(x, y, 0, x, y, 8 + random() * 82);
    g.addColorStop(0, '#10141755');
    g.addColorStop(1, '#18171600');
    c.fillStyle = g;
    c.fillRect(x - 90, y - 90, 180, 180);
  }
  const data = c.getImageData(0, 0, 1024, 1024);
  for (let k = 0; k < data.data.length; k += 4) {
    const n = random() * 38 - 19;
    for (let j = 0; j < 3; j++) data.data[k + j] += n;
    data.data[k + 3] *= 0.83 + 0.16 * random();
  }
  c.putImageData(data, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const geo = new THREE.PlaneGeometry(56, 56, 56, 56);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let k = 0; k < pos.count; k++) {
    const a = x + 14 * sign + pos.getX(k),
      b = z + 14 + pos.getZ(k);
    pos.setXYZ(k, a, terrain.heightAt(a, b) + 0.055, b);
  }
  if (sign < 0) {
    tex.repeat.x = -1;
    tex.offset.x = 1;
  }
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    roughness: 0.87,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const yard = new THREE.Mesh(geo, mat);
  yard.receiveShadow = true;
  scene.add(yard);
}
