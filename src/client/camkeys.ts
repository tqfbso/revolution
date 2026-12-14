// Keyboard camera: W A S D or the arrow keys pan along the ground, Q and E turn around the
// point in view. Speed grows with the distance, so it feels the same close in and high up.
import * as THREE from 'three/webgpu';
import type { MapControls } from 'three/addons/controls/MapControls.js';

const PAN: Record<string, [number, number]> = {
  w: [0, 1],
  arrowup: [0, 1],
  s: [0, -1],
  arrowdown: [0, -1],
  a: [-1, 0],
  arrowleft: [-1, 0],
  d: [1, 0],
  arrowright: [1, 0],
};

export function setupCameraKeys(camera: THREE.Camera, controls: MapControls): (dt: number) => void {
  const held = new Set<string>();
  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement || e.metaKey || e.ctrlKey) return;
    const k = e.key.toLowerCase();
    if (PAN[k] || k === 'q' || k === 'e') {
      held.add(k);
      if (k.startsWith('arrow')) e.preventDefault();
    }
  });
  window.addEventListener('keyup', (e) => held.delete(e.key.toLowerCase()));
  window.addEventListener('blur', () => held.clear());
  const fwd = new THREE.Vector3();
  const right = new THREE.Vector3();
  const move = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  return (dt) => {
    if (held.size === 0) return;
    const step = Math.min(dt, 0.1);
    fwd.subVectors(controls.target, camera.position).setY(0).normalize();
    right.crossVectors(fwd, up).normalize();
    move.set(0, 0, 0);
    for (const k of held) {
      const p = PAN[k];
      if (p) move.addScaledVector(right, p[0]).addScaledVector(fwd, p[1]);
    }
    if (move.lengthSq() > 0) {
      const dist = camera.position.distanceTo(controls.target);
      move.normalize().multiplyScalar(Math.max(8, dist * 0.9) * step);
      camera.position.add(move);
      controls.target.add(move);
    }
    const turn = (held.has('q') ? 1 : 0) - (held.has('e') ? 1 : 0);
    if (turn !== 0) {
      const off = camera.position.clone().sub(controls.target);
      off.applyAxisAngle(up, turn * 1.6 * step);
      camera.position.copy(controls.target).add(off);
      camera.lookAt(controls.target);
    }
  };
}
