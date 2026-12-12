# Clock Square development notes

## Design

One decision should be visible at both camera heights. For instance, an early supply payment at the hotel delays its collapse. The families outside gain time to escape. That decision affects the budget for another squad. The same family, squad, building and timer persist as you zoom.

This is one compact encounter with a fixed opening. There is no separate model viewer, campaign or multiplayer mode in Meridian.

## Architecture

- `district.js` owns a seeded simulation at 30 ticks per second. It manages morale, recovery, influence, reinforcements and the opponent's reassessment of sites. It floods a one-metre navigation grid from each destination, smooths paths and invalidates cached routes when a frontage falls. The renderer consumes events.
- `architecture.js`, `avenue.js` and `studio.js` construct the block in metres. Procedural materials, signs, foliage, shops, vehicles and street furniture are generated locally. Three.js is the graphics dependency.
- `characters.py` extends our earlier custom Blender figure source. It produces two detail levels each for a civilian and a uniformed character. `people.js` assembles weighted joints, solves a gait and supplies the same pose matrices to the colour and shadow passes. Run `blender -b --factory-startup -t 2 -P meridian/characters.py` from the repository root to regenerate the four mesh files. The game does not run Blender.
- `effects.js` handles fragments, smoke, dust, cloth and impact marks. Damage is assessed at intervals during nearby clashes. Floor collapse follows an authored sequence with moving slabs and bouncing debris. Simulation costs and navigation use a persistent blocked area. Individual fragments have no collision effect on units.
- `weather.js` changes the lighting and rain as the match progresses and adds a lower-resolution mirrored street render near the ground. Weather is visual. The cars and tram are stationary.
- `interface.js` handles selection, orders, projected markers, camera input and synthesized sounds. `main.js` connects it to the world. The build uses Vite and embeds all the assets. No code from the previous gameplay engines is imported.

## Verification

Run these from the repository root.

```sh
npm run build
npm run test:meridian
npx playwright install chromium webkit
npm run verify:meridian
BROWSER=webkit npm run verify:meridian
```

The WebKit check opens the HTML from disk. The Chromium check serves the same bytes through an offline Playwright route. Both exercise supply spending, the briefing, site orders, time, follow and pause. The silent walkthrough uses fixed animation-frame timestamps at 12 fps and switches to 2× game speed after returning to command. It shows gameplay and does not measure live performance.

## Next steps

- [ ] Profile frame times, peak memory and battery cost on Apple silicon Safari and Chrome. Compare mirror resolution and shadow-map quality.
- [ ] Improve individual spacing through doorways, ground contact on curbs, garrison transitions and camera collision. Squad centres currently drive pathfinding. Occupants hold a ground-floor position with a cutaway.
- [ ] Extend civilian behaviour with shelter choices, moving traffic and exits that respond to congestion.
- [ ] Replace periodic damage and authored floor motion with local structural stress and support loss. Feed rubble contours into the navigation grid.
- [ ] Playtest the three sites, income, rescue choice and opponent responses with several people. Review how often the same opening wins.
- [ ] Expand only after the encounter works at street level and command height. Carry district damage and civilian outcomes into the next operation.
