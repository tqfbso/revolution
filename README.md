# Revolution II

## First Light · realism branch

[Download First Light](docs/first-light/First-Light.html) with **Download raw file** and open it locally. Choose **Enter campaign → Take command → Follow squad** for the live game or **Inspect scene** for the Blender models, lighting and street collapse.

[Controls, architecture and next steps](docs/first-light/README.md)

![First Light](docs/first-light/Portrait.jpg)

## Vesper Square · standalone engine prototype

[Download Vesper.html](public/Vesper.html) with the GitHub download button and open it in a browser. Try **Explore the city → Cascade** or **Take command**. See the [design, architecture and roadmap](docs/vesper/README.md). Run `npm run vesper` to rebuild this edition.

## Previous edition

The `version-2` branch adds **City of Ash**, a three-operation solo campaign.
The [original game](https://tqfbso.github.io/revolution/) stays on the main branch.
Run `npm ci` and `npm run dev` to play this branch. For static hosting, run
`npm run build` and serve the contents of `dist/` over HTTP.

For a self-contained download run `node tools/standalone.mjs` after building.
Open `dist/Revolution-II.html` in a desktop browser. Multiplayer still needs a network.

Choose **Model gallery** to explore the three city landmarks and replay their collapses.
See the [Revolution II roadmap](docs/V2-ROADMAP.md) for progress and next steps.

## City of Ash

Choose Campaign, then First Light. The clock waits while you choose an opening
reserve or save the full 80. You command red. Win two fronts or destroy the enemy HQ.
Each front starts with opposing columns converging. After the first unit loss of
the round, the side with more ground units in the ring gains a second of control
each second. Ties freeze both clocks. Trucks, aircraft and passengers do not count.

- First Light takes 90 seconds per front. Call reserves with the left panel.
- Flood Tide takes 105 seconds. Repeating the last reserve group costs 40 extra.
- Blackout takes 120 seconds. The last 20 seconds of each minute cut reserve
  income unless you hold a flag outside the active front.

Every other flag adds 0.25 reserve per second up to a bonus of 2. The bank caps
at 150. A new front grants 40 and resets the 14-second deployment cooldown.
Survivors stay where they fought. Bring them forward or leave them guarding flags.

Click the district name to return to the action. Right-click it to move a selection
there. Tab pauses and opens the planning map. Drag from a red group to sketch a
route of up to eight stops, then commit. The slider reviews the last 90 seconds
of known positions. F2 toggles an orbit around your selection or the active front.

The title illustration in `public/dawn.jpg` was generated for this edition.

## Original game modes

The page opens on the main menu: Skirmish leads to the new battle screen (map, armies, time,
weather, powers, opponent). In a skirmish you (red) and the AI (blue) each start with a
headquarters, six trucks and a patrol; the enemy base stays unknown until you scout it. A link
that names a battle skips the menu. URL options: `?ai=recruit`, `?ai=normal`, `?ai=hard` or `?ai=off` (the default is
easy), `?demo=1` to watch the AI play both sides, `?speed=4` to run the game faster,
`?seed=7` a different map, `?scenario=assault` the old attack on a held town (`clash` and
`roam` are stress tests, sized with `?units=6000`), `?map=river` the old river map (the skirmish defaults to the ridge map), `?quality=low` (or `high`) graphics detail, `?shadows=0` no shadows, `?lod=0.5` drop
detail sooner (or `2` to keep it longer), `?renderer=webgl` force the WebGL2 fallback.

## Controls

| Action       | Input                                     |
| ------------ | ----------------------------------------- |
| Select       | Left drag (box), left click, Shift to add |
| Select all   | Ctrl+A                                    |
| Move         | Right click (breaks off any fight)        |
| Attack       | Right click an enemy unit                 |
| Attack-move  | C then click, or Alt + right click        |
| Stop / clear | X / Esc                                   |
| Pan          | WASD, arrow keys, or mouse at screen edge |
| Zoom         | Mouse wheel                               |
| Rotate       | Q / E, or middle-mouse drag               |

## Development

```
npm ci
npm run dev        # local dev server
npm test           # unit tests, including the determinism test
npm run lint && npm run format:check && npm run typecheck
npm run build      # production build in dist/
```

Every merge to `main` runs CI and deploys to GitHub Pages.

## Docs

- [Architecture](docs/ARCHITECTURE.md)
- [Roadmap](docs/ROADMAP.md)
- [Decisions](docs/DECISIONS.md)
