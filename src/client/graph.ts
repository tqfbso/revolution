// The frame-time graph: one bar per frame for the last few seconds, so a hitch shows where it
// happened and what it was. The bar is the time between frames; its dark base is what this
// tab's JavaScript spent on the frame (snapshots, updates, recording the draw calls). A tall
// bar with a short base was the GPU or the browser; a tall base was us. A dot over a bar marks
// a frame that compiled shaders, a tick mark one that took more than one snapshot.
// The key ` (backquote) shows and hides it. window.__frames keeps the slowest frames for tools.
import * as THREE from 'three/webgpu';

const N = 240;
const W = 2 * N;
const H = 90;
/** milliseconds at the top of the graph */
const TOP = 66.7;

export interface FrameGraph {
  /** time spent handling snapshots since the last frame (call from the snapshot handler) */
  snapshot(ms: number): void;
  /** once per frame: when it started, when its JavaScript ended */
  frame(start: number, end: number): void;
  /** the render scale now in use, shown in the summary */
  scale: number;
}

interface Spike {
  at: number;
  ms: number;
  cpu: number;
  snapMs: number;
  snaps: number;
  compiles: number;
}

export function createFrameGraph(renderer: THREE.WebGPURenderer, visible: boolean): FrameGraph {
  const box = document.createElement('div');
  box.id = 'framegraph';
  box.style.cssText =
    'position:fixed;right:8px;bottom:30px;pointer-events:none;z-index:5;' +
    'background:rgba(12,12,12,0.55);padding:4px 6px;border-radius:3px;' +
    'font:11px/1.3 ui-monospace,monospace;color:#d8d8d8';
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  canvas.style.cssText = `width:${W / 2}px;height:${H / 2}px;display:block`;
  const text = document.createElement('div');
  box.append(canvas, text);
  document.body.appendChild(box);
  box.style.display = visible ? 'block' : 'none';
  window.addEventListener('keydown', (e) => {
    if (e.key === '`') box.style.display = box.style.display === 'none' ? 'block' : 'none';
  });
  const g = canvas.getContext('2d')!;

  const total = new Float32Array(N);
  const cpu = new Float32Array(N);
  const flags = new Uint8Array(N); // 1 compiled, 2 caught up on snapshots
  let head = 0;
  let lastStart = 0;
  let lastCpu = 0;
  let snapMs = 0;
  let snaps = 0;
  let programs = renderer.info.memory.programs;
  let lastText = 0;
  const spikes: Spike[] = [];
  const buffer = new THREE.Vector2();
  (window as unknown as { __frames: unknown }).__frames = {
    spikes,
    recent: () => Array.from({ length: N }, (_, i) => total[(head + i) % N]),
  };

  const y = (ms: number) => H - Math.min(H, (ms / TOP) * H);

  function draw(): void {
    g.clearRect(0, 0, W, H);
    for (const [ms, colour] of [
      [16.7, 'rgba(120,200,120,0.5)'],
      [33.3, 'rgba(220,180,80,0.5)'],
    ] as const) {
      g.fillStyle = colour;
      g.fillRect(0, Math.round(y(ms)), W, 1);
    }
    for (let i = 0; i < N; i++) {
      const k = (head + i) % N;
      const t = total[k];
      if (t === 0) continue;
      const x = i * 2;
      g.fillStyle = t > 33.3 ? '#d0553f' : t > 18 ? '#d6a640' : '#8fbf7f';
      g.fillRect(x, y(t), 2, H - y(t));
      g.fillStyle = 'rgba(0,0,0,0.55)';
      g.fillRect(x, y(cpu[k]), 2, H - y(cpu[k]));
      if (flags[k] & 1) {
        g.fillStyle = '#6fb4ff';
        g.fillRect(x, 0, 2, 4);
      }
      if (flags[k] & 2) {
        g.fillStyle = '#ffffff';
        g.fillRect(x, 5, 2, 2);
      }
    }
  }

  function summary(now: number): string {
    const s = Array.from(total)
      .filter((t) => t > 0)
      .sort((a, b) => a - b);
    if (s.length === 0) return '';
    renderer.getDrawingBufferSize(buffer);
    const p = (q: number) => s[Math.min(s.length - 1, Math.floor(q * s.length))].toFixed(1);
    const long = s.filter((t) => t > 33.3).length;
    const recent = spikes.filter((k) => now - k.at < 10000).length;
    return (
      `frame p50 ${p(0.5)} · p95 ${p(0.95)} · worst ${s[s.length - 1].toFixed(0)} ms · ` +
      `${long}/${s.length} over 33 ms · ${(buffer.x / 1000).toFixed(1)}k×${(buffer.y / 1000).toFixed(1)}k ` +
      `at scale ${graph.scale.toFixed(2)}` +
      (recent ? ` · ${recent} hitches in 10 s` : '')
    );
  }

  const graph: FrameGraph = {
    scale: 1,
    snapshot(ms) {
      snapMs += ms;
      snaps++;
    },
    frame(start, end) {
      // The interval just ended holds the last frame's JavaScript and the snapshots handled
      // since; the shaders it compiled show in the count now.
      if (lastStart > 0) {
        const ms = start - lastStart;
        const busy = lastCpu + snapMs;
        const p = renderer.info.memory.programs;
        const compiles = Math.max(0, p - programs);
        programs = p;
        total[head] = ms;
        cpu[head] = busy;
        flags[head] = (compiles > 0 ? 1 : 0) | (snaps > 1 ? 2 : 0);
        head = (head + 1) % N;
        if (ms > 50) {
          spikes.push({ at: start, ms, cpu: busy, snapMs, snaps, compiles });
          if (spikes.length > 60) spikes.shift();
        }
      }
      lastStart = start;
      lastCpu = end - start;
      snapMs = 0;
      snaps = 0;
      if (box.style.display !== 'none') {
        draw();
        if (start - lastText > 500) {
          text.textContent = summary(start);
          lastText = start;
        }
      }
    },
  };
  return graph;
}
