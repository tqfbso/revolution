# Revolution II

The `version-2` branch adds **City of Ash**, a three-operation solo campaign.
The [original game](https://tqfbso.github.io/revolution/) stays on the main branch.
Run `npm ci` and `npm run dev` to play this branch. For static hosting, run
`npm run build` and serve the contents of `dist/` over HTTP.

Choose Campaign, then First Light. You command red. Drag to select a group.
Click a numbered district to find its flag, right-click the number to send
your selection, or Shift + right-click to queue the next district.
Keep ground units there uncontested until the flag changes colour.

- First Light takes 600 points. Each district earns one point per second.
- Flood Tide takes 950 points. The gold district earns four per second and changes every 90 seconds.
- Blackout takes 1,200 points. The gold district earns seven per second and changes every minute.

A tie at the target goes into overtime. Destroying the opposing headquarters
still wins immediately. Victories are marked on this browser. All operations
can be played in any order.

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
