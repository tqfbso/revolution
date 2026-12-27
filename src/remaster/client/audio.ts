// The sounds built in code (noise, filters and envelopes), which stand in until the recordings
// load, and the mixer that places each one: farther away it is quieter, duller and later, and a
// share of it goes to a street echo. From The Velna.

export type Name =
  | 'rifle'
  | 'mg'
  | 'marksman'
  | 'crack'
  | 'impact'
  | 'thud'
  | 'punch'
  | 'grenade'
  | 'charge'
  | 'collapse'
  | 'reload'
  | 'wind'
  | 'distant'
  | 'ambience'
  | 'rocket'
  | 'smoke'
  | 'placed'
  | 'unload';

const SPEED_OF_SOUND = 343;
/** within this many metres a shot also thumps in the chest (the weapon's body) */
const PUNCH_RANGE = 40;
/** the reverb's level for a sound 10 m away; it falls far slower with distance than the
 * direct sound, so a far fight is mostly its echo off the buildings, as in a real street */
const WET = 0.38;
const WET_FALL = 0.25;
const GUNS: ReadonlySet<Name> = new Set<Name>(['rifle', 'mg', 'marksman']);

function noise(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) / 4294967296) * 2 - 1;
  };
}

/** One-pole filters over a whole buffer. */
function lowpass(d: Float32Array, hz: number, rate: number) {
  const a = 1 - Math.exp((-2 * Math.PI * hz) / rate);
  let y = 0;
  for (let i = 0; i < d.length; i++) d[i] = y += a * (d[i] - y);
}
function highpass(d: Float32Array, hz: number, rate: number) {
  const a = 1 - Math.exp((-2 * Math.PI * hz) / rate);
  let y = 0;
  for (let i = 0; i < d.length; i++) {
    y += a * (d[i] - y);
    d[i] -= y;
  }
}
function normalise(d: Float32Array, peak = 0.95) {
  let m = 0;
  for (const v of d) m = Math.max(m, Math.abs(v));
  if (m > 0) for (let i = 0; i < d.length; i++) d[i] *= peak / m;
}

interface ShotShape {
  /** crack: the muzzle blast's bright edge */
  crack: number;
  /** body: the low boom under it, Hz and seconds */
  boomHz: number;
  boomS: number;
  /** level of the noise body and its decay in seconds */
  body: number;
  bodyS: number;
  /** cut-off of the body noise */
  bodyHz: number;
  /** long low tail */
  tail: number;
  tailS: number;
}

/** A gunshot: a sharp edge, a filtered noise body, a low boom and a long dark tail. */
function gunshot(ctx: BaseAudioContext, p: ShotShape, seed: number): AudioBuffer {
  const rate = ctx.sampleRate;
  const len = Math.ceil(rate * (p.tailS * 1.2 + 0.05));
  const out = new Float32Array(len);
  const r = noise(seed);
  // body
  const body = new Float32Array(len);
  for (let i = 0; i < len; i++) body[i] = r() * Math.exp(-i / (rate * p.bodyS));
  lowpass(body, p.bodyHz, rate);
  lowpass(body, p.bodyHz * 1.5, rate);
  // tail: dark noise swelling slightly then dying, the street answering
  const tail = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / rate;
    tail[i] = r() * Math.min(1, t / 0.02) * Math.exp(-t / p.tailS);
  }
  lowpass(tail, 900, rate);
  lowpass(tail, 1400, rate);
  normalise(body, 1);
  normalise(tail, 1);
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const t = i / rate;
    const edge = t < 0.004 ? r() * (1 - t / 0.004) : 0;
    const hz = p.boomHz * (1 + 1.5 * Math.exp(-t / 0.01));
    phase += (2 * Math.PI * hz) / rate;
    const boom = Math.sin(phase) * Math.exp(-t / p.boomS) * Math.min(1, t / 0.0008);
    out[i] = p.crack * edge + p.body * body[i] + 0.9 * boom + p.tail * tail[i];
  }
  normalise(out);
  return toBuffer(ctx, out);
}

function toBuffer(ctx: BaseAudioContext, d: Float32Array): AudioBuffer {
  const b = ctx.createBuffer(1, d.length, ctx.sampleRate);
  b.copyToChannel(d as Float32Array<ArrayBuffer>, 0);
  return b;
}

/** A supersonic round going past: a hard N-wave snap with a short bright hiss after it. */
function crack(ctx: BaseAudioContext, seed: number): AudioBuffer {
  const rate = ctx.sampleRate;
  const len = Math.ceil(rate * 0.12);
  const d = new Float32Array(len);
  const r = noise(seed);
  const n = Math.max(2, Math.round(rate * 0.0004));
  for (let i = 0; i < n; i++) d[i + 2] = 1 - (2 * i) / n;
  const hiss = new Float32Array(len);
  for (let i = 0; i < len; i++) hiss[i] = r() * Math.exp(-i / (rate * 0.018));
  highpass(hiss, 2500, rate);
  for (let i = 0; i < len; i++) d[i] += 0.45 * hiss[i];
  normalise(d);
  return toBuffer(ctx, d);
}

/** A round into masonry: a short bright tick and a spatter of grit. */
function impact(ctx: BaseAudioContext, seed: number): AudioBuffer {
  const rate = ctx.sampleRate;
  const len = Math.ceil(rate * 0.25);
  const d = new Float32Array(len);
  const r = noise(seed);
  for (let i = 0; i < len; i++) d[i] = r() * Math.exp(-i / (rate * 0.006));
  highpass(d, 1800, rate);
  // grit
  for (let g = 0; g < 9; g++) {
    const at = Math.floor(rate * (0.01 + Math.abs(r()) * 0.18));
    const amp = 0.15 + Math.abs(r()) * 0.25;
    for (let i = 0; i < rate * 0.003 && at + i < len; i++)
      d[at + i] += amp * r() * Math.exp(-i / (rate * 0.0008));
  }
  normalise(d, 0.8);
  return toBuffer(ctx, d);
}

/** A round into a man: dull and short, no more. */
function thud(ctx: BaseAudioContext, seed: number): AudioBuffer {
  const rate = ctx.sampleRate;
  const len = Math.ceil(rate * 0.12);
  const d = new Float32Array(len);
  const r = noise(seed);
  for (let i = 0; i < len; i++) {
    const t = i / rate;
    d[i] = (0.6 * r() + Math.sin(2 * Math.PI * 140 * t)) * Math.exp(-t / 0.025);
  }
  lowpass(d, 700, rate);
  normalise(d, 0.7);
  return toBuffer(ctx, d);
}

/** An explosion: a pressure thump, a roar of noise and debris pattering down after. */
function explosion(ctx: BaseAudioContext, seed: number, big: boolean): AudioBuffer {
  const rate = ctx.sampleRate;
  const dur = big ? 3.5 : 2.4;
  const len = Math.ceil(rate * dur);
  const d = new Float32Array(len);
  const r = noise(seed);
  const roar = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / rate;
    roar[i] = r() * Math.exp(-t / (big ? 0.55 : 0.35));
  }
  lowpass(roar, big ? 500 : 800, rate);
  lowpass(roar, big ? 700 : 1100, rate);
  normalise(roar, 1);
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const t = i / rate;
    const hz = (big ? 38 : 55) + 90 * Math.exp(-t / 0.05);
    phase += (2 * Math.PI * hz) / rate;
    const thump = Math.sin(phase) * Math.exp(-t / (big ? 0.35 : 0.22)) * Math.min(1, t / 0.002);
    const edge = t < 0.01 ? r() * (1 - t / 0.01) : 0;
    d[i] = 0.5 * edge + 1.1 * thump + 0.9 * roar[i];
  }
  // debris falling
  const grains = big ? 70 : 30;
  for (let g = 0; g < grains; g++) {
    const at = Math.floor(rate * (0.3 + Math.abs(r()) * (dur - 0.6)));
    const amp = (0.05 + Math.abs(r()) * 0.12) * Math.exp(-(at / rate) / 1.2);
    const w = rate * (0.002 + Math.abs(r()) * 0.01);
    for (let i = 0; i < w && at + i < len; i++) d[at + i] += amp * r() * (1 - i / w);
  }
  normalise(d);
  return toBuffer(ctx, d);
}

/** Masonry coming down: a long low rumble with crumbling in it. */
function collapse(ctx: BaseAudioContext, seed: number): AudioBuffer {
  const rate = ctx.sampleRate;
  const dur = 2.5;
  const len = Math.ceil(rate * dur);
  const d = new Float32Array(len);
  const r = noise(seed);
  for (let i = 0; i < len; i++) {
    const t = i / rate;
    d[i] = r() * Math.min(1, t / 0.15) * Math.exp(-t / 0.9);
  }
  lowpass(d, 260, rate);
  lowpass(d, 400, rate);
  normalise(d, 1);
  for (let g = 0; g < 60; g++) {
    const at = Math.floor(rate * Math.abs(r()) * (dur - 0.2));
    const amp = 0.05 + Math.abs(r()) * 0.15;
    const w = rate * (0.003 + Math.abs(r()) * 0.02);
    for (let i = 0; i < w && at + i < len; i++) d[at + i] += amp * r() * (1 - i / w);
  }
  normalise(d, 0.9);
  return toBuffer(ctx, d);
}

/** A magazine out, a magazine in, the bolt forward: three metal clicks. */
function reload(ctx: BaseAudioContext, seed: number): AudioBuffer {
  const rate = ctx.sampleRate;
  const len = Math.ceil(rate * 1.1);
  const d = new Float32Array(len);
  const r = noise(seed);
  const clicks: [number, number, number][] = [
    [0.05, 2400, 0.6],
    [0.55, 1900, 0.8],
    [0.85, 1500, 1],
  ];
  for (const [at, hz, amp] of clicks) {
    const s = Math.floor(rate * at);
    for (let i = 0; i < rate * 0.05 && s + i < len; i++) {
      const t = i / rate;
      d[s + i] +=
        amp *
        (0.5 * r() + Math.sin(2 * Math.PI * hz * t) + 0.5 * Math.sin(2 * Math.PI * hz * 2.7 * t)) *
        Math.exp(-t / 0.008);
    }
  }
  highpass(d, 600, rate);
  normalise(d, 0.7);
  return toBuffer(ctx, d);
}

/** Wind along empty streets: slow gusts of dark noise, eight seconds that loop cleanly. */
export function streetVerb(ctx: BaseAudioContext): AudioBuffer {
  const rate = ctx.sampleRate;
  const len = Math.ceil(rate * 2.4);
  const b = ctx.createBuffer(2, len, rate);
  for (let c = 0; c < 2; c++) {
    const r = noise(7 + c);
    const bright = new Float32Array(len);
    const dark = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const t = i / rate;
      const on = Math.min(1, t / 0.012);
      bright[i] = r() * Math.exp(-t / 0.16) * on;
      dark[i] = r() * Math.exp(-t / 0.75) * on;
    }
    highpass(bright, 300, rate);
    lowpass(bright, 4500, rate);
    lowpass(dark, 900, rate);
    lowpass(dark, 900, rate);
    const d = new Float32Array(len);
    for (let i = 0; i < len; i++) d[i] = 0.9 * bright[i] + 1.4 * dark[i];
    // Discrete echoes: walls from 4 m to 120 m away; the later, the quieter and duller.
    const slaps = c
      ? [27, 49, 83, 131, 197, 262, 390, 520, 700]
      : [19, 61, 94, 152, 211, 305, 430, 610, 760];
    slaps.forEach((ms, k) => {
      const at = Math.floor((rate * ms) / 1000);
      const w = Math.floor(rate * (0.003 + k * 0.002));
      const amp = 0.9 * Math.exp(-ms / 350);
      const burst = new Float32Array(w * 3);
      for (let i = 0; i < burst.length; i++) burst[i] = r() * Math.exp(-i / w);
      lowpass(burst, 5000 / (1 + k * 0.6), rate);
      for (let i = 0; i < burst.length && at + i < len; i++) d[at + i] += amp * burst[i] * 4;
    });
    normalise(d, 0.6);
    b.copyToChannel(d as Float32Array<ArrayBuffer>, c);
  }
  return b;
}

/** The weapon's body felt close in: a short low thump under the report. */
function punch(ctx: BaseAudioContext, seed: number): AudioBuffer {
  const rate = ctx.sampleRate;
  const len = Math.ceil(rate * 0.18);
  const d = new Float32Array(len);
  const r = noise(seed);
  let ph = 0;
  for (let i = 0; i < len; i++) {
    const t = i / rate;
    ph += (2 * Math.PI * (45 + 110 * Math.exp(-t / 0.02))) / rate;
    d[i] = Math.sin(ph) * Math.exp(-t / 0.045) + 0.25 * r() * Math.exp(-t / 0.008);
  }
  lowpass(d, 400, rate);
  normalise(d, 0.9);
  return toBuffer(ctx, d);
}

export interface Mixer {
  master: GainNode;
  /** start one sound at time `at`, d metres from the listener; false when it has no sound */
  play(
    name: Name,
    at: number,
    x: number,
    y: number,
    z: number,
    d: number,
    gain: number,
    rate: number,
    dry: number,
    ended?: () => void,
  ): boolean;
}

/** The mix: every voice's chain into a master bus with the street reverb and a gentle
 * limiter. The game and tools/sounddemo.mjs both use it, so a demo is the game's mix.
 * Each voice gets a little of its own pitch and tone, so a burst from one recorded take
 * does not repeat note for note. */
export function mixer(ctx: BaseAudioContext, bank: Map<Name, AudioBuffer[]>, level = 0.8): Mixer {
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -12;
  comp.knee.value = 10;
  comp.ratio.value = 4;
  comp.attack.value = 0.003;
  comp.release.value = 0.3;
  const master = ctx.createGain();
  master.gain.value = level;
  master.connect(comp).connect(ctx.destination);
  const reverb = ctx.createConvolver();
  reverb.buffer = streetVerb(ctx);
  reverb.connect(master);
  if (!bank.has('punch')) bank.set('punch', [punch(ctx, 95), punch(ctx, 96)]);

  const voice = (
    buf: AudioBuffer,
    at: number,
    x: number,
    y: number,
    z: number,
    d: number,
    gain: number,
    rate: number,
    dry: number,
    tone: boolean,
    ended?: () => void,
  ) => {
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate * (0.95 + Math.random() * 0.1);
    let head: AudioNode = src;
    if (tone) {
      const eq = ctx.createBiquadFilter();
      eq.type = 'peaking';
      eq.frequency.value = 1200 + Math.random() * 2400;
      eq.Q.value = 1.2;
      eq.gain.value = (Math.random() - 0.5) * 8;
      head = src.connect(eq);
    }
    // Air: the farther, the duller.
    const air = ctx.createBiquadFilter();
    air.type = 'lowpass';
    air.frequency.value = Math.max(700, 18000 * Math.exp(-d / 90));
    const pan = ctx.createPanner();
    pan.panningModel = 'equalpower';
    pan.distanceModel = 'inverse';
    pan.refDistance = 10;
    pan.rolloffFactor = 1.1;
    pan.positionX.value = x;
    pan.positionY.value = y;
    pan.positionZ.value = z;
    const g = ctx.createGain();
    g.gain.value = gain * dry;
    // The echo is taken before the panner's distance loss and falls off on its own, slower.
    const send = ctx.createGain();
    send.gain.value = (gain * WET * 10) / (10 + WET_FALL * Math.max(0, d - 10));
    head.connect(air);
    air.connect(pan).connect(g).connect(master);
    air.connect(send).connect(reverb);
    src.start(at + d / SPEED_OF_SOUND);
    src.onended = () => {
      ended?.();
      src.disconnect();
      air.disconnect();
      pan.disconnect();
      g.disconnect();
      send.disconnect();
    };
  };

  return {
    master,
    play(name, at, x, y, z, d, gain, rate, dry, ended) {
      const list = bank.get(name);
      if (!list) return false;
      const gun = GUNS.has(name);
      voice(list[(Math.random() * list.length) | 0], at, x, y, z, d, gain, rate, dry, gun, ended);
      if (gun && d < PUNCH_RANGE) {
        const p = bank.get('punch')!;
        voice(
          p[(Math.random() * p.length) | 0],
          at,
          x,
          y,
          z,
          d,
          gain * 0.8 * (1 - d / PUNCH_RANGE),
          rate,
          1,
          false,
        );
      }
      return true;
    },
  };
}

export function build(ctx: BaseAudioContext, bank: Map<Name, AudioBuffer[]>): void {
  const rifle: ShotShape = {
    crack: 0.9,
    boomHz: 95,
    boomS: 0.035,
    body: 0.8,
    bodyS: 0.03,
    bodyHz: 3200,
    tail: 0.35,
    tailS: 0.35,
  };
  const mg: ShotShape = {
    ...rifle,
    boomHz: 75,
    boomS: 0.05,
    body: 0.9,
    bodyS: 0.04,
    bodyHz: 2600,
    tail: 0.45,
  };
  const marksman: ShotShape = {
    ...rifle,
    crack: 1,
    boomHz: 60,
    boomS: 0.07,
    body: 1,
    bodyS: 0.05,
    bodyHz: 2200,
    tail: 0.6,
    tailS: 0.7,
  };
  const n = (f: (s: number) => AudioBuffer, k: number, base: number) =>
    Array.from({ length: k }, (_, i) => f(base + i));
  bank.set(
    'rifle',
    n((s) => gunshot(ctx, rifle, s), 4, 10),
  );
  bank.set(
    'mg',
    n((s) => gunshot(ctx, mg, s), 4, 20),
  );
  bank.set(
    'marksman',
    n((s) => gunshot(ctx, marksman, s), 2, 30),
  );
  bank.set(
    'crack',
    n((s) => crack(ctx, s), 3, 40),
  );
  bank.set(
    'impact',
    n((s) => impact(ctx, s), 4, 50),
  );
  bank.set(
    'thud',
    n((s) => thud(ctx, s), 2, 60),
  );
  bank.set('grenade', [explosion(ctx, 70, false)]);
  bank.set('charge', [explosion(ctx, 71, true)]);
  bank.set(
    'collapse',
    n((s) => collapse(ctx, s), 2, 80),
  );
  bank.set('reload', [reload(ctx, 90)]);
}
