/* global document */
// Uses only the repo's existing Playwright dev dependency. The game itself is dependency free.
import { chromium, webkit } from 'playwright';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import process from 'node:process';
import assert from 'node:assert/strict';
const engine = process.argv[2] === 'webkit' ? webkit : chromium;
const browser = await engine.launch(
  engine === chromium && process.env.CHROMIUM_PATH
    ? { executablePath: process.env.CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader'] }
    : {},
);
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 660 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.context().setOffline(true);
  page.setDefaultTimeout(200000);
  await page.setContent(readFileSync(new URL('../dist/Vesper.html', import.meta.url), 'utf8'));
  const click = (a) =>
    page
      .locator('[data-act=' + a + ']')
      .first()
      .click();
  await page.waitForSelector('.title');
  await page.waitForFunction(() => document.querySelector('canvas').width > 300);
  async function capture(name) {
    if (process.env.SHOTS)
      await page.screenshot({
        path: process.env.SHOTS + '/' + engine.name() + '-' + name + '.jpg',
        quality: 94,
      });
  }
  await capture('title');
  await click('start');
  await click('go');
  await click('u1');
  await click('rally');
  await click('pause');
  await page.waitForFunction(() => document.querySelector('#stat1').textContent === 'Rallied');
  await capture('match');
  await click('home');
  await click('studio');
  await click('demo');
  await page.waitForFunction(() =>
    document.querySelector('#note').textContent.startsWith('Restore'),
  );
  await capture('ruin');
  await click('reset');
  await click('street');
  await click('weather');
  await page.waitForFunction(
    () => document.querySelector('[data-act=weather]').textContent === 'Rain',
  );
  await capture('street');
  await click('weather');
  await click('center');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(() => document.querySelector('#fx').width === 390);
  await capture('phone');
  assert.deepEqual(errors, []);
  assert.equal(
    await page.evaluate(() => document.querySelector('canvas').getContext('webgl2').getError()),
    0,
  );
} finally {
  await browser.close();
}
