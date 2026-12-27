// The Velna with a friend, in a real browser: a host and a guest page play the start sheet, the
// battle, orders from both, and somebody who joins late. All must work out the same war.
//   npm run build && npx vite preview --port 4173 &   then   node tools/front/coopcheck.mjs [pictures folder]
// ARMIES=rebel,regular: the friends' army, and the computer's.
// DUO=1: a battle for two, in which each of them leads an army of his own.
// PEER=9443 meets through a PeerJS server on that port of this machine and talks over WebRTC;
// without it the pages are tabs of one browser that talk directly.
/* global process, console, document, window, URL, WebSocket, fetch */
import { chromium } from 'playwright';

const shots = process.argv[2];
const peer = process.env.PEER;
const armies = process.env.ARMIES?.split(',');
const duo = !!process.env.DUO;
const map = duo ? 'brodna' : 'strazna';
const base = 'http://127.0.0.1:4173/front/';
const more = `test&renderer=webgl2&aa=1&shadow=256${peer ? '' : '&net=local'}`;
const browser = await chromium.launch({
  args: peer ? ['--disable-features=WebRtcHideLocalIpsWithMdns'] : [],
});
/** The public meeting point is played by a PeerJS server on this machine: nothing leaves it. */
const meet = async (c) => {
  await c.route('https://0.peerjs.com/**', async (r) => {
    const { pathname } = new URL(r.request().url());
    const answer = await fetch(`http://127.0.0.1:${peer}${pathname}`);
    await r.fulfill({ body: await answer.text(), headers: { 'access-control-allow-origin': '*' } });
  });
  await c.routeWebSocket('wss://0.peerjs.com/**', (ws) => {
    const { pathname, search } = new URL(ws.url());
    const to = new WebSocket(`ws://127.0.0.1:${peer}${pathname}${search}`);
    const early = [];
    ws.onMessage((m) => (to.readyState === 1 ? to.send(m) : early.push(m)));
    ws.onClose(() => to.close());
    to.onopen = () => early.forEach((m) => to.send(m));
    to.onmessage = (e) => ws.send(e.data);
    to.onclose = () => ws.close();
  });
};
const view = { viewport: { width: 1000, height: 640 } };
const ctx = await browser.newContext(view);
/** Without a graphics card drawing takes nearly all the time, and only the pictures need it. */
const blind = () => {
  const g = window.WebGL2RenderingContext.prototype;
  for (const k of Object.getOwnPropertyNames(g))
    if (/^(draw(Arrays|Elements)|clear(Buffer|$)|blitFramebuffer|generateMipmap)/.test(k))
      g[k] = () => {};
};
const errors = [];
const page = async (url) => {
  // Over WebRTC everybody has a browser of their own; tabs must share one to hear each other.
  const c = peer ? await browser.newContext(view) : ctx;
  if (peer) await meet(c);
  const p = await c.newPage();
  p.setDefaultTimeout(150000);
  if (!shots) await p.addInitScript(blind);
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(url);
  return p;
};
const shot = async (p, name) => shots && p.screenshot({ path: `${shots}/${name}.png` });
// All the pages share one process that draws without a graphics card. On GitHub's machine a page took
// 20 to 55 seconds to open beside two others when all was well, so a minute was not enough.
const until = async (what, p, f, arg) => {
  await p.waitForFunction(f, arg, { timeout: 240000, polling: 250 }).catch(() => {
    throw new Error(`waited in vain: ${what}`);
  });
  console.log('ok:', what);
};
const text = (s) => (document.querySelector(s)?.textContent ?? '').length > 0;
const state = (p) =>
  p.evaluate(() => ({
    tick: window.front.p.war.tick,
    seats: window.front.team.seats.length,
    odd: window.front.team.odd,
    line: window.front.team.line,
  }));
const join = async (link, name) => {
  const p = await page(`${link}&${more}`);
  await p.fill('.name input', name);
  await p.click('.go');
  return p;
};
let failed = '';
try {
  const sides = armies ? `&army=${armies[0]}&enemy=${armies[1]}` : '';
  const host = await page(`${base}?map=${map}${duo ? '&two' : ''}&seed=7${sides}&${more}`);
  await host.click('.ask');
  await until('the host has a link', host, () => !!document.querySelector('.link input')?.value);
  await host.fill('.name input', 'Ana');
  const link = new URL(await host.inputValue('.link input'));
  // Without the map: friends who come for Brodna are sent to where the host is.
  for (const k of [...link.searchParams.keys()]) if (k !== 'join') link.searchParams.delete(k);
  const guest = await join(link.href, 'Bo');
  await until('the host sees the guest', host, () =>
    /Bo/.test(document.querySelector('.list').textContent),
  );
  await shot(host, 'host-sheet');
  await shot(guest, 'guest-sheet');
  await until('the battlefield is loaded', host, () => !document.querySelector('.go').disabled);
  await host.click('.go');
  await until(
    'the guest is in the battle',
    guest,
    () => !!window.front?.team && !document.querySelector('#sheet'),
  );
  await until(
    'the guest is on the same map',
    guest,
    (key) => window.front.p.war.map.key === key,
    map,
  );
  if (armies)
    await until(
      'the guest is in the same army',
      guest,
      (a) => window.front.p.war.units.every((u) => u.army === a[u.side]),
      armies,
    );
  await until('the guest follows', guest, () => window.front.p.war.tick > 20);
  await until('the panel shows who is here', guest, text, '#party .who');

  // Orders from both, given the way a click gives them.
  const send = (p, some, x) =>
    p.evaluate(
      ([some, x]) => {
        const { p } = window.front;
        const own = p.war.units.filter((u) => p.mine(u) && u.kind === 'rifle').map((u) => u.id);
        const units = p.two ? own.slice(0, 4) : some;
        p.give({ k: 'go', units, x, z: 150000, rush: false });
        return units[0];
      },
      [some, x],
    );
  const heads = [
    await send(host, [4, 5, 6, 7], -120000),
    await send(guest, [8, 9, 10, 11], duo ? 380000 : -60000),
  ];
  const moved = (l) => l.every((i) => window.front.p.war.units[i].task === 'go');
  await until("the host carries out both players' orders", host, moved, heads);
  await until("the guest carries out both players' orders", guest, moved, heads);
  const leads = (p) => p.evaluate(() => [window.front.p.by, window.front.p.two?.man.join()].join());
  if (duo) {
    const l = [await leads(host), await leads(guest)].join(' ');
    console.log('    who leads which, and whether somebody does:', l);
    if (l !== '0,true,true 1,true,true') failed = 'the armies are not shared out';
    await until('the goal names the friend', guest, () =>
      /Ana: /.test(document.querySelector('#goal').innerText),
    );
  }
  await guest.keyboard.press('KeyT');
  await until(
    'the host sees what the guest has selected',
    host,
    () => window.front.team.looks[1]?.units.length > 0,
  );
  await guest.mouse.move(500, 300);
  await guest.keyboard.down('Alt');
  await guest.mouse.click(500, 300);
  await guest.keyboard.up('Alt');
  await until('the host sees the spot pointed out', host, () =>
    /Bo: over here/.test(document.querySelector('#net').textContent),
  );
  await shot(host, 'host-battle');
  await shot(guest, 'guest-battle');

  for (const p of [host, guest]) await p.evaluate(blind);
  // The host looks at another tab: no more frames, and the battle goes on for the others.
  const before = await host.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    window.requestAnimationFrame = () => 0;
    return window.front.p.war.tick;
  });
  await until(
    "the battle goes on while the host's page is out of sight",
    guest,
    (t) => window.front.p.war.tick > t + 60,
    before,
  );
  const late = await join(link.href, 'Cy');
  await until(
    'somebody who joins late is in the battle',
    late,
    () => window.front?.team?.seats.length === 3 && window.front.p.war.tick > 40,
  );
  await until(
    'and catches up',
    late,
    () => window.front.team.pace(window.front.p.war.tick).most < 60,
  );
  // Far enough for all three to have compared their wars.
  const goal = (Math.ceil((await state(host)).tick / 100) + 1) * 100;
  for (const [n, p] of Object.entries({ host, guest, late }))
    await until(`the ${n} has reached tick ${goal}`, p, (t) => window.front.p.war.tick >= t, goal);
  await until('three wars compared and found the same', late, () => window.front.team.same > 0);
  await until('the guest too', guest, () => window.front.team.same > 0);
  for (const p of [host, guest, late]) {
    const s = await state(p);
    console.log(JSON.stringify(s));
    if (s.odd >= 0 || s.line !== 'open' || s.seats !== 3) failed = 'a page is out of step';
  }
  // Long enough to be worth saving. Then he closes the page, and comes back another evening.
  const left = await host.evaluate(() => {
    while (window.front.p.war.tick < 1300) window.front.tock();
    return window.front.p.war.tick;
  });
  await host.close({ runBeforeUnload: true });
  await until('the guest is told the host is gone', guest, () =>
    /lost/.test(document.querySelector('#party').textContent),
  );
  const back = await page(`${base}?${more}`);
  await until(
    'the host is offered the battle',
    back,
    () => document.querySelector('.kept .on')?.disabled === false,
  );
  console.log('   ', await back.innerText('.kept'));
  await back.click('.kept .on');
  await until(
    'the friends come back by themselves',
    back,
    () => document.querySelectorAll('.friends .list .who').length === 3,
  );
  await until('and he can go on', back, () => !document.querySelector('.kept .on').disabled);
  await shot(back, 'host-back');
  await back.click('.kept .on');
  await until('it goes on for the host', back, () => !document.querySelector('#sheet'));
  for (const [n, p] of Object.entries({ guest, late }))
    await until(
      `and for the ${n}, the same battle`,
      p,
      (t) =>
        !document.querySelector('#sheet') &&
        window.front.p.war.tick > t &&
        window.front.team.same > 0 &&
        window.front.team.odd < 0,
      left,
    );
  await shot(guest, 'guest-back');
  await back.close({ runBeforeUnload: false });
  await until('the host is gone again', guest, () =>
    /lost/.test(document.querySelector('#party').textContent),
  );
  await guest.click('#party button');
  const at = (await state(guest)).tick;
  await until('and plays on alone', guest, (t) => window.front.p.war.tick > t + 20, at);
} catch (e) {
  failed = e.message;
}
await browser.close();
if (errors.length) failed ||= errors.join('\n');
console.log(failed ? `FAILED: ${failed}` : 'all well');
process.exit(failed ? 1 : 0);
