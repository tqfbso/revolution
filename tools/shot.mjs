// Screenshot of a page of the built game, for before and after pictures in pull requests.
//   npx vite preview --port 4173 &   then
//   node tools/shot.mjs "http://127.0.0.1:4173/?renderer=webgl2" out.png [wait ms]
// Headless Chromium has no real GPU: use the WebGL2 tier here. The overlay text is printed.
/* global process, console, document */
import { chromium } from 'playwright';

const [url, out, wait = '4000'] = process.argv.slice(2);
const browser = await chromium.launch({
  args: ['--enable-unsafe-webgpu', '--use-angle=swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.goto(url);
await page.waitForTimeout(Number(wait));
console.log(
  await page.evaluate(
    () =>
      document.getElementById('error')?.textContent ??
      document.getElementById('bench')?.textContent ??
      document.getElementById('overlay')?.textContent ??
      document.body.innerText.slice(0, 300),
  ),
);
await page.screenshot({ path: out });
await browser.close();
