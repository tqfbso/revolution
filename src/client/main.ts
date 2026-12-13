// Revolution II client: renderer, camera and the link to the simulation worker.
import * as THREE from 'three/webgpu';
import { createOverlay } from './overlay';
import type { FromWorker, Snapshot } from '../worker/protocol';
import { runBench } from './bench';

const params = new URLSearchParams(location.search);
const forceWebGL = params.get('renderer') === 'webgl2';

async function start(): Promise<void> {
  const renderer = new THREE.WebGPURenderer({ antialias: true, forceWebGL });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  document.body.appendChild(renderer.domElement);
  await renderer.init();
  const backend = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend
    ? 'WebGPU'
    : 'WebGL2';

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x9aa7b0);
  const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 2000);
  camera.position.set(30, 25, 30);
  camera.lookAt(0, 0, 0);

  scene.add(new THREE.HemisphereLight(0xdfe6ea, 0x5a5348, 1.2));
  const sun = new THREE.DirectionalLight(0xfff1dd, 2.5);
  sun.position.set(20, 40, 10);
  scene.add(sun);

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(60, 60),
    new THREE.MeshStandardMaterial({ color: 0x6b6a63, roughness: 0.95 }),
  );
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);

  // Placeholder walkers: one capsule per simulated man.
  const capsule = new THREE.CapsuleGeometry(0.25, 1.2, 4, 8);
  capsule.translate(0, 0.85, 0);
  const men = new THREE.InstancedMesh(
    capsule,
    new THREE.MeshStandardMaterial({ color: 0x4d5a3f }),
    256,
  );
  men.count = 0;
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
  let fps = 0;
  let frameMs = 0;

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  if (params.has('bench')) {
    await runBench(renderer, scene, camera, backend);
    return;
  }

  renderer.setAnimationLoop(() => {
    if (snap) {
      men.count = snap.count;
      for (let i = 0; i < snap.count; i++) {
        p.set(snap.pos[i * 3], snap.pos[i * 3 + 1], snap.pos[i * 3 + 2]);
        q.setFromAxisAngle(up, -snap.heading[i]);
        men.setMatrixAt(i, m.compose(p, q, one));
      }
      men.instanceMatrix.needsUpdate = true;
    }
    renderer.render(scene, camera);
    frames++;
    const now = performance.now();
    if (now - last >= 500) {
      fps = (frames * 1000) / (now - last);
      frameMs = (now - last) / frames;
      frames = 0;
      last = now;
      show({
        backend,
        fps,
        frameMs,
        tick: snap?.tick ?? 0,
        hash: snap?.hash ?? 0,
        simMs: snap?.stepMs ?? 0,
      });
    }
  });
}

start().catch((err) => {
  document.body.textContent = `Could not start the renderer: ${String(err)}`;
});
