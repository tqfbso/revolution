---
name: verify
description: Run the game in a headless browser to check a change that shows on screen or touches input, menus or orders, and to take pictures of it.
---

# Verify in the running game

Build and serve it (for Heartland, `HEARTLAND=1 npx vite build --outDir dist-heartland`, then
`npx vite preview --outDir dist-heartland`):

```
npm run build
npx vite preview --strictPort --port 4173 --host 127.0.0.1    # in the background
```

Stop an older preview first, or `--strictPort` fails. Then use the script that fits:

- `node tools/ordercheck.mjs nato`: selects units with the mouse and orders them to move. Run it
  after a change to input, the command card or the interface. With no army named it tries all.
- `VIEWS=start node tools/lookshots.mjs <out-prefix>`: pictures of the game. Other views are
  `town`, `street`, `close` and `battle`. Fabio judges the look from `start`, the first thing he sees.
- `node tools/heartland/shots.mjs <out-prefix> "start:0,0,0,0"`: the same for Heartland. With
  `PORT=4174` it uses a second preview on that port.
- `tools/perfprobe.mjs`: triangles and draw calls for 3,000 units, for a change to what is drawn.

For anything else, write a short Playwright script. Copy the browser flags from
`tools/lookshots.mjs` and open the page with `?renderer=webgl&scale=fixed&debug=1`. That gives you
`window.__revolution`: `look(x, z, dist)` moves the camera and `send(command)` gives an order.

Things that are only true here:

- There is no graphics card. A frame can take seconds, so frame rate means nothing, and WebGPU is
  not tested. Say so when a change depends on either, and ask Fabio to try it on his Mac.
- Take the pictures you need and no more: each one is slow.

A change is verified when the page loads with no console errors, the thing you changed does what was
asked, and you have looked at the pictures yourself.
