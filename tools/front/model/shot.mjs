// Photographs the block of town on the first sheet: `node tools/front/model/shot.mjs OUT [ht]`, against
// `vite preview` on port 4176 of a build with light.patch on, PIXELS in src/front/main.ts at 4e7 and
// `town` handed out on `window.front`. Once plain (dioF), once with `ht` for the heights (dioH); then
// bake.py, beside the two pictures, makes the three files in src/front/model. Never commit the patch.
/* global process, console, document, window */
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const [out, ht] = process.argv.slice(2);
const [size, dpr, go, box, pitch, yaw, dist, fov, dy] = [
  '2560x1440',
  1.5,
  700,
  '20,-60,110',
  34,
  -50,
  640,
  21,
  4,
];
const [width, height] = size.split('x').map(Number);
const b = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-proxy-server'],
});
const p = await b.newPage({ viewport: { width, height }, deviceScaleFactor: +dpr });
p.on('pageerror', (e) => console.log('ERR', e.message));
p.on('console', (m) => m.type() === 'error' && console.log('CON', m.text().slice(0, 300)));
await p.goto(
  `http://127.0.0.1:4176/front/?renderer=webgl2&seed=4&aa=1&shadow=4096&still&plain&level=normal&auto=normal&go=${go}&cam=0,60,170,0&dio=${box}${ht ? '&ht' : ''}`,
);
await p.waitForFunction(() => document.title === 'ready', null, { timeout: 250000 });
await p.evaluate(
  async ([box, pitch, yaw, dist, fov, dy]) => {
    const f = window.front,
      v = f.view,
      c = v.camera;
    const [cx, cz] = box.split(',').map(Number);
    const P = (pitch * Math.PI) / 180,
      Y = (yaw * Math.PI) / 180;
    v.step = () => {
      c.fov = fov;
      c.position.set(
        cx + Math.sin(Y) * Math.cos(P) * dist,
        2 + Math.sin(P) * dist,
        cz + Math.cos(Y) * Math.cos(P) * dist,
      );
      v.look.set(cx, dy, cz);
      v.dist = dist > 420 ? 420 : dist;
      c.lookAt(v.look);
      c.near = dist * 0.4;
      c.far = dist * 2;
      c.updateProjectionMatrix();
      c.updateMatrixWorld();
    };
    await f.run(0.1);
    await f.run(0.05);
  },
  [box, +pitch, +yaw, +dist, +fov, +dy],
);
await p.addStyleTag({ content: 'body > :not(canvas){display:none!important}' });
await p.screenshot({ path: `${out}.png` });
await b.close();
