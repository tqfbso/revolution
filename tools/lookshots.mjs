// Stills of the same views of the same battle, for judging the look of the game (V2):
// a town from high up, a street at battle height, and close on a column of units.
//
//   npm run build && npx vite preview --strictPort --port 4173 --host 127.0.0.1
//   node tools/lookshots.mjs out-prefix [extra url parameters]
/* global process, window, console, document */
import { chromium } from 'playwright';

const [out = 'look', extra = ''] = process.argv.slice(2);
const VIEWS = (process.env.VIEWS ?? 'town,street,close,battle').split(',');
const URL =
  `http://127.0.0.1:${process.env.PORT ?? 4173}/?renderer=webgl&scale=fixed&fog=0&debug=1&control=all&ai=${process.env.AI ?? 'off'}` +
  `&seed=1&map=${process.env.MAP ?? 'city'}${extra ? '&' + extra : ''}`;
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
page.on('console', (m) => m.type() === 'error' && console.log('page:', m.text()));
page.on('pageerror', (e) => console.log('pageerror:', e.message));
await page.goto(URL);
await page.waitForFunction(
  () =>
    (window.__revolution?.send && window.__revolution.units.count > 20) ||
    document.getElementById('loading')?.textContent?.startsWith('Could not start'),
);
const failed = await page.evaluate(() => document.getElementById('loading')?.textContent ?? '');
if (failed.startsWith('Could not start')) {
  console.log(failed);
  await browser.close();
  process.exit(1);
}
await page.addStyleTag({ content: '#paused{display:none!important}' });
// A mixed column on the street east of block 211 (see ruinshots.mjs), facing each other.
const at = await page.evaluate(() => {
  const m = window.__revolution.map;
  const s = 211;
  return { x: m.sX[s] * 4 + m.sW[s] * 4 + 8, z: m.sY[s] * 4 + m.sH[s] * 2 };
});
const home = await page.evaluate(() => {
  const m = window.__revolution.map;
  return {
    x: m.startX[0] * 4 + 6,
    z: m.startY[0] * 4 + 6,
    fx: m.startX[1] * 4 + 6,
    fz: m.startY[1] * 4 + 6,
  };
});
// Men and a tank by the trucks of the camp, for the `men` view.
await page.evaluate(
  ([x, z]) => {
    const fx = (n) => Math.round(n * 1024);
    for (const [kind, count, dx] of [
      [1, 6, 0],
      [0, 1, 7],
    ])
      window.__revolution.send({
        type: 3,
        count,
        team: 0,
        kind,
        wander: false,
        x: fx(x + 22 + dx),
        y: fx(z + 30),
        radius: fx(2),
      });
  },
  [home.x, home.z],
);
await page.evaluate(
  ([x, z]) => {
    const fx = (n) => Math.round(n * 1024);
    const send = window.__revolution.send;
    const put = (kind, count, dx, dz, team = 0) =>
      send({
        type: 3,
        count,
        team,
        kind,
        wander: false,
        x: fx(x + dx),
        y: fx(z + dz),
        radius: fx(5),
      });
    put(0, 3, 0, 0);
    put(1, 8, 0, 14);
    put(3, 2, 0, -14);
    put(1, 6, 0, 60, 1);
    put(0, 2, 0, 74, 1);
  },
  [at.x, at.z],
);
await page.waitForTimeout(8000);
await page.keyboard.press('Space');
const SHOTS = {
  camp: [home.x, home.z, 95, 0.7],
  // The other side's camp once its computer has built on it (`AI=hard FIGHT=90000`).
  foe: [home.fx, home.fz, 95, 0.7],
  hq: [home.x, home.z + 4, 26, 0.5],
  units: [home.x + 10, home.z + 30, 30, 0.7],
  men: [home.x + 25, home.z + 30, 13, 0.7],
  town: [at.x, at.z, 260, 0.6],
  street: [at.x, at.z + 20, 70, 1.25],
  close: [at.x, at.z + 7, 30, 3.1416],

  battle: [at.x, at.z + 24, 62, 1.0],
};
// Panels to have open in the stills: `KEYS=p,m` presses those keys first.
for (const key of (process.env.KEYS ?? '').split(',').filter(Boolean))
  await page.keyboard.press(key);
for (const name of VIEWS) {
  if (name === 'foe') {
    await page.keyboard.press('Space');
    await page.waitForTimeout(Number(process.env.FIGHT ?? 45000));
    await page.keyboard.press('Space');
  }
  if (name === 'battle') {
    // The two sides are sent at each other and photographed half a minute into the fight.
    await page.evaluate(
      ([x, z]) => {
        const fx = (n) => Math.round(n * 1024);
        const send = window.__revolution.send;
        const put = (kind, count, dx, dz, team) =>
          send({
            type: 3,
            count,
            team,
            kind,
            wander: false,
            x: fx(x + dx),
            y: fx(z + dz),
            radius: fx(6),
          });
        put(0, 3, -6, 44, 1);
        put(1, 8, 6, 40, 1);
        put(4, 2, 0, -70, 0);
      },
      [at.x, at.z],
    );
    await page.keyboard.press('Space');
    await page.waitForTimeout(Number(process.env.FIGHT ?? 45000));
    await page.keyboard.press('Space');
  }
  // `start` (put first) is the game as it opens: the camera is left where it is.
  if (SHOTS[name]) {
    const [x, z, d, yaw] = SHOTS[name];
    await page.evaluate(([x, z, d, y]) => window.__revolution.look(x, z, d, y), [x, z, d, yaw]);
  }
  await page.waitForTimeout(Number(process.env.WAIT ?? 9000));
  await page.screenshot({ path: `${out}-${name}.png`, timeout: 900_000 });
  console.log('saved', name);
}
await browser.close();
