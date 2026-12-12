// Interactive title street. Metres and +Z forward, as in the live infantry pose solver.
import { pass, renderOutput, uniform, screenUV, vec2, smoothstep, mix, vec4 } from 'three/tsl';
import * as T from 'three/webgpu';
import { figure, unpack, type Parts } from './fieldmesh';
import { street, paint } from './street';
import truckData from './utility.mesh?raw';
import { chapterLink } from '../sim/campaign';
import './front.css';
const { sin, cos, PI } = Math;
function details(cloth: boolean) {
  const weave = paint(512, 512, (c) => {
    const data = c.createImageData(512, 512);
    for (let i = 0; i < data.data.length; i += 4) {
      const x = (i / 4) % 512,
        y = (i / 2048) | 0;
      const l =
        225 +
        (Math.random() - 0.5) * 36 +
        (cloth ? 9 * sin(((x + y) * PI) / 2) + 8 * cos(((x - y) * PI) / 2) : 0);
      data.data.set([l, l, l, 255], i);
    }
    c.putImageData(data, 0, 0);
  });
  weave.repeat.set(cloth ? 1.7 : 0.47, cloth ? 1.7 : 0.47);
  return new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: cloth ? 0.85 : 0.52,
    metalness: cloth ? 0.025 : 0.34,
    map: weave,
    bumpMap: weave,
    bumpScale: cloth ? 0.00036 : 0.00014,
  });
}
function actor(parts: Parts) {
  const root = new T.Group(),
    mat = details(true);
  function body(name: string, parent: T.Object3D, x: number, y: number) {
    const obj = new T.Mesh(parts[name], mat);
    obj.position.set(x, y, 0);
    obj.castShadow = obj.receiveShadow = true;
    parent.add(obj);
    return obj;
  }
  const torso = body('torso', root, 0, 0),
    head = body('head', torso, 0, 0.52);
  const limbs = [-1, 1].map((s) => {
    const arm = body('upper', torso, s * 0.201, 0.456),
      hand = body('fore', arm, 0, -0.29);
    const leg = body('thigh', root, s * 0.09, 0),
      foot = body('shin', leg, 0, -0.44);
    return { arm, hand, leg, foot, s };
  });
  function animate(t: number, walk: number, low: number) {
    const phase = t * 5.65;
    const breath = sin(t * 2.5) * 0.006;
    const swing = walk * sin(phase);
    let pelvis = 0;
    for (const { arm, hand, leg, foot, s } of limbs) {
      const stride = s * swing;
      const lift = Math.max(0, s * cos(phase)) * walk;
      const knee = 0.105 + 0.67 * lift + low * (s < 0 ? 1.36 : 1.58);
      const hip = 0.105 + 0.42 * stride + 0.34 * lift + low * (s < 0 ? 1.34 : -0.16);
      leg.rotation.set(-hip, s * 0.11, s * 0.096);
      foot.rotation.x = knee;
      pelvis = Math.max(pelvis, 0.44 * cos(hip) + 0.48 * cos(hip - knee), 0.44 * cos(hip) + 0.065);
      arm.rotation.set(
        0.22 + stride * 0.36 - 0.36 * low + 0.02 * sin(2 * t + s),
        s * 0.11,
        s * 0.2,
      );
      hand.rotation.set(-0.56 - 0.32 * walk - 0.59 * low, -s * 0.19, -s * 0.25);
    }
    torso.rotation.set(
      0.047 + breath + 0.1 * walk + 0.14 * low,
      0.075 * swing,
      0.022 * walk * cos(phase),
    );
    torso.position.y = breath * 0.58;
    root.position.y = pelvis;
    root.position.x = 0.027 * swing + 0.037 * low;
    root.position.z = 0;
    head.rotation.set(
      -0.032 - 0.08 * low + sin(t * 1.75) * 0.029,
      0.34 * sin(0.71 * t) + 0.12 * cos(t * 0.35),
      0.025 * sin(t),
    );
  }
  return { root, animate };
}
export async function dawn(renderer: T.WebGPURenderer, canvas: HTMLCanvasElement) {
  const [kit, van] = await Promise.all([figure(), unpack(truckData)]);
  const ui = document.createElement('div');
  ui.id = 'field';
  ui.innerHTML = `<header><div><i></i> REVOLUTION &nbsp; / &nbsp; II</div><button data-nav="menu">Main menu</button></header>
 <section><small>01 &nbsp; / &nbsp; CENTRAL CITY</small><h1>FIRST<br>LIGHT<span>.</span></h1><div class="launch"><button data-nav="campaign">Enter campaign <b>→</b></button><button data-nav="inspect">Inspect scene</button></div></section>
 <footer><div id="views"><button data-view="0">Portrait</button><button data-view="1">Full body</button><button data-view="2">Vehicle</button><button data-view="3">Street</button></div>
 <div class="motion"><button data-do="motion">Idle</button><button data-do="light">Dawn</button><button data-do="reset">Reset</button><button data-do="exit">Back</button></div></footer>
 <aside>Drag to orbit &nbsp; · &nbsp; Scroll to zoom</aside>`;
  document.body.replaceChildren(canvas, ui);
  const scene = new T.Scene(),
    cam = new T.PerspectiveCamera(32, 1, 0.025, 180);
  renderer.setPixelRatio(Math.min(1.6, devicePixelRatio));
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.18;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  const resize = () => {
    cam.aspect = innerWidth / innerHeight;
    cam.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
  };
  resize();
  window.addEventListener('resize', resize);
  const sky = paint(1024, 512, (c) => {
    const ramp = c.createLinearGradient(0, 0, 0, 512);
    for (const [v, col] of [
      [0, '#6087a0'],
      [0.48, '#f8e4cd'],
      [0.55, '#a58566'],
      [1, '#2f2928'],
    ] as const)
      ramp.addColorStop(v, col);
    c.fillStyle = ramp;
    c.fillRect(0, 0, 1024, 512);
    for (let j = 0; j < 60; j++) {
      c.fillStyle = '#443f3d';
      c.fillRect(j * 18, 243 - Math.random() * 20, 16, 68);
    }
  });
  sky.mapping = T.EquirectangularReflectionMapping;
  scene.environment = sky;
  scene.environmentIntensity = 0.44;
  const bg = new T.Color(0xc8c6bc);
  scene.background = bg;
  scene.fog = new T.FogExp2(bg, 0.012);
  const sun = new T.DirectionalLight(0xffd0a1, 4.6);
  sun.position.set(6, 7, 3.2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, {
    left: -10,
    right: 10,
    bottom: -11,
    top: 11,
    near: 0.12,
    far: 35,
  });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias = 0.002;
  sun.shadow.bias = -0.00009;
  const rim = new T.DirectionalLight(0xffc582, 4.8);
  rim.position.set(-4, 2, -4);
  const fill = new T.HemisphereLight(0xb8d1ee, 0xb79677, 1.14);
  scene.add(sun, rim, fill);
  const soldier = actor(kit),
    truck = new T.Mesh(van.truck, details(false));
  truck.rotation.y = 1.08;
  truck.position.set(-4.51, 0.005, -3.34);
  truck.castShadow = truck.receiveShadow = true;
  scene.add(soldier.root, truck);
  const collapse = street(scene);
  const ao = paint(128, 128, (c) => {
    const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, '#000000ee');
    g.addColorStop(0.47, '#04030474');
    g.addColorStop(1, '#00000000');
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  });
  function under(w: number, h: number, x: number, z: number) {
    const obj = new T.Mesh(
      new T.PlaneGeometry(w, h),
      new T.MeshBasicMaterial({ map: ao, transparent: true, depthWrite: false }),
    );
    obj.position.set(x, 0.009, z);
    obj.rotation.x = -PI / 2;
    scene.add(obj);
    return obj;
  }
  under(3.75, 8, -4.51, -3.34).rotation.z = truck.rotation.y;
  const contact = under(1.16, 0.66, 0, 0);
  // Blur only objects behind the subject. In the command game the user
  // needs edge-to-edge focus, so this pass belongs to the title scene.
  const shot = pass(scene, cam, { samples: 0 });
  const film = shot.getTextureNode('output'),
    focus = uniform(1.5),
    softness = uniform(1);
  const depth = shot.getViewZNode().negate().sub(focus);
  const coc = smoothstep(0.12, 2.25, depth).mul(softness);
  let sum = film.rgb;
  for (let j = 0; j < 13; j++) {
    const a = j * 2.4,
      r = Math.sqrt((j + 1) / 13);
    sum = sum.add(
      film.sample(screenUV.add(vec2(0.006 * r * cos(a), 0.009 * r * sin(a)).mul(coc))).rgb,
    );
  }
  const lens = new T.RenderPipeline(renderer);
  lens.outputColorTransform = false;
  lens.outputNode = renderOutput(vec4(mix(film.rgb, sum.div(14), smoothstep(0, 0.48, coc)), 1));
  let inspecting = false,
    view = 0,
    move = 0,
    night = false,
    last = performance.now(),
    time = 0,
    fall = -1,
    azimuth = 0,
    tilt = 0,
    zoom = 1;
  const control = (k: string) => ui.querySelector<HTMLButtonElement>('[data-do=' + k + ']')!;
  function select(i: number) {
    view = i;
    move = 0;
    azimuth = tilt = 0;
    zoom = 1;
    fall = -1;
    collapse(0);
    ui.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((b, k) =>
      b.classList.toggle('on', k === view),
    );
    ui.querySelector('aside')!.textContent =
      view === 3 ? 'Tap a bay to start the collapse' : 'Drag to orbit · Scroll to zoom';
    control('motion').textContent = view === 3 ? 'Collapse' : view === 2 ? 'Orbit' : 'Idle';
  }
  ui.onclick = (e) => {
    const b = (e.target as Element).closest('button');
    if (!b) return;
    const data = b.dataset;
    if (data.nav === 'campaign') location.search = chapterLink(0);
    if (data.nav === 'menu') location.search = '?menu=1';
    if (data.view !== undefined) select(+data.view);
    if (data.nav === 'inspect' || data.do === 'exit') {
      inspecting = !inspecting;
      ui.classList.toggle('inspect', inspecting);
      select(inspecting ? 1 : 0);
    }
    if (data.do === 'reset') select(view);
    if (data.do === 'light') {
      night = !night;
      control('light').textContent = night ? 'Dusk' : 'Dawn';
      bg.setHex(night ? 0x475264 : 0xc8c6bc);
      (scene.fog as T.FogExp2).color.copy(bg);
      sun.intensity = night ? 0.48 : 4.6;
      rim.intensity = night ? 2.3 : 4.8;
      fill.intensity = night ? 0.78 : 1.14;
    }
    if (data.do === 'motion') {
      if (view === 3) {
        bay = 3;
        if (fall >= 0) select(view);
        else {
          fall = time;
          control('motion').textContent = 'Restore';
        }
      } else if (view === 2) {
        move = 1 - move;
        control('motion').textContent = move ? 'Stop' : 'Orbit';
      } else {
        move = (move + 1) % 3;
        control('motion').textContent = ['Idle', 'Walk cycle', 'Kneel'][move];
      }
    }
  };
  let px = 0,
    py = 0,
    bay = 3,
    drag = false;
  canvas.style.touchAction = 'none';
  canvas.onpointerdown = (e) => {
    drag = false;
    canvas.setPointerCapture(e.pointerId);
    px = e.clientX;
    py = e.clientY;
  };
  canvas.onpointermove = (e) => {
    if (!canvas.hasPointerCapture(e.pointerId)) return;
    if (Math.abs(e.clientX - px) + Math.abs(e.clientY - py) > 1) drag = true;
    azimuth -= (e.clientX - px) * 0.008;
    tilt = T.MathUtils.clamp(tilt + (e.clientY - py) * 0.005, -0.09, 1.25);
    px = e.clientX;
    py = e.clientY;
  };
  canvas.onpointerup = (e) => {
    if (view !== 3 || drag || fall >= 0) return;
    const ray = new T.Raycaster();
    ray.setFromCamera(
      new T.Vector2((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2),
      cam,
    );
    const hit = ray.ray.intersectPlane(new T.Plane(new T.Vector3(0, 0, 1), 8), new T.Vector3());
    if (hit && Math.abs(hit.x) < 12.6 && hit.y >= 0 && hit.y < 15) {
      bay = 3 + Math.round(hit.x / 3.6);
      fall = time;
      control('motion').textContent = 'Restore';
    }
  };
  canvas.onwheel = (e) => {
    zoom = T.MathUtils.clamp(zoom * Math.exp(e.deltaY * 0.001), 0.5, 2.2);
  };
  let walk = 0,
    low = 0;
  renderer.setAnimationLoop(() => {
    const now = performance.now(),
      dt = Math.min(0.12, (now - last) / 1000);
    last = now;
    time += dt;
    walk = T.MathUtils.damp(walk, move === 1 && view < 2 ? 1 : 0, 9, dt);
    low = T.MathUtils.damp(low, move === 2 ? 1 : 0, 6, dt);
    soldier.animate(time, walk, low);
    contact.position.z = soldier.root.position.z;
    const close = view < 2;
    soldier.root.visible = contact.visible = close;
    if (fall >= 0 && time - fall < 11) collapse(time - fall, bay);
    if (view === 2 && move) azimuth += dt * 0.32;
    const [x, y, z, d, a, b] =
      view === 0
        ? [0, 1.424 - 0.4 * low, soldier.root.position.z, 1.48, 0.38, 0.038]
        : view === 1
          ? [0, 0.91 - 0.19 * low, soldier.root.position.z, 4.18, 0.34, 0.06]
          : view === 2
            ? [-4.51, 1.32, -3.34, 10, 0.37, 0.18]
            : [0, 5.6, -7, 31, 0.21, 0.24];
    const yaw = a + azimuth + (inspecting ? 0 : 0.071 * sin(time * 0.32)),
      pitch = b + tilt,
      radius =
        (d * zoom * (!inspecting && cam.aspect <= 1 ? 1.32 : 1)) /
        Math.min(1, cam.aspect * (view < 2 ? 1.75 : 0.94));
    cam.position.set(
      x + radius * sin(yaw) * cos(pitch),
      Math.max(0.13, y + radius * sin(pitch)),
      z + radius * cos(yaw) * cos(pitch),
    );
    cam.lookAt(x, y, z);
    cam.setViewOffset(
      innerWidth,
      innerHeight,
      !inspecting && cam.aspect > 1 ? -innerWidth * 0.19 : 0,
      !inspecting && cam.aspect <= 1 ? innerHeight * 0.045 : 0,
      innerWidth,
      innerHeight,
    );
    focus.value = radius;
    softness.value = view === 0 ? 1 : view === 1 ? 0.42 : view === 2 ? 0.19 : 0;
    lens.render();
  });
}
