// Plays the same war of the Velna in Node, Chromium, Firefox and WebKit and fails if any differs.
//   node tools/front/engines.mjs [chromium firefox webkit]
/* global process, console */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, firefox, webkit } from 'playwright';

const MINUTES = 14;
const all = { chromium, firefox, webkit };
const wanted = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(all);
const out = join(mkdtempSync(join(tmpdir(), 'velna-')), 'golden.js');
execFileSync(
  'npx',
  ['rolldown', 'tools/front/golden.ts', '--format', 'iife', '--platform', 'browser', '-o', out],
  { stdio: 'inherit' },
);
const code = readFileSync(out, 'utf8');
const field = readFileSync('public/models/command/field.bin').toString('base64');
const inBrowser = async (name) => {
  const browser = await all[name].launch();
  const page = await browser.newPage();
  await page.setContent('<!doctype html><title>golden</title>');
  await page.addScriptTag({ content: code });
  const got = await page.evaluate(([f, m]) => globalThis.golden(f, m), [field, MINUTES]);
  await browser.close();
  return got.join(' ');
};
const inNode = async () => {
  (0, eval)(code);
  return (await globalThis.golden(field, MINUTES)).join(' ');
};
const names = ['node', ...wanted];
const got = await Promise.all([inNode(), ...wanted.map(inBrowser)]);
got.forEach((h, i) => console.log(names[i].padEnd(9), h, h === got[0] ? '' : 'DIFFERENT'));
process.exit(got.every((h) => h === got[0]) ? 0 : 1);
