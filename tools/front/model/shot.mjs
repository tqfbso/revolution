// Photographs the block of town on the first sheet: `node tools/front/model/shot.mjs OUT MAP [ht]`, against
// `vite preview` on port 4176 of a build with light.patch on. Once plain (dioF), once with `ht` for
// the heights (dioH); then bake.py, beside the two pictures, makes the three files of src/front/model. Never commit the patch.
/* global process, console, document, window */
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const [out, map = 'brodna', ht] = process.argv.slice(2);
/** the middle of the block, half its width, and the height that counts as nought, in metres */
const BOX = { brodna: '20,-60,110,0', strazna: '0,45,110,160' };
const [size, dpr, go, box, pitch, yaw, dist, fov, dy] = [
  '2560x1440',
  1.5,
  60,
  BOX[map],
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
// Houses that the cut would go through are taken away: half a house has no wall there.
if (map !== 'brodna')
  await p.route(`**/${map}.json`, async (r) => {
    const f = await (await r.fetch()).json();
    const b = f.buildings;
    const [bx, bz, half] = box.split(',').map(Number);
    for (let i = 0; i < b.length; i += 12) {
      const [x, z, l, w] = b.slice(i + 4, i + 8).map((v) => v / 8);
      const [c, s] = [Math.cos((b[i + 8] / 1024) * Math.PI), Math.sin((b[i + 8] / 1024) * Math.PI)];
      const at = [
        [(x - f.origin[0]) * 2 - bx, Math.abs(l * c) + Math.abs(w * s) + 1],
        [(z - f.origin[1]) * 2 - bz, Math.abs(l * s) + Math.abs(w * c) + 1],
      ].map(([d, e]) => [Math.abs(d) - e, Math.abs(d) + e]);
      if (at.every(([near]) => near < half) && at.some(([, far]) => far > half))
        b[i + 4] = b[i + 5] = 400;
    }
    await r.fulfill({ json: f });
  });
await p.goto(
  `http://127.0.0.1:4176/front/?map=${map}&renderer=webgl2&seed=4&aa=1&shadow=4096&still&plain&level=normal&auto=normal&go=${go}&cam=0,60,170,0&dio=${box}${ht ? '&ht' : ''}`,
);
await p.waitForFunction(() => document.title === 'ready', null, { timeout: 250000 });
await p.evaluate(
  async ([box, pitch, yaw, dist, fov, dy]) => {
    const f = window.front,
      v = f.view,
      c = v.camera;
    const [cx, cz, , y] = box.split(',').map(Number);
    const P = (pitch * Math.PI) / 180,
      Y = (yaw * Math.PI) / 180;
    v.step = () => {
      c.fov = fov;
      c.position.set(
        cx + Math.sin(Y) * Math.cos(P) * dist,
        y + 2 + Math.sin(P) * dist,
        cz + Math.cos(Y) * Math.cos(P) * dist,
      );
      v.look.set(cx, y + dy, cz);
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
