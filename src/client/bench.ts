// The benchmark: fixed camera views, each rendered for a fixed number of frames, reporting
// frame time, draw calls and triangles against a written budget. Open with ?bench.
// Results are shown on screen and left on window.__bench for scripts.
import type * as THREE from 'three/webgpu';
import { BUILD_ID } from './overlay';

export interface BenchView {
  name: string;
  pos: [number, number, number];
  look: [number, number, number];
  /** budget in ms per frame on Fabio's Mac */
  budgetMs: number;
}

export const VIEWS: BenchView[] = [
  { name: 'command', pos: [60, 70, 60], look: [0, 0, 0], budgetMs: 16.6 },
  { name: 'mid', pos: [25, 18, 25], look: [0, 2, 0], budgetMs: 16.6 },
  { name: 'close', pos: [6, 3, 8], look: [0, 1.5, 0], budgetMs: 16.6 },
];

export interface BenchResult {
  view: string;
  meanMs: number;
  p95Ms: number;
  calls: number;
  triangles: number;
  budgetMs: number;
  pass: boolean;
}

function frame(): Promise<number> {
  return new Promise((r) => requestAnimationFrame(r));
}

export async function runBench(
  renderer: THREE.WebGPURenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  backend: string,
  views: BenchView[] = VIEWS,
): Promise<BenchResult[]> {
  const out: BenchResult[] = [];
  const panel = document.createElement('pre');
  panel.id = 'bench';
  document.body.appendChild(panel);
  for (const v of views) {
    camera.position.set(...v.pos);
    camera.lookAt(...v.look);
    for (let i = 0; i < 30; i++) {
      renderer.render(scene, camera);
      await frame();
    }
    const times: number[] = [];
    let t = performance.now();
    for (let i = 0; i < 120; i++) {
      renderer.render(scene, camera);
      await frame();
      const now = performance.now();
      times.push(now - t);
      t = now;
    }
    times.sort((a, b) => a - b);
    const meanMs = times.reduce((a, b) => a + b, 0) / times.length;
    const p95Ms = times[Math.floor(times.length * 0.95)];
    const info = renderer.info.render;
    out.push({
      view: v.name,
      meanMs,
      p95Ms,
      calls: info.drawCalls,
      triangles: info.triangles,
      budgetMs: v.budgetMs,
      pass: p95Ms <= v.budgetMs * 1.1,
    });
    panel.textContent = report(out, backend);
  }
  (window as unknown as { __bench: unknown }).__bench = { build: BUILD_ID, backend, results: out };
  return out;
}

function report(r: BenchResult[], backend: string): string {
  const head = `Benchmark · build ${BUILD_ID} · ${backend} · ${window.innerWidth}x${window.innerHeight} @${window.devicePixelRatio}x\n`;
  return (
    head +
    r
      .map(
        (x) =>
          `${x.view.padEnd(8)} mean ${x.meanMs.toFixed(1)} ms  p95 ${x.p95Ms.toFixed(1)} ms  calls ${x.calls}  tris ${x.triangles}  budget ${x.budgetMs} ms  ${x.pass ? 'PASS' : 'OVER'}`,
      )
      .join('\n')
  );
}
