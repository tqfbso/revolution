// Plays the same war of the Velna on each map in Node, Chromium, Firefox and WebKit and fails if any differs.
//   node tools/front/engines.mjs [chromium firefox webkit]
/* global process, console */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, firefox, webkit } from 'playwright';

/** each map, its ground, and how many minutes of war */
const MAPS = [
  ['brodna', 'field.bin', 14],
  ['strazna', 'strazna.bin', 10],
];
const all = { chromium, firefox, webkit };
const wanted = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(all);
const out = join(mkdtempSync(join(tmpdir(), 'velna-')), 'golden.js');
execFileSync(
  'npx',
  ['rolldown', 'tools/front/golden.ts', '--format', 'iife', '--platform', 'browser', '-o', out],
  { stdio: 'inherit' },
);
const code = readFileSync(out, 'utf8');
const wars = MAPS.map(([map, file, minutes]) => [
  readFileSync(`public/models/command/${file}`).toString('base64'),
  minutes,
  map,
]);
const inBrowser = async (name, war) => {
  const browser = await all[name].launch();
  const page = await browser.newPage();
  await page.setContent('<!doctype html><title>golden</title>');
  await page.addScriptTag({ content: code });
  const got = await page.evaluate((war) => globalThis.golden(...war), war);
  await browser.close();
  return got.join(' ');
};
const inNode = async (war) => {
  (0, eval)(code);
  return (await globalThis.golden(...war)).join(' ');
};
const names = ['node', ...wanted];
let same = true;
const all_ = await Promise.all(
  wars.map((war) => Promise.all([inNode(war), ...wanted.map((n) => inBrowser(n, war))])),
);
all_.forEach((got, m) =>
  got.forEach((h, i) => {
    if (h !== got[0]) same = false;
    console.log(MAPS[m][0].padEnd(9), names[i].padEnd(9), h, h === got[0] ? '' : 'DIFFERENT');
  }),
);
process.exit(same ? 0 : 1);
