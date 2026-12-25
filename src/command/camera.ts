// The commander's eye: W A S D to move, Q and E to turn, wheel to come down among the men or go
// up over the town. The wheel never opens the paper map: a pale sheet over a grey battle is a flash. The lower it is, the flatter it looks, so close in you see faces and fronts.
import * as THREE from 'three/webgpu';

const PAN: Record<string, [number, number]> = {
  KeyW: [0, 1],
  ArrowUp: [0, 1],
  KeyS: [0, -1],
  ArrowDown: [0, -1],
  KeyA: [-1, 0],
  ArrowLeft: [-1, 0],
  KeyD: [1, 0],
  ArrowRight: [1, 0],
};
const MIN = 17;
const MAX = 430;

export interface Eye {
  camera: THREE.PerspectiveCamera;
  look: THREE.Vector3;
  dist: number;
  readonly yaw: number;
  step(dt: number): void;
  to(x: number, z: number, dist?: number, yaw?: number): void;
  on: boolean;
  /** how far it goes west, east, north and south, in metres */
  reach: readonly [number, number, number, number];
}

export function eye(canvas: HTMLElement, height: (x: number, z: number) => number): Eye {
  const camera = new THREE.PerspectiveCamera(30, 1, 2, 14000);
  const held = new Set<string>();
  const goal = { x: 0, z: 0, dist: 150, yaw: 0 };
  const now = { x: 0, y: 2, z: 0, dist: 150, yaw: 0 };
  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (PAN[e.code] || e.code === 'KeyQ' || e.code === 'KeyE') held.add(e.code);
  });
  window.addEventListener('keyup', (e) => held.delete(e.code));
  window.addEventListener('blur', () => held.clear());
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      if (!self.on) return;
      const k = Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * (e.ctrlKey ? 0.012 : 0.0032));
      goal.dist = Math.min(MAX, Math.max(MIN, goal.dist * k));
    },
    { passive: false },
  );
  // Safari tells of a pinch in its own way, and would blow up the whole page, cards and all.
  let pinch = 1;
  for (const type of ['gesturestart', 'gesturechange', 'gestureend'])
    window.addEventListener(
      type,
      (e) => {
        e.preventDefault();
        const { scale } = e as Event & { scale?: number };
        if (!scale || !self.on) return;
        if (type === 'gesturechange')
          goal.dist = Math.min(MAX, Math.max(MIN, (goal.dist * pinch) / scale));
        pinch = type === 'gestureend' ? 1 : scale;
      },
      { passive: false },
    );
  // Nor may the page itself move or grow under a swipe that starts on a card.
  window.addEventListener('wheel', (e) => e.preventDefault(), { passive: false });
  const self: Eye = {
    camera,
    look: new THREE.Vector3(),
    dist: 150,
    get yaw() {
      return now.yaw;
    },
    on: true,
    reach: [-560, 500, -640, 600],
    to(x, z, dist, yaw) {
      goal.x = x;
      goal.z = z;
      if (dist !== undefined) goal.dist = dist;
      if (yaw !== undefined) goal.yaw = yaw;
    },
    step(dt) {
      let r = 0;
      let f = 0;
      if (self.on)
        for (const k of held) {
          const p = PAN[k];
          if (p) {
            r += p[0];
            f += p[1];
          }
          if (k === 'KeyQ') goal.yaw += 1.25 * dt;
          if (k === 'KeyE') goal.yaw -= 1.25 * dt;
        }
      if (r || f) {
        const v = ((14 + goal.dist * 0.62) * dt) / Math.hypot(r, f);
        const s = Math.sin(goal.yaw);
        const c = Math.cos(goal.yaw);
        goal.x += (r * c - f * s) * v;
        goal.z += (-r * s - f * c) * v;
      }
      const [west, east, north, south] = self.reach;
      goal.x = Math.max(west, Math.min(east, goal.x));
      goal.z = Math.max(north, Math.min(south, goal.z));
      const k = 1 - Math.exp(-dt * 7);
      now.x += (goal.x - now.x) * k;
      now.z += (goal.z - now.z) * k;
      now.dist += (goal.dist - now.dist) * k;
      now.yaw += (goal.yaw - now.yaw) * k;
      now.y += (height(now.x, now.z) + 1.2 - now.y) * (1 - Math.exp(-dt * 3));
      const t = Math.log(now.dist / MIN) / Math.log(MAX / MIN);
      const pitch = 0.17 + 0.62 * t * t + 0.16 * t;
      const h = Math.cos(pitch) * now.dist;
      camera.position.set(
        now.x + Math.sin(now.yaw) * h,
        now.y + Math.sin(pitch) * now.dist,
        now.z + Math.cos(now.yaw) * h,
      );
      const floor = height(camera.position.x, camera.position.z) + 1.7;
      if (camera.position.y < floor) camera.position.y = floor;
      self.look.set(now.x, now.y, now.z);
      self.dist = now.dist;
      camera.lookAt(self.look);
      camera.near = Math.max(0.6, now.dist * 0.12);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
    },
  };
  return self;
}
