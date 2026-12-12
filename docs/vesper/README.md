# Vesper Square

12 December 2026 · Revolution II · Branch `revolution-ii/block`

[Download the self-contained game](../../public/Vesper.html) with GitHub's download button, then open it in Safari or Chrome. [View the silent gameplay capture](Vesper.mp4).

![Vesper Square at sunset](Vesper.jpg)

## Design

This is an independent one-block prototype. The aim is to recognise the same street from a tram window and from the command camera. The Astor's red vertical sign, Central Post clock, striped hotel awnings and market beside the fountain mark the four corners. The palette puts warm limestone and amber glazing against cool slate and wet asphalt. Everything is drawn in code, including the buildings, articulated walkers, vehicles, type on the storefronts, weather and materials. Lettering uses local system fonts.

Choose **Explore the city** and try **Cascade**. Two failures on either side of a shared wall can bring down the intervening section. Restore the square, use Fracture on a particular floor and compare the result. Try Street view and switch Sunset to Rain. Drag to orbit, Shift-drag to pan, scroll or pinch to zoom. H hides the interface.

Choose **Take command** for the single-player encounter. Red and blue both deploy three crews to the same stops. Tap a crew and then a stop, or use 1–3 to select a crew. Space pauses for orders. A rally lasts seven seconds and recharges in 25. A depleted crew returns after regrouping.

- Capture a stop by outnumbering the opposition inside its ring. No scoring before first contact.
- Maintain a local majority at two owned stops to earn a second per second. The timer stops when control is disputed.
- Tram 07 crosses the map every 45 seconds. Each stop earns five bonus seconds if its owner still outnumbers the opposition as the tram passes.
- Reach 45 seconds first or lead after three minutes. A tie at the time limit is a draw.
- Three player-triggered failures and recurring district damage can slow movement. Residents flee along the sidewalks. Their evacuation count appears in the debrief and does not affect the winner.

## Architecture

The standalone file has no network requests, package imports or game runtime dependencies. It runs entirely on the device. The old game and City of Ash run separately. This prototype has no multiplayer, save migration or campaign map.

- **Renderer.** WebGL 2 instancing batches procedural prisms and foliage by geometry. Each object references a parent matrix in a floating-point texture. Moving a floor moves its attached geometry. A light-space depth pass casts shadows. Rain adds a reflected scene at half resolution. A final screen pass adds bloom, focus falloff and grain. Eco lowers the pixel count after sustained slow frames.
- **City.** Four interactive buildings comprise 65 logical sections. The surrounding streets are scenery. Local facade and slab transforms separate falling walls from settling floors. The model approximates support using neighbours and vertical impact. Pieces can overlap and slabs compress into the rubble. The 360 small fragments are cosmetic. Damage markers slow nearby crews and residents. Individual chunks do not block paths.
- **Simulation.** Fixed 60 Hz updates, with catch-up capped at 150 ms per frame. This favours playability on slower devices and can stretch match time. Crews follow street waypoints. The computer reevaluates assignments every 16 seconds. The tram and regular majority scoring share a contact gate.
- **Presentation.** HTML controls sit over the WebGL canvas. A second canvas draws status rings, particles and rain. The optional Cascade camera triggers the same section failures as a manual click. The MP4 samples the engine at eight frames per simulated second. It is a preview of the scene, not a hardware benchmark.

## Build and validation

Use Node 22 or later from the repository root. The game build uses the Node standard library.

```sh
npm run vesper
npm run check:vesper
```

Edit `block/vesper.js`, `block/index.html` or `block/style.css`, then rebuild. The builder writes identical copies to `dist/Vesper.html` and `public/Vesper.html`. The public copy also ships at `/Vesper.html` in this branch's Vite build.

The model check covers cascading support loss, resetting damage, first contact, tram scoring, evacuation and 30 seeded strategy trials. Those trials isolate the contest logic from visual effects. They do not estimate the odds of a human player winning.

The optional browser checks use the repository's Playwright dev dependency. They load the compiled page offline, exercise real interface events, check the WebGL error state and resize to a phone viewport.

```sh
npm ci
npx playwright install chromium webkit
node block/browser.mjs
node block/browser.mjs webkit
```

## Next steps

- [x] Deliver one self-contained city block, two ways to play, an original renderer and a repeatable collapse.
- [x] Verify engagement and compare unattended, two-stop and single-stop strategies.
- [ ] **Mac gate.** Record median and 95th-percentile frame times for camera movement, Cascade and rain at Retina resolution on Safari and Chrome. Verify trackpad gestures and thermal performance after ten minutes. Check the download directly from Finder.
- [ ] **Street detail.** Replace the most visible hard edges with bevels, vary the shop interiors, add moving tram doors and refine gait, turning and traffic separation. Check the same corner at both camera heights.
- [ ] **Structural continuity.** Introduce lateral braces, non-overlapping rubble piles, utility outages and sustained fires. Test a surviving upper storey after a partial collapse.
- [ ] **Consequences.** Let crews open evacuation corridors and clear road closures. Show the route before committing a crew. Carry resident and transit outcomes into a second encounter.
- [ ] **Scale gate.** After reviewing the block on Mac, profile four blocks with distant geometry simplified. Keep the stable City of Ash branch available until the rewrite supports a full operation.
