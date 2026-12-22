---
name: verify
description: Check a change to Revolution or Heartland by building it and playing it in headless Chromium, with screenshots. Use before committing anything a player sees, hears or clicks.
---

# Verify a change in the running game

Work from the repository root. There is no graphics card in the cloud: the page runs on software
WebGL at a frame or two a second, so pictures are right and frame rates mean nothing.

## Build and serve

```
npm ci                                  # only in a fresh clone
npm run build                           # Revolution, into dist/
HEARTLAND=1 npx vite build --outDir dist-heartland
npx vite preview --strictPort --port 4173 --host 127.0.0.1 &
npx vite preview --outDir dist-heartland --strictPort --port 4174 --host 127.0.0.1 &
```

Build and serve only the game you changed; code in `src/sim` and `src/client` is shared, so a
change there needs both. Rebuild after an edit, and stop the servers when you are done.

## Go through the part that changed

- Orders, selection, the command card: `node tools/ordercheck.mjs nato` plays a battle with the
  mouse and fails if units do not obey or the page throws. Leave the army out for all five; CI
  does that anyway.
- Revolution's look: `node tools/lookshots.mjs /tmp/look`.
- Heartland's look: `PORT=4174 node tools/heartland/shots.mjs /tmp/heart "start:0,0,0,0"`.
- Something else: write a short Playwright script in a temporary folder in the way of
  `tools/ordercheck.mjs`. `window.__revolution` holds the units, the camera and, with
  `?debug=1`, `send` for orders. `MATCH_KEYS` in `src/client/setup.ts` lists the parameters that
  set up a battle; for the others, search `src` for `params.get`.

Then try one thing that should be refused or fail (an order to a unit that is not yours, a
building on blocked ground, a click with nothing selected) and see that it is.

Open the pictures and look at them. Report what you ran, what came out, and what you could not
check. Frame rate, sound and feel can only be judged on Fabio's Mac: say so, and name the one
thing he should try.
