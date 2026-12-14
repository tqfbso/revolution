// The battle-feel prototype's page: 1.2 km of grey-box country, a reinforced platoon to
// command by elements, a planning phase before Go and no pause after it (docs/ROADMAP.md, B1).
import * as THREE from 'three/webgpu';
import { MapControls } from 'three/addons/controls/MapControls.js';
import { setupCameraKeys } from '../client/camkeys';
import { createOverlay } from '../client/overlay';
import { createAudio } from '../client/audio';
import { INFO, SHOT_STRIDE, type Snapshot } from '../worker/protocol';
import {
  type Command,
  E_CONTACT,
  E_PINNED,
  EV_ARRIVED,
  EV_BROKEN,
  EV_CODE,
  EV_CONTACT,
  EV_DOWN,
  EV_FALLBACK,
  EV_FLANKED,
  EV_KILLED,
  EV_MORTAR_CALLED,
  EV_MORTAR_LANDING,
  EV_OBJECTIVE,
  EV_PINNED,
  EV_RALLIED,
  EV_SIDE_BROKEN,
  EV_SMOKE,
  EV_STEADY,
  EV_VEHICLE_HIT,
  EV_VEHICLE_KILLED,
  EV_WAVERING,
  K_DRONE,
  K_IFV,
  K_MORTAR,
  PHASE_FIGHT,
  PHASE_OVER,
  PHASE_PLAN,
  ST_LIGHT,
  V_ASSAULT,
  V_FIRE,
  V_MOVE,
  V_RUSH,
  V_SMOKE,
  V_SNEAK,
  W_ATGM,
  W_CANNON,
  W_COAX,
  W_GPMG,
  W_GRENADE,
  W_LMG,
  W_MARKSMAN,
  W_MORTAR,
  W_RPG,
} from '../sim/field/battle';
import { createFieldMap, sight } from '../sim/field/map';
import type { FieldInit, FieldSnapshot, FromFieldWorker } from './protocol';
import { buildWorld, groundRect, heightAt } from './terrain';
import { createUnits } from './units';
import { createUi, verbsFor } from './ui';

const params = new URLSearchParams(location.search);
const MAX_PIXELS = 5_000_000;

export async function startField(): Promise<void> {
  const renderer = new THREE.WebGPURenderer({
    antialias: true,
    forceWebGL: params.get('renderer') === 'webgl2',
  });
  const pixelRatio = () => {
    if (params.has('dpr')) return Math.min(window.devicePixelRatio, Number(params.get('dpr')));
    const budget = Math.sqrt(MAX_PIXELS / (window.innerWidth * window.innerHeight));
    return Math.max(1, Math.min(window.devicePixelRatio, 2, budget));
  };
  renderer.setPixelRatio(pixelRatio());
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  document.body.appendChild(renderer.domElement);
  await renderer.init();
  const isGPU = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend === true;
  const backend = isGPU ? 'WebGPU' : 'WebGL2';

  const map = createFieldMap();
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xb7bdbd);
  scene.fog = new THREE.Fog(0xb7bdbd, 700, 2600);
  const hemi = new THREE.HemisphereLight(0xd6dde2, 0x4d4a38, 1.25);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff0d8, 2.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera as THREE.OrthographicCamera;
  sc.left = -260;
  sc.right = 260;
  sc.top = 260;
  sc.bottom = -260;
  sc.near = 10;
  sc.far = 1400;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.6;
  scene.add(sun);
  scene.add(sun.target);

  const world = buildWorld(map);
  scene.add(world.group);
  const o = map.objective;
  scene.add(groundRect(map, o.x0 / 1000, o.y0 / 1000, o.x1 / 1000, o.y1 / 1000, 0xd8d2b8, 0.9));
  const d = map.deploy;
  const deployZone = groundRect(
    map,
    d.x0 / 1000,
    d.y0 / 1000,
    d.x1 / 1000,
    d.y1 / 1000,
    0x9fb7d0,
    0.8,
    true,
  );
  scene.add(deployZone);

  const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 1, 6000);
  camera.position.set(-30, 290, 760);
  const controls = new MapControls(camera, renderer.domElement);
  controls.target.set(-10, 0, 330);
  controls.maxPolarAngle = Math.PI * 0.46;
  controls.minDistance = 12;
  controls.maxDistance = 1500;
  controls.enableDamping = true;
  controls.zoomSpeed = 1.4;
  controls.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.PAN, RIGHT: null };
  const cam = params.get('cam')?.split(',').map(Number);
  if (cam?.length === 6 && cam.every(Number.isFinite)) {
    camera.position.set(cam[0], cam[1], cam[2]);
    controls.target.set(cam[3], cam[4], cam[5]);
  }
  controls.update();
  const cameraKeys = setupCameraKeys(camera, controls);
  window.addEventListener('resize', () => {
    renderer.setPixelRatio(pixelRatio());
    renderer.setSize(window.innerWidth, window.innerHeight);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  });

  // ---- the simulation ----
  const worker = new Worker(new URL('./field.worker.ts', import.meta.url), { type: 'module' });
  const send = (commands: Command[]) => worker.postMessage({ type: 'commands', commands });
  const init = await new Promise<FieldInit>((resolve) => {
    worker.onmessage = (ev: MessageEvent<FromFieldWorker>) => {
      if (ev.data.type === 'init') resolve(ev.data);
    };
    worker.postMessage({
      type: 'start',
      seed: Number(params.get('seed') ?? 1) || 1,
      plan: params.get('plan') ?? undefined,
      fast: Number(params.get('fast') ?? 1) || 1,
    });
  });
  const mine = init.elements.filter((e) => e.side === 0);
  const units = createUnits(map, init);
  scene.add(units.group);
  let snap: FieldSnapshot | null = null;
  let prev: FieldSnapshot | null = null;
  let receivedAt = performance.now();
  const audio = params.has('mute') ? null : createAudio();
  const selected = new Set<number>([mine[0].id]);
  let ended = false;

  const ui = createUi(init, {
    select: (el, add) => select(el, add),
    focus: (el) => focusOn(el),
    go: () => send([{ t: 'go' }]),
    code: (c) => send([{ t: 'code', code: c }]),
    withdraw: () => send([{ t: 'withdraw' }]),
    rules: (rules) =>
      send(
        [...selected]
          .filter((id) => {
            const k = init.elements[id].kind;
            return k !== K_MORTAR && k !== K_DRONE;
          })
          .map((el) => ({ t: 'rules', el, rules })),
      ),
    order: (verb, code, queue) => order(verb, code, queue),
    deploy: () => deploy(),
    jump: (x, y) => jump(x, y),
  });
  const overlay = createOverlay();
  const wantsBrief = !['plan', 'go', 'cam'].some((k) => params.has(k));
  if (wantsBrief) ui.briefing(() => {});
  if (params.has('go') || params.has('plan')) send([{ t: 'go' }]);

  // ---- selection and orders ----
  let menuPoint: [number, number] = [0, 0];
  function select(el: number, add: boolean) {
    if (!add) selected.clear();
    if (selected.has(el) && add) selected.delete(el);
    else selected.add(el);
    routesDirty = true;
  }
  function order(verb: number, code: number, queue: boolean) {
    const [x, y] = menuPoint;
    const cmds: Command[] = [];
    for (const id of selected) {
      const e = init.elements[id];
      if (!verbsFor(e.kind)[verb]) continue;
      cmds.push({
        t: 'order',
        el: id,
        verb,
        x: Math.round(x * 1000),
        y: Math.round(y * 1000),
        code,
        queue,
      });
    }
    send(cmds);
  }
  function deploy() {
    const [x, y] = menuPoint;
    const els = [...selected].filter((id) => init.elements[id].kind !== K_MORTAR);
    send(
      els.map((el, k) => ({
        t: 'deploy',
        el,
        x: Math.round((x + (k - (els.length - 1) / 2) * 45) * 1000),
        y: Math.round(y * 1000),
      })),
    );
  }
  function centre(id: number): [number, number] | null {
    const e = init.elements[id];
    const s = snap!;
    const ev = s.elements[id];
    if (e.kind === K_DRONE) return [ev.dx, ev.dy];
    if (e.kind === K_MORTAR) return null;
    let x = 0;
    let y = 0;
    let n = 0;
    for (const i of e.men) {
      if (s.state[i] > ST_LIGHT) continue;
      if (e.side !== 0 && s.know[i] !== 2) continue;
      const [px, py] = units.pos(i);
      x += px;
      y += py;
      n++;
    }
    return n ? [x / n, y / n] : null;
  }
  function jump(x: number, y: number) {
    const off = camera.position.clone().sub(controls.target);
    controls.target.set(x, heightAt(map, x, y), -y);
    camera.position.copy(controls.target).add(off);
  }
  function focusOn(el: number) {
    const c = centre(el);
    if (c) jump(c[0], c[1]);
  }

  // ---- picking ----
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const pickGround = (px: number, py: number): [number, number] | null => {
    ndc.set((px / window.innerWidth) * 2 - 1, -(py / window.innerHeight) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const o = ray.ray.origin;
    const dir = ray.ray.direction;
    let t0 = 0;
    for (let t = 2; t < 5000; t += 4) {
      const x = o.x + dir.x * t;
      const z = o.z + dir.z * t;
      const y = o.y + dir.y * t;
      if (Math.abs(x) > 600 || Math.abs(z) > 600) {
        if (dir.y >= 0) break;
        t0 = t;
        continue;
      }
      if (y < heightAt(map, x, -z)) {
        // refine between t0 and t
        let lo = t0;
        let hi = t;
        for (let k = 0; k < 10; k++) {
          const mid = (lo + hi) / 2;
          if (o.y + dir.y * mid < heightAt(map, o.x + dir.x * mid, -(o.z + dir.z * mid))) hi = mid;
          else lo = mid;
        }
        return [o.x + dir.x * hi, -(o.z + dir.z * hi)];
      }
      t0 = t;
    }
    return null;
  };
  const proj = new THREE.Vector3();
  const toScreen = (x: number, y: number, h: number): [number, number, boolean] => {
    proj.set(x, heightAt(map, x, y) + h, -y).project(camera);
    return [
      ((proj.x + 1) / 2) * window.innerWidth,
      ((1 - proj.y) / 2) * window.innerHeight,
      proj.z < 1 && Math.abs(proj.x) < 1.2 && Math.abs(proj.y) < 1.2,
    ];
  };
  const pickElement = (px: number, py: number): number => {
    let best = -1;
    let bd = 22;
    for (const e of mine) {
      if (e.kind === K_MORTAR) continue;
      const pts: [number, number][] = [];
      const c = centre(e.id);
      if (c) pts.push(c);
      for (const i of e.men) if (snap!.state[i] <= ST_LIGHT) pts.push(units.pos(i));
      for (const [x, y] of pts) {
        const [sx, sy, on] = toScreen(x, y, e.kind === K_DRONE ? 90 : 1);
        const dd = Math.hypot(sx - px, sy - py);
        if (on && dd < bd) {
          bd = dd;
          best = e.id;
        }
      }
    }
    return best;
  };

  const canvas = renderer.domElement;
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  let drag: { x: number; y: number; on: boolean } | null = null;
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button === 0) {
      ui.closeMenu();
      drag = { x: e.clientX, y: e.clientY, on: false };
    } else if (e.button === 2) {
      if (!snap || snap.phase === PHASE_OVER || selected.size === 0) return;
      const g = pickGround(e.clientX, e.clientY);
      if (!g) return;
      menuPoint = g;
      const d = map.deploy;
      const inDeploy =
        g[0] * 1000 >= d.x0 && g[0] * 1000 <= d.x1 && g[1] * 1000 >= d.y0 && g[1] * 1000 <= d.y1;
      ui.openMenu(
        e.clientX,
        e.clientY,
        [...selected].map((id) => init.elements[id]),
        snap.phase === PHASE_PLAN,
        inDeploy,
        e.shiftKey,
      );
    }
  });
  window.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!drag.on && Math.hypot(dx, dy) > 6) drag.on = true;
    if (drag.on) {
      const b = ui.box.style;
      b.display = 'block';
      b.left = `${Math.min(drag.x, e.clientX)}px`;
      b.top = `${Math.min(drag.y, e.clientY)}px`;
      b.width = `${Math.abs(dx)}px`;
      b.height = `${Math.abs(dy)}px`;
    }
  });
  window.addEventListener('pointerup', (e) => {
    if (!drag || e.button !== 0) return;
    const d0 = drag;
    drag = null;
    ui.box.style.display = 'none';
    if (!snap) return;
    if (d0.on) {
      const x0 = Math.min(d0.x, e.clientX);
      const x1 = Math.max(d0.x, e.clientX);
      const y0 = Math.min(d0.y, e.clientY);
      const y1 = Math.max(d0.y, e.clientY);
      if (!e.shiftKey) selected.clear();
      for (const el of mine) {
        const c = centre(el.id);
        if (!c) continue;
        const [sx, sy, on] = toScreen(c[0], c[1], el.kind === K_DRONE ? 90 : 1);
        if (on && sx >= x0 && sx <= x1 && sy >= y0 && sy <= y1) selected.add(el.id);
      }
      routesDirty = true;
    } else {
      const el = pickElement(e.clientX, e.clientY);
      if (el >= 0) select(el, e.shiftKey);
      else if (!e.shiftKey) {
        selected.clear();
        routesDirty = true;
      }
    }
  });
  let altHeld = false;
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.metaKey || e.ctrlKey) return;
      if (e.key === 'Alt') {
        altHeld = true;
        routesDirty = true;
        e.preventDefault();
      }
      if (ui.menuOpen()) {
        if (e.key === 'Escape') ui.closeMenu();
        else if (ui.menuKey(e.key)) e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      const digit = Number(e.key);
      if (digit >= 1 && digit <= mine.length) {
        select(mine[digit - 1].id, e.shiftKey);
        return;
      }
      if (/^F[1-3]$/.test(e.key)) {
        e.preventDefault();
        send([{ t: 'code', code: Number(e.key[1]) }]);
      } else if (e.key === 'Enter' && snap?.phase === PHASE_PLAN) {
        document.querySelector('.fscreen')?.remove();
        send([{ t: 'go' }]);
      } else if (e.key === ' ') {
        e.preventDefault();
        const a = ui.latestAlert();
        if (a) jump(a[0], a[1]);
      } else if (e.key === 'Tab') {
        e.preventDefault();
        if (!snap) return;
        const inContact = mine.filter((el) =>
          [E_CONTACT, E_PINNED].includes(snap!.elements[el.id].state),
        );
        if (!inContact.length) return;
        const cur = [...selected][0];
        const k = inContact.findIndex((el) => el.id === cur);
        const nxt = inContact[(k + 1) % inContact.length];
        select(nxt.id, false);
        focusOn(nxt.id);
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        send([...selected].map((el) => ({ t: 'clear', el })));
      } else if (e.key === 'Escape') {
        selected.clear();
        routesDirty = true;
      }
    },
    true,
  );
  window.addEventListener('keyup', (e) => {
    if (e.key === 'Alt') {
      altHeld = false;
      routesDirty = true;
    }
  });

  // ---- rings, routes and labels ----
  const ringGeo = new THREE.RingGeometry(0.9, 1, 48).rotateX(-Math.PI / 2);
  const rings = init.elements.map(() => {
    const m = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicNodeMaterial({
        color: 0xd8d2b8,
        transparent: true,
        opacity: 0.8,
        depthTest: false,
      }),
    );
    m.renderOrder = 10;
    m.visible = false;
    scene.add(m);
    return m;
  });
  const routes = mine.map(() => {
    const line = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineBasicNodeMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.9,
        depthTest: false,
      }),
    );
    line.renderOrder = 11;
    line.frustumCulled = false;
    scene.add(line);
    return line;
  });
  const markEls = new Map<string, HTMLElement>();
  const marker = (key: string, cls: string, html: string, onClick?: () => void) => {
    let el = markEls.get(key);
    if (!el) {
      el = document.createElement('div');
      ui.marks.appendChild(el);
      markEls.set(key, el);
      if (onClick)
        el.addEventListener('pointerdown', (ev) => {
          if (ev.button === 0) {
            ev.stopPropagation();
            onClick();
          }
        });
    }
    if (el.className !== cls) el.className = cls;
    if (el.dataset.h !== html) {
      el.innerHTML = html;
      el.dataset.h = html;
    }
    return el;
  };
  const used = new Set<string>();
  const place = (el: HTMLElement, key: string, x: number, y: number, h: number) => {
    const [sx, sy, on] = toScreen(x, y, h);
    el.style.display = on ? 'block' : 'none';
    el.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, -100%)`;
    used.add(key);
  };
  const placeTag = (el: HTMLElement, key: string, x: number, y: number) => {
    const [sx, sy, on] = toScreen(x, y, 1);
    el.style.display = on ? 'block' : 'none';
    el.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, -50%)`;
    used.add(key);
  };

  let routesDirty = true;
  const routeSig: string[] = mine.map(() => '');
  let lastExposure = 0;
  const SAND = new THREE.Color(0xd8d2b8);
  const EXPOSED = new THREE.Color(0xe0883a);
  const FIRE = new THREE.Color(0xd0604a);
  const DIM = new THREE.Color(0x8f8a78);
  /** known enemy men as sim metres, for the exposure overlay */
  const knownEnemies = (): [number, number][] => {
    const s = snap!;
    const out: [number, number][] = [];
    for (let i = 0; i < init.count; i++) {
      if (init.side[i] === 0 || s.state[i] > ST_LIGHT || s.know[i] === 0) continue;
      out.push(s.know[i] === 2 ? [s.x[i], s.y[i]] : [s.lastX[i], s.lastY[i]]);
    }
    return out;
  };
  const exposedAt = (x: number, y: number, foes: [number, number][]): boolean => {
    for (const [fx, fy] of foes) {
      if (Math.hypot(fx - x, fy - y) > 650) continue;
      if (
        sight(
          map,
          Math.round(fx * 1000),
          Math.round(fy * 1000),
          1_600,
          Math.round(x * 1000),
          Math.round(y * 1000),
          1_200,
        ) > 250
      )
        return true;
    }
    return false;
  };
  const buildRoutes = (now: number) => {
    const s = snap!;
    const withExposure = now - lastExposure > 2500;
    if (withExposure) lastExposure = now;
    const foes = knownEnemies();
    mine.forEach((e, k) => {
      const ev = s.elements[e.id];
      const sel = selected.has(e.id);
      const sig = `${ev.steps.join()}|${ev.path.map((v) => Math.round(v / 5)).join()}|${sel}|${altHeld}|${ev.hasFire}`;
      if (!routesDirty && !withExposure && sig === routeSig[k]) return;
      if (!routesDirty && withExposure && !(sel || altHeld) && sig === routeSig[k]) return;
      routeSig[k] = sig;
      const pts: number[] = [];
      const cols: number[] = [];
      const start = centre(e.id) ?? [ev.ax, ev.ay];
      const exposure = sel || altHeld;
      const add = (x: number, y: number, c: THREE.Color) => {
        pts.push(x, heightAt(map, x, y) + 1.2, -y);
        cols.push(c.r, c.g, c.b);
      };
      const segment = (
        ax: number,
        ay: number,
        bx: number,
        by: number,
        base: THREE.Color,
        exp: boolean,
      ) => {
        const len = Math.hypot(bx - ax, by - ay);
        const n = Math.max(1, Math.ceil(len / 10));
        for (let j = 0; j <= n; j++) {
          const x = ax + ((bx - ax) * j) / n;
          const y = ay + ((by - ay) * j) / n;
          add(x, y, exp && exposedAt(x, y, foes) ? EXPOSED : base);
        }
        // break the strip so the next piece does not join
      };
      if (e.kind === K_MORTAR) {
        (routes[k].geometry as THREE.BufferGeometry).setAttribute(
          'position',
          new THREE.Float32BufferAttribute([], 3),
        );
        return;
      }
      let cx = start[0];
      let cy = start[1];
      const base = sel ? SAND : DIM;
      // the route being walked now
      if (ev.pace >= 0 && ev.path.length) {
        for (let j = 0; j < ev.path.length; j += 2) {
          segment(cx, cy, ev.path[j], ev.path[j + 1], base, exposure);
          cx = ev.path[j];
          cy = ev.path[j + 1];
        }
      }
      // the steps still to come
      const firstMoving = ev.pace >= 0 && ev.started;
      for (let j = firstMoving ? 4 : 0; j < ev.steps.length; j += 4) {
        const v = ev.steps[j];
        const x = ev.steps[j + 1];
        const y = ev.steps[j + 2];
        if (e.kind === K_DRONE) {
          segment(cx, cy, x, y, base, false);
          cx = x;
          cy = y;
        } else if (v === V_MOVE || v === V_RUSH || v === V_SNEAK || v === V_ASSAULT) {
          segment(cx, cy, x, y, v === V_ASSAULT ? FIRE : base, exposure);
          cx = x;
          cy = y;
        }
      }
      (routes[k].geometry as THREE.BufferGeometry).setAttribute(
        'position',
        new THREE.Float32BufferAttribute(pts, 3),
      );
      (routes[k].geometry as THREE.BufferGeometry).setAttribute(
        'color',
        new THREE.Float32BufferAttribute(cols, 3),
      );
      (routes[k].material as THREE.LineBasicNodeMaterial).opacity = sel ? 0.95 : 0.5;
    });
    routesDirty = false;
  };

  const STATE_WORD = ['', '', '', 'contact', 'pinned', 'freezing', 'broken', '', 'out', 'shaken'];
  const drawMarks = () => {
    const s = snap!;
    used.clear();
    // your elements
    mine.forEach((e, k) => {
      const ev = s.elements[e.id];
      if (e.kind === K_MORTAR) {
        // the mortars' rounds on the way
        for (let j = 0; j < s.missions.length; j += 3) {
          const key = `mi${j}`;
          const el = marker(key, 'tag inc', 'mortar: on the way');
          placeTag(el, key, s.missions[j], s.missions[j + 1]);
        }
        // planned missions
        ev.steps.forEach((_, j) => {
          if (j % 4) return;
          const key = `mp${j}`;
          const code = ev.steps[j + 3];
          const label = `${ev.steps[j] === V_SMOKE ? 'smoke' : 'HE'}${code && !s.codes[code] ? ` [${'ABC'[code - 1]}]` : ''}`;
          const el = marker(key, 'tag inc', label);
          placeTag(el, key, ev.steps[j + 1], ev.steps[j + 2]);
        });
        return;
      }
      const c = centre(e.id);
      const ring = rings[e.id];
      if (!c) {
        ring.visible = false;
        return;
      }
      const sel = selected.has(e.id);
      const word = STATE_WORD[ev.state] ?? '';
      const el = marker(
        `e${e.id}`,
        `mk${sel ? ' sel' : ''}`,
        `<b>${k + 1}</b> ${e.name}${word ? `<span class="st">${word}</span>` : ''}`,
        () => select(e.id, false),
      );
      place(el, `e${e.id}`, c[0], c[1], e.kind === K_DRONE ? 92 : e.kind === K_IFV ? 6 : 4);
      if (e.kind === K_DRONE) {
        ring.visible = false;
      } else {
        let spread = 6;
        let supp = 0;
        let n = 0;
        for (const i of e.men)
          if (s.state[i] <= ST_LIGHT) {
            const [px, py] = units.pos(i);
            spread = Math.max(spread, Math.hypot(px - c[0], py - c[1]) + 4);
            supp += s.supp[i];
            n++;
          }
        supp = n ? supp / n : 0;
        ring.visible = true;
        ring.position.set(c[0], heightAt(map, c[0], c[1]) + 0.4, -c[1]);
        ring.scale.setScalar(spread);
        const mat = ring.material as THREE.MeshBasicNodeMaterial;
        mat.color.setHex(supp > 650 ? 0xc0604a : supp > 250 ? 0xd9a441 : 0xd8d2b8);
        mat.opacity = sel ? 0.95 : 0.55;
      }
      // labels on the plan: go-codes and fire points
      let lx = c[0];
      let ly = c[1];
      for (let j = 0; j < ev.steps.length; j += 4) {
        const v = ev.steps[j];
        const x = ev.steps[j + 1];
        const y = ev.steps[j + 2];
        const code = ev.steps[j + 3];
        const pending = code && !s.codes[code];
        if (v === V_FIRE || v === V_SMOKE) {
          const key = `f${e.id}-${j}`;
          const el = marker(
            key,
            'tag fire',
            `${v === V_FIRE ? 'fire' : 'smoke'}${pending ? ` [${'ABC'[code - 1]}]` : ''}`,
          );
          placeTag(el, key, x, y);
        } else if (pending) {
          const key = `c${e.id}-${j}`;
          const el = marker(key, 'tag', 'ABC'[code - 1]);
          placeTag(el, key, (lx + x) / 2, (ly + y) / 2);
        }
        if (v !== V_FIRE && v !== V_SMOKE) {
          lx = x;
          ly = y;
        }
      }
      if (ev.hasFire && !ev.steps.some((_, j) => j % 4 === 0 && ev.steps[j] === V_FIRE)) {
        const key = `fa${e.id}`;
        const el = marker(key, 'tag fire', 'fire');
        placeTag(el, key, ev.fireX, ev.fireY);
      }
    });
    // enemy elements: what you see of them, or where you heard them
    for (const e of init.elements) {
      if (e.side === 0 || e.kind === K_MORTAR || e.kind === K_DRONE) continue;
      const ev = s.elements[e.id];
      let sx = 0;
      let sy = 0;
      let seen = 0;
      let hx = 0;
      let hy = 0;
      let heard = 0;
      for (const i of e.men) {
        if (s.state[i] > ST_LIGHT) continue;
        if (s.know[i] === 2) {
          const [px, py] = units.pos(i);
          sx += px;
          sy += py;
          seen++;
        } else if (s.know[i] === 1) {
          hx += s.lastX[i];
          hy += s.lastY[i];
          heard++;
        }
      }
      const ring = rings[e.id];
      if (seen) {
        const word = STATE_WORD[ev.state] ?? '';
        const kind =
          e.kind === K_IFV ? 'Enemy IFV' : e.men.length <= 3 ? 'Enemy team' : 'Enemy squad';
        const el = marker(
          `e${e.id}`,
          'mk foe',
          `${kind}${word ? `<span class="st">${word}</span>` : ''}`,
        );
        place(el, `e${e.id}`, sx / seen, sy / seen, 4);
        let supp = 0;
        for (const i of e.men) if (s.state[i] <= ST_LIGHT && s.know[i] === 2) supp += s.supp[i];
        supp /= seen;
        ring.visible = e.kind !== K_IFV;
        ring.position.set(sx / seen, heightAt(map, sx / seen, sy / seen) + 0.4, -sy / seen);
        ring.scale.setScalar(14);
        const mat = ring.material as THREE.MeshBasicNodeMaterial;
        mat.color.setHex(supp > 650 ? 0xc0604a : supp > 250 ? 0xd9a441 : 0x9a6a5a);
        mat.opacity = 0.6;
      } else {
        ring.visible = false;
        if (heard) {
          const el = marker(`e${e.id}`, 'mk contact', 'contact?');
          place(el, `e${e.id}`, hx / heard, hy / heard, 3);
        }
      }
    }
    const objKey = 'obj';
    const ob = marker(objKey, 'tag obj', 'Farm (objective)');
    placeTag(ob, objKey, (o.x0 + o.x1) / 2000, o.y1 / 1000 + 6);
    for (const [key, el] of markEls) if (!used.has(key)) el.style.display = 'none';
  };

  // ---- alerts from the battle's events ----
  let lastDroneAlert = -10_000;
  const handleEvents = (s: FieldSnapshot) => {
    const ev = s.events;
    for (let k = 0; k < ev.length; k += 5) {
      const [t, side, el, x, y] = [ev[k], ev[k + 1], ev[k + 2], ev[k + 3], ev[k + 4]];
      const own = side === 0;
      const name = el >= 0 ? init.elements[el].name : '';
      const say = (text: string, tone: '' | 'good' | 'bad' | 'warn') => ui.alert(text, tone, x, y);
      switch (t) {
        case EV_CONTACT:
          if (own) say(`${name}: contact`, 'warn');
          break;
        case EV_DOWN:
          say(own ? `${name}: man down` : 'Enemy hit', own ? 'bad' : 'good');
          break;
        case EV_KILLED:
          say(own ? `${name}: man killed` : 'Enemy hit', own ? 'bad' : 'good');
          break;
        case EV_PINNED:
          if (own) say(`${name} pinned`, 'bad');
          break;
        case EV_BROKEN:
          say(
            own ? `${name} has broken, falling back` : 'An enemy squad breaks and runs',
            own ? 'bad' : 'good',
          );
          break;
        case EV_RALLIED:
          if (own) say(`${name} rallied`, '');
          break;
        case EV_STEADY:
          if (own) say(`${name} steady again`, '');
          break;
        case EV_FALLBACK:
          if (own) say(`${name} breaking contact`, 'warn');
          else say('Enemy pulling back', 'good');
          break;
        case EV_FLANKED:
          if (own) say(`${name} is taking fire from the flank`, 'bad');
          else say('Enemy flanked', 'good');
          break;
        case EV_WAVERING:
          say(own ? 'Your platoon is wavering' : 'Enemy platoon wavering', own ? 'bad' : 'good');
          break;
        case EV_SIDE_BROKEN:
          say(
            own ? 'Your platoon has broken' : 'Enemy platoon broken: they are pulling out',
            own ? 'bad' : 'good',
          );
          break;
        case EV_MORTAR_CALLED:
          if (own) say('Mortars: shot, on the way', '');
          break;
        case EV_MORTAR_LANDING:
          if (own) say('Mortars: splash', '');
          else say('Incoming!', 'bad');
          break;
        case EV_VEHICLE_HIT:
          say(own ? 'IFV hit' : 'Enemy IFV hit', own ? 'bad' : 'good');
          break;
        case EV_VEHICLE_KILLED:
          say(own ? 'IFV destroyed' : 'Enemy IFV destroyed', own ? 'bad' : 'good');
          break;
        case EV_CODE:
          say(`Go-code ${'ABC'[el - 1]}`, '');
          break;
        case EV_OBJECTIVE:
          say('No enemy left in the farm: hold it', 'good');
          break;
        case EV_SMOKE:
          if (own) say(`${name}: smoke out`, '');
          break;
        case EV_ARRIVED:
          break;
      }
    }
    // the enemy drone is heard over your men
    const drone = init.elements.find((e) => e.side === 1 && e.kind === K_DRONE);
    if (drone && s.tick - lastDroneAlert > 600) {
      const dv = s.elements[drone.id];
      for (const e of mine) {
        const ev2 = s.elements[e.id];
        if (e.men.length && Math.hypot(ev2.ax - dv.dx, ev2.ay - dv.dy) < 170) {
          ui.alert(`Enemy drone over ${e.name}`, 'warn', dv.dx, dv.dy);
          lastDroneAlert = s.tick;
          break;
        }
      }
    }
  };

  // ---- sound: the block game's mixer, fed through its snapshot shape ----
  const WEAPON_ROLE: Record<number, number> = {
    [W_LMG]: 1,
    [W_GPMG]: 1,
    [W_COAX]: 1,
    [W_CANNON]: 1,
    [W_MARKSMAN]: 2,
    [W_RPG]: 3,
    [W_ATGM]: 3,
  };
  const hear = (s: FieldSnapshot) => {
    if (!audio) return;
    const sh = s.shots;
    const recs: number[] = [];
    const roles: number[] = [];
    for (let k = 0; k < sh.length; k += 8) {
      const rounds = Math.min(5, sh[k + 4] === W_CANNON ? 1 : sh[k + 5]);
      for (let r = 0; r < rounds; r++) {
        recs.push(
          sh[k],
          heightAt(map, sh[k], sh[k + 1]) + 1.2,
          -sh[k + 1],
          sh[k + 2],
          heightAt(map, sh[k + 2], sh[k + 3]) + 0.5,
          -sh[k + 3],
          sh[k + 6] > 0 && r === 0 ? 1 : 0,
          roles.length,
        );
        roles.push(WEAPON_ROLE[sh[k + 4]] ?? 0);
      }
    }
    const info = new Uint8Array(Math.max(1, roles.length) * INFO);
    roles.forEach((r, j) => (info[j * INFO + 3] = r));
    const blasts: number[] = [];
    for (let k = 0; k < s.blasts.length; k += 3) {
      const w = s.blasts[k + 2];
      if (w < 0) continue;
      blasts.push(
        s.blasts[k],
        heightAt(map, s.blasts[k], s.blasts[k + 1]),
        -s.blasts[k + 1],
        w === W_MORTAR ? 12 : w === W_GRENADE ? 5 : 5,
      );
    }
    const fake = {
      type: 'snapshot',
      tick: s.tick,
      hash: s.hash,
      count: 0,
      pos: new Float32Array(0),
      heading: new Float32Array(0),
      info,
      suppress: new Uint16Array(0),
      ammo: new Uint16Array(0),
      target: new Int16Array(0),
      dest: new Float32Array(0),
      aim: new Float32Array(0),
      shots: Float32Array.from(recs),
      stepMs: 0,
      cmds: [],
      behind: 0,
      blasts: Float32Array.from(blasts),
      things: new Float32Array(0),
      smoke: new Float32Array(0),
      debris: new Int32Array(0),
    } as Snapshot;
    void SHOT_STRIDE;
    audio.hear(fake);
  };

  // ---- snapshots ----
  worker.onmessage = (ev: MessageEvent<FromFieldWorker>) => {
    if (ev.data.type !== 'snapshot') return;
    const s = ev.data;
    prev = snap ?? s;
    snap = s;
    receivedAt = performance.now();
    units.onSnapshot(s, receivedAt);
    handleEvents(s);
    hear(s);
    ui.update(s, selected);
    deployZone.visible = s.phase === PHASE_PLAN;
    if (s.phase === PHASE_FIGHT && document.querySelector('.fscreen'))
      document.querySelector('.fscreen')?.remove();
    if (s.phase === PHASE_OVER && !ended) {
      ended = true;
      ui.debrief(s);
    }
    simMs = simMs * 0.9 + s.stepMs * 0.1;
    routesDirty ||= s.phase === PHASE_PLAN;
  };
  let simMs = 0;

  ui.hint(
    'Click or 1 to 7 picks an element, drag a box for several · right click for orders · F1 F2 F3 fire go-codes · Alt shows exposure on every route',
  );

  // ---- the frame ----
  let last = performance.now();
  let fps = 60;
  let frameMs = 16;
  const tmp = new THREE.Vector3();
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const dt = (now - last) / 1000;
    last = now;
    frameMs = frameMs * 0.95 + dt * 1000 * 0.05;
    fps = 1000 / frameMs;
    cameraKeys(dt);
    controls.update();
    // keep the target on the ground
    controls.target.y = heightAt(map, controls.target.x, -controls.target.z);
    const camDist = camera.position.distanceTo(controls.target);
    // the sun's shadow box follows the view
    tmp.copy(controls.target);
    sun.position.set(tmp.x + 260, tmp.y + 420, tmp.z + 180);
    sun.target.position.copy(tmp);
    const span = Math.min(700, Math.max(160, camDist * 0.9));
    if (sc.right !== span) {
      sc.left = -span;
      sc.right = span;
      sc.top = span;
      sc.bottom = -span;
      sc.updateProjectionMatrix();
    }
    if (snap && prev) {
      const alpha = Math.min(1, (now - receivedAt) / 100);
      units.update(prev, snap, alpha, camDist, now);
      buildRoutes(now);
      drawMarks();
      // roofs off over your men inside
      map.buildings.forEach((b, k) => {
        let inside = false;
        for (const e of mine)
          for (const i of e.men) {
            if (snap!.state[i] > ST_LIGHT) continue;
            const [x, y] = units.pos(i);
            if (
              Math.abs(x - b.x / 1000) < b.hx / 1000 + 1 &&
              Math.abs(y - b.y / 1000) < b.hy / 1000 + 1
            )
              inside = true;
          }
        world.roofs[k].visible = !inside;
      });
    }
    audio?.listen(camera, controls.target);
    renderer.render(scene, camera);
    overlay({ backend, fps, frameMs, tick: snap?.tick ?? 0, hash: snap?.hash ?? 0, simMs });
  });
  (window as unknown as { __field: unknown }).__field = {
    get snap() {
      return snap;
    },
    send,
    select,
    selected,
  };
}
