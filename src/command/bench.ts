// What a frame costs, and where it goes: open with ?bench. It plays the opening of the battle,
// holds it still, and times the same views again and again with one thing taken away each time.
// The drawing size is fixed, so the window does not matter. Only a real graphics card gives
// numbers that mean anything.
import type * as THREE from 'three/webgpu';

export interface Bench {
  renderer: THREE.WebGPURenderer;
  build: string;
  /** what can be left out of the picture */
  parts: Record<string, THREE.Object3D>;
  sky: { shadowsEvery: number };
  /** the camera to a place, at once */
  look(x: number, z: number, dist: number, yaw: number): void;
  render(): void;
  /** the parts of a frame that are only JavaScript */
  work: Record<string, () => void>;
  /** where to look from: a name, x, z, distance, yaw */
  views?: View[];
}
type View = [string, number, number, number, number];

const VIEWS: View[] = [
  ['opening', -22, 58, 78, 0.5],
  ['among the men', -20, 20, 24, 0.4],
  ['town', 20, -90, 160, 0.2],
  ['from high', 0, -40, 400, 0.1],
];
/** the full 5K window at the most pixels the game draws; ?size=0.1 for a quick look */
const K = Math.sqrt(Number(new URLSearchParams(location.search).get('size') ?? 1));
const [W, H] = [Math.round(2864 * K), Math.round(1610 * K)];

/** Goes on without waiting for the screen, which stops for a hidden window. */
const pause = () =>
  new Promise<void>((r) => {
    const c = new MessageChannel();
    c.port1.onmessage = () => r();
    c.port2.postMessage(0);
  });
const middle = (a: number[]) => a.sort((x, y) => x - y)[a.length >> 1] ?? 0;

export async function bench(o: Bench): Promise<void> {
  const { renderer } = o;
  const panel = document.createElement('pre');
  panel.id = 'bench';
  panel.style.cssText =
    'position:fixed;inset:0;margin:0;padding:16px;overflow:auto;background:#eee9dc;color:#222;font:12px/1.45 ui-monospace,monospace;z-index:99';
  document.body.append(panel);
  const lines: string[] = [];
  const say = (s: string) => {
    lines.push(s);
    panel.textContent = lines.join('\n');
  };
  const device = (
    renderer.backend as { device?: { queue: { onSubmittedWorkDone(): Promise<void> } } }
  ).device;
  const nodes = (renderer as unknown as { _nodes: { nodeFrame: { update(): void } } })._nodes;
  let cpu: number[] = [];
  const one = async () => {
    // What the renderer's own loop does first; without it a pass draws only once.
    nodes.nodeFrame.update();
    const t = performance.now();
    o.render();
    cpu.push(performance.now() - t);
    if (device) await device.queue.onSubmittedWorkDone();
    const all = performance.now() - t;
    await pause();
    return all;
  };
  const time = async (n: number) => {
    for (let i = 0; i < 4; i++) await one();
    cpu = [];
    const l: number[] = [];
    for (let i = 0; i < n; i++) l.push(await one());
    // The mean, because shadows come on every other frame; without the slowest, which is noise.
    l.sort((a, b) => a - b).pop();
    return l.reduce((a, b) => a + b, 0) / l.length;
  };
  const size = (k: number) => {
    renderer.setPixelRatio(1);
    renderer.setSize(Math.round(W * Math.sqrt(k)), Math.round(H * Math.sqrt(k)), false);
  };

  say(`build ${o.build}  ${device ? 'WebGPU' : 'WebGL2: times mean little'}  ${location.search}`);
  say(`${W} x ${H}, ms from the start of a frame to the graphics card done with it`);
  for (const [name, work] of Object.entries(o.work)) {
    const l: number[] = [];
    for (let i = 0; i < 60; i++) {
      const t = performance.now();
      work();
      l.push(performance.now() - t);
    }
    const sum = l.reduce((a, b) => a + b, 0) / l.length;
    say(`script, ${name}: ${sum.toFixed(2)}, worst ${Math.max(...l).toFixed(2)}`);
  }
  for (const [name, ...at] of o.views ?? VIEWS) {
    o.look(...at);
    size(1);
    const cases: [string, () => () => void][] = [
      [
        'shadows held',
        () => {
          const was = o.sky.shadowsEvery;
          o.sky.shadowsEvery = 0;
          return () => (o.sky.shadowsEvery = was);
        },
      ],
      ...Object.entries(o.parts).map(([k, p]): [string, () => () => void] => [
        `no ${k}`,
        () => {
          p.visible = false;
          return () => (p.visible = true);
        },
      ]),
      ['half the pixels', () => (size(0.5), () => size(1))],
      ['a tenth', () => (size(0.1), () => size(1))],
    ];
    const got = new Map<string, number[]>();
    const put = (k: string, v: number) => got.set(k, [...(got.get(k) ?? []), v]);
    // Three rounds, so a machine that slows as it warms does not spoil one case only.
    for (let r = 0; r < 3; r++) {
      put('all', await time(10));
      put('script', middle(cpu));
      for (const [k, go] of cases) {
        const undo = go();
        put(k, await time(8));
        undo();
      }
    }
    const all = middle(got.get('all')!);
    say(
      `${name}: ${all.toFixed(1)}  (script ${middle(got.get('script')!).toFixed(1)})  ` +
        cases.map(([k]) => `${k} ${middle(got.get(k)!).toFixed(1)}`).join('  '),
    );
  }
  say('done');
}
