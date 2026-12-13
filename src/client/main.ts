// Revolution II client: renderer, camera and the link to the simulation worker.
import * as THREE from 'three/webgpu';
import { MapControls } from 'three/addons/controls/MapControls.js';
import { createOverlay } from './overlay';
import type { FromWorker, Snapshot } from '../worker/protocol';
import { runBench, VIEWS } from './bench';
import { createBlock } from '../sim/block';
import { buildBlockView } from './blockview';
import { setupLook } from './look';

const params = new URLSearchParams(location.search);
const forceWebGL = params.get('renderer') === 'webgl2';

async function start(): Promise<void> {
  const renderer = new THREE.WebGPURenderer({ antialias: false, forceWebGL });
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
  const fixed = VIEWS.find((v) => v.name === params.get('view'));
  if (fixed) {
    camera.position.set(...fixed.pos);
    controls.target.set(...fixed.look);
  }
  controls.update();

  // Placeholder men from the simulation: one capsule each.
  const capsule = new THREE.CapsuleGeometry(0.25, 1.2, 4, 8);
  capsule.translate(0, 0.85, 0);
  const men = new THREE.InstancedMesh(
    capsule,
    new THREE.MeshStandardNodeMaterial({ color: 0x4d5a3f, roughness: 0.8 }),
    256,
  );
  men.count = 0;
  men.castShadow = true;
  men.frustumCulled = false;
  scene.add(men);

  let snap: Snapshot | null = null;
  const worker = new Worker(new URL('../worker/sim.worker.ts', import.meta.url), {
    type: 'module',
  });
  worker.onmessage = (e: MessageEvent<FromWorker>) => {
    snap = e.data;
  };
  worker.postMessage({ type: 'start', seed: 7 });

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const p = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);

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
    if (snap) {
      men.count = snap.count;
      for (let i = 0; i < snap.count; i++) {
        p.set(snap.pos[i * 3], snap.pos[i * 3 + 1], snap.pos[i * 3 + 2]);
        q.setFromAxisAngle(up, -snap.heading[i]);
        men.setMatrixAt(i, m.compose(p, q, one));
      }
      men.instanceMatrix.needsUpdate = true;
    }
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
      });
      frames = 0;
      last = now;
    }
  });
}

start().catch((err) => {
  document.body.textContent = `Could not start the renderer: ${String(err)}`;
});
