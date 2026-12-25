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
  fog,
  Fn,
  luminance,
  mix,
  normalize,
  pass,
  positionWorld,
  positionLocal,
  renderOutput,
  screenUV,
  smoothstep,
  time,
  uniform,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { SunLight } from 'three/addons/lights/SunLight.js';
import { SunLightNode } from 'three/addons/lights/SunLightNode.js';
import { fbm } from '../client/noisetex';
import { SHADOW_ONLY } from './crowd';
import { season } from './weather';

SunLight.registerNode(SunLightNode as Parameters<typeof SunLight.registerNode>[0]);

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
  /** draws the shadows on one frame in so many; 0 leaves them as they are */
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
  /** How finely the scene is drawn, 1 at full size; the page keeps its own size. */
  share(k: number): void;
  /** Makes ready every look in the scene. */
  compile(): Promise<void>;
}

export function light(
  renderer: THREE.WebGPURenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  o: { shadow: number; samples: number },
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
  const pipeline = new THREE.RenderPipeline(renderer);
  pipeline.outputColorTransform = false;
  pipeline.outputNode = Fn(() => {
    const c = renderOutput(vec4(scenePass.getTextureNode().rgb, 1)).rgb.toVar();
    const l = luminance(c);
    // A cold morning on slow film: colour held back, shade a little blue, light a little warm.
    c.assign(mix(vec3(l), c, 0.86));
    c.mulAssign(mix(vec3(0.93, 0.99, 1.09), vec3(1.02, 1.0, 0.965), smoothstep(0.12, 0.75, l)));
    c.assign(mix(c, smoothstep(0.02, 0.97, c), 0.42));
    const r = screenUV.sub(0.5).length().mul(1.3);
    c.mulAssign(float(1).sub(r.pow(3).mul(0.16)));
    return vec4(mix(c, vec3(0.87, 0.865, 0.83), veil), 1);
  })();

  // The shadows are drawn on every other frame: a man walks two centimetres between them.
  sun.shadow.autoUpdate = false;
  let turn = 0;

  const queue = (
    renderer.backend as { device?: { queue: { onSubmittedWorkDone(): Promise<void> } } }
  ).device?.queue;
  let unfinished = 0;
  let sent = 0;

  const fwd = new THREE.Vector3();
  const self: Light = {
    sun,
    shadowsEvery: 2,
    veil,
    compile: () => scenePass.compileAsync(renderer),
    share: (k) => void scenePass.setResolutionScale(k),
    render() {
      camera.getWorldDirection(fwd);
      const high = Math.max(camera.position.y, 2);
      const reach = fwd.y < -0.04 ? high / -fwd.y : 500;
      sun.shadow.camera.far = THREE.MathUtils.clamp(reach * 1.9 + 60, 90, 1100);
      dome.position.copy(camera.position);
      if (self.shadowsEvery && turn++ % self.shadowsEvery === 0) sun.shadow.needsUpdate = true;
      pipeline.render();
      if (!queue) return;
      unfinished++;
      sent = performance.now();
      const over = () => void unfinished--;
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
