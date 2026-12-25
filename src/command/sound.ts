// The sound of a battle heard from above it: every shot placed, late and dull with distance; the
// guns with a weight of their own; engines; and the radio net, which is always in your ear.
import type * as THREE from 'three/webgpu';
import { SPOKEN } from './radio';
import { build, mixer, type Mixer, type Name } from '../client/audio';

/** What each sound is made from, in public/audio. The built sound stands in until it loads. */
const FILES: [Name, string][] = [
  ['rifle', 'rifle'],
  ['mg', 'mg'],
  ['distant', 'distant'],
  ['crack', 'crack'],
  ['impact', 'impact'],
  ['collapse', 'collapse'],
  ['charge', 'command/tank-gun'],
  ['thud', 'command/autocannon'],
  ['grenade', 'command/mortar'],
  ['rocket', 'command/rocket'],
  ['smoke', 'command/smoke'],
];
/** The eye is far above the men: hear them as if nearer than they are. */
const NEARER = 0.42;

export interface Sound {
  wake(): void;
  mute(): boolean;
  play(n: Name, x: number, y: number, z: number, gain?: number, rate?: number): void;
  tank(x: number, y: number, z: number): void;
  /** a howitzer: deeper than a tank, and heard from further off */
  howl(x: number, y: number, z: number): void;
  /** `quick`: one round of many from a lighter, faster gun */
  cannon(x: number, y: number, z: number, quick?: boolean): void;
  /** the nearest burning wreck, or null */
  fire(at: { x: number; z: number } | null): void;
  boom(x: number, y: number, z: number, size: number): void;
  whistle(x: number, y: number, z: number, seconds: number): void;
  /** the nearest place where something is being built, or null */
  work(at: { x: number; z: number } | null): void;
  /** the nearest drone in the air, or null */
  /** `strikes`: a small fast one, higher and louder */
  drone(at: { x: number; z: number; strikes?: boolean } | null): void;
  /** a message on the net; answers how long it lasts. `rate` makes one voice into several */
  radio(key: string, text: string, rate?: number): number;
  step(
    camera: THREE.Camera,
    look: THREE.Vector3,
    cars: readonly { x: number; z: number; speed: number; dead: number; kind: string }[],
    dt: number,
  ): void;
}

/** What another game on this page's code adds: more sounds, lines, and the noise of building. */
export interface More {
  files: [Name, string][];
  /** where the recordings of its lines are, and their keys */
  voices: string;
  lines: string[];
  building: string;
  /** no river runs here: wind, instead of the recorded morning with its water */
  dry?: boolean;
}

export function sound(more?: More): Sound {
  let ctx: AudioContext | null = null;
  let mix: Mixer;
  let muted = false;
  let live = 0;
  const bank = new Map<Name, AudioBuffer[]>();
  const voices = new Map<string, AudioBuffer>();
  const ear = { x: 0, y: 60, z: 0 };
  let hiss: AudioBuffer;
  let engine: {
    g: GainNode;
    src: AudioBufferSourceNode;
    lo: BiquadFilterNode;
    pan: StereoPannerNode;
  }[] = [];
  let net: GainNode;
  let burn: GainNode;
  let mill: GainNode;
  let hum: GainNode;
  const rotors: [OscillatorNode, number][] = [];
  let flying: { x: number; z: number; strikes?: boolean } | null = null;
  let site: { x: number; z: number } | null = null;
  let flames: { x: number; z: number } | null = null;

  const make = (sec: number, f: (t: number, i: number) => number): AudioBuffer => {
    const r = ctx!.sampleRate;
    const b = ctx!.createBuffer(1, Math.ceil(sec * r), r);
    const d = b.getChannelData(0);
    let top = 0;
    for (let i = 0; i < d.length; i++) {
      d[i] = f(i / r, i);
      top = Math.max(top, Math.abs(d[i]));
    }
    for (let i = 0; i < d.length; i++) d[i] *= 0.9 / (top || 1);
    return b;
  };
  const start = () => {
    if (ctx) return void ctx.resume();
    ctx = new AudioContext({ latencyHint: 'interactive' });
    mix = mixer(ctx, bank, muted ? 0 : 0.85);
    build(ctx, bank);
    hiss = make(1.5, () => Math.random() * 2 - 1);
    // A gun's own voice: a hard crack, a chest-deep drop, and the air closing behind it.
    let lp = 0;
    let lp2 = 0;
    let ph = 0;
    bank.set('charge', [
      make(1.7, (t) => {
        const n = Math.random() * 2 - 1;
        lp += (n - lp) * (0.02 + 0.5 * Math.exp(-t / 0.05));
        lp2 += (lp - lp2) * 0.06;
        ph += (6.283 * (34 + 95 * Math.exp(-t / 0.05))) / ctx!.sampleRate;
        return (
          n * Math.exp(-t / 0.006) * 0.9 +
          lp * Math.exp(-t / 0.22) * 1.5 +
          Math.sin(ph) * Math.exp(-t / 0.2) * 1.1 +
          lp2 * Math.exp(-t / 0.6) * 4
        );
      }),
    ]);
    lp = ph = 0;
    bank.set('thud', [
      make(0.42, (t) => {
        const n = Math.random() * 2 - 1;
        lp += (n - lp) * (0.05 + 0.4 * Math.exp(-t / 0.02));
        ph += (6.283 * (70 + 130 * Math.exp(-t / 0.018))) / ctx!.sampleRate;
        return (
          n * Math.exp(-t / 0.003) * 0.7 +
          lp * Math.exp(-t / 0.05) * 1.5 +
          Math.sin(ph) * Math.exp(-t / 0.06)
        );
      }),
    ]);
    // Diesel at idle to full: firing strokes over a rattle.
    let r1 = 0;
    const idle = make(2, (t) => {
      const n = Math.random() * 2 - 1;
      r1 += (n - r1) * 0.07;
      const f = 27;
      const stroke = Math.pow(Math.abs(Math.sin(Math.PI * f * t)), 5);
      return (
        stroke * (0.6 + r1 * 2) +
        Math.sin(6.283 * 54 * t) * 0.35 +
        r1 * 0.9 +
        Math.sin(6.283 * 13.5 * t) * 0.3
      );
    });
    engine = [0, 1, 2, 3].map((i) => {
      const src = ctx!.createBufferSource();
      src.buffer = idle;
      src.loop = true;
      src.playbackRate.value = 0.9 + i * 0.07;
      const lo = ctx!.createBiquadFilter();
      lo.type = 'lowpass';
      lo.frequency.value = 420;
      const g = ctx!.createGain();
      g.gain.value = 0;
      const pan = ctx!.createStereoPanner();
      src.connect(lo).connect(g).connect(pan).connect(mix.master);
      src.start(0, i * 0.37);
      return { g, src, lo, pan };
    });
    // The net: a narrow band, driven a little hard.
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 420;
    const lp0 = ctx.createBiquadFilter();
    lp0.type = 'lowpass';
    lp0.frequency.value = 2700;
    const drive = ctx.createWaveShaper();
    drive.curve = Float32Array.from({ length: 257 }, (_, i) => Math.tanh(((i - 128) / 128) * 2.6));
    net = ctx.createGain();
    net.gain.value = 1;
    net.connect(hp).connect(drive).connect(lp0).connect(mix.master);
    const load = (file: string) =>
      fetch(`../audio/${file}.mp3`)
        .then((q) => (q.ok ? q.arrayBuffer() : Promise.reject(new Error(file))))
        .then((b) => ctx!.decodeAudioData(b));
    const loop = (buffer: AudioBuffer, to: AudioNode, at = 0) => {
      const src = ctx!.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      src.connect(to);
      src.start(0, at);
      return src;
    };
    for (const [n, file] of [...FILES, ...(more?.files ?? [])])
      void load(file)
        .then((b) => bank.set(n, [b]))
        .catch(() => {});
    for (const key of Object.keys(SPOKEN))
      void load(`command/${key.replaceAll(':', '_')}`)
        .then((b) => voices.set(key, b))
        .catch(() => {});
    for (const key of more?.lines ?? [])
      void load(`${more!.voices}/${key.replaceAll(':', '_')}`)
        .then((b) => voices.set(key, b))
        .catch(() => {});
    const bed = ctx.createGain();
    bed.gain.value = 0.3;
    bed.connect(mix.master);
    if (more?.dry) {
      // Winter wind over open ground, in slow gusts that never fall into step.
      const low = ctx.createBiquadFilter();
      low.type = 'lowpass';
      low.frequency.value = 340;
      const gust = ctx.createGain();
      gust.gain.value = 1;
      for (const [f, much, tone] of [
        [0.07, 0.4, 90],
        [0.113, 0.3, 60],
      ]) {
        const o = ctx.createOscillator();
        o.frequency.value = f;
        const [a, b] = [ctx.createGain(), ctx.createGain()];
        [a.gain.value, b.gain.value] = [much, tone];
        o.connect(a).connect(gust.gain);
        o.connect(b).connect(low.frequency);
        o.start();
      }
      low.connect(gust).connect(bed);
      loop(
        make(9, () => Math.random() * 2 - 1),
        low,
      );
    } else
      void load('command/morning')
        .then((b) => loop(b, bed))
        .catch(() => {});
    burn = ctx.createGain();
    burn.gain.value = 0;
    burn.connect(mix.master);
    void load('command/fire')
      .then((b) => loop(b, burn))
      .catch(() => {});
    mill = ctx.createGain();
    mill.gain.value = 0;
    mill.connect(mix.master);
    // Rotors, none of them quite in tune with the next.
    hum = ctx.createGain();
    hum.gain.value = 0;
    if (more) {
      const soft = ctx.createBiquadFilter();
      soft.type = 'lowpass';
      soft.frequency.value = 1500;
      for (const f of [196, 203, 211, 389]) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = f;
        o.connect(soft);
        o.start();
        rotors.push([o, f]);
      }
      soft.connect(hum).connect(mix.master);
    }
    if (more)
      void load(more.building)
        .then((b) => loop(b, mill))
        .catch(() => {});
    void load('command/tracks')
      .then((b) => {
        for (const [i, e] of engine.entries()) {
          e.src.stop();
          e.lo.frequency.value = 2600;
          e.src = loop(b, e.lo, i * 1.7);
        }
      })
      .catch(() => {});
  };

  const play = (n: Name, x: number, y: number, z: number, gain = 1, rate = 1) => {
    if (!ctx || ctx.state !== 'running') return;
    const dx = (x - ear.x) * NEARER;
    const dy = (y - ear.y) * NEARER;
    const dz = (z - ear.z) * NEARER;
    const d = Math.hypot(dx, dy, dz);
    if (live > 46 && gain < 1.5) return;
    if (
      mix.play(
        n,
        ctx.currentTime,
        ear.x + dx,
        ear.y + dy,
        ear.z + dz,
        d,
        gain,
        rate,
        1,
        () => live--,
      )
    )
      live++;
  };
  return {
    wake: start,
    mute() {
      muted = !muted;
      if (ctx) mix.master.gain.setTargetAtTime(muted ? 0 : 0.85, ctx.currentTime, 0.05);
      return muted;
    },
    play,
    tank(x, y, z) {
      play('charge', x, y, z, 3.4, 1);
      play('distant', x, y, z, 1.6, 0.6);
    },
    howl(x, y, z) {
      play('charge', x, y, z, 3.6, 0.78);
      play('distant', x, y, z, 2.6, 0.5);
    },
    cannon(x, y, z, quick) {
      play('thud', x, y, z, quick ? 0.95 : 1.5, quick ? 1.28 : 1);
    },
    fire(at) {
      flames = at;
    },
    work(at) {
      site = at;
    },
    drone(at) {
      flying = at;
    },
    boom(x, y, z, size) {
      play('grenade', x, y, z, 1.4 + size * 1.3, 1.05 - Math.min(0.4, size * 0.22));
    },
    whistle(x, y, z, seconds) {
      if (!ctx || ctx.state !== 'running') return;
      const d = Math.hypot(x - ear.x, y - ear.y, z - ear.z) * NEARER;
      const src = ctx.createBufferSource();
      src.buffer = hiss;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.Q.value = 9;
      const t = ctx.currentTime;
      f.frequency.setValueAtTime(1900, t);
      f.frequency.exponentialRampToValueAtTime(620, t + seconds);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.5 / (1 + d / 22), t + seconds * 0.92);
      g.gain.linearRampToValueAtTime(0, t + seconds);
      src.connect(f).connect(g).connect(mix.master);
      src.start(t);
      src.stop(t + seconds + 0.05);
    },
    radio(key, text, rate = 1) {
      const v = voices.get(key);
      const long = v ? v.duration / rate : 0.9 + text.length * 0.047;
      if (!ctx || ctx.state !== 'running') return long;
      const t = ctx.currentTime;
      const click = (at: number, s: number, level: number) => {
        const src = ctx!.createBufferSource();
        src.buffer = hiss;
        const g = ctx!.createGain();
        g.gain.setValueAtTime(level, at);
        g.gain.exponentialRampToValueAtTime(0.001, at + s);
        src.connect(g).connect(net);
        src.start(at, Math.random());
        src.stop(at + s);
      };
      click(t, 0.05, 0.3);
      click(t + long, 0.16, 0.26);
      const bed = ctx.createBufferSource();
      bed.buffer = hiss;
      bed.loop = true;
      const bg = ctx.createGain();
      bg.gain.value = v ? 0.018 : 0.03;
      bed.connect(bg).connect(net);
      bed.start(t);
      bed.stop(t + long);
      if (v) {
        const src = ctx.createBufferSource();
        src.buffer = v;
        src.playbackRate.value = rate;
        src.connect(net);
        src.start(t + 0.08);
      }
      return long;
    },
    step(camera, look, cars, dt) {
      if (!ctx) return;
      // Hear from between the eye and what it looks at.
      ear.x = (camera.position.x + look.x * 2) / 3;
      ear.y = (camera.position.y + look.y * 2) / 3;
      ear.z = (camera.position.z + look.z * 2) / 3;
      const l = ctx.listener;
      if (l.positionX) {
        l.positionX.value = ear.x;
        l.positionY.value = ear.y;
        l.positionZ.value = ear.z;
        const fx = look.x - camera.position.x;
        const fz = look.z - camera.position.z;
        const n = Math.hypot(fx, fz) || 1;
        l.forwardX.value = fx / n;
        l.forwardY.value = 0;
        l.forwardZ.value = fz / n;
      }
      const heat = flames
        ? 0.5 / (1 + (Math.hypot(flames.x - ear.x, ear.y, flames.z - ear.z) / 30) ** 1.6)
        : 0;
      burn.gain.value += (heat - burn.gain.value) * Math.min(1, dt * 2);
      const toil = site
        ? 0.6 / (1 + (Math.hypot(site.x - ear.x, ear.y, site.z - ear.z) / 34) ** 1.6)
        : 0;
      const buzz = flying
        ? (flying.strikes ? 0.11 : 0.05) /
          (1 + (Math.hypot(flying.x - ear.x, ear.y - 28, flying.z - ear.z) / 40) ** 1.6)
        : 0;
      for (const [o, f] of rotors)
        o.frequency.value +=
          (f * (flying?.strikes ? 2.4 : 1) - o.frequency.value) * Math.min(1, dt * 5);
      hum.gain.value += (buzz - hum.gain.value) * Math.min(1, dt * 3);
      mill.gain.value += (toil - mill.gain.value) * Math.min(1, dt * 2);
      const near = cars
        .filter((c) => !c.dead)
        .map((c) => ({ c, d: Math.hypot(c.x - ear.x, ear.y, c.z - ear.z) }))
        .sort((a, b) => a.d - b.d);
      engine.forEach((e, i) => {
        const q = near[i];
        const go = q ? 0.35 + q.c.speed * 0.2 : 0;
        const want = q ? (go * 0.34) / (1 + (q.d / 34) ** 1.6) : 0;
        e.g.gain.value += (want - e.g.gain.value) * Math.min(1, dt * 4);
        if (q) {
          e.src.playbackRate.value +=
            (0.8 + q.c.speed * 0.13 + i * 0.05 - e.src.playbackRate.value) * Math.min(1, dt * 2);
          const fx = look.x - camera.position.x;
          const fz = look.z - camera.position.z;
          const n = Math.hypot(fx, fz) || 1;
          e.pan.pan.value = Math.max(
            -0.8,
            Math.min(0.8, ((q.c.x - ear.x) * -fz + (q.c.z - ear.z) * fx) / n / 90),
          );
        }
      });
    },
  };
}
