import { URL } from 'node:url';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const read = (file) => readFileSync(new URL(file, import.meta.url), 'utf8');
const page = read('index.html')
  .replace('/*style*/', () => read('style.css'))
  .replace('/*source*/', () => read('vesper.js'));
for (const dir of ['dist', 'public']) {
  mkdirSync(new URL('../' + dir, import.meta.url), { recursive: true });
  writeFileSync(new URL('../' + dir + '/Vesper.html', import.meta.url), page);
}
