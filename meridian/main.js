/* global document, window, performance, innerWidth, innerHeight, console, requestAnimationFrame, devicePixelRatio */
import { weather } from './weather.js';
import { command } from './interface.js';
import { effects } from './effects.js';
import * as T from 'three';
import { District, clamp } from './district.js';
import { people } from './people.js';
import { districtBuildings } from './architecture.js';
import { avenue } from './avenue.js';
import { paint } from './studio.js';
async function start() {
  const game = new District(),
    canvas = document.querySelector('canvas');
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(43, 1, 0.12, 400);
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  const sky = paint(1024, 512, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, 0, h);
    for (const [t, col] of [
      [0, '#416073'],
      [0.38, '#9dabb0'],
      [0.5, '#ffdfb5'],
      [0.56, '#665342'],
      [1, '#201e1a'],
    ])
      g.addColorStop(t, col);
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
  });
  sky.mapping = T.EquirectangularReflectionMapping;
  scene.background = scene.environment = sky;
  scene.environmentIntensity = 0.43;
  scene.fog = new T.FogExp2(0xc2ac95, 0.008);
  const key = new T.DirectionalLight(0xffdcaa, 3.65);
  key.position.set(-42, 62, -37);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, {
    left: -53,
    right: 53,
    top: 51,
    bottom: -51,
    near: 1,
    far: 165,
  });
  key.shadow.normalBias = 0.04;
  key.shadow.bias = -0.00012;
  scene.add(key, new T.HemisphereLight(0xc5daff, 0xffdfc0, 1.15));
  const road = avenue(scene),
    rainfall = weather(scene, renderer, road, key);
  const houses = districtBuildings(scene, game),
    agents = await people(scene);
  let width, height;
  function resize() {
    width = innerWidth;
    height = innerHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6, Math.sqrt(2520000 / (width * height))));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }
  resize();
  window.addEventListener('resize', resize);
  const view = { x: 0, z: 0, r: 58, angle: 0.25, close: 5.4 };
  const fx = effects(scene, game),
    ui = command(game, view, camera, scene, canvas);
  const lens = { ...view };
  let prev = performance.now(),
    accum = 0,
    t = 0;
  function draw(now) {
    const dt = clamp((now - prev) / 1000, 0, 0.18);
    prev = now;
    const delta = ui.before(dt);
    accum += delta;
    while (accum >= 1 / 30) {
      game.tick(1 / 30);
      accum -= 1 / 30;
    }
    for (const e of game.events) {
      fx.trigger(e);
      ui.handle(e);
    }
    game.events.length = 0;
    t += delta || (!game.time ? dt : 0);
    const mix = 1 - Math.exp(-dt * 6.7);
    for (const k of ['x', 'z', 'r', 'angle']) lens[k] += (view[k] - lens[k]) * mix;
    const { x, z, r, angle } = lens;
    const pitch = 0.145 + 0.78 * T.MathUtils.smoothstep(r, 5, 60);
    camera.position.set(
      x + Math.sin(angle) * r * Math.cos(pitch),
      1 + r * Math.sin(pitch),
      z + Math.cos(angle) * r * Math.cos(pitch),
    );
    camera.lookAt(x, 1, z);
    camera.updateMatrixWorld();
    const shown = game.squads.map((s) =>
      s.inside < 0 ? s : { ...s, hidden: false, z: s.z + Math.sign(s.z) * 4.4 },
    );
    for (const [i, h] of game.houses.entries()) {
      const foreground = (h.z - z) * Math.cos(angle) + (h.x - x) * Math.sin(angle);
      const near = foreground > 8 && foreground < r * Math.cos(pitch) + 13;
      const occluded =
        r < 18 &&
        Math.abs(h.x - camera.position.x) < 12.45 &&
        Math.abs(h.z - camera.position.z) < 10;
      houses[i](
        game.time,
        near || occluded,
        view.cut === i || shown.some((s) => s.inside === i),
        occluded,
      );
    }
    agents(shown, game.civilians, t, game.time ? delta : dt, camera);
    fx.frame(t, delta);
    ui.render();
    rainfall(camera, game.time, r);
    renderer.render(scene, camera);
    requestAnimationFrame(draw);
  }
  requestAnimationFrame(draw);
}
start().catch((e) => {
  console.error(e);
  document.body.textContent = e.message;
});
