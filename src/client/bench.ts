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

// Fixed views of the slice block. The budget is a 60 fps frame on Fabio's Mac.
export const VIEWS: BenchView[] = [
  { name: 'command', pos: [-70, 80, -85], look: [0, 0, 0], budgetMs: 16.6 },
  { name: 'street', pos: [-42, 2.2, -58], look: [-38, 4, 0], budgetMs: 16.6 },
  { name: 'mid', pos: [-35, 22, -45], look: [-10, 4, -15], budgetMs: 16.6 },
  { name: 'yard', pos: [12, 8, 13], look: [-12, 3, -12], budgetMs: 16.6 },
  { name: 'close', pos: [-41, 1.7, -40], look: [-30, 2, -28], budgetMs: 16.6 },
  { name: 'room', pos: [-27, 1.7, -22], look: [-20, 1.6, -27], budgetMs: 16.6 },
  { name: 'ruin', pos: [52, 17, -52], look: [24, 5, -24], budgetMs: 16.6 },
  { name: 'ruin2', pos: [0, 10, 2], look: [-18, 3, 18], budgetMs: 16.6 },
  { name: 'troops-close', pos: [-4.5, 1.9, 0.5], look: [-1.5, 0.9, -5], budgetMs: 16.6 },
  { name: 'troops-mid', pos: [3, 9, 8], look: [-1, 0, -5], budgetMs: 16.6 },
  { name: 'breach', pos: [-40, 2.4, -20], look: [-30.5, 1.4, -24], budgetMs: 16.6 },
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

/** Yield to the browser without requestAnimationFrame, which stops when the page is
 * hidden and caps at the display rate. MessageChannel is not throttled in the background. */
function yieldTask(): Promise<void> {
  return new Promise((r) => {
    const c = new MessageChannel();
    c.port1.onmessage = () => r();
    c.port2.postMessage(0);
  });
}

/**
 * Renders each view for a fixed number of frames. With GPU timestamps (WebGPU, ?bench turns
 * them on) the time is what the GPU spent on the frame, independent of vsync and of whether
 * the page is visible; otherwise it is wall time per frame.
 */
export async function runBench(
  renderer: THREE.WebGPURenderer,
  camera: THREE.PerspectiveCamera,
  backend: string,
  render: () => void,
  views: BenchView[] = VIEWS,
): Promise<BenchResult[]> {
  const out: BenchResult[] = [];
  const panel = document.createElement('pre');
  panel.id = 'bench';
  document.body.appendChild(panel);
  const gpu = (renderer.backend as { trackTimestamp?: boolean }).trackTimestamp === true;
  for (const v of views) {
    camera.position.set(...v.pos);
    camera.lookAt(...v.look);
    camera.updateMatrixWorld();
    for (let i = 0; i < 20; i++) {
      render();
      if (gpu) await renderer.resolveTimestampsAsync('render');
      await yieldTask();
    }
    const times: number[] = [];
    let t = performance.now();
    for (let i = 0; i < 60; i++) {
      render();
      if (gpu) {
        const ms = await renderer.resolveTimestampsAsync('render');
        times.push(ms ?? 0);
      } else {
        await new Promise((r) => requestAnimationFrame(r));
        const now = performance.now();
        times.push(now - t);
        t = now;
      }
      await yieldTask();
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
      // GPU timestamps arrive in batches, so only their mean is meaningful.
      pass: (gpu ? meanMs : p95Ms) <= v.budgetMs,
    });
    panel.textContent = report(out, backend + (gpu ? ' (GPU time)' : ' (frame time)'));
  }
  (window as unknown as { __bench: unknown }).__bench = {
    build: BUILD_ID,
    backend,
    gpu,
    results: out,
  };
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
