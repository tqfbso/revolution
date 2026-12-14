// Types for Three.js addons that @types/three does not cover yet (r187). SunLight behaves as a
// directional light whose direction comes from its position (no target).
declare module 'three/addons/lights/SunLight.js' {
  import { DirectionalLight } from 'three/webgpu';
  export class SunLight extends DirectionalLight {
    readonly isSunLight: true;
  }
}
declare module 'three/addons/lights/SunLightNode.js' {
  export const SunLightNode: unknown;
}
