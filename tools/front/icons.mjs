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
  rebel_command: [44, 0.98],
  rebel_depot: [38, 0.98],
  rebel_barracks: [36, 0.98],
  rebel_motors: [42, 0.98],
  rebel_forward: [26, 0.9],
  rebel_bunker: [17, 0.9],
  rebel_rifle: [17, 0.15],
  rebel_gunner: [17, 0.13],
  rebel_rocket: [17, 0.13],
  rebel_sniper: [17, 0.13],
  rebel_pilot: [17, 0.17],
  rebel_engineer: [17, 0.15],
  rebel_ifv: [17, 0.62],
  rebel_flak: [17, 0.85],
  rebel_howitzer: [18, 0.95],
  rebel_crawler: [17, 0.4],
  ifv: [17, 0.75],
  flak: [17, 0.8],
  howitzer: [21, 0.98],
  plough: [18, 0.85],
  lorry: [17, 0.75],
  tank: [17, 0.85],
  fire_he: [36, 0.9],
  fire_smoke: [80, 0.9],
  fire_eyes: [150, 0.98],
};
/** People are shown from the head down to here, as a share of their height. */
const MEN = {
  rifle: 0.62,
  rebel_rifle: 0.95,
  gunner: 0.8,
  rocket: 0.8,
  pilot: 0.68,
  engineer: 0.66,
  sniper: 0.8,
};
/** Things nearly as brown as the grass: how small a difference still counts, and how wide a gap is closed. */
const NEAR = {
  rebel_forward: [3, 22],
  rebel_bunker: [3, 22],
  rebel_engineer: [3, 18],
  rebel_pilot: [3, 24],
  bunker: [3, 22],
  gunpit: [4, 12],
  barracks: [5, 12],
  lorry: [3, 26],
};

/** Made small, a little lighter, and written as webp, all by the browser itself. */
const photo = async (png) => {
  const img = new Image();
  img.src = `data:image/png;base64,${png}`;
  await img.decode();
  const c = document.createElement('canvas');
  [c.width, c.height] = [264, 172];
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.filter = 'brightness(1.12)';
  g.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/webp', 0.82).split(',')[1];
};

/** Cuts a thing out of its picture by comparing it with the ground alone. */
const cutOut = async ([png, bare, down, [least, gap], dark, stray]) => {
  const w = 900;
  const load = async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = w;
    c.height = Math.round((img.height / img.width) * w);
    const g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, c.width, c.height);
    return [c, g.getImageData(0, 0, c.width, c.height)];
  };
  const [[c, a], [, b]] = [await load(png), await load(bare)];
  const h = c.height;
  let m = new Uint8Array(w * h);
  for (let i = 0; i < m.length; i++) {
    const [p, q] = [a.data, b.data];
    let far = 0;
    let [lo, hi] = [9, 0];
    for (let k = i * 4; k < i * 4 + 3; k++) {
      far = Math.max(far, Math.abs(p[k] - q[k]));
      const r = (p[k] + 4) / (q[k] + 4);
      lo = Math.min(lo, r);
      hi = Math.max(hi, r);
    }
    // The same ground, only darker, is its shadow.
    const shade = hi < 0.97 && lo > dark && hi - lo < 0.1;
    m[i] = far > least && !shade ? 1 : 0;
  }
  /** grows (1) or shrinks (0) what is set, by r pixels each way */
  const spread = (from, r, v) => {
    let f = from;
    for (const [n, len, step, next] of [
      [h, w, 1, w],
      [w, h, w, 1],
    ]) {
      const to = f.slice();
      for (let j = 0; j < n; j++)
        for (let i = 0; i < len; i++)
          if (f[j * next + i * step] === v)
            for (let k = Math.max(0, i - r); k <= Math.min(len - 1, i + r); k++)
              to[j * next + k * step] = v;
      f = to;
    }
    return f;
  };
  /** the patches of value v, as lists of pixels */
  const patches = (v) => {
    const seen = new Uint8Array(m.length);
    const all = [];
    for (let s = 0; s < m.length; s++) {
      if (m[s] !== v || seen[s]) continue;
      const l = [s];
      seen[s] = 1;
      for (let n = 0; n < l.length; n++) {
        const x = l[n] % w;
        for (const q of [x ? l[n] - 1 : -1, x < w - 1 ? l[n] + 1 : -1, l[n] - w, l[n] + w])
          if (q >= 0 && q < m.length && m[q] === v && !seen[q]) {
            seen[q] = 1;
            l.push(q);
          }
      }
      all.push(l);
    }
    return all;
  };
  // Specks go first, then gaps are closed and holes filled.
  for (const l of patches(1)) if (l.length < 12) for (const i of l) m[i] = 0;
  m = spread(spread(m, gap, 1), gap, 0);
  const holes = patches(0).sort((p, q) => q.length - p.length);
  for (const l of holes) if (l.length < m.length / 60) for (const i of l) m[i] = 1;
  const parts = patches(1).sort((p, q) => q.length - p.length);
  // What moved in the wind far from it is not part of it.
  const box = (l) =>
    l.reduce(
      ([a, b, c, d], i) => {
        const [x, y] = [i % w, Math.floor(i / w)];
        return [Math.min(a, x), Math.max(b, x), Math.min(c, y), Math.max(d, y)];
      },
      [w, 0, h, 0],
    );
  const main = box(parts[0]);
  const off = ([a, b, c, d]) =>
    Math.max(a - main[1], main[0] - b, 0) + Math.max(c - main[3], main[2] - d, 0);
  for (const l of parts)
    if (l.length < parts[0].length / 40 || off(box(l)) > stray) for (const i of l) m[i] = 0;
  let [x0, x1, y0, y1] = [w, 0, h, 0];
  for (let i = 0; i < m.length; i++)
    if (m[i]) {
      x0 = Math.min(x0, i % w);
      x1 = Math.max(x1, i % w);
      y0 = Math.min(y0, Math.floor(i / w));
      y1 = Math.max(y1, Math.floor(i / w));
    }
  if (down < 1) {
    y1 = Math.round(y0 + (y1 - y0) * down);
    [x0, x1] = [w, 0];
    for (let i = y0 * w; i < y1 * w; i++)
      if (m[i]) {
        x0 = Math.min(x0, i % w);
        x1 = Math.max(x1, i % w);
      }
  }
  for (let i = 0; i < m.length; i++) {
    const [x, y] = [i % w, Math.floor(i / w)];
    let n = 0;
    for (let v = -1; v < 2; v++)
      for (let u = -1; u < 2; u++) n += x + u < 0 || x + u >= w ? 0 : (m[(y + v) * w + x + u] ?? 0);
    a.data[i * 4 + 3] = (n / 9) * 255;
  }
  c.getContext('2d').putImageData(a, 0, 0);
  const o = document.createElement('canvas');
  const k = Math.min(1, 264 / (x1 - x0 + 1), 172 / (y1 - y0 + 1));
  o.width = Math.round((x1 - x0 + 1) * k);
  o.height = Math.round((y1 - y0 + 1) * k);
  const g = o.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.filter = 'brightness(1.28)';
  g.drawImage(c, x0, y0, x1 - x0 + 1, y1 - y0 + 1, 0, 0, o.width, o.height);
  return o.toDataURL('image/webp', 0.88).split(',')[1];
};

const want = process.argv.slice(2);
const browser = await chromium.launch({
  args: ['--enable-unsafe-webgpu', '--use-angle=swiftshader'],
});
const [W, H] = [1200, 800];
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 2 });
page.on('pageerror', (e) => console.log('pageerror', e.message));
let army = '';
const open = async (name) => {
  if (army === name) return;
  army = name;
  await page.goto(
    `http://127.0.0.1:4173/front/?renderer=webgl2&still&plain&go=1&seed=2&aa=4&army=${name}`,
  );
  await page.waitForFunction(() => document.title === 'ready', null, { timeout: 200000 });
};
// Open grass south of the base.
const [X, Z] = [-150, 262];
// What the Rebels have of their own is named rebel_ and photographed in a battle of theirs.
for (const [name, [dist, cut]] of Object.entries(KINDS)) {
  if (want.length && !want.includes(name)) continue;
  const kind = name.replace('rebel_', '');
  await open(name === kind ? 'regular' : 'rebel');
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
  const clip = { x: Math.round((W - w) / 2), y, width: w, height: h };
  const shot = (await page.screenshot({ clip })).toString('base64');
  let small;
  if (kind.startsWith('fire_')) small = await page.evaluate(photo, shot);
  else {
    // The same ground without it: what differs is the thing itself.
    await page.evaluate(([x, z]) => window.front.portrait('none', x, z, 1.25), [X, Z]);
    const bare = (await page.screenshot({ clip })).toString('base64');
    // A black woollen hat is no shadow.
    const dark = name !== kind && MEN[kind] ? 0.78 : 0.3;
    small = await page.evaluate(cutOut, [
      shot,
      bare,
      MEN[name] ?? MEN[kind] ?? 1,
      NEAR[name] ?? [6, 9],
      dark,
      kind === 'pilot' ? 40 : 4,
    ]);
  }
  writeFileSync(`${out}/${name}.webp`, Buffer.from(small, 'base64'));
  console.log(name);
}
await browser.close();
