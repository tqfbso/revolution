// Runs pages of the built game in the real Safari and in Chrome on a Mac, takes a picture of each
// and prints what the self-test measured. For the "Mac" workflow, whose machines have an Apple
// graphics chip behind them: times there compare two versions with each other, not with a real Mac.
//   node tools/front/mac.mjs OUT safari|chrome "name=front/?bench&host=300" ...
/* global process, console, fetch, setTimeout, document, navigator, innerWidth, innerHeight, devicePixelRatio, Buffer */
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
    shot: async () => Buffer.from(await call('GET', `${at}/screenshot`), 'base64'),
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
  let said = { done: false, text: 'nothing' };
  try {
    await b.go(SITE + path);
    while (!said.done && Date.now() - t < 240000) {
      await wait(1000);
      said = await b.ask();
    }
    writeFileSync(`${out}/${name}.png`, await b.shot());
    // Small, as text, for whoever can read the log but not fetch the files.
    execSync(
      `sips -Z 900 -s format jpeg -s formatOptions 55 ${out}/${name}.png --out ${out}/${name}.jpg`,
    );
    console.log(`PICTURE ${name} ${readFileSync(`${out}/${name}.jpg`).toString('base64')}`);
  } catch (e) {
    said.text += `\n${e.message}`;
  }
  console.log(`\n== ${name}: ${Math.round((Date.now() - t) / 1000)} s, ${said.size}\n${said.text}`);
}
await b.end();
process.exit(0);
