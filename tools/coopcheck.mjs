// Lockstep check in a real browser: a host and a guest tab (BroadcastChannel transport),
// each ordering its own squad about for a while, must stay in sync: the hashes they compare
// every second must all agree. Also reports the guest's order delay.
//   npm run build && npx vite preview --port 4173 &   then   node tools/coopcheck.mjs [seconds]
/* global process, console */
import { chromium } from 'playwright';

const seconds = Number(process.argv[2] ?? 60);
const base = 'http://127.0.0.1:4173/';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 640, height: 400 } });
const id = `check${Date.now()}`;
const host = await ctx.newPage();
await host.goto(`${base}?host=${id}&net=local&renderer=webgl2&post=0&dpr=1`);
await host.waitForTimeout(1500);
const guest = await ctx.newPage();
await guest.goto(`${base}?join=${id}&net=local&renderer=webgl2&post=0&dpr=1`);
const points = [
  [-22000, -24000, 0],
  [-4000, -4000, 0],
  [2000, -24000, 1],
  [-20000, -24000, 4],
  [0, 24000, 1],
];
const order = (page, k) =>
  page.evaluate(
    ([x, z, level, pace]) => {
      const s = globalThis.__session;
      s.order({ type: 1, men: s.myMen, x, z, level, pace });
    },
    [...points[k % points.length], k % 3],
  );
const status = (page) =>
  page.evaluate(() => globalThis.document.getElementById('overlay')?.textContent ?? '');
for (let t = 0; t < seconds; t += 5) {
  await order(host, t / 5);
  await order(guest, t / 5 + 2);
  await host.waitForTimeout(5000);
}
const h = await status(host);
const g = await status(guest);
console.log('host :', h.replace('\n', ' | '));
console.log('guest:', g.replace('\n', ' | '));
await browser.close();
const ok = /in sync \((\d+) checks\)/.exec(g);
if (!ok || Number(ok[1]) < seconds / 2 || /DESYNC/.test(g + h)) {
  console.log('FAILED');
  process.exit(1);
}
console.log('in sync');
