import * as THREE from 'three/webgpu';
import type { Terrain } from './terrain';
import type { RtsCamera } from './camera';

// A wind-driven column is a stack of expanding billboards. All columns share one draw.
function cloud() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const c = canvas.getContext('2d')!;
  for (let k = 0; k < 95; k++) {
    const r = 16 + 12 * Math.sin(k * 57),
      d = 34 * Math.cos(k * 21);
    const x = 64 + d * Math.cos(k * 7),
      y = 64 + d * Math.sin(k * 7);
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, '#ffffff8a');
    g.addColorStop(1, '#ffffff00');
    c.fillStyle = g;
    c.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  return new THREE.CanvasTexture(canvas);
}

export function atmosphere(
  scene: THREE.Scene,
  terrain: Terrain,
  rts: RtsCamera,
  night: boolean,
  structures: import('./structures').StructureView,
) {
  const plane = new THREE.PlaneGeometry(1, 1);
  const material = new THREE.MeshBasicMaterial({
    map: cloud(),
    transparent: true,
    depthWrite: false,
    opacity: 0.48,
  });
  const smoke = new THREE.InstancedMesh(plane, material, 60);
  const ember = new THREE.InstancedMesh(
    plane,
    new THREE.MeshBasicMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
    180,
  );
  const flare = new THREE.InstancedMesh(
    plane,
    new THREE.MeshBasicMaterial({
      map: material.map,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
    12,
  );
  for (const obj of [smoke, ember, flare]) {
    obj.frustumCulled = false;
    scene.add(obj);
  }
  const pose = new THREE.Object3D(),
    colour = new THREE.Color();
  const pools = Array.from({ length: 3 }, () => {
    const light = new THREE.PointLight(0xff7125, 0, 23, 1.65);
    scene.add(light);
    return light;
  });
  const sources: { x: number; y: number; z: number }[] = [];
  let last = -1;
  function set(
    mesh: THREE.InstancedMesh,
    n: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    angle: number,
  ) {
    pose.position.set(x, y, z);
    pose.quaternion.copy(rts.camera.quaternion);
    pose.rotateZ(angle);
    pose.scale.set(w, h, 1);
    pose.updateMatrix();
    mesh.setMatrixAt(n, pose.matrix);
    mesh.setColorAt(n, colour);
  }
  return (t: number, front: number) => {
    if (front !== last) {
      last = front;
      sources.length = 0;
      const m = terrain.map;
      // Place heat on roofs at the perimeter, leaving the command area readable.
      for (let k = 0; k < 3; k++) {
        const a = k * 2.1 + 0.4,
          x = m.townX[front] / 1024 + Math.cos(a) * 70,
          z = m.townY[front] / 1024 + Math.sin(a) * 70;
        let best = 1e9,
          px = x,
          pz = z,
          h = 0;
        for (let j = 0; j < m.structCount; j++) {
          const ax = m.sX[j] * 4 + 2 * m.sW[j],
            az = m.sY[j] * 4 + 2 * m.sH[j],
            d = (ax - x) ** 2 + (az - z) ** 2;
          if (d < best && m.sFloors[j] > 0) {
            best = d;
            px = ax;
            pz = az;
            h = structures.topOf(j) - terrain.heightAt(px, pz);
          }
        }
        const y = terrain.heightAt(px, pz) + h;
        sources.push({ x: px, z: pz, y });
        pools[k].position.set(px, y + 3, pz);
      }
    }
    for (let k = 0; k < 3; k++) {
      const p = sources[k],
        f = t + k * 3.5;
      pools[k].intensity =
        (night ? 155 : 95) * (1 + 0.17 * Math.sin(f * 11) + 0.08 * Math.sin(17 * f));
      for (let j = 0; j < 20; j++) {
        const age = (f * 0.115 + j / 20) % 1;
        const size = (11 + age * 42) * Math.min(1, age * 15, (1 - age) * 6);
        const light = (0.045 + 0.15 * age + 0.025 * Math.sin(j * 24)) * (night ? 0.24 : 1);
        colour.setRGB(light * 1.08, light, light * 0.97);
        set(
          smoke,
          k * 20 + j,
          p.x + age * age * 43 + Math.sin(f + j) * age * 5,
          p.y + age * 58,
          p.z + age * 14 + Math.sin(j * 16) * age * 6,
          size,
          size * 1.15,
          f * 0.24 + j,
        );
      }
      for (let j = 0; j < 4; j++) {
        const age = (f * 0.9 + j / 4) % 1;
        colour.setRGB(3 * (1 - age), 0.58 * (1 - age) ** 2, 0.04);
        set(
          flare,
          k * 4 + j,
          p.x + Math.sin(j * 7 + f) * 2,
          p.y + age * 5,
          p.z + Math.cos(j * 7) * 2,
          8,
          10 + 4 * Math.sin(f * 11 + j),
          age,
        );
      }
      for (let j = 0; j < 60; j++) {
        const age = (f * 0.36 + j / 60) % 1;
        colour.setRGB(5, 1.2 * (1 - age), 0.12);
        set(
          ember,
          k * 60 + j,
          p.x + age ** 2 * 15 + Math.sin(7 * j + f) * age * 6,
          p.y + age * (12 + 8 * Math.sin(j * 5)),
          p.z + Math.sin(j * 17) * 6 * age,
          0.13 * (1 - age),
          0.55 * (1 - age),
          -age,
        );
      }
    }
    for (const obj of [smoke, ember, flare]) {
      obj.instanceMatrix.needsUpdate = true;
      obj.instanceColor!.needsUpdate = true;
    }
  };
}
