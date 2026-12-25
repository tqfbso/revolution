// The campaign of the Velna in a real browser, with a friend: the briefing, the first battle, its
// end (hurried on), and both going on to the second on another map.
//   npm run build && npx vite preview --port 4173 &   then   node tools/front/campaigncheck.mjs
/* global process, console, document, window, URL, localStorage */
import { chromium } from 'playwright';

const base = 'http://127.0.0.1:4173/front/';
const more = 'test&renderer=webgl2&aa=1&shadow=256&net=local';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1000, height: 640 } });
const errors = [];
const page = async (url) => {
  const p = await ctx.newPage();
  // Without a graphics card drawing takes nearly all the time.
  await p.addInitScript(() => {
    const g = window.WebGL2RenderingContext.prototype;
    for (const k of Object.getOwnPropertyNames(g))
      if (/^draw(Arrays|Elements)/.test(k)) g[k] = () => {};
  });
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(url);
  return p;
};
const until = async (what, p, f, arg) => {
  await p.waitForFunction(f, arg, { timeout: 240000, polling: 250 }).catch(() => {
    throw new Error(`waited in vain: ${what}`);
  });
  console.log('ok:', what);
};
const kept = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('velna.campaign')));
const goalIs = (k) => window.front?.p.war.goal.k === k && window.front.p.war.tick > 20;
const fights = async (host) => {
  await until('the battlefield is loaded', host, () => !document.querySelector('.go').disabled);
  await host.click('.go');
};
let failed = '';
try {
  const host = await page(`${base}?${more}`);
  await host.click('[data-w=all]');
  await host.click('.go.on');
  await until('the briefing is there', host, () => !!document.querySelector('.brief [data-h]'));
  await host.click('[data-h=guns]');
  await host.click('.ask');
  await until('the host has a link', host, () => !!document.querySelector('.link input')?.value);
  const link = new URL(await host.inputValue('.link input'));
  for (const k of [...link.searchParams.keys()]) if (k !== 'join') link.searchParams.delete(k);
  const guest = await page(`${link.href}&${more}`);
  await guest.fill('.name input', 'Bo');
  await guest.click('.go');
  await until('the guest reads what it is about', guest, () =>
    /Everyone out/.test(document.querySelector('.friends').textContent),
  );
  await fights(host);
  for (const p of [host, guest]) await until('people are to be brought out', p, goalIs, 'people');
  await until('the helper chosen has come', guest, () =>
    window.front.p.war.units.some((u) => u.kind === 'howitzer' && u.side === 0),
  );
  // Both change it at the same tick, a little ahead of them: the guest runs behind the host, and
  // wars compared in between would differ.
  const at = (await host.evaluate(() => window.front.p.war.tick)) + 60;
  for (const p of [host, guest])
    await p.evaluate((at) => {
      const { war } = window.front.p;
      const { step } = war;
      war.step = () => {
        if (war.tick === at) Object.assign(war.goal, { seconds: at / 20 + 9, done: 130 });
        step();
      };
      if (war.tick >= at) throw new Error('too late to change the battle on both sides');
    }, at);
  const over = () => /got out/.test(document.querySelector('#sheet h1')?.textContent ?? '');
  for (const p of [host, guest]) await until('it is won, and told', p, over);
  if ((await guest.evaluate(() => window.front.team.odd)) >= 0) throw new Error('out of step');
  const c = await kept(host);
  if (c.done.length !== 1 || !c.done[0].won || c.done[0].people !== 130)
    throw new Error(`not written down as it was: ${JSON.stringify(c)}`);
  await guest.click('.go');
  await host.click('.go');
  await until('the host reads about the second', host, () =>
    /voice/.test(document.querySelector('.brief h1')?.textContent ?? ''),
  );
  await until('the guest has followed', host, () =>
    /Bo/.test(document.querySelector('.list')?.textContent ?? ''),
  );
  await fights(host);
  for (const p of [host, guest]) await until('the castle is to be held', p, goalIs, 'stay');
  // Guests are the ones who compare.
  await until('wars compared and found the same', guest, () => window.front.team.same > 0);
  const army = (p) => p.evaluate(() => window.front.p.war.units.filter((u) => u.side === 0).length);
  console.log('units of ours at the start:', await army(host), await army(guest));
} catch (e) {
  failed = e.message;
}
await browser.close();
if (errors.length) failed ||= errors.join('\n');
console.log(failed ? `FAILED: ${failed}` : 'all well');
process.exit(failed ? 1 : 0);
