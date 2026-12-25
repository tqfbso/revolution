// Runs pages of the built game in the real Safari and in Chrome on a Mac, takes a picture of each
// and prints what the self-test measured. For the "Mac" workflow, whose machines have an Apple
// graphics chip behind them: times there compare two versions with each other, not with a real Mac.
//   node tools/front/mac.mjs OUT safari|chrome "name=front/?bench&host=300" ...
/* global process, console, fetch, setTimeout, requestAnimationFrame, document, navigator, innerWidth, innerHeight, devicePixelRatio */
import { execSync, spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const [out, which, ...pages] = process.argv.slice(2);
const SITE = 'http://127.0.0.1:4173/';
mkdirSync(out, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** Run in the page: is it done, and what does it say? */
const look = () => ({
  done:
    /(^|\n)done/.test(document.getElementById('bench')?.textContent ?? '') ||
    document.title === 'ready' ||
    !!document.querySelector('#sheet.broken'),
  text: (
    document.querySelector('#sheet.broken')?.dataset.why ??
    document.getElementById('bench')?.textContent ??
    document.querySelector('#sheet.broken')?.textContent ??
    `${document.title} | ${document.getElementById('build')?.textContent} | ${'gpu' in navigator}`
  ).slice(0, 6000),
  size: `window ${innerWidth} x ${innerHeight} at ${devicePixelRatio}, canvas ${document.querySelector('canvas')?.width} x ${document.querySelector('canvas')?.height}, ${document.visibilityState}`,
});

/** The canvas as Safari has it, small, taken right after a frame is drawn; empty if it is blank. */
const peek = (tell) => {
  const from = document.querySelector('canvas');
  const c = document.createElement('canvas');
  c.width = 900;
  c.height = Math.round((900 * from.height) / from.width);
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      try {
        c.getContext('2d').drawImage(from, 0, 0, c.width, c.height);
        tell(c.toDataURL('image/jpeg', 0.55).split(',')[1]);
      } catch (e) {
        tell(`failed: ${e.message}`);
      }
    }),
  );
};

async function safari() {
  spawn('safaridriver', ['-p', '4444'], { stdio: 'inherit' });
  await wait(2000);
  const call = async (method, path, body) => {
    const r = await fetch(`http://127.0.0.1:4444${path}`, {
      method,
      body: body && JSON.stringify(body),
    });
    const { value } = await r.json();
    if (value?.error) throw new Error(`${value.error}: ${value.message}`);
    return value;
  };
  const s = await call('POST', '/session', {
    capabilities: { alwaysMatch: { browserName: 'safari' } },
  });
  console.log(`Safari ${s.capabilities.browserVersion}`);
  const at = `/session/${s.sessionId}`;
  await call('POST', `${at}/window/rect`, { x: 0, y: 0, width: 1600, height: 1000 });
  return {
    go: (url) => call('POST', `${at}/url`, { url }),
    ask: () => call('POST', `${at}/execute/sync`, { script: `return (${look})()`, args: [] }),
    // Safari's own screenshot holds nothing but the window's paper on these machines.
    shot: () => {
      execSync('screencapture -x /tmp/screen.png');
      return readFileSync('/tmp/screen.png');
    },
    /** Does the page's graphics device still live, and what lies on top in the middle? */
    lost: () =>
      call('POST', `${at}/execute/async`, {
        script: `const tell = arguments[arguments.length - 1];
          const d = window.front?.renderer?.backend?.device;
          const e = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
          const top = e ? e.tagName + '#' + e.id + ' ' + getComputedStyle(e).opacity + ' ' + getComputedStyle(e).visibility : 'none';
          const two = document.createElement('canvas'); two.width = two.height = 8;
          const small = two.getContext('2d') ? two.toDataURL().length : 'no 2d';
          Promise.race([d ? d.lost.then((l) => 'lost ' + l.reason + ' ' + l.message) : 'none', new Promise((r) => setTimeout(() => r('alive'), 300))])
            .then((x) => tell(x + ' | top ' + top + ' | 2d ' + small + ' | body ' + document.body.className));`,
        args: [],
      }),
    peek: () =>
      call('POST', `${at}/execute/async`, {
        script: `(${peek})(arguments[arguments.length - 1])`,
        args: [],
      }),
    end: () => call('DELETE', at),
  };
}

async function chrome() {
  const { chromium } = await import('playwright');
  const b = await chromium.launch({
    channel: 'chrome',
    headless: false,
    args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'],
  });
  console.log(`Chrome ${b.version()}`);
  const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
  p.on('console', (m) => m.type() === 'error' && console.log('  page:', m.text().slice(0, 300)));
  return {
    go: (url) => p.goto(url),
    ask: () => p.evaluate(look),
    shot: () => p.screenshot(),
    end: () => b.close(),
  };
}

const b = await (which === 'safari' ? safari() : chrome());
for (const page of pages) {
  const cut = page.indexOf('=');
  const [name, path] = [`${which}-${page.slice(0, cut)}`, page.slice(cut + 1)];
  if (page.includes('only=') && !page.includes(`only=${which}`)) continue;
  const t = Date.now();
  // A page that is played has no end of its own: a minute is enough to see it.
  const most = /still|bench|go=/.test(path) ? 240000 : 60000;
  let said = { done: false, text: 'nothing' };
  try {
    await b.go(SITE + path);
    while (!said.done && Date.now() - t < most) {
      await wait(1000);
      said = await b.ask();
    }
    if (b.lost) console.log(`  device: ${await b.lost()}`);
    writeFileSync(`${out}/${name}.png`, await b.shot());
    // Small, as text, for whoever can read the log but not fetch the files.
    execSync(
      `sips -Z 900 -s format jpeg -s formatOptions 55 ${out}/${name}.png --out ${out}/${name}.jpg`,
    );
    console.log(`PICTURE ${name} ${readFileSync(`${out}/${name}.jpg`).toString('base64')}`);
    if (b.peek) console.log(`PICTURE ${name}-canvas ${await b.peek()}`);
  } catch (e) {
    said.text += `\n${e.message}`;
  }
  console.log(`\n== ${name}: ${Math.round((Date.now() - t) / 1000)} s, ${said.size}\n${said.text}`);
}
await b.end();
process.exit(0);
