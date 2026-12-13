// Revolution II client: renderer, camera and the link to the simulation worker.
import * as THREE from 'three/webgpu';
import { MapControls } from 'three/addons/controls/MapControls.js';
import { createOverlay } from './overlay';
import type { Snapshot } from '../worker/protocol';
import { startSession } from './session';
import { setupOrders } from './orders';
import { runBench, VIEWS } from './bench';
import { createBlock } from '../sim/block';
import { buildBlockView } from './blockview';
import { setupLook } from './look';
import { createMenView } from './men';

const params = new URLSearchParams(location.search);
const forceWebGL = params.get('renderer') === 'webgl2';

async function start(): Promise<void> {
  const renderer = new THREE.WebGPURenderer({
    antialias: false,
    forceWebGL,
    trackTimestamp: params.has('bench'),
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, Number(params.get('dpr') ?? 2)));
  renderer.setSize(window.innerWidth, window.innerHeight);
  document.body.appendChild(renderer.domElement);
  await renderer.init();
  const isGPU = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend === true;
  const backend = isGPU ? 'WebGPU' : 'WebGL2';

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.3, 3000);
  camera.position.set(-70, 55, -80);

  const look = setupLook(renderer, scene, camera, {
    tier: isGPU ? 'high' : 'low',
    post: params.get('post') !== '0',
  });
  const block = createBlock();
  const view = buildBlockView(block);
  scene.add(view.group);

  const controls = new MapControls(camera, renderer.domElement);
  controls.target.set(0, 0, 0);
  controls.maxPolarAngle = Math.PI * 0.47;
  controls.minDistance = 4;
  controls.maxDistance = 260;
  controls.enableDamping = true;
  // Left drag pans (shift or cmd + left drag turns), right click gives orders.
  controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: null };
  const fixed = VIEWS.find((v) => v.name === params.get('view'));
  if (fixed) {
    camera.position.set(...fixed.pos);
    controls.target.set(...fixed.look);
  }
  controls.update();

  const menView = createMenView();
  scene.add(menView.group);

  let snap: Snapshot | null = null;
  let prev: Snapshot | null = null;
  let receivedAt = 0;
  const session = startSession(params, (next) => {
    prev = snap;
    snap = next;
    receivedAt = performance.now();
  });
  (window as unknown as { __session: unknown }).__session = session; // for tools/coopcheck.mjs
  const orders = setupOrders(
    renderer.domElement,
    camera,
    [view.group],
    () => session.myMen,
    (c) => session.order(c),
  );
  scene.add(orders.marker);

  const show = createOverlay();
  let frames = 0;
  let last = performance.now();

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  if (params.has('bench')) {
    controls.enabled = false;
    await runBench(renderer, camera, backend, look.render);
    return;
  }

  renderer.setAnimationLoop(() => {
    controls.update();
    menView.update(snap, prev, performance.now(), receivedAt);
    orders.tick(performance.now());
    look.render();
    frames++;
    const now = performance.now();
    if (now - last >= 500) {
      const fps = (frames * 1000) / (now - last);
      show({
        backend,
        fps,
        frameMs: (now - last) / frames,
        tick: snap?.tick ?? 0,
        hash: snap?.hash ?? 0,
        simMs: snap?.stepMs ?? 0,
        net: session.status(),
      });
      frames = 0;
      last = now;
    }
  });
}

start().catch((err) => {
  document.body.textContent = `Could not start the renderer: ${String(err)}`;
});
