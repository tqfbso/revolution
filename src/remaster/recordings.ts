// The Velna's recordings, played by the first game's own mixer: it still says how many are heard
// at once, how late and how dull with distance. Its own sounds stand in until these have loaded.
import type { Mouth } from '../client/voice';
import * as S from '../client/sound';
import {
  IS_DRONE,
  KIND_AD,
  KIND_ARTILLERY,
  KIND_ENGINEER,
  KIND_IFV,
  KIND_TANK,
  KINDS,
} from '../sim/units';

/** One take: which recording, when it starts, how loud and how fast it is played. */
type Part = [file: string, at: number, gain: number, rate: number];

/** Seconds a take may last, so that no voice is held by a tail nobody hears. */
const LONGEST = 3.2;

/** A rifle squad's burst, off the beat as men are. */
const burst = (...at: number[]): Part[] =>
  at.map((t, k) => ['rifle', t, 1 - (k % 3) * 0.12, 1 + ((k * 7) % 5) * 0.02 - 0.04]);

/** What each of the game's sounds is made of here. The rest (a jet, a mortar's tube) stay its own. */
const TAKES: [kind: number, takes: Part[][]][] = [
  [
    S.SND_RIFLE,
    [
      burst(0, 0.11, 0.2, 0.33),
      burst(0, 0.14, 0.31),
      burst(0, 0.24),
      burst(0),
      [['mg', 0, 1, 1]],
      [
        ['mg', 0, 1, 1],
        ['mg', 0.38, 0.9, 0.98],
      ],
      [['marksman', 0, 1, 1]],
    ],
  ],
  [
    S.SND_AUTOCANNON,
    [
      [['command/autocannon', 0, 1, 1]],
      [
        ['command/autocannon', 0, 1, 1.05],
        ['command/autocannon', 0.42, 0.9, 1.02],
      ],
    ],
  ],
  [
    S.SND_CANNON,
    [0.95, 1, 1.05].map((r): Part[] => [
      ['command/tank-gun', 0, 1, r],
      ['distant', 0.02, 0.3, 0.6 * r],
    ]),
  ],
  [
    S.SND_HOWITZER,
    [0.74, 0.8].map((r): Part[] => [
      ['command/tank-gun', 0, 1, r],
      ['distant', 0.03, 0.6, 0.5],
    ]),
  ],
  [S.SND_MISSILE, [[['command/rocket', 0, 1, 1]], [['command/rocket', 0, 1, 0.93]]]],
  [
    S.SND_EXPLOSION,
    [0.78, 0.86].map((r): Part[] => [
      ['command/mortar', 0, 1, r],
      ['grenade', 0.04, 0.7, r],
    ]),
  ],
  [
    S.SND_IMPACT,
    [[['command/mortar', 0, 1, 1]], [['command/mortar', 0, 1, 1.12]], [['grenade', 0, 1, 1.05]]],
  ],
  [S.SND_COLLAPSE, [[['collapse', 0, 1, 0.92]]]],
];

/** How many ways each has of saying it is listening, going, or going in to fight. */
const SAYS: Record<string, [pick: number, go: number, fight: number]> = {
  one: [5, 5, 3],
  two: [5, 5, 3],
  three: [5, 5, 3],
  four: [4, 4, 2],
  five: [4, 4, 2],
  tank: [4, 4, 3],
  ifv: [2, 2, 2],
  howitzer: [2, 2, 2],
  flak: [2, 2, 1],
  pilot: [2, 1, 0],
  eng: [0, 3, 0],
  crew: [3, 3, 2],
};
const SQUADS = ['one', 'two', 'three', 'four', 'five'];
const ASKS = ['pick', 'go', 'fight'] as const;

/** Headquarters' lines, by the words the first game has the browser say. */
const NET: Record<string, string[]> = {
  'Base under attack': ['hq_basehit_1', 'hq_basehit_2'],
  'Supply trucks under attack': ['hq_convoyhit_1', 'hq_convoyhit_2'],
  'Drones inbound': ['hq_drone_1', 'hq_drone_3'],
};

/** Who speaks for a unit of this kind; a squad keeps its voice. */
function speaker(kind: number, unit: number): string {
  if (kind === KIND_TANK) return 'tank';
  if (kind === KIND_IFV) return 'ifv';
  if (kind === KIND_ARTILLERY) return 'howitzer';
  if (kind === KIND_AD) return 'flak';
  if (kind === KIND_ENGINEER) return 'eng';
  if (IS_DRONE[kind]) return 'pilot';
  return KINDS[kind].turn > 0 ? 'crew' : SQUADS[unit % SQUADS.length];
}

export class Recordings {
  private ctx: AudioContext | null = null;
  private net: AudioNode | null = null;
  private readonly lines = new Map<string, AudioBuffer>();
  /** The net is taken until then (the sound clock), and the men keep quiet a while after. */
  private busyTill = 0;
  private quietTill = 0;
  private turn = 0;

  /** Put the recordings in the place of `takes` as they come in, the sound of tracks into `engine`. */
  open(
    ctx: AudioContext,
    out: AudioNode,
    takes: AudioBuffer[][],
    engine: (b: AudioBuffer) => void,
  ): void {
    this.ctx = ctx;
    // The net: a narrow band, driven a little hard.
    const high = ctx.createBiquadFilter();
    high.type = 'highpass';
    high.frequency.value = 420;
    const low = ctx.createBiquadFilter();
    low.type = 'lowpass';
    low.frequency.value = 2700;
    const drive = ctx.createWaveShaper();
    drive.curve = Float32Array.from({ length: 257 }, (_, i) => Math.tanh(((i - 128) / 128) * 2.6));
    const level = ctx.createGain();
    level.gain.value = 0.34;
    high.connect(drive).connect(low).connect(level).connect(out);
    this.net = high;

    const files = new Map<string, Promise<AudioBuffer>>();
    const load = (file: string): Promise<AudioBuffer> => {
      let had = files.get(file);
      if (!had) {
        had = fetch(`./audio/${file}.mp3`)
          .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(file))))
          .then((b) => ctx.decodeAudioData(b));
        files.set(file, had);
      }
      return had;
    };
    for (const [kind, all] of TAKES)
      void Promise.all(
        all.map((parts) =>
          Promise.all(parts.map((p) => load(p[0]))).then((got) => mixed(ctx, parts, got)),
        ),
      )
        .then((made) => (takes[kind] = made))
        .catch(() => {});
    void load('command/tracks')
      .then(engine)
      .catch(() => {});
    const names = Object.values(NET).flat();
    for (const who in SAYS)
      for (const [k, ask] of ASKS.entries())
        for (let n = 1; n <= SAYS[who][k]; n++) names.push(line(who, ask, n, SAYS[who][k]));
    for (const name of names)
      void load(`front/${name}`)
        .then((b) => this.lines.set(name, b))
        .catch(() => {});
  }

  /** The chosen answer the player: `ask` 0 picked, 1 sent, 2 sent to fight. Not every time. */
  answer(kind: number, unit: number, ask: number): void {
    if (!this.ctx || this.ctx.currentTime < this.quietTill) return;
    const who = speaker(kind, unit);
    if (SAYS[who][ask] === 0) ask = 1;
    const ways = SAYS[who][ask];
    // Being picked is not worth a word each time: it happens at every click.
    if (this.play(line(who, ASKS[ask], 1 + (this.turn++ % ways), ways)))
      this.quietTill = this.busyTill + (ask === 0 ? 3.5 : 1.8);
  }

  /** Headquarters speaks where there is a recording of the words, `other` says the rest. */
  mouth(other: Mouth): Mouth {
    return {
      busy: () => other.busy() || (this.ctx !== null && this.ctx.currentTime < this.busyTill),
      say: (text) => {
        const ways = NET[text];
        if (!ways || !this.play(ways[this.turn++ % ways.length])) other.say(text);
      },
      reset: () => other.reset(),
    };
  }

  private play(name: string): boolean {
    const b = this.lines.get(name);
    if (!this.ctx || !this.net || !b || this.ctx.currentTime < this.busyTill) return false;
    const src = this.ctx.createBufferSource();
    src.buffer = b;
    src.connect(this.net);
    src.start();
    this.busyTill = this.ctx.currentTime + b.duration;
    return true;
  }
}

/** A line's file: numbered only where there is more than one way of saying it. */
const line = (who: string, ask: string, n: number, of: number) =>
  `${who}_${ask}${of > 1 ? `_${n}` : ''}`;

/** Several recordings laid over each other as one take, as loud as the game's own sounds. */
function mixed(ctx: BaseAudioContext, parts: Part[], from: AudioBuffer[]): AudioBuffer {
  const rate = ctx.sampleRate;
  const ends = parts.map(([, at, , r], k) => at + from[k].duration / r);
  const n = Math.ceil(Math.min(LONGEST, Math.max(...ends)) * rate);
  const out = ctx.createBuffer(1, n, rate);
  const d = out.getChannelData(0);
  for (const [k, [, at, gain, r]] of parts.entries()) {
    const s = from[k].getChannelData(0);
    for (let i = Math.round(at * rate); i < n; i++) {
      const t = (i - at * rate) * r;
      const a = Math.floor(t);
      if (a + 1 >= s.length) break;
      if (a >= 0) d[i] += (s[a] + (s[a + 1] - s[a]) * (t - a)) * gain;
    }
  }
  let top = 0;
  for (const v of d) top = Math.max(top, Math.abs(v));
  const fade = Math.min(n, rate * 0.25);
  for (let i = 0; i < n; i++) d[i] *= (0.9 / (top || 1)) * Math.min(1, (n - i) / fade);
  return out;
}
