import { execSync } from 'node:child_process';
import { cpSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

// Short commit id: GitHub Actions, then Cloudflare Workers Builds, then git itself. Only a
// real hex id counts (Cloudflare once handed over the branch name, "main"), anything else is skipped.
function buildId(): string {
  const hex = /^[0-9a-f]{7,40}$/i;
  const fromGit = () => {
    try {
      return execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
        .toString()
        .trim();
    } catch {
      return '';
    }
  };
  const found = [
    process.env.GITHUB_SHA,
    process.env.WORKERS_CI_COMMIT_SHA,
    process.env.CF_PAGES_COMMIT_SHA,
    fromGit(),
  ].find((v) => v && hex.test(v));
  return (found ?? 'dev').slice(0, 7);
}

// The page may run only its own scripts, and talk only to itself and the co-op meeting point
// (security review). Set in the page, because GitHub Pages cannot send headers; the dev
// server is left without it, as it needs inline scripts of its own. Styles stay
// 'unsafe-inline': the interface writes style attributes everywhere, and styles cannot run
// code. WebRTC between players is not something this policy governs.
const REMASTER = process.env.REMASTER === '1';
const CSP = [
  "default-src 'none'",
  `script-src 'self'${REMASTER ? " 'wasm-unsafe-eval'" : ''}`,
  "worker-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  "img-src 'self' data: blob:",
  "connect-src 'self' https://0.peerjs.com wss://0.peerjs.com",
  "media-src 'self' blob:",
  "base-uri 'none'",
  "form-action 'none'",
  "object-src 'none'",
].join('; ');

export default defineConfig({
  plugins: [
    {
      name: 'content-security-policy',
      apply: 'build',
      transformIndexHtml: (html) =>
        html.replace(
          '<meta charset="UTF-8" />',
          `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`,
        ),
    },
    {
      name: 'public-as-well',
      apply: 'build',
      writeBundle: ({ dir }) => {
        if (REMASTER && dir) cpSync('public', dir, { recursive: true });
      },
    },
  ],
  // Its models and recordings are its own: no other build carries them.
  publicDir: REMASTER ? 'remaster' : 'public',
  // Relative base so the same build works on GitHub Pages (/revolution/) and locally.
  base: './',
  // Short commit id shown in the overlay, so it is obvious which build is live.
  define: {
    __BUILD__: JSON.stringify(buildId()),
    // `HEARTLAND=1 npm run build` makes Revolution: Heartland, the game on the large map of a
    // real place, out of the same code: its own menu, and that map unless another is named.
    __HEARTLAND__: JSON.stringify(process.env.HEARTLAND === '1'),
    // `REMASTER=1` makes the first game again with the look and the sound of The Velna.
    __REMASTER__: JSON.stringify(REMASTER),
  },
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
  worker: { format: 'es' },
  // Whole games are simulated in the tests; a shared CI runner needs more than the 5 s default.
  test: { include: ['tests/**/*.test.ts'], testTimeout: 60000 },
});
