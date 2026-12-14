// The Three.js Inspector behind ?inspect, in one module of ours (docs/THREEJS-AMBITIONS.md,
// rule 12): GPU time per pass, memory, and sliders for the grade and haze.
import type * as THREE from 'three/webgpu';
import { Inspector } from 'three/addons/inspector/Inspector.js';
import type { Look } from './look';

export function attachInspector(renderer: THREE.WebGPURenderer, look: Look): void {
  const inspector = new Inspector();
  renderer.inspector = inspector;
  const g = look.grade;
  // Plain number fields for the panel, written through to the uniforms.
  const knobs = {
    saturation: g.saturation,
    contrast: g.contrast,
    vignette: g.vignette,
    hazeDensity: g.hazeDensity,
    hazeHeight: g.hazeHeight,
  };
  const ranges: Record<keyof typeof knobs, [number, number, number]> = {
    saturation: [0, 1.5, 0.01],
    contrast: [0, 1, 0.01],
    vignette: [0, 1, 0.01],
    hazeDensity: [0, 0.01, 0.0001],
    hazeHeight: [0, 100, 1],
  };
  const values: Record<string, number> = { sun: look.sun.intensity };
  const p = inspector.createParameters('Grade');
  for (const k of Object.keys(knobs) as (keyof typeof knobs)[]) {
    values[k] = knobs[k].value;
    p.add(values, k, ...ranges[k]).onChange((v: number) => (knobs[k].value = v));
  }
  p.add(values, 'sun', 0, 8, 0.05).onChange((v: number) => (look.sun.intensity = v));
}
