---
name: verify
description: Check a change to Revolution II by building it and running it in headless Chromium, with screenshots. Use before committing anything a player sees, hears or clicks.
---

# Verify a change in the running game

Work from the repository root. There is no graphics card in the cloud: use the WebGL2 tier, which
runs on software at about two frames a second. Pictures are right and frame rates mean nothing.

## Build and serve

```
npm ci            # only in a fresh clone
npm run build
npx vite preview --strictPort --port 4173 --host 127.0.0.1 &
```

Rebuild after an edit, restart the server after a rebuild, and stop it when you are done.

## Go through the part that changed

- The battle, with a scripted plan at four times the speed, after 20 seconds:
  `node tools/shot.mjs "http://127.0.0.1:4173/?renderer=webgl2&plan=flank&fast=4" /tmp/battle.png 20000`.
  Without `plan` the page shows the planning screen. `cam=x,y,z,tx,ty,tz` places the camera and
  `seed=N` changes the battle.
- The block fight: the same with `?renderer=webgl2&game=block&watch&skip=20&post=0&dpr=1`. The last
  two switch off effects that software rendering cannot carry; leave them out, and wait 40 seconds
  or more, when the look is what you are checking.
- Battle rules or balance: `npx vite-node tools/fieldrun.ts flank 1`, or `all 4` for every plan
  over four seeds.
- Co-op: `node tools/coopcheck.mjs 20` plays a host and a guest and fails if their hashes differ.
  For the Velna `node tools/front/coopcheck.mjs`, with a folder as argument for pictures; it says at
  the top how to go over a real WebRTC line.
- Something else: write a short Playwright script in a temporary folder in the way of
  `tools/shot.mjs`, using the mouse as a player would.

Then try one thing that should be refused or fail, and see that it is.

`shot.mjs` prints the overlay line, or the error if the page did not start. Open the pictures and
look at them. Report what you ran, what came out, and what you could not check. Frame rate, sound
and feel can only be judged on Fabio's Mac: say so, and name the one thing he should try.
