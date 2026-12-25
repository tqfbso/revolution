// The light of one morning: late November, an hour after sunrise. The sun is low in the
// south-east behind thin cloud, the sky does most of the work, and mist lies along the river.
// Every material in the battle takes its haze from here, and the smoke is lit by the same
// numbers, so everything sits in one air.
import * as THREE from 'three/webgpu';
import {
  cameraPosition,
  clamp,
  color,
  exp,
  float,
  floor,
  fog,
  Fn,
  luminance,
  max,
  min,
  mix,
  normalize,
  pass,
  positionWorld,
  positionLocal,
  renderOutput,
  smoothstep,
  texture,
  time,
  uniform,
  uv,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { SunLight } from 'three/addons/lights/SunLight.js';
import { fbm } from '../client/noisetex';
import { SHADOW_ONLY } from './crowd';
import { SunNode, turn } from './shade';
import { season } from './weather';

SunLight.registerNode(SunNode as unknown as Parameters<typeof SunLight.registerNode>[0]);

export const SUN = new THREE.Vector3(0.74, 0.43, 0.52).normalize();
export const SUN_COLOUR = new THREE.Color(1.0, 0.86, 0.68);
export const SKY_COLOUR = new THREE.Color(0.6, 0.68, 0.78);
const HAZE = new THREE.Color(0xa9b0b3);
const HAZE_SUN = new THREE.Color(0xc9bfae);

/** The colour of the far air in a direction: warmer toward the sun. */
function air(d: THREE.Node<'vec3'>) {
  const k = clamp(
    d
      .dot(vec3(SUN.x, 0, SUN.z).normalize())
      .mul(0.5)
      .add(0.5),
    0,
    1,
  ).pow(3);
  if (season.snow) return mix(color(0xb4bbc1), color(0xc6c3bd), k);
  return mix(color(HAZE), color(HAZE_SUN), k);
}

function haze(at: THREE.Node<'vec3'>) {
  return Fn(() => {
    const v = at.sub(cameraPosition);
    const d = v.length();
    const y0 = cameraPosition.y.sub(season.floor);
    const y1 = at.y.sub(season.floor);
    // The air's own density, falling with height, along the whole line of sight.
    const mid = y0.add(y1).mul(0.5);
    const thin = exp(clamp(mid, 0, 400).div(-150));
    const far = float(1).sub(exp(d.sub(90).max(0).mul(-0.0005).mul(thin)));
    // Mist on the water and in the low ground, thicker in drifts.
    const drift = fbm(at.xz.mul(0.011).add(vec2(time.mul(0.01), 0)))
      .mul(0.6)
      .add(0.7);
    const low = float(1)
      .sub(smoothstep(0.5, 7.5, y1))
      .mul(drift)
      .mul(smoothstep(60, 420, d))
      .mul(0.26);
    return clamp(far.add(low), 0, 0.95);
  })();
}

/** For what is drawn in many layers: the air's colour and thickness at a place, once per corner
 * instead of once per pixel. Turn the material's own fog off and mix by this. */
export function airAt(at: THREE.Node<'vec3'>): THREE.Node<'vec4'> {
  return varying(vec4(air(normalize(at.sub(cameraPosition))), haze(at)));
}

/** Image-based light: an overcast sky, brighter to the south-east, wet earth below. */
function skyLight(): THREE.DataTexture {
  const w = 64;
  const h = 32;
  const data = new Float32Array(w * h * 4);
  const d = new THREE.Vector3();
  const c = new THREE.Color();
  const zenith = new THREE.Color(0.5, 0.58, 0.68);
  const rim = new THREE.Color(0.78, 0.8, 0.82);
  // Snow throws the light back up.
  const earth = season.snow ? new THREE.Color(0.25, 0.27, 0.3) : new THREE.Color(0.11, 0.1, 0.085);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const th = ((y + 0.5) / h) * Math.PI;
      const ph = ((x + 0.5) / w) * 2 * Math.PI;
      d.set(-Math.cos(ph) * Math.sin(th), Math.cos(th), Math.sin(ph) * Math.sin(th));
      if (d.y > 0) c.copy(rim).lerp(zenith, Math.pow(d.y, 0.5));
      else
        c.copy(rim)
          .multiplyScalar(0.5)
          .lerp(earth, Math.min(1, -d.y * 6));
      const k = Math.pow(Math.max(0, d.dot(SUN)), 6);
      const i = (y * w + x) * 4;
      data[i] = c.r + k * 1.5;
      data[i + 1] = c.g + k * 1.2;
      data[i + 2] = c.b + k * 0.85;
      data[i + 3] = 1;
    }
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.FloatType);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.LinearSRGBColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** The sky you see: sheets of cloud with the sun somewhere behind them. */
function skyDome(): THREE.Mesh {
  const m = new THREE.MeshBasicNodeMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  m.colorNode = Fn(() => {
    const d = normalize(positionLocal);
    const up = d.y.max(0.02);
    const p = d.xz.div(up.add(0.16));
    const a = fbm(p.mul(1.1).add(vec2(time.mul(0.004), 0)));
    const b = fbm(p.mul(3.7).add(7.3));
    const cloud = smoothstep(-0.55, 0.75, a.add(b.mul(0.35)));
    const sun = clamp(d.dot(vec3(SUN.x, SUN.y, SUN.z)), 0, 1);
    const thin = mix(color(0x8d9cab), color(0xb9bfc3), smoothstep(0, 0.6, up.oneMinus()));
    const lit = mix(color(0x7d858c), color(0xc6c6c2), cloud);
    const sky = mix(thin, lit, 0.78).add(
      vec3(0.5, 0.4, 0.26).mul(sun.pow(22).mul(cloud.mul(0.5).add(0.4))),
    );
    return mix(air(d), sky, smoothstep(0.015, 0.2, d.y));
  })();
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24), m);
  dome.scale.setScalar(9000);
  dome.frustumCulled = false;
  dome.renderOrder = -10;
  dome.name = 'sky';
  return dome;
}

export interface Light {
  sun: SunLight;
  /** draws each half of the shadows on one frame in so many; 0 leaves them as they are */
  shadowsEvery: number;
  /** 0 the scene, 1 faded to the paper of the map */
  veil: { value: number };
  render(): void;
  /** The graphics card still has two pictures to finish: skip this turn. Safari can show an empty
   * canvas when they pile up, as they do while zooming before the picture size has settled. */
  behind(now: number): boolean;
  /** Draws outside the page's own loop, where a pass would otherwise draw only once, and waits
   * for the graphics card. Gives the milliseconds it took. */
  timed(): Promise<number>;
  /** ms the graphics card spent on the latest frame it finished; null if that is not news. */
  readonly took: number | null;
  /** How finely the scene is drawn, 1 at full size; the page keeps its own size. */
  share(k: number): void;
  /** Makes ready every look in the scene. */
  compile(): Promise<void>;
}

/** The picture at the full size of the page from one with fewer pixels: a curve through sixteen of
 * them in five looks (Catmull-Rom), and then what stands out from its surroundings a little more
 * so, by `keen`. It never leaves the range of what is around it by much, so nothing gets a halo. */
function enlarge(
  map: THREE.Texture,
  used: THREE.Node<'vec2'>,
  whole: THREE.Node<'vec2'>,
  keen: THREE.Node<'float'>,
) {
  return Fn(() => {
    const p = uv().mul(used).sub(0.5).toVar();
    const i = floor(p).toVar();
    const f = p.sub(i).toVar();
    const w0 = f.mul(f.mul(float(1).sub(f.mul(0.5))).sub(0.5)).toVar();
    const w1 = f.mul(f).mul(f.mul(1.5).sub(2.5)).add(1);
    const w2 = f.mul(f.mul(float(2).sub(f.mul(1.5))).add(0.5)).toVar();
    const w3 = f.mul(f).mul(f.mul(0.5).sub(0.5)).toVar();
    const w = w1.add(w2).toVar();
    const mid = i.add(w2.div(w)).toVar();
    // Not past the corner in use: beyond it stands an older picture.
    const at = (x: THREE.Node<'float'>, y: THREE.Node<'float'>) =>
      texture(map, clamp(vec2(x, y).add(0.5), 0.5, used.sub(0.5)).div(whole)).rgb.toVar();
    const c = at(mid.x, mid.y);
    const l = at(i.x.sub(1), mid.y);
    const r = at(i.x.add(2), mid.y);
    const t = at(mid.x, i.y.sub(1));
    const b = at(mid.x, i.y.add(2));
    const ka = w.x.mul(w0.y).toVar();
    const kb = w0.x.mul(w.y).toVar();
    const kc = w.x.mul(w.y).toVar();
    const kd = w3.x.mul(w.y).toVar();
    const ke = w.x.mul(w3.y).toVar();
    const sum = t.mul(ka).add(l.mul(kb)).add(c.mul(kc)).add(r.mul(kd)).add(b.mul(ke));
    const o = sum.div(ka.add(kb).add(kc).add(kd).add(ke)).toVar();
    const ring = l.add(r).add(t).add(b).mul(0.25);
    const least = min(min(min(l, r), min(t, b)), c).toVar();
    const most = max(max(max(l, r), max(t, b)), c).toVar();
    const over = most.sub(least).mul(keen).mul(0.375);
    return vec4(clamp(o.add(o.sub(ring).mul(keen)), least.sub(over), most.add(over)), 1);
  })();
}

export function light(
  renderer: THREE.WebGPURenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  o: { shadow: number; samples: number; /** the most the scene is drawn with */ pixels: number },
): Light {
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = season.snow ? 1.32 : 1.8;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const dome = skyDome();
  scene.add(dome);
  scene.environment = skyLight();
  scene.environmentIntensity = 1.12;
  scene.fogNode = fog(air(normalize(positionWorld.sub(cameraPosition))), haze(positionWorld));

  const sun = new SunLight(0xffffff, 3.1);
  sun.color.copy(SUN_COLOUR);
  sun.position.copy(SUN).multiplyScalar(100);
  sun.castShadow = o.shadow > 0;
  sun.shadow.mapSize.setScalar(o.shadow || 256);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.05;
  sun.shadow.radius = 2.2;
  // Near men and vehicles throw the shadow of their plain model (Crowd.shadeWith).
  sun.shadow.camera.layers.enable(SHADOW_ONLY);
  const cascades = sun.shadow as unknown as { getCamera(i: number): THREE.Camera };
  for (const i of [0, 1]) cascades.getCamera(i).layers.enable(SHADOW_ONLY);
  scene.add(sun);

  const veil = uniform(0);
  // The four samples of a pixel are thrown away once they are blended: writing them out to memory
  // would be the dearest thing in the frame.
  const scenePass = pass(scene, camera, {
    samples: o.samples,
    storeMultisampledColorBuffer: false,
    storeMultisampledDepthBuffer: false,
  });
  // The scene is drawn into a corner of a picture that never changes its size, so drawing it
  // finer or coarser costs nothing by itself, and nothing is made anew in the middle of a battle.
  const graded = new THREE.RenderTarget(1, 1, { depthBuffer: false });
  const used = uniform(new THREE.Vector2(1, 1));
  const whole = uniform(new THREE.Vector2(1, 1));
  const grading = new THREE.RenderPipeline(renderer);
  grading.outputColorTransform = false;
  grading.outputNode = Fn(() => {
    const raw = scenePass.getTextureNode().sample(uv().mul(used).div(whole)).rgb;
    const c = renderOutput(vec4(raw, 1), THREE.AgXToneMapping, THREE.SRGBColorSpace).rgb.toVar();
    const l = luminance(c);
    // A cold morning on slow film: colour held back, shade a little blue, light a little warm.
    c.assign(mix(vec3(l), c, 0.86));
    c.mulAssign(mix(vec3(0.93, 0.99, 1.09), vec3(1.02, 1.0, 0.965), smoothstep(0.12, 0.75, l)));
    c.assign(mix(c, smoothstep(0.02, 0.97, c), 0.42));
    const r = uv().sub(0.5).length().mul(1.3);
    c.mulAssign(float(1).sub(r.pow(3).mul(0.16)));
    return vec4(mix(c, vec3(0.87, 0.865, 0.83), veil), 1);
  })();
  const keen = uniform(0);
  const pipeline = new THREE.RenderPipeline(renderer);
  pipeline.outputColorTransform = false;
  pipeline.outputNode = enlarge(graded.texture, used, whole, keen);
  const full = new THREE.Vector2();
  let share = 1;
  /** Fits the pictures in between to the page and to how finely the scene is drawn. */
  const fit = () => {
    renderer.getDrawingBufferSize(full);
    const fine = Math.min(1, Math.sqrt(o.pixels / (full.x * full.y)));
    whole.value.set(Math.floor(full.x * fine), Math.floor(full.y * fine));
    used.value.set(Math.floor(full.x * share * fine), Math.floor(full.y * share * fine));
    scenePass.setResolutionScale(fine);
    scenePass.setViewport(0, 0, full.x * share, full.y * share);
    graded.setSize(whole.value.x, whole.value.y);
    graded.viewport.set(0, 0, used.value.x, used.value.y);
    keen.value = Math.min(0.4, Math.max(0, full.x / used.value.x - 1));
  };

  // Each half of the shadows is drawn on every other frame: a man walks two centimetres between.
  sun.shadow.autoUpdate = false;
  let beat = 0;
  let far = 0;

  const queue = (
    renderer.backend as { device?: { queue: { onSubmittedWorkDone(): Promise<void> } } }
  ).device?.queue;
  let unfinished = 0;
  let sent = 0;
  let done = 0;
  let took: number | null = null;

  const fwd = new THREE.Vector3();
  const self: Light = {
    sun,
    shadowsEvery: 2,
    veil,
    get took() {
      const t = took;
      took = null;
      return t;
    },
    async compile() {
      fit();
      await scenePass.compileAsync(renderer);
    },
    share: (k) => void (share = k),
    render() {
      camera.getWorldDirection(fwd);
      const high = Math.max(camera.position.y, 2);
      const reach = fwd.y < -0.04 ? high / -fwd.y : 500;
      // In steps, so the shadows keep still while the camera only drifts.
      const want = THREE.MathUtils.clamp(reach * 1.9 + 60, 90, 1100);
      if (want > far || want < far * 0.8) far = want * 1.07;
      sun.shadow.camera.far = far;
      dome.position.copy(camera.position);
      if (self.shadowsEvery) {
        const k = beat++ % self.shadowsEvery;
        turn.near = k === 0;
        turn.far = k === 1 || self.shadowsEvery === 1;
        if (turn.both) turn.both = false;
        else if (turn.near || turn.far) sun.shadow.needsUpdate = true;
      }
      fit();
      const was = renderer.getRenderTarget();
      renderer.setRenderTarget(graded);
      grading.render();
      renderer.setRenderTarget(was);
      pipeline.render();
      if (!queue) return;
      unfinished++;
      const mine = (sent = performance.now());
      const over = () => {
        unfinished--;
        const now = performance.now();
        // One frame waits for the one before it: that is not its own time.
        took = now - Math.max(mine, done);
        done = now;
      };
      queue.onSubmittedWorkDone().then(over, over);
    },
    // Never wait longer than a second, should the card forget to answer.
    behind: (now) => unfinished >= 2 && now - sent < 1000,
    async timed() {
      (
        renderer as unknown as { _nodes: { nodeFrame: { update(): void } } }
      )._nodes.nodeFrame.update();
      const t = performance.now();
      self.render();
      await queue?.onSubmittedWorkDone();
      return performance.now() - t;
    },
  };
  return self;
}
