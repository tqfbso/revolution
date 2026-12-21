// Stills of the Heartland map, for judging its look.
//
//   npm run build && npx vite preview --strictPort --port 4173 --host 127.0.0.1
//   node tools/heartland/shots.mjs out-prefix "name:x,z,dist,yaw name2:..." [extra url parameters]
//
// `name:fight,0,60,0.5` looks for the fight. WAIT = seconds of battle before the first still (default 4).
/* global process, window, console, document */
import { chromium } from 'playwright';

const [out = 'heart', views = 'start:0,0,0,0', extra = ''] = process.argv.slice(2);
const URL =
  `http://127.0.0.1:${process.env.PORT ?? 4173}/?renderer=webgl&scale=fixed&debug=1${process.env.FOG ? '' : '&control=all'}` +
  `&ai=${process.env.AI ?? 'off'}&fog=${process.env.FOG ?? 0}&seed=1&map=heartland${extra ? '&' + extra : ''}`;
const browser = await chromium.launch({
  args: [
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--no-proxy-server',
  ],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
page.setDefaultTimeout(900_000);
page.on('console', (m) => m.type() === 'error' && console.log('page:', m.text().slice(0, 600)));
page.on('pageerror', (e) => console.log('pageerror:', e.message));
const from = Date.now();
await page.goto(URL);
await page.waitForFunction(
  () =>
    (window.__revolution?.send && window.__revolution.units.count > 20) ||
    document.getElementById('loading')?.textContent?.startsWith('Could not start'),
);
console.log('started after', ((Date.now() - from) / 1000).toFixed(1), 's');
await page.addStyleTag({
  content: process.env.BARE
    ? 'body > *:not(#game):not(canvas), #minimap{display:none!important}'
    : '#paused{display:none!important}',
});
await page.waitForTimeout(1000 * Number(process.env.WAIT ?? 4));
await page.keyboard.press('Space');
for (const v of views.split(' ')) {
  const [name, at] = v.split(':');
  let [x, z, dist, yaw] = at.split(',').map(Number);
  // `name:fight,0,dist,yaw`: where the two armies stand closest together, in numbers.
  if (Number.isNaN(x))
    [x, z] = await page.evaluate(() => {
      const u = window.__revolution.units;
      const p = [];
      for (let i = 0; i < u.count; i++)
        if ((u.info[i] & 3) === 1 && (u.info[i] & 64) === 0)
          p.push([u.curr[2 * i], u.curr[2 * i + 1], (u.info[i] >> 2) & 3]);
      let best = [1024, 1024];
      let most = 0;
      for (let i = 0; i < p.length; i++) {
        let mine = 0;
        let theirs = 0;
        for (let j = 0; j < p.length; j++) {
          if (Math.hypot(p[i][0] - p[j][0], p[i][1] - p[j][1]) > 55) continue;
          if (p[j][2] === 0) mine++;
          else theirs++;
        }
        const n = Math.min(mine, theirs);
        if (n > most) [most, best] = [n, p[i]];
      }
      return best;
    });
  if (dist > 0)
    await page.evaluate(([a, b, c, d]) => window.__revolution.look(a, b, c, d), [x, z, dist, yaw]);
  await page.waitForTimeout(3500);
  await page.screenshot({ path: `${out}-${name}.png` });
  console.log(
    name,
    await page.evaluate(() =>
      JSON.stringify([
        window.__revolution.stats.drawCalls,
        window.__revolution.stats.triangles,
        document.getElementById('clock')?.textContent,
      ]),
    ),
  );
}
await browser.close();
