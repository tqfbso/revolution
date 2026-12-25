// Leaves a battle of the Velna and goes on with it, in a real browser: by closing the page, by the
// menu, with a battle an older build saved, and with one that can not be read.
//   npm run build && npx vite preview --port 4173 &   then   node tools/front/savecheck.mjs [pictures folder]
// ARMIES=rebel,regular: the army of the battle that is left, and the computer's.
/* global process, console, setTimeout, document, window, localStorage, indexedDB */
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { chromium } from 'playwright';

const shots = process.argv[2];
const armies = process.env.ARMIES?.split(',');
const base = 'http://127.0.0.1:4173/front/';
const more = 'test&renderer=webgl2&aa=1&shadow=256';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
/** Without a graphics card drawing takes nearly all the time, and only the pictures need it. */
const blind = () => {
  const g = window.WebGL2RenderingContext.prototype;
  for (const k of Object.getOwnPropertyNames(g))
    if (/^(draw(Arrays|Elements)|clear(Buffer|$)|blitFramebuffer|generateMipmap)/.test(k))
      g[k] = () => {};
};
const errors = [];
const open = async (query = '') => {
  const p = await ctx.newPage();
  p.setDefaultTimeout(150000);
  if (!shots) await p.addInitScript(blind);
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`${base}?${more}${query}`);
  return p;
};
const shot = async (p, name) => shots && p.screenshot({ path: `${shots}/${name}.png` });
const until = async (what, p, f, arg) => {
  await p.waitForFunction(f, arg, { timeout: 120000, polling: 250 }).catch(() => {
    throw new Error(`waited in vain: ${what}`);
  });
  console.log('ok:', what);
};
const check = (what, ok) => {
  if (!ok) throw new Error(what);
  console.log('ok:', what);
};
const loaded = () => {
  const b = document.querySelector('.kept .on') ?? document.querySelector('.go');
  return b && !b.disabled;
};
const inBattle = () => !!window.front && !document.querySelector('#sheet') && window.front.hand;
/** the battle as the page has it, held still */
const state = (p) =>
  p.evaluate(() => {
    const { p: play, hand, view } = window.front;
    return {
      tick: play.war.tick,
      hash: play.war.hash(),
      map: play.war.map.key,
      group: hand.groups.get(1)?.length ?? 0,
      dist: Math.round(view.dist),
    };
  });
let failed = '';
try {
  let p = await open(`&seed=7${armies ? `&army=${armies[0]}&enemy=${armies[1]}` : ''}`);
  await until('the battlefield is loaded', p, loaded);
  check('nothing to go on with yet', !(await p.$('.kept')));
  await p.click('.go');
  await until('the battle runs', p, inBattle);
  await p.keyboard.press('KeyT');
  await p.keyboard.press('Alt+Digit1');
  // Some minutes at once, with somebody shelled and something built.
  await p.evaluate(() => {
    const f = window.front;
    f.give({ k: 'go', units: [4, 5, 6, 7, 8, 9, 10, 11], x: -62000, z: 150000, rush: false });
    for (let i = 0; i < 9 * 1200; i++) f.tock();
    f.view.to(-60, 150, 90, 0.3);
  });
  await p.waitForTimeout(shots ? 25000 : 2500);
  await shot(p, 'before');
  // From here on the war stands still, so that both sides of the gap can be compared.
  await p.evaluate(() => (window.requestAnimationFrame = () => 0));
  await p.waitForTimeout(500);
  const was = await state(p);
  await p.close({ runBeforeUnload: true });
  await new Promise((r) => setTimeout(r, 1500));

  p = await open();
  await until('it is offered after the page was closed', p, loaded);
  console.log('   ', await p.innerText('.kept'));
  await p.waitForTimeout(shots ? 4000 : 0);
  await shot(p, 'offered');
  const at = await p.evaluate(() => JSON.parse(localStorage.getItem('velna.last')));
  check('saved in the last moment', JSON.parse(at.data).war.text.o.length > 100);
  // The first tick after going on.
  await p.evaluate(() => {
    window.requestAnimationFrame = ((real) => (f) => (window.front.hand ? 0 : real(f)))(
      window.requestAnimationFrame.bind(window),
    );
  });
  await p.click('.kept .on');
  await until('it goes on', p, inBattle);
  const now = await state(p);
  console.log('   ', JSON.stringify(was), JSON.stringify(now));
  if (now.tick === was.tick) check('exactly as it was', now.hash === was.hash);
  else check('from where it was', now.tick > was.tick && now.tick < was.tick + 200);
  if (armies)
    check(
      'with the same armies',
      await p.evaluate(
        (a) => window.front.p.war.units.every((u) => u.army === a[u.side] || u.make >= 0),
        armies,
      ),
    );
  check('with the group he had made', now.group === was.group && now.group > 0);
  await p.close();

  p = await open();
  await until('it is offered again', p, loaded);
  await p.click('.kept .on');
  await until('and goes on again', p, inBattle);
  await p.keyboard.press('KeyT');
  await p.evaluate(() => window.front.view.to(-60, 150, 90, 0.3));
  await p.waitForTimeout(shots ? 25000 : 1500);
  await shot(p, 'after');
  await p.click('#bar .menu');
  check('the menu offers to save', (await p.innerText('[data-m=new]')) === 'Save and leave');
  await shot(p, 'menu');
  await p.click('[data-m=new]');
  await until('back at the first sheet, with the battle', p, loaded);
  check('one battle and not three', (await p.locator('.kept > div').count()) === 1);

  // Battles of other builds: one this version can play, one from another age, and one in pieces.
  const old = JSON.parse(gunzipSync(readFileSync('tests/saves/strazna-1.json.gz')).toString());
  old.setup.computer = [null, 'normal'];
  await p.evaluate(async (war) => {
    const db = await new Promise((done) => {
      const r = indexedDB.open('velna', 1);
      r.onsuccess = () => done(r.result);
    });
    const s = db.transaction('matches', 'readwrite').objectStore('matches');
    const m = { build: 'old', map: 'strazna', level: 'normal', played: 780, friends: false };
    const data = { war, past: [], view: [0, 0, 100, 0], groups: [], guide: { i: 0, did: [] } };
    const put = (id, days, d) =>
      s.put({ ...m, id, at: Date.now() - days * 864e5, data: JSON.stringify(d) });
    put('good', 1, data);
    put('ancient', 2, { ...data, war: { ...war, v: 0 } });
    put('broken', 3, { ...data, war: { ...war, text: { s: [], o: [[0]] } } });
    await new Promise((done) => (s.transaction.oncomplete = done));
    localStorage.removeItem('velna.last');
  }, old);
  await p.close();
  p = await open();
  await until('four battles are offered', p, loaded);
  check('all of them', (await p.locator('.kept > div').count()) === 4);
  await p.waitForTimeout(shots ? 4000 : 0);
  await shot(p, 'several');
  const old_ = (n) => p.click(`.kept > div:nth-of-type(${n}) button:not(.x)`);
  await old_(3);
  await until('choosing one of the other map opens that map', p, () =>
    /strazna/.test(document.location.search),
  );
  for (const what of ['from another age', 'in pieces']) {
    await until('loaded', p, loaded);
    const n = await p.locator('.kept > div').count();
    if (what === 'in pieces') await old_(n);
    await p.click('.kept .on');
    await until(`one ${what} is turned down in words`, p, () =>
      /can't be continued/.test(document.querySelector('.kept')?.textContent ?? ''),
    );
    check('and is gone', (await p.locator('.kept > div').count()) === n - 1);
  }
  await shot(p, 'turned-down');
  await old_(2);
  await p.click('.kept .on');
  await until('one of an older build goes on', p, inBattle);
  check(
    'where it was',
    (await state(p)).tick >= old.text.o.length && (await state(p)).map === 'strazna',
  );
  const t = (await state(p)).tick;
  await until('and plays', p, (t) => window.front.p.war.tick > t + 20, t);
} catch (e) {
  failed = e.message;
}
await browser.close();
if (errors.length) failed ||= errors.join('\n');
console.log(failed ? `FAILED: ${failed}` : 'all well');
process.exit(failed ? 1 : 0);
