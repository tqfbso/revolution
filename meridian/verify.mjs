/* global document */
import { chromium, webkit } from 'playwright';
import { env } from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import assert from 'node:assert/strict';
const apple = env.BROWSER === 'webkit';
const browser = await (apple ? webkit : chromium).launch(
  apple ? {} : { executablePath: env.CHROMIUM, args: ['--enable-unsafe-swiftshader'] },
);
try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 680 } });
  page.setDefaultTimeout(120000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  const html = new URL('Meridian.html', import.meta.url);
  if (apple) await page.goto(html.href);
  else {
    await page.context().setOffline(true);
    await page.route('**/*', (route) =>
      route.request().isNavigationRequest()
        ? route.fulfill({ path: fileURLToPath(html), contentType: 'text/html' })
        : route.abort(),
    );
    await page.goto('http://localhost:3000/Meridian.html');
  }
  await page.waitForSelector('#squads button');
  const result = await page.evaluate(() => {
    const tap = (id) => document.querySelector(id).click();
    const text = (id) => document.querySelector(id).textContent;
    const info = [text('#timer'), text('#cash')];
    tap('#mute');
    tap('#aid');
    tap('#help');
    info.push(document.querySelector('article h1').textContent);
    tap('#resume');
    tap('#squads button:nth-child(2)');
    tap('#points button:nth-child(2)');
    return info;
  });
  assert.deepEqual(result, ['3:00', '40', 'Hold the square']);
  await page.waitForFunction(() => document.querySelector('#timer').textContent !== '3:00');
  assert.ok(await page.evaluate(() => +document.querySelector('#cash').textContent < 25));
  await page.evaluate(() => document.querySelector('#follow').click());
  await page.waitForSelector('#back');
  await page.evaluate(() => {
    document.querySelector('#back').click();
    document.querySelector('#play').click();
  });
  await page.waitForFunction(() => document.querySelector('#play').textContent === 'Resume');
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
