import { URL } from 'node:url';
import { build } from 'vite';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('.', import.meta.url));
const [{ output }] = await build({
  root,
  configFile: false,
  build: {
    write: false,
    target: 'es2022',
    lib: { entry: root + 'main.js', formats: ['iife'], name: 'Meridian' },
    minify: true,
  },
});
const code = output.find((o) => o.type === 'chunk').code.replaceAll('</script', '<\\/script');
const page = fs
  .readFileSync(root + 'index.html', 'utf8')
  .replace('<script type="module" src="./main.js"></script>', () => '<script>' + code + '</script>')
  .replace(
    /<link rel="stylesheet" href="\.\/style\.css"\s*\/?>/,
    () => '<style>' + fs.readFileSync(root + 'style.css', 'utf8') + '</style>',
  );
fs.writeFileSync(root + 'Meridian.html', page);
const dist = fileURLToPath(new URL('../dist/', import.meta.url));
fs.mkdirSync(dist, { recursive: true });
fs.writeFileSync(dist + 'index.html', page);
