# Revolution II

A squad-scale tactical simulation for the browser: a platoon of real fireteams fighting
through a city, with suppression, morale, wounds, heavy destruction and co-op against the
AI. Read the [vision](docs/VISION.md), the [roadmap](docs/ROADMAP.md), the
[engine call](docs/ENGINE.md) and the [decisions](docs/DECISIONS.md).

Revolution I, the RTS, lives on `main`. The earlier RTS-based Revolution II code is kept on
the branch `archive/v2-rts`.

## Running it

```
npm ci
npm run dev          # the game at http://localhost:5173
npm test             # unit tests and the pinned golden hashes
npm run golden       # the golden game in Node, Chromium, Firefox and WebKit
```

Open the page with `?bench` for the benchmark of fixed views, and with `?renderer=webgl2`
to force the lower tier. The corner shows the build id, the renderer tier, the frame rate,
the simulation tick and the world hash.

## Live build

Every merge to `v2` deploys to `/v2/` on the project's GitHub Pages site (see
`.github/workflows/pages.yml` on `main`).
