// Pictures for the cards of the Velna, taken in the game itself. Run it again when a model changes:
//   npm run build && npx vite preview --port 4173 &   then
//   node tools/front/icons.mjs [kind ...]
/* global process, console, document, window, Buffer, Image */
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const out = 'public/models/front/icons';
mkdirSync(out, { recursive: true });
// kind: how far the eye is, and how wide the cut is as a share of the picture's height
const KINDS = {
  command: [46, 0.98],
  depot: [38, 0.98],
  barracks: [36, 0.98],
  motors: [42, 0.98],
  armour: [54, 0.98],
  forward: [26, 0.9],
  mortars: [22, 0.9],
  drones: [24, 0.9],
  bunker: [17, 0.9],
  gunpit: [17, 0.98],
  jammer: [19, 0.95],
  sandbags: [17, 0.6],
  wire: [17, 0.6],
  mines: [15, 0.6],
  pontoon: [20, 0.85],
  rifle: [17, 0.15],
  gunner: [17, 0.13],
  rocket: [17, 0.13],
  pilot: [17, 0.17],
  engineer: [17, 0.15],
  ifv: [17, 0.75],
  flak: [17, 0.8],
  howitzer: [21, 0.8],
  plough: [18, 0.85],
  lorry: [17, 0.75],
  tank: [17, 0.85],
  fire_he: [36, 0.9],
  fire_smoke: [80, 0.9],
  fire_eyes: [150, 0.98],
};
const want = process.argv.slice(2);
const browser = await chromium.launch({
  args: ['--enable-unsafe-webgpu', '--use-angle=swiftshader'],
});
const [W, H] = [1200, 800];
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 2 });
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.goto('http://127.0.0.1:4173/front/?renderer=webgl2&still&plain&go=1&seed=2&aa=1');
await page.waitForFunction(() => document.title === 'ready', null, { timeout: 200000 });
// Open grass south of the base.
const [X, Z] = [-150, 262];
for (const [kind, [dist, cut]] of Object.entries(KINDS)) {
  if (want.length && !want.includes(kind)) continue;
  await page.evaluate(
    async ([k, x, z, d]) => {
      const { front } = window;
      const { fx, view } = front;
      const y = front.p.height(x, z);
      const pass = (s) => {
        for (let t = 0; t < s; t += 0.05) fx.step(0.05, view.camera);
      };
      if (k === 'fire_eyes') {
        // The town from high up.
        view.to(30, -170, d, 0.6);
        await front.portrait('none', 30, -170, 0);
        return;
      }
      view.to(x, z, d, 0.6);
      view.step(10);
      if (k === 'fire_he') {
        fx.blast(x - 3, y, z, 4.5);
        pass(0.35);
      }
      if (k === 'fire_smoke') {
        for (let i = -3; i < 4; i++)
          fx.source({ x: x + i * 6, y, z, left: 20, every: 0.3, kind: 'screen', size: 6 });
        pass(9);
      }
      await front.portrait(k, x, z, 1.25);
    },
    [kind, X, Z, dist],
  );
  const h = Math.round(H * cut);
  const w = Math.min(W, Math.round(h * 1.54));
  // A man stands in the middle of the picture with his feet at the point the eye looks at.
  const middle = (H / 2) * (cut < 0.3 ? (cut < 0.14 ? 1.03 : 0.96) : 0.96);
  const y = Math.max(0, Math.min(H - h, Math.round(middle - h / 2)));
  const shot = await page.screenshot({
    clip: { x: Math.round((W - w) / 2), y, width: w, height: h },
  });
  // Made small, a little lighter, and written as webp, all by the browser itself.
  const small = await page.evaluate(async (png) => {
    const img = new Image();
    img.src = `data:image/png;base64,${png}`;
    await img.decode();
    const c = document.createElement('canvas');
    [c.width, c.height] = [222, 144];
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.filter = 'brightness(1.12)';
    g.drawImage(img, 0, 0, 222, 144);
    return c.toDataURL('image/webp', 0.82).split(',')[1];
  }, shot.toString('base64'));
  writeFileSync(`${out}/${kind}.webp`, Buffer.from(small, 'base64'));
  console.log(kind);
}
await browser.close();
