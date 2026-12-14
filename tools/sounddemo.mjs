// Renders a scripted 14 s firefight through the game's own mix (src/client/audio.ts) to a
// WAV, offline, for judging the sound without playing: a far exchange, rifles and a machine
// gun closing in, rounds cracking past, a marksman, a grenade and a charge bringing a wall
// down. Needs the dev server: npx vite --port 5199, then
//   node tools/sounddemo.mjs out.wav [synth]
// "synth" leaves out the recorded takes and uses only the built sounds.
/* global process, Buffer, OfflineAudioContext, fetch, btoa */
import { chromium } from 'playwright';
import { writeFileSync } from 'fs';

const [out = 'sounddemo.wav', mode = ''] = process.argv.slice(2);
const b = await chromium.launch();
const p = await b.newPage();
await p.goto('http://localhost:5199/?bench&renderer=webgl2');
await p.waitForTimeout(2000);
const b64 = await p.evaluate(async (synth) => {
  const { build, mixer } = await import('/src/client/audio.ts');
  const rate = 44100;
  const ctx = new OfflineAudioContext(2, rate * 14, rate);
  const bank = new Map();
  build(ctx, bank);
  if (!synth)
    for (const n of [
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
    ]) {
      const r = await fetch('/audio/' + n + '.mp3');
      bank.set(n, [await ctx.decodeAudioData(await r.arrayBuffer())]);
    }
  const mix = mixer(ctx, bank);
  ctx.listener.positionY.value = 2;
  let seed = 1;
  Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647; // the same demo every run
  const rnd = Math.random;
  const play = (name, t, x, z, gain = 1, r = 1) => {
    const d = Math.hypot(x, 1 - 2, z);
    if (!synth && ['rifle', 'mg', 'marksman'].includes(name) && d > 70) {
      gain = name === 'marksman' ? 2.5 : name === 'mg' ? 2 : 1.6;
      name = 'distant';
    }
    mix.play(name, t, x, 1, z, d, gain, r, 1);
  };
  const bed = ctx.createBufferSource();
  bed.buffer = bank.get(synth ? 'wind' : 'ambience')[0];
  bed.loop = true;
  const bg = ctx.createGain();
  bg.gain.value = synth ? 0.12 : 0.35;
  bed.connect(bg).connect(mix.master);
  bed.start();
  for (let i = 0; i < 9; i++) play('rifle', 0.4 + i * 0.3 + rnd() * 0.2, 110, -40 + rnd() * 20);
  for (let i = 0; i < 10; i++) play('rifle', 3 + i * 0.35 + rnd() * 0.15, -40, -20);
  for (let i = 0; i < 8; i++) play('rifle', 3.3 + i * 0.4 + rnd() * 0.2, 14, 6);
  for (let k = 0; k < 3; k++)
    for (let i = 0; i < 6; i++) play('mg', 4 + k * 1.1 + i * 0.1 + rnd() * 0.05, -55, 30, 1.2);
  for (let i = 0; i < 12; i++) {
    const t = 4.2 + rnd() * 3;
    play('crack', t, (rnd() - 0.5) * 6, (rnd() - 0.5) * 6, 1.2);
    play('impact', t + 0.01, (rnd() - 0.5) * 10, (rnd() - 0.5) * 10, 0.6);
  }
  play('marksman', 7.5, -60, -10, 1.5);
  play('reload', 8.0, 4, 2, 0.35);
  play('grenade', 8.6, -18, 10, 3);
  if (synth) play('charge', 10.2, 30, -20, 4.5);
  else play('grenade', 10.2, 30, -20, 4.5, 0.75);
  play('collapse', 10.6, 30, -20, 1.2);
  for (let i = 0; i < 6; i++) play('rifle', 11 + i * 0.4, 90, 60);
  const buf = await ctx.startRendering();
  const L = buf.getChannelData(0);
  const R = buf.getChannelData(1);
  const n = L.length;
  const o = new DataView(new ArrayBuffer(44 + n * 4));
  const str = (at, s) => [...s].forEach((ch, i) => o.setUint8(at + i, ch.charCodeAt(0)));
  str(0, 'RIFF');
  o.setUint32(4, 36 + n * 4, true);
  str(8, 'WAVEfmt ');
  o.setUint32(16, 16, true);
  o.setUint16(20, 1, true);
  o.setUint16(22, 2, true);
  o.setUint32(24, rate, true);
  o.setUint32(28, rate * 4, true);
  o.setUint16(32, 4, true);
  o.setUint16(34, 16, true);
  str(36, 'data');
  o.setUint32(40, n * 4, true);
  for (let i = 0; i < n; i++) {
    o.setInt16(44 + i * 4, Math.max(-1, Math.min(1, L[i])) * 32767, true);
    o.setInt16(46 + i * 4, Math.max(-1, Math.min(1, R[i])) * 32767, true);
  }
  const bytes = new Uint8Array(o.buffer);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}, mode === 'synth');
writeFileSync(out, Buffer.from(b64, 'base64'));
await b.close();
