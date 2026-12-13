// Run after the production build. The single-file edition needs no HTTP server.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const dir = 'dist';
const file = (path) => readFileSync(join(dir, path));
const data = (path, mime) => 'data:' + mime + ';base64,' + file(path).toString('base64');
const asset = (pattern) => {
  const matches = readdirSync(join(dir, 'assets')).filter((x) => pattern.test(x));
  if (matches.length !== 1) throw Error('Expected one file matching ' + pattern);
  return matches[0];
};
const worker = asset(/^sim\.worker-.*\.js$/);
const peer = asset(/^bundler-.*\.js$/);
const code = file('assets/' + asset(/^index-.*\.js$/))
  .toString()
  .replace(
    'new URL(new URL(`' + worker + '`,import.meta.url).href,``+import.meta.url)',
    'URL.createObjectURL(new Blob([Uint8Array.from(atob("' +
      file('assets/' + worker).toString('base64') +
      '"),c=>c.charCodeAt(0))],{type:"text/javascript"}))',
  )
  .replaceAll('./' + peer, data('assets/' + peer, 'text/javascript'))
  .replaceAll('${location.origin}${location.pathname}', '${location.href.split("?")[0]}')
  .replaceAll('</script', '<\\/script');
if (code.includes(worker) || !code.includes('URL.createObjectURL(new Blob([Uint8Array.from(atob('))
  throw Error('Worker URL format changed');
const css = file('assets/' + asset(/^index-.*\.css$/))
  .toString()
  .replaceAll('url(../dawn.jpg)', 'var(--cover)')
  .replace(
    /url\(\.\/(.*?\.woff2?)\)/g,
    (_, name) => 'url(' + data('assets/' + name, 'font/' + name.split('.').at(-1)) + ')',
  );
const page = file('index.html')
  .toString()
  .replace("worker-src 'self'", "worker-src 'self' blob:")
  .replace("script-src 'self'", "script-src 'self' 'unsafe-inline' data:")
  .replace("font-src 'self'", "font-src 'self' data:")
  .replace('./ii.svg', data('ii.svg', 'image/svg+xml'))
  .replace('./menu.jpg', data('menu.jpg', 'image/jpeg'))
  .replace(
    /<script type="module".*?<\/script>/,
    () => '<script type="module">' + code + '</script>',
  )
  .replace(
    /<link rel="stylesheet".*?>/,
    () => '<style>:root{--cover:url(' + data('dawn.jpg', 'image/jpeg') + ')}' + css + '</style>',
  );
writeFileSync(join(dir, 'Revolution-II.html'), page);
