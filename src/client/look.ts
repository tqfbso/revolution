// Lighting and the image pipeline: sky, sun with soft shadows, sky light for image-based
// lighting, ground-truth ambient occlusion applied to indirect light only, and temporal
// anti-aliasing. One setting per tier: WebGPU gets everything, WebGL2 a cheaper set.
import * as THREE from 'three/webgpu';
import {
  builtinAOContext,
  colorToDirection,
  directionToColor,
  mrt,
  normalView,
  pass,
  sample,
  screenUV,
  velocity,
} from 'three/tsl';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import { SkyMesh } from 'three/addons/objects/SkyMesh.js';

export interface Look {
  sun: THREE.DirectionalLight;
  pipeline: THREE.RenderPipeline | null;
  /** the opaque pre-pass depth, when there is a pipeline (for the cutaway silhouettes) */
  depth: ReturnType<ReturnType<typeof pass>['getTextureNode']> | null;
  render(): void;
}

export interface LookOptions {
  tier: 'high' | 'low';
  post: boolean;
}

/** An equirectangular sky gradient for image-based lighting: overcast-ish, muted. */
function skyEnvironment(): THREE.DataTexture {
  const w = 64;
  const h = 32;
  const data = new Float32Array(w * h * 4);
  const zenith = new THREE.Color(0x7d93a8);
  const horizon = new THREE.Color(0xc9ccc8);
  const ground = new THREE.Color(0x4a463e);
  const c = new THREE.Color();
  for (let y = 0; y < h; y++) {
    const v = 1 - (y + 0.5) / h; // 1 top, 0 bottom
    if (v > 0.5) c.copy(horizon).lerp(zenith, Math.pow((v - 0.5) * 2, 0.6));
    else c.copy(horizon).lerp(ground, Math.pow((0.5 - v) * 2, 0.4));
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      data[i] = c.r * 1.1;
      data[i + 1] = c.g * 1.1;
      data[i + 2] = c.b * 1.1;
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
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const sky = new SkyMesh();
  sky.scale.setScalar(4000);
  sky.turbidity.value = 6;
  sky.rayleigh.value = 1.2;
  sky.mieCoefficient.value = 0.004;
  sky.mieDirectionalG.value = 0.8;
  scene.add(sky);

  scene.environment = skyEnvironment();
  scene.environmentIntensity = 0.9;

  const sunDir = new THREE.Vector3(-0.62, 0.52, 0.42).normalize();
  sky.sunPosition.value.copy(sunDir).multiplyScalar(4000);
  const sun = new THREE.DirectionalLight(0xfff0dc, 3.2);
  sun.position.copy(sunDir).multiplyScalar(120);
  sun.target.position.set(0, 0, 0);
  sun.castShadow = true;
  const size = opts.tier === 'high' ? 4096 : 2048;
  sun.shadow.mapSize.set(size, size);
  const cam = sun.shadow.camera;
  cam.left = -75;
  cam.right = 75;
  cam.top = 75;
  cam.bottom = -75;
  cam.near = 10;
  cam.far = 300;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  sun.shadow.radius = 2;
  scene.add(sun, sun.target);

  scene.fog = new THREE.Fog(0xb9bdbb, 120, 600);

  if (!opts.post) {
    return { sun, pipeline: null, depth: null, render: () => renderer.render(scene, camera) };
  }

  // Pre-pass for normals, depth and motion; AO from it; the beauty pass reads the AO for its
  // indirect light only; TRAA resolves the result.
  const prePass = pass(scene, camera);
  prePass.transparent = false;
  // The cutaway silhouettes read this depth, so they are not in it.
  prePass.setLayers(new THREE.Layers());
  prePass.setMRT(mrt({ output: directionToColor(normalView), velocity }));
  const preColor = prePass.getTextureNode('output');
  const preDepth = prePass.getTextureNode('depth');
  const preVelocity = prePass.getTextureNode('velocity');
  prePass.getTexture('output').type = THREE.UnsignedByteType;
  const sceneNormal = sample((uv) => colorToDirection(preColor.sample(uv)));

  const aoPass = ao(preDepth, sceneNormal, camera);
  aoPass.resolutionScale = opts.tier === 'high' ? 0.5 : 0.35;
  aoPass.useTemporalFiltering = true;
  aoPass.radius.value = 0.9;
  const aoTex = aoPass.getTextureNode();

  const scenePass = pass(scene, camera);
  scenePass.contextNode = builtinAOContext(aoTex.sample(screenUV).r);

  const pipeline = new THREE.RenderPipeline(renderer);
  pipeline.outputNode = traa(scenePass.getTextureNode(), preDepth, preVelocity, camera);
  return { sun, pipeline, depth: preDepth, render: () => pipeline.render() };
}
