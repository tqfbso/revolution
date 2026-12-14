// Revolution II client: renderer, camera and the link to the simulation worker.
import * as THREE from 'three/webgpu';
import { MapControls } from 'three/addons/controls/MapControls.js';
import { BUILD_ID, createOverlay } from './overlay';
import { createFrameGraph } from './graph';
import { createGovernor } from './governor';
import { INFO, type Snapshot } from '../worker/protocol';
import { STATE_DEAD } from '../sim/world';
import { startSession, wantsBriefing } from './session';
import { createMission } from './mission';
import { showDebrief, showStart } from './screens';
import { setupOrders } from './orders';
import { runBench, VIEWS } from './bench';
import { createBlock } from '../sim/block';
import { buildBlockView } from './blockview';
import { setupLook } from './look';
import { createMenView } from './men';
import { createDebris } from './debris';
import { createFx } from './fx';
import { createAudio } from './audio';
import { createSmokeView } from './smoke';
import { createMarks } from './marks';
import { createCards } from './cards';
import { createBadges } from './badges';
import { PROP_CAR, WALL } from '../sim/block';
import type { Damage } from '../sim/pieces';
import { createMeasure } from './measure';
import { lineUp, loadSoldier } from './soldiers';
import { fireRig } from './firerig';
import { createSoldierView, type SoldierView } from './soldierview';
import { loadBuilding, type BuildingArt } from './building';
import { loadCars } from './cars';
import { loadStreet, STREET_PROP_KINDS } from './street';
import { setupCameraKeys } from './camkeys';
import { createCutaway, XRAY_LAYER } from './cutaway';

const params = new URLSearchParams(location.search);
/** the most pixels the drawing buffer may have (a 13-inch MacBook Air screen is 4.3 million) */
const MAX_PIXELS = 5_000_000;
const forceWebGL = params.get('renderer') === 'webgl2';

async function start(): Promise<void> {
  const renderer = new THREE.WebGPURenderer({
    antialias: false,
    forceWebGL,
    trackTimestamp: params.has('bench') || params.has('measure'),
    // ?depth=reversed: depth precision from a man's boots to the horizon. Off by default
    // until it is checked on the Mac: under WebGL2 it loses the sun's shadows.
    reversedDepthBuffer: params.get('depth') === 'reversed',
  });
  // The drawing buffer is held to a pixel budget: a full-screen window on a 5K display at
  // the display's own density is 14 million pixels, three times a laptop screen, and the
  // full-size passes (TAAU, sharpen, grade) cost the GPU per pixel whatever the render scale.
  // The browser stretches the canvas to the window; the interface stays sharp. ?dpr= overrides.
  const pixelRatio = () => {
    if (params.has('dpr')) return Math.min(window.devicePixelRatio, Number(params.get('dpr')));
    const budget = Math.sqrt(MAX_PIXELS / (window.innerWidth * window.innerHeight));
    return Math.max(1, Math.min(window.devicePixelRatio, 2, budget));
  };
  renderer.setPixelRatio(pixelRatio());
  renderer.setSize(window.innerWidth, window.innerHeight);
  document.body.appendChild(renderer.domElement);
  await renderer.init();
  const isGPU = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend === true;
  const backend = isGPU ? 'WebGPU' : 'WebGL2';

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.3, 3000);
  // Open over your squad in the south-west street, looking across the block at the enemy.
  camera.position.set(-41, 24, -63);

  const look = setupLook(renderer, scene, camera, {
    tier: (params.get('tier') as 'high' | 'low' | null) ?? (isGPU ? 'high' : 'low'),
    post: params.get('post') !== '0',
    scale: params.has('scale') ? Number(params.get('scale')) : undefined,
    env: params.has('env') ? Number(params.get('env')) : undefined,
  });
  // ?inspect: the Three.js Inspector (GPU time per pass, memory, the grade's controls).
  if (params.has('inspect'))
    void import('./inspect').then((m) => m.attachInspector(renderer, look));
  const block = createBlock();
  const view = buildBlockView(block);
  scene.add(view.group);
  // Seeing into the buildings: the cut over your men, see-through walls, silhouettes.
  const cutaway = createCutaway(block, look.depth);
  camera.layers.enable(XRAY_LAYER);
  for (const name of ['exterior', 'interior', 'slabs', 'roofs', 'stairs', 'frames'])
    cutaway.apply(view.layers[name].material as THREE.NodeMaterial);

  const controls = new MapControls(camera, renderer.domElement);
  controls.target.set(-40, 0, -44);
  // The mission's platoon forms up in the south-west corner: open behind it, looking north-east.
  const fullMission =
    !params.has('battle') && !['host', 'join', 'watch'].some((k) => params.has(k));
  if (fullMission) {
    camera.position.set(-64, 30, 72);
    controls.target.set(-46, 0, 46);
  }
  controls.maxPolarAngle = Math.PI * 0.47;
  controls.minDistance = 4;
  controls.maxDistance = 260;
  controls.enableDamping = true;
  // W A S D pan and Q E turn (camkeys.ts), middle drag pans, the wheel zooms; left click
  // and left drag pick men, right click gives orders (orders.ts).
  controls.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.PAN, RIGHT: null };
  // ?cam=x,y,z,lookX,lookY,lookZ places the camera anywhere (for screenshots).
  const cam = params.get('cam')?.split(',').map(Number);
  const fixed =
    cam?.length === 6 && cam.every(Number.isFinite)
      ? {
          pos: cam.slice(0, 3) as [number, number, number],
          look: cam.slice(3) as [number, number, number],
        }
      : VIEWS.find((v) => v.name === params.get('view'));
  if (fixed) {
    camera.position.set(...fixed.pos);
    controls.target.set(...fixed.look);
  }
  controls.update();
  const cameraKeys = setupCameraKeys(camera, controls);

  const menView = createMenView();
  scene.add(menView.group);
  let soldiers: ReturnType<typeof lineUp> | null = null;
  // The men in the fight as the Blender soldier; ?men=box keeps the capsules.
  let soldierView: SoldierView | null = null;
  if (params.get('men') !== 'box' && !params.has('viewer'))
    void loadSoldier().then((a) => {
      soldierView = createSoldierView(a, (root, team) => cutaway.man(root, team === 0));
      scene.add(soldierView.group);
      menView.hideBodies();
    });
  if (params.get('viewer') === 'soldier')
    void loadSoldier().then((a) => {
      soldiers = lineUp(a, new THREE.Vector3(-8, 0.02, -6));
      scene.add(soldiers.group);
    });
  // The fighting motion on a loop, for judging aim, recoil and the moves in and out of it.
  let rig: ReturnType<typeof fireRig> | null = null;
  if (params.get('viewer') === 'fire')
    void loadSoldier().then((a) => {
      const v = createSoldierView(a);
      scene.add(v.group);
      rig = fireRig(v, -8, 0.02, -6);
    });
  // The detailed buildings from Blender take over from the grey boxes as each one loads;
  // ?art=box keeps the boxes.
  const arts: BuildingArt[] = [];
  if (params.get('art') !== 'box')
    for (const bld of block.buildings)
      void loadBuilding(`building_${bld.id}.glb`).then((art) => {
        if (damage) art.update(damage);
        cutaway.prepare(art.object, block.buildings.indexOf(bld));
        view.group.add(art.object); // in the view's group so orders can pick it
        view.cover(bld.id);
        arts.push(art);
      });
  if (params.get('art') !== 'box')
    void loadCars(block).then((cars) => {
      view.group.traverse((o) => {
        if (o.name === `prop-${PROP_CAR}`) o.visible = false;
      });
      view.group.add(cars);
    });
  if (params.get('art') !== 'box')
    void loadStreet(block).then((street) => {
      const drawn = new Set(STREET_PROP_KINDS.map((k) => `prop-${k}`));
      view.group.traverse((o) => {
        if (drawn.has(o.name)) o.visible = false;
      });
      view.group.add(street);
    });
  let lastFrame = performance.now();
  const debris = createDebris(block);
  scene.add(debris.mesh);
  const fx = createFx();
  const audio = params.has('bench') ? null : createAudio();
  (window as unknown as { __audio: unknown }).__audio = audio; // for tools
  scene.add(fx.group);
  const smokeView = createSmokeView(fx.particles);
  scene.add(smokeView.group);
  const rubbleNx = Math.trunc((block.maxX - block.minX) / 1000);
  let damage: Damage | null = null;
  let rebuildMs = 0;
  // ?measure: frame times while the demonstration charges bring three buildings down.
  const measure = params.has('measure') ? createMeasure(renderer, backend) : null;

  let snap: Snapshot | null = null;
  let prev: Snapshot | null = null;
  let receivedAt = 0;
  // The frame-time graph (` shows and hides it; ?graph=0 starts it hidden).
  const graph = createFrameGraph(renderer, params.get('graph') !== '0' && !params.has('bench'));
  // Resolution follows the GPU's pace unless ?scale fixes it (?adapt=0 turns it off).
  const baseScale = look.scale;
  const governor =
    params.has('scale') ||
    params.get('adapt') === '0' ||
    params.has('bench') ||
    params.has('measure')
      ? null
      : createGovernor(
          baseScale,
          () => look.scale,
          (s) => look.setScale(s),
        );
  let lastBusy = 0;
  const session = startSession(params, (next) => {
    const handled = performance.now();
    prev = snap;
    snap = next;
    receivedAt = performance.now();
    // Destruction arrives with the tick it happened on; nothing here may be missed.
    if (next.structure) {
      const t0 = performance.now();
      damage = { ...next.structure, rubbleNx };
      view.update(damage);
      for (const art of arts) art.update(damage);
      debris.structure(damage);
      rebuildMs = Math.max(rebuildMs, performance.now() - t0);
    }
    audio?.hear(next);
    for (let k = 0; k < next.blasts.length; k += 4)
      fx.blast(next.blasts[k], next.blasts[k + 1], next.blasts[k + 2], next.blasts[k + 3]);
    for (let k = 0; damage && k < next.debris.length; k += 3) {
      const [kind, part, state] = [next.debris[k], next.debris[k + 1], next.debris[k + 2]];
      debris.part(kind, part, state, damage);
      if (part % 3 !== 0) continue; // a puff for every third part is cloud enough
      if (kind === 0) {
        const p = block.panels[part];
        fx.dust((p.ax + p.bx) / 2000, (p.y0 + 1500) / 1000, (p.az + p.bz) / 2000, 2.2);
      } else {
        const sl = block.slabs[part];
        fx.dust((sl.x0 + sl.x1) / 2000, sl.y / 1000 - WALL / 1000, (sl.z0 + sl.z1) / 2000, 2.6);
      }
    }
    graph.snapshot(performance.now() - handled);
  });
  // The mission: briefing first, debrief when it ends (the scripted ?watch fight too).
  const mission = createMission(block, 0);
  let debriefed = false;
  if (session.mode === 'solo' && wantsBriefing(params))
    void showStart(!params.has('battle')).then(() => session.begin());
  (window as unknown as { __session: unknown }).__session = session; // for tools/coopcheck.mjs
  const orders = setupOrders(
    renderer.domElement,
    camera,
    [view.group],
    () => session.myMen,
    (c) => session.order(c),
    (id) => {
      if (!snap || id >= snap.count || snap.info[id * INFO + 1] === STATE_DEAD) return null;
      return new THREE.Vector3(snap.pos[id * 3], snap.pos[id * 3 + 1], snap.pos[id * 3 + 2]);
    },
    (p) => cutaway.hidden(p),
  );
  scene.add(orders.marker);
  const marks = createMarks();
  scene.add(marks.group);
  const cards =
    params.has('bench') || params.has('viewer') ? null : createCards((t) => orders.setTeam(t));
  const badges = params.has('bench') || params.has('viewer') ? null : createBadges();

  const show = createOverlay();
  let frames = 0;
  let last = performance.now();

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(pixelRatio());
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  if (params.has('bench')) {
    controls.enabled = false;
    await runBench(renderer, camera, backend, look.render);
    return;
  }

  renderer.setAnimationLoop(() => {
    const frameStart = performance.now();
    const dt = (frameStart - lastFrame) / 1000;
    soldiers?.tick(dt);
    rig?.frame();
    cameraKeys(dt);
    lastFrame = frameStart;
    controls.update();
    cutaway.update(snap, session.myMen, orders.selected(), camera, Math.min(dt, 0.1));
    menView.update(snap, prev, performance.now(), receivedAt);
    soldierView?.update(snap, prev, performance.now(), receivedAt);
    smokeView.update(snap, performance.now());
    audio?.listen(camera, controls.target);
    if (snap && !debriefed) {
      const d = mission.update(snap);
      if (d) {
        debriefed = true;
        showDebrief(d);
      }
    }
    if (session.mode !== 'watch') {
      marks.update(snap, new Set(session.myMen), new Set(orders.selected()));
      cards?.update(snap, session.myMen, orders.team());
      badges?.update(snap, session.myMen, camera, performance.now());
    }
    orders.tick(performance.now());
    view.tick(performance.now());
    debris.tick(performance.now());
    fx.tick(performance.now());
    look.render();
    const frameEnd = performance.now();
    governor?.frame(frameStart, dt * 1000, lastBusy);
    lastBusy = frameEnd - frameStart;
    graph.scale = look.scale;
    graph.frame(frameStart, frameEnd);
    if (measure && snap) {
      measure.frame(snap.tick, frameStart, performance.now(), debris.stats(), rebuildMs);
      rebuildMs = 0;
    }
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

// When start fails, say where: the build, the browser and the top of the stack, so a report
// from a playtest is enough to find it. Offer the WebGL2 renderer as the way round.
start().catch((err) => {
  const stack =
    err instanceof Error && err.stack ? err.stack.split('\n').slice(0, 8).join('\n') : '';
  const box = document.createElement('pre');
  box.style.cssText =
    'white-space:pre-wrap;font:13px/1.4 ui-monospace,monospace;padding:16px;margin:0';
  box.textContent =
    `Could not start the renderer: ${String(err)}\n\n` +
    `build ${BUILD_ID} · ${navigator.userAgent}\n${stack}`;
  document.body.replaceChildren(box);
  if (new URLSearchParams(location.search).get('renderer') !== 'webgl2') {
    const a = document.createElement('a');
    const url = new URL(location.href);
    url.searchParams.set('renderer', 'webgl2');
    a.href = url.toString();
    a.textContent = 'Try the WebGL2 renderer';
    a.style.cssText = 'display:block;padding:0 16px;font:15px system-ui';
    document.body.append(a);
  }
});
