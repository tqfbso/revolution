// Giving orders with the mouse: right click on the ground, a floor or a roof sends the
// player's squad there (double right click: run; alt + right click: sneak). Left drag pans,
// shift or cmd + left drag turns the camera, the wheel zooms.
// B arms a charge: the next right click sets it off where you click (a breaching charge;
// with shift, a demolition charge). Esc disarms.
import * as THREE from 'three/webgpu';
import { STOREY } from '../sim/block';
import { CMD_BLAST, CMD_MOVE, PACE_RUN, PACE_SNEAK, PACE_WALK, type Command } from '../sim/world';

export const BREACH_POWER = 4;
export const DEMOLITION_POWER = 20;

export interface Orders {
  marker: THREE.Object3D;
  tick(now: number): void;
}

export function setupOrders(
  dom: HTMLElement,
  camera: THREE.Camera,
  pickables: THREE.Object3D[],
  men: () => number[],
  send: (c: Command) => void,
): Orders {
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const marker = new THREE.Mesh(
    new THREE.RingGeometry(0.9, 1.15, 32).rotateX(-Math.PI / 2),
    new THREE.MeshBasicNodeMaterial({
      color: 0xe8e2c8,
      transparent: true,
      opacity: 0.85,
      depthTest: false,
    }),
  );
  marker.renderOrder = 10;
  marker.visible = false;
  let shownAt = 0;
  let lastRight = 0;
  let armed = false;
  const hint = document.createElement('div');
  hint.id = 'hint';
  hint.textContent = 'B: place a charge';
  document.body.appendChild(hint);
  const arm = (on: boolean) => {
    armed = on;
    hint.textContent = on
      ? 'Charge armed: right click to set it off (shift: demolition). Esc to cancel.'
      : 'B: place a charge';
    hint.classList.toggle('armed', on);
  };
  window.addEventListener('keydown', (e) => {
    if (e.key === 'b' || e.key === 'B') arm(!armed);
    else if (e.key === 'Escape') arm(false);
  });

  dom.addEventListener('contextmenu', (e) => e.preventDefault());
  dom.addEventListener('pointerdown', (e) => {
    if (e.button !== 2) return;
    const r = dom.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(pickables, true)[0];
    if (!hit) return;
    // Step back off a wall toward the camera, then read the level from the height.
    const p = hit.point.clone();
    if (hit.face && Math.abs(hit.face.normal.y) < 0.5) {
      const n = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
      p.addScaledVector(n, 0.7);
    }
    const level = Math.max(0, Math.min(5, Math.floor((p.y * 1000 + 600) / STOREY)));
    const now = performance.now();
    if (armed) {
      send({
        type: CMD_BLAST,
        men: [],
        x: Math.round(p.x * 1000),
        z: Math.round(p.z * 1000),
        level,
        pace: 0,
        power: e.shiftKey ? DEMOLITION_POWER : BREACH_POWER,
      });
      arm(false);
      return;
    }
    const pace = e.altKey ? PACE_SNEAK : now - lastRight < 350 ? PACE_RUN : PACE_WALK;
    lastRight = now;
    send({
      type: CMD_MOVE,
      men: men(),
      x: Math.round(p.x * 1000),
      z: Math.round(p.z * 1000),
      level,
      pace,
    });
    marker.position.set(p.x, (level * STOREY) / 1000 + 0.15, p.z);
    marker.visible = true;
    shownAt = now;
  });

  return {
    marker,
    tick(now) {
      if (marker.visible && now - shownAt > 1500) marker.visible = false;
    },
  };
}
