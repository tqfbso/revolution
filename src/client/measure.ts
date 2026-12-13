// ?charges=demo&measure: records every frame while the three demonstration charges go off
// and the buildings come down, then shows the worst and typical frame against the 60 fps
// budget. CPU time is the frame's own work (physics, rebuilding the structure, recording
// draw calls); GPU time comes from timestamps where WebGPU has them.
import type * as THREE from 'three/webgpu';
import { BUILD_ID } from './overlay';

const START = 60; // ticks: the demo's first charge (see demoCharges)
const END = START + 20 + 200; // the last charge, then ten seconds of falling

export function createMeasure(renderer: THREE.WebGPURenderer, backend: string) {
  const cpu: number[] = [];
  const gap: number[] = [];
  const gpu: number[] = [];
  let physicsMax = 0;
  let rebuildMax = 0;
  let liveMax = 0;
  let last = 0;
  let done = false;
  const gpuOn = (renderer.backend as { trackTimestamp?: boolean }).trackTimestamp === true;
  const panel = document.createElement('pre');
  panel.id = 'bench';
  panel.textContent = 'Measuring three collapses…';
  document.body.appendChild(panel);
  const pct = (a: number[], q: number) => {
    const s = [...a].sort((x, y) => x - y);
    return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * q))] : 0;
  };
  const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
  return {
    frame(
      tick: number,
      start: number,
      end: number,
      phys: { live: number; stepMs: number },
      rebuildMs: number,
    ) {
      if (done) return;
      if (tick >= START && tick <= END) {
        cpu.push(end - start);
        if (last) gap.push(start - last);
        physicsMax = Math.max(physicsMax, phys.stepMs);
        rebuildMax = Math.max(rebuildMax, rebuildMs);
        liveMax = Math.max(liveMax, phys.live);
        if (gpuOn)
          void renderer.resolveTimestampsAsync('render').then((ms) => {
            if (ms) gpu.push(ms);
          });
      }
      last = start;
      if (tick > END && cpu.length) {
        done = true;
        const r = {
          build: BUILD_ID,
          backend,
          frames: cpu.length,
          cpuMean: mean(cpu),
          cpuP99: pct(cpu, 0.99),
          cpuMax: pct(cpu, 1),
          gapP99: pct(gap, 0.99),
          gapMax: pct(gap, 1),
          gpuMean: mean(gpu),
          physicsMax,
          rebuildMax,
          liveMax,
        };
        (window as unknown as { __collapse: unknown }).__collapse = r;
        const f = (x: number) => x.toFixed(1);
        panel.textContent =
          `Three collapses · build ${r.build} · ${backend} · ${r.frames} frames\n` +
          `frame work (CPU)  mean ${f(r.cpuMean)} ms  p99 ${f(r.cpuP99)}  worst ${f(r.cpuMax)}\n` +
          `frame interval    p99 ${f(r.gapP99)} ms  worst ${f(r.gapMax)}\n` +
          (gpuOn ? `GPU               mean ${f(r.gpuMean)} ms\n` : '') +
          `physics step worst ${f(physicsMax)} ms, ${liveMax} chunks at once; structure rebuild worst ${f(rebuildMax)} ms\n` +
          `budget 16.6 ms: ${r.cpuP99 + r.gpuMean <= 16.6 ? 'PASS' : 'OVER'}`;
      }
    },
  };
}
