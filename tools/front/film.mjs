// Films the Velna a tick at a time, for looking at how things move (ffmpeg puts the pictures together):
//   npx vite preview --port 4173 &   then
//   node tools/front/film.mjs OUT.mp4 SCENE [seconds] [width] [port]
// Scenes are below: who is there, what he is told, and where the camera stands.
/* global process, console, window, document */
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';

const [out, scene = 'march', seconds = '8', width = '960', port = '4173'] = process.argv.slice(2);
const SCENES = {
  /** men and vehicles set off together, turn back, and halt */
  march: { dist: 70, only: ['rifle', 'gunner', 'rocket', 'tank', 'ifv'], n: 60 },
  tanks: { dist: 40, only: ['tank', 'ifv'], n: 3 },
  /** wheels: the anti-air gun and the howitzer steer */
  wheels: { dist: 26, only: ['flak', 'howitzer', 'lorry'], n: 1 },
  men: { dist: 24, only: ['rifle', 'gunner', 'rocket'], n: 16 },
};
const { dist, only, n } = SCENES[scene];
const w = Number(width);
const browser = await chromium.launch({
  args: ['--enable-unsafe-webgpu', '--use-angle=swiftshader'],
});
const page = await browser.newPage({ viewport: { width: w, height: Math.round((w * 9) / 16) } });
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.goto(
  `http://127.0.0.1:${port}/front/?renderer=webgl2&test&still&go=1&seed=1&aa=0&shadow=512&host=60`,
);
await page.waitForFunction(() => document.title === 'ready', null, { timeout: 100000 });
await page.evaluate(
  ([only, n, dist]) => {
    const f = window.front;
    const all = f.p.war.live.filter((u) => !u.side && only.includes(u.kind));
    // Those nearest to one of them, so that they are all in the picture.
    const o = all[all.length >> 1];
    const by = (u) => Math.hypot(u.x - o.x, u.z - o.z);
    const units = all.sort((a, b) => by(a) - by(b)).slice(0, n);
    const mid = () => [0, 1].map((k) => units.reduce((a, u) => a + (k ? u.z : u.x), 0) / n);
    const [x0, z0] = mid();
    const go = (x, z) => f.give({ k: 'go', units: units.map((u) => u.id), x, z, rush: false });
    window.film = (i, last) => {
      const t = i / last;
      if (i === 5) go(x0 + 30000, z0 - 45000);
      if (i === Math.round(last * 0.45)) go(x0 - 20000, z0 - 5000);
      const [x, z] = mid();
      f.view.to(x / 1000, z / 1000, dist, 0.5);
      if (!i) f.view.step(10);
      return f.run(0.05).then(() => t);
    };
  },
  [only, n, dist],
);
await page.addStyleTag({ content: 'body > *:not(canvas) { display: none !important }' });
const dir = mkdtempSync(join(tmpdir(), 'film-'));
const last = Math.round(Number(seconds) * 20);
for (let i = 0; i < last; i++) {
  await page.evaluate(([i, last]) => window.film(i, last), [i, last]);
  await page.screenshot({
    path: join(dir, `${String(i).padStart(4, '0')}.jpg`),
    quality: 88,
    type: 'jpeg',
  });
}
await browser.close();
execFileSync('ffmpeg', [
  ...['-v', 'error', '-y', '-framerate', '20', '-i', join(dir, '%04d.jpg')],
  ...['-c:v', 'libx264', '-crf', '20', '-pix_fmt', 'yuv420p', out],
]);
console.log(out, last, 'pictures in', dir);
