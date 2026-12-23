// The sound of the fight, from the snapshots alone (like everything else the client draws).
//
// Every sound is placed where it happened and heard from where the camera looks: farther away
// it is quieter, duller (air takes the top off) and later (sound travels at 343 m/s), and a
// share of it goes to a street echo that carries further than the shot itself. Rounds that pass
// close to the listening point crack overhead whoever fired them. Out of sight is not out of
// earshot: that is how you know a fight has started across the block.
//
// The sounds are built here in code (noise, filters and envelopes), so they cost nothing to
// load. Recorded or generated takes replace them as they load: each name in SAMPLES has a file
// in public/audio/ (made by tools/sfx.py from the raw ElevenLabs takes in
// assets/audio/elevenlabs/), and the built sound stays as the fallback.
import * as THREE from 'three/webgpu';
import { INFO, FLAG_RELOAD, SHOT_STRIDE, type Snapshot } from '../worker/protocol';
import { ROLE_MG, ROLE_MARKSMAN, ROLE_AT, TICK_MS } from '../sim/world';

/** Sounds with a file in public/audio/<name>.mp3 that replaces the built one. */
const SAMPLES: Name[] = [
  'rifle',
  'mg',
  'marksman',
  'distant',
  'crack',
  'impact',
  'grenade',
  'collapse',
  'reload',
  'ambience',
];
/** beyond this a shot is heard as the far report rather than the weapon's own */
const DISTANT = 70;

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
/** voices at once; the farthest new sound is dropped beyond this */
const MAX_VOICES = 40;
/** within this many metres of the listening point a passing round cracks */
const CRACK_RANGE = 6;
/** a man changing magazines is heard only this close */
const RELOAD_RANGE = 25;
/** within this many metres a shot also thumps in the chest (the weapon's body) */
const PUNCH_RANGE = 40;
/** the reverb's level for a sound 10 m away; it falls far slower with distance than the
 * direct sound, so a far fight is mostly its echo off the buildings, as in a real street */
const WET = 0.38;
const WET_FALL = 0.25;
const GUNS: ReadonlySet<Name> = new Set<Name>(['rifle', 'mg', 'marksman']);

export interface Audio {
  /** every frame: hear from just above the point the camera looks at */
  listen(camera: THREE.Camera, target: THREE.Vector3): void;
  /** every snapshot, none skipped: start the sounds of that tick */
  hear(snap: Snapshot): void;
  /** sounds started since load, the audio state and the last tick heard, for the tests */
  readonly played: number;
  readonly state: string;
  readonly tick: number;
  /** recorded takes loaded */
  readonly samples: number;
}

export function createAudio(): Audio {
  let ctx: AudioContext | null = null;
  let master: GainNode;
  let mix: Mixer;
  const bank = new Map<Name, AudioBuffer[]>();
  const loaded = new Set<Name>();
  let voices = 0;
  let played = 0;
  let lastTick = -1;
  let muted = false;
  let prevInfo: Uint8Array | null = null;
  const listener = new THREE.Vector3();
  const fwd = new THREE.Vector3();
  const up = new THREE.Vector3();

  // Browsers only start audio from a click or a key.
  const start = () => {
    if (ctx) {
      void ctx.resume();
      return;
    }
    ctx = new AudioContext({ latencyHint: 'interactive' });
    mix = mixer(ctx, bank, muted ? 0 : 0.8);
    master = mix.master;
    build(ctx, bank);
    const bed = ambience(ctx, bank.get('wind')![0], master);
    void loadSamples(ctx, bank, loaded).then(() => {
      const a = bank.get('ambience');
      if (a && ctx) bed.swap(ctx, a[0]);
    });
  };
  window.addEventListener('pointerdown', start);
  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement) return;
    if (e.key.toLowerCase() === 'm') {
      muted = !muted;
      if (ctx) master.gain.setTargetAtTime(muted ? 0 : 0.8, ctx.currentTime, 0.05);
    }
    start();
  });

  /** One sound at a point, `later` seconds into this tick. gain 1 is a rifle shot 10 m away. */
  function play(
    name: Name,
    x: number,
    y: number,
    z: number,
    gain = 1,
    rate = 1,
    dry = 1,
    later = 0,
  ): void {
    if (!ctx || ctx.state !== 'running') return;
    const d = Math.hypot(x - listener.x, y - listener.y, z - listener.z);
    if (voices >= MAX_VOICES && d > 30) return;
    const started = mix.play(name, ctx.currentTime + later, x, y, z, d, gain, rate, dry, () => {
      voices--;
    });
    if (started) {
      voices++;
      played++;
    }
  }

  /** Closest point of the segment a-b to the listener, and how far it is. */
  const near = new THREE.Vector3();
  function passBy(sx: number, sy: number, sz: number, ex: number, ey: number, ez: number) {
    const dx = ex - sx;
    const dy = ey - sy;
    const dz = ez - sz;
    const len2 = dx * dx + dy * dy + dz * dz || 1;
    const t = Math.max(
      0,
      Math.min(
        1,
        ((listener.x - sx) * dx + (listener.y - sy) * dy + (listener.z - sz) * dz) / len2,
      ),
    );
    near.set(sx + dx * t, sy + dy * t, sz + dz * t);
    return near.distanceTo(listener);
  }

  return {
    get played() {
      return played;
    },
    get state() {
      return ctx?.state ?? 'off';
    },
    get samples() {
      return loaded.size;
    },
    get tick() {
      return lastTick;
    },
    listen(camera, target) {
      if (!ctx) return;
      // Listen from just above the point the camera looks at, facing the way it looks.
      listener.copy(target).setY(target.y + 2);
      camera.getWorldDirection(fwd);
      up.set(0, 1, 0).applyQuaternion(camera.quaternion);
      const l = ctx.listener;
      const now = ctx.currentTime;
      if (l.positionX) {
        l.positionX.setTargetAtTime(listener.x, now, 0.03);
        l.positionY.setTargetAtTime(listener.y, now, 0.03);
        l.positionZ.setTargetAtTime(listener.z, now, 0.03);
        l.forwardX.value = fwd.x;
        l.forwardY.value = fwd.y;
        l.forwardZ.value = fwd.z;
        l.upX.value = up.x;
        l.upY.value = up.y;
        l.upZ.value = up.z;
      } else {
        l.setPosition(listener.x, listener.y, listener.z);
        l.setOrientation(fwd.x, fwd.y, fwd.z, up.x, up.y, up.z);
      }
    },
    hear(snap) {
      if (!ctx || snap.tick === lastTick) return;
      lastTick = snap.tick;

      const sh = snap.shots;
      for (let k = 0; k < sh.length; k += SHOT_STRIDE) {
        const [sx, sy, sz, ex, ey, ez, hit, who] = [
          sh[k],
          sh[k + 1],
          sh[k + 2],
          sh[k + 3],
          sh[k + 4],
          sh[k + 5],
          sh[k + 6],
          sh[k + 7],
        ];
        const role = snap.info[who * INFO + 3];
        // Rounds fired in one tick go off spread over it, not all at once on a 20 Hz grid.
        const later = (Math.random() * TICK_MS) / 1000;
        const far =
          loaded.has('distant') &&
          Math.hypot(sx - listener.x, sy - listener.y, sz - listener.z) > DISTANT;
        if (far)
          play(
            'distant',
            sx,
            sy,
            sz,
            role === ROLE_MARKSMAN ? 2.5 : role === ROLE_MG ? 2 : 1.6,
            1,
            1,
            later,
          );
        else if (role === ROLE_MG) play('mg', sx, sy, sz, 1.2, 1, 1, later);
        else if (role === ROLE_MARKSMAN) play('marksman', sx, sy, sz, 1.5, 1, 1, later);
        else if (role === ROLE_AT) play('rifle', sx, sy, sz, 1, 0.92, 1, later);
        else play('rifle', sx, sy, sz, 1, 1, 1, later);
        const pass = passBy(sx, sy, sz, ex, ey, ez);
        const from = Math.hypot(sx - listener.x, sy - listener.y, sz - listener.z);
        if (pass < CRACK_RANGE && from > 15)
          play('crack', near.x, near.y, near.z, 1.4 * (1 - pass / CRACK_RANGE) + 0.3, 1, 1, later);
        if (hit) play('thud', ex, ey, ez, 0.8, 1, 1, later);
        else play('impact', ex, ey, ez, 0.6, 1, 1, later);
      }
      for (let k = 0; k < snap.blasts.length; k += 4) {
        const [x, y, z, r] = [
          snap.blasts[k],
          snap.blasts[k + 1],
          snap.blasts[k + 2],
          snap.blasts[k + 3],
        ];
        // A grenade has a 5 m radius; charges that bring down walls are bigger.
        if (Math.abs(r - 5) < 0.01) play('grenade', x, y, z, 3);
        else if (loaded.has('grenade')) play('grenade', x, y, z, 4.5, 0.75);
        else play('charge', x, y, z, 4.5);
      }
      // Walls and floors coming down: one rumble per tick that has any.
      if (snap.debris.length && Math.random() < 0.5) {
        play('collapse', listener.x, listener.y, listener.z, 0.15, 1, 0.5);
      }
      for (let i = 0; i < snap.count; i++) {
        const f = snap.info[i * INFO + 5];
        const was = prevInfo ? prevInfo[i * INFO + 5] : 0;
        if (f & FLAG_RELOAD && !(was & FLAG_RELOAD)) {
          const x = snap.pos[i * 3];
          const y = snap.pos[i * 3 + 1] + 1;
          const z = snap.pos[i * 3 + 2];
          if (Math.hypot(x - listener.x, z - listener.z) < RELOAD_RANGE)
            play('reload', x, y, z, 0.35);
        }
      }
      prevInfo = snap.info;
    },
  };
}

// ---- built sounds -------------------------------------------------------------------------

/** A seeded noise source, so the built sounds are the same on every load. */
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
function wind(ctx: BaseAudioContext): AudioBuffer {
  const rate = ctx.sampleRate;
  const dur = 8;
  const len = Math.ceil(rate * dur);
  const d = new Float32Array(len);
  const r = noise(99);
  let b = 0;
  for (let i = 0; i < len; i++) {
    b = (b + 0.02 * r()) / 1.02; // brown
    const t = i / rate;
    const gust =
      0.55 + 0.25 * Math.sin((2 * Math.PI * t) / dur) + 0.2 * Math.sin((6 * Math.PI * t) / dur + 1);
    d[i] = b * gust;
  }
  highpass(d, 40, rate);
  // crossfade the ends so the loop has no seam
  const fade = Math.floor(rate * 0.5);
  for (let i = 0; i < fade; i++) {
    const a = i / fade;
    d[i] = d[i] * a + d[len - fade + i] * (1 - a);
  }
  normalise(d, 0.5);
  return toBuffer(ctx, d.subarray(0, len - fade));
}

/** A street's echo: a few early slaps off the near walls, then a train of later, duller
 * echoes off buildings further down the block, under a wash that darkens as it dies (the
 * air and the brick take the top off first). About two seconds, left and right apart. */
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
  bank.set('wind', [wind(ctx)]);
}

async function loadSamples(
  ctx: AudioContext,
  bank: Map<Name, AudioBuffer[]>,
  loaded: Set<Name>,
): Promise<void> {
  await Promise.all(
    SAMPLES.map(async (name) => {
      try {
        const res = await fetch(`${import.meta.env.BASE_URL}audio/${name}.mp3`);
        if (!res.ok) return;
        const buf = await ctx.decodeAudioData(await res.arrayBuffer());
        bank.set(name, [buf]);
        loaded.add(name);
      } catch {
        // keep the built one
      }
    }),
  );
}

/** The bed under everything: the built wind at once, the recorded city when it has loaded. */
function ambience(ctx: AudioContext, buf: AudioBuffer, out: AudioNode) {
  const start = (b: AudioBuffer, level: number, fadeIn: number) => {
    const src = ctx.createBufferSource();
    src.buffer = b;
    src.loop = true;
    const g = ctx.createGain();
    g.gain.value = 0;
    g.gain.setTargetAtTime(level, ctx.currentTime, fadeIn);
    src.connect(g).connect(out);
    src.start();
    return g;
  };
  let bed = start(buf, 0.12, 0.01);
  return {
    swap(c: AudioContext, next: AudioBuffer) {
      bed.gain.setTargetAtTime(0, c.currentTime, 1);
      bed = start(next, 0.35, 1);
    },
  };
}
