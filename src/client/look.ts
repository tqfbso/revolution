// Lighting and the image pipeline. A sun with cascaded shadows (sharp at a soldier's feet,
// still covering the block from the command view), a hazy sky that also lights the scene,
// haze that lies low in the streets, ground-truth ambient occlusion on indirect light only,
// temporal upscaling on the high tier (temporal anti-aliasing on the low one), and a
// restrained colour grade: a little less saturation, cool shadows, warm light, a soft
// vignette. No bloom, glow or rim light (docs/VISION.md, art direction).
import * as THREE from 'three/webgpu';
import {
  builtinAOContext,
  cameraPosition,
  clamp,
  color,
  unpackRGBToNormal,
  packNormalToRGB,
  float,
  fog,
  Fn,
  luminance,
  mix,
  mrt,
  normalView,
  pass,
  positionWorld,
  renderOutput,
  sample,
  screenUV,
  smoothstep,
  uniform,
  vec3,
  vec4,
  velocity,
} from 'three/tsl';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import { taau } from 'three/addons/tsl/display/TAAUNode.js';
import { sharpen } from 'three/addons/tsl/display/SharpenNode.js';
import { SkyMesh } from 'three/addons/objects/SkyMesh.js';
import { SunLight } from 'three/addons/lights/SunLight.js';
import { SunLightNode } from 'three/addons/lights/SunLightNode.js';
import { QUALITY } from './quality';

SunLight.registerNode(SunLightNode as Parameters<typeof SunLight.registerNode>[0]);

export interface Look {
  sun: SunLight;
  pipeline: THREE.RenderPipeline | null;
  /** the opaque pre-pass depth texture (null without post), for effects that need depth */
  depth: THREE.TextureNode | null;
  /** grade and haze controls, for the Inspector and for later times of day */
  grade: Grade;
  /** the fraction of the drawing buffer the scene is drawn at (high tier; 1 otherwise) */
  readonly scale: number;
  /** change it, for the frame-rate governor; high tier only */
  setScale(s: number): void;
  render(): void;
}

export interface LookOptions {
  tier: 'high' | 'low';
  post: boolean;
  /** high tier: the fraction of the drawing buffer the scene is rendered at before TAAU */
  scale?: number;
  /** strength of the sky's light (image-based lighting) */
  env?: number;
}

export type Grade = ReturnType<typeof makeGrade>;

/** The scene is drawn at about this many pixels before TAAU brings it to full size. */
const SCENE_PIXELS = 2_200_000;
function sceneScale(renderer: THREE.WebGPURenderer): number {
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  return THREE.MathUtils.clamp(Math.sqrt(SCENE_PIXELS / (size.x * size.y)), 0.5, 0.85);
}

// Morning, high thin cloud: the sun from the south-west, warm but not golden.
const SUN_DIR = new THREE.Vector3(-0.62, 0.55, 0.42).normalize();
const HAZE = new THREE.Color(0xaeb3b1);

function makeGrade() {
  return {
    saturation: uniform(0.92),
    contrast: uniform(0.22),
    vignette: uniform(0.2),
    shadowTint: uniform(new THREE.Vector3(0.97, 0.99, 1.025)),
    lightTint: uniform(new THREE.Vector3(1.035, 1.0, 0.95)),
    hazeDensity: uniform(0.0016),
    hazeHeight: uniform(28),
  };
}

/**
 * Aerial perspective: haze grows with distance and is thickest near the ground, so the far
 * end of a street goes soft and grey while rooftops against the sky stay clear.
 */
function hazeFactor(g: Grade) {
  return Fn(() => {
    // clear for the first 60 m, so the fight itself is never hazed
    const d = positionWorld.sub(cameraPosition).length().sub(60).max(0);
    const low = float(1)
      .sub(clamp(positionWorld.y.div(g.hazeHeight), 0, 1))
      .mul(0.6)
      .add(0.4);
    return float(1).sub(d.mul(g.hazeDensity).mul(low).negate().exp()).mul(0.85);
  })();
}

/** The grade, in display space after tone mapping. */
function graded(color: THREE.Node<'vec4'>, g: Grade) {
  return Fn(() => {
    const c = color.rgb.toVar();
    const l = luminance(c);
    c.assign(mix(vec3(l), c, g.saturation));
    // cool in the shade, warm in the light, weighted so mid-tones are left alone
    const shade = float(1).sub(smoothstep(0.0, 0.45, l));
    const light = smoothstep(0.55, 1.0, l);
    c.assign(c.mul(mix(vec3(1), g.shadowTint, shade)));
    c.assign(c.mul(mix(vec3(1), g.lightTint, light)));
    c.assign(mix(c, smoothstep(0, 1, c), g.contrast));
    const r = screenUV.sub(0.5).length().mul(1.35);
    c.assign(c.mul(float(1).sub(g.vignette.mul(r.pow(2.6)))));
    return vec4(c, 1);
  })();
}

/**
 * Image-based light: a soft overcast-ish sky gradient, warm-grey at the horizon and a brown
 * ground bounce. Kept hand-made rather than taken from the visible sky, whose blue would tint
 * every shadow; the grade adds the coolness in the shade instead.
 */
function skyEnvironment(): THREE.DataTexture {
  const w = 64;
  const h = 32;
  const data = new Float32Array(w * h * 4);
  const zenith = new THREE.Color(0x8496a8);
  const horizon = new THREE.Color(0xcdcbc3);
  const ground = new THREE.Color(0x4f493f);
  const c = new THREE.Color();
  for (let y = 0; y < h; y++) {
    const v = 1 - (y + 0.5) / h; // 1 top, 0 bottom
    if (v > 0.5) c.copy(horizon).lerp(zenith, Math.pow((v - 0.5) * 2, 0.6));
    else c.copy(horizon).lerp(ground, Math.pow((0.5 - v) * 2, 0.4));
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      // a little more light from the sun's side of the sky
      const az = (x / w) * Math.PI * 2;
      const sunSide = 1 + 0.12 * Math.max(0, Math.cos(az - Math.atan2(SUN_DIR.z, -SUN_DIR.x)));
      data[i] = c.r * 1.1 * sunSide;
      data[i + 1] = c.g * 1.1 * sunSide;
      data[i + 2] = c.b * 1.1 * sunSide;
      data[i + 3] = 1;
    }
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.FloatType);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.LinearSRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function setupLook(
  renderer: THREE.WebGPURenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  opts: LookOptions,
): Look {
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap; // soft edges come from shadow.radius

  const sky = new SkyMesh();
  sky.scale.setScalar(2500);
  sky.turbidity.value = 9;
  sky.rayleigh.value = 0.9;
  sky.mieCoefficient.value = 0.006;
  sky.mieDirectionalG.value = 0.75;
  sky.sunPosition.value.copy(SUN_DIR).multiplyScalar(2500);
  scene.add(sky);

  scene.environment = skyEnvironment();
  scene.environmentIntensity = opts.env ?? 0.85;

  // The sun: two shadow cascades fitted to the view each frame. Its reach follows the
  // zoom (see render), so a street view spends its texels within a few dozen metres.
  const sun = new SunLight(0xfff0dc, 3.3);
  sun.position.copy(SUN_DIR).multiplyScalar(100);
  sun.castShadow = true;
  const size = QUALITY.shadowSize || 2048;
  sun.shadow.mapSize.set(size, size);
  sun.shadow.camera.near = 0.5;
  sun.shadow.camera.far = 200;
  sun.shadow.bias = -0.0003;
  sun.shadow.normalBias = 0.025;
  sun.shadow.radius = 2;
  scene.add(sun);

  const grade = makeGrade();
  scene.fogNode = fog(color(HAZE), hazeFactor(grade));

  // Shadow reach from the distance to where the camera looks at the ground.
  const fwd = new THREE.Vector3();
  const fitShadows = () => {
    camera.getWorldDirection(fwd);
    const h = Math.max(camera.position.y, 1);
    const toGround = fwd.y < -0.05 ? h / -fwd.y : 400;
    sun.shadow.camera.far = THREE.MathUtils.clamp(toGround * 2.2 + 30, 90, 420);
  };

  if (!opts.post) {
    return {
      sun,
      pipeline: null,
      depth: null,
      grade,
      scale: 1,
      setScale: () => {},
      render: () => {
        fitShadows();
        renderer.render(scene, camera);
      },
    };
  }

  // High tier: the scene at a fraction of the drawing buffer, reconstructed to full size by
  // TAAU. Low tier: full size with TRAA.
  const upscale = opts.tier === 'high';
  let scale = upscale ? THREE.MathUtils.clamp(opts.scale ?? sceneScale(renderer), 0.25, 1) : 1;

  // Pre-pass for normals, depth and motion; AO from it; the beauty pass reads the AO for its
  // indirect light only.
  const prePass = pass(scene, camera);
  prePass.transparent = false;
  prePass.setResolutionScale(scale);
  // The cutaway silhouettes read this depth, so they are not in it.
  prePass.setLayers(new THREE.Layers());
  prePass.setMRT(mrt({ output: packNormalToRGB(normalView), velocity }));
  const preColor = prePass.getTextureNode('output');
  const preDepth = prePass.getTextureNode('depth');
  const preVelocity = prePass.getTextureNode('velocity');
  prePass.getTexture('output').type = THREE.UnsignedByteType;
  const sceneNormal = sample((uv) => unpackRGBToNormal(preColor.sample(uv)));

  const scenePass = pass(scene, camera);
  scenePass.setResolutionScale(scale);
  if (QUALITY.ao) {
    const aoPass = ao(preDepth, sceneNormal, camera);
    aoPass.resolutionScale = upscale ? 0.6 : 0.35;
    aoPass.useTemporalFiltering = true;
    aoPass.radius.value = 1.1;
    scenePass.contextNode = builtinAOContext(aoPass.getTextureNode().sample(screenUV).r);
  }

  const resolved = upscale
    ? sharpen(
        taau(scenePass.getTextureNode(), preDepth, preVelocity, camera).getTextureNode(),
        0.25,
      )
    : traa(scenePass.getTextureNode(), preDepth, preVelocity, camera);

  const pipeline = new THREE.RenderPipeline(renderer);
  pipeline.outputColorTransform = false;
  pipeline.outputNode = graded(renderOutput(resolved), grade);
  return {
    sun,
    pipeline,
    depth: preDepth,
    grade,
    get scale() {
      return scale;
    },
    setScale: (s: number) => {
      if (!upscale) return;
      scale = THREE.MathUtils.clamp(s, 0.25, 1);
      prePass.setResolutionScale(scale);
      scenePass.setResolutionScale(scale);
    },
    render: () => {
      fitShadows();
      pipeline.render();
    },
  };
}
