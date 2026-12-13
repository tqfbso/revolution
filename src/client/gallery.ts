import * as THREE from 'three/webgpu';
import { Landmark, names } from './landmarks';
import './gallery.css';

// The same geometry and fracture solver used by StructureView, with a reversible clock.
export function gallery(renderer: THREE.WebGPURenderer, canvas: HTMLCanvasElement) {
  const ui = document.createElement('section');
  ui.id = 'gallery';
  ui.innerHTML = `<header><button id="back">← Main menu</button><b>REVOLUTION <i>II</i></b></header>
 <main><small></small><h1></h1><div id="stats"></div></main>
 <nav><button aria-label="Previous model">‹</button><button aria-label="Next model">›</button></nav>
 <footer><div><span>Drag to orbit</span><output></output></div>
 <input type="range" aria-label="Collapse timeline" min="0" max="700" value="0">
 <div><button id="play">▶ Play collapse</button><button id="reset">Reset</button><button id="style">Sectional ⇄</button></div></footer>`;
  document.body.replaceChildren(canvas, ui);
  const button = (id: string) => ui.querySelector<HTMLButtonElement>('#' + id)!;
  button('back').onclick = () => (location.href = location.href.split('?')[0]);
  const scene = new THREE.Scene(),
    camera = new THREE.PerspectiveCamera(31, 1, 0.1, 250);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.7));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.35;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  scene.background = new THREE.Color(0x101d27);
  scene.fog = new THREE.FogExp2(0x101d27, 0.009);
  const sun = new THREE.DirectionalLight(0xffdfb0, 3.5);
  sun.position.set(-30, 43, 22);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1536, 1536);
  Object.assign(sun.shadow.camera, {
    top: 27,
    bottom: -27,
    left: -27,
    right: 27,
    near: 1,
    far: 125,
  });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias = 0.026;
  const rim = new THREE.DirectionalLight(0x9fe4ff, 2.65);
  rim.position.set(5, 12, -20);
  scene.add(sun, rim, new THREE.HemisphereLight(0xb5d5ff, 0x70625b, 1.55));
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.67,
    metalness: 0.13,
  });
  const pad = new THREE.Mesh(
    new THREE.CylinderGeometry(19, 19.7, 1.2, 96),
    new THREE.MeshStandardMaterial({ color: 0x283642 }),
  );
  pad.position.y = -0.61;
  pad.receiveShadow = true;
  scene.add(pad);
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(300, 300),
    new THREE.MeshStandardMaterial({ color: 0x0b161e }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -1.23;
  floor.receiveShadow = true;
  const grid = new THREE.GridHelper(180, 60, 0x264353, 0x233541);
  grid.position.y = -1.2;
  scene.add(floor, grid);
  for (const r of [17.9, 18.6]) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(r, r + 0.045, 128),
      new THREE.MeshBasicMaterial({ color: r === 17.9 ? 0xff7747 : 0x60787f }),
    );
    ring.rotation.x = -Math.PI / 2;
    scene.add(ring);
  }
  let model: Landmark,
    mesh: THREE.Mesh,
    index = 0,
    time = 0,
    playing = false,
    vertical = false,
    yaw = 0.57,
    pitch = 0.46,
    zoom = 1,
    dirty = true;
  const seek = ui.querySelector('input')!;
  function setPlay(on: boolean) {
    playing = on;
    button('play').textContent = on ? 'Ⅱ Pause' : '▶ Play collapse';
  }
  function pick(id: number) {
    index = (id + 3) % 3;
    time = 0;
    setPlay(false);
    if (mesh) {
      scene.remove(mesh);
      mesh.geometry.dispose();
    }
    model = new Landmark(index);
    if (!vertical)
      model.damage(
        1,
        { gx: 2, gz: 2, hit: [0, 0.1, 0.2, 1], loss: [0, 0, 1, 3] },
        4,
        0,
        false,
        0.35,
      );
    model.damage(2, null, 4, 0, vertical, vertical ? 0.45 : 3.45);
    mesh = new THREE.Mesh(model.geometry, mat);
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);
    ui.querySelector('small')!.textContent = 'CITY ARCHIVE   /   0' + (index + 1) + '   —   03';
    ui.querySelector('h1')!.textContent = names[index];
    ui.querySelector('#stats')!.textContent =
      model.islands.length.toLocaleString('en') +
      ' pieces    /    ' +
      (mesh.geometry.index!.count / 3).toLocaleString('en') +
      ' triangles';
    dirty = true;
  }
  ui.querySelectorAll<HTMLButtonElement>('nav button').forEach(
    (b, i) => (b.onclick = () => pick(index + (i ? 1 : -1))),
  );
  button('play').onclick = () => {
    if (time >= 7) time = 0;
    setPlay(!playing);
  };
  button('style').onclick = () => {
    vertical = !vertical;
    button('style').textContent = vertical ? 'Vertical ⇄' : 'Sectional ⇄';
    pick(index);
  };
  button('reset').onclick = () => {
    yaw = 0.57;
    pitch = 0.46;
    zoom = 1;
    time = 0;
    setPlay(false);
    dirty = true;
  };
  seek.oninput = () => {
    setPlay(false);
    time = +seek.value / 100;
    dirty = true;
  };
  const resize = () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
    dirty = true;
  };
  window.addEventListener('resize', resize);
  resize();
  let px = 0,
    py = 0;
  canvas.style.touchAction = 'none';
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId);
    px = e.clientX;
    py = e.clientY;
  };
  canvas.onpointermove = (e) => {
    if (!canvas.hasPointerCapture(e.pointerId)) return;
    yaw -= (e.clientX - px) * 0.009;
    pitch = THREE.MathUtils.clamp(pitch + (e.clientY - py) * 0.007, 0.09, 1.46);
    px = e.clientX;
    py = e.clientY;
    dirty = true;
  };
  canvas.onwheel = (e) => {
    zoom = THREE.MathUtils.clamp(zoom + e.deltaY * 0.001, 0.65, 1.5);
    dirty = true;
  };
  pick(0);
  let last = performance.now();
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const dt = (now - last) / 1000;
    last = now;
    if (!dirty && !playing) return;
    dirty = false;
    if (playing) {
      time = Math.min(7, time + Math.min(dt, 0.15));
      if (time === 7) setPlay(false);
    }
    seek.value = String(Math.round(time * 100));
    ui.querySelector('output')!.textContent = time.toFixed(2) + ' / 7.00 s';
    model.sample(time);
    const d = ((index === 2 ? 85 : 74) * zoom) / Math.min(1, camera.aspect * 1.21);
    const focus =
      (index === 2 ? 10 : index === 1 ? 4 : 7) *
      (1 - 0.75 * THREE.MathUtils.smoothstep(time, vertical ? 0.5 : 3.5, vertical ? 3 : 6));
    camera.position.set(
      Math.sin(yaw) * d * Math.cos(pitch),
      focus + Math.sin(pitch) * d,
      Math.cos(yaw) * d * Math.cos(pitch),
    );
    camera.lookAt(0, focus, 0);
    renderer.render(scene, camera);
  });
}
