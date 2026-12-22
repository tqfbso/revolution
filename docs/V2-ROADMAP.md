# City of Ash and landmarks: work log from the prototype

> Superseded on 14 December 2026. Revolution II is now a separate squad-scale game on the branch
> `v2`, with its own plan. What was built from this one is part of Revolution on `main`. Kept as
> a record: don't plan work from it.

Written on the prototype branch, 12 December 2026. The open items below were folded into milestones V2-2 to V2-4 of [docs/v2/PLAN.md](v2/PLAN.md).

## City of Ash

- [x] Give each operation a contested opening and require a unit loss before front control can score. First Light is the regression case for a bloodless district victory.
- [x] Build Meridian Exchange, Union Terminal and Pearl Hotel in [Blender](../art/City.blend). Fit all three to existing footprints in Central City, Old Town and Kowloon.
- [x] Make 2,402 individual parts respond to local damage. Release glass, roof panels and facade sections in stages. Support a vertical collapse and an outward fall.
- [x] Add a shared pool of small fragments to ordinary breaches and collapses. They bounce on the terrain, raise dust on hard impacts and expire after 18 seconds. The pool holds 160 or 600 fragments depending on quality.
- [x] Add **Model gallery** to the main menu. Drag to rotate, switch collapse styles and scrub seven seconds of motion. The gallery uses the same model geometry and animation code as a match.

The simulation still owns building damage, visibility and movement. The larger pieces follow timed trajectories and settle on a common foundation. They can overlap or pass through one another. Small fragments sample the terrain. Neither adds a pathfinding obstacle. The gallery stages its own damage sequence.

## Next work, in order

1. [ ] **Make partially ruined buildings believable.** Group connected floors, frames and balconies by support. Catch falling pieces on surviving slabs. Releasing one corner of the hotel should leave the opposite balconies attached, with no floating window frames. Test both collapse styles at low and high detail.
2. [ ] **Let the player read the aftermath.** Add exposed rooms, scorch marks, wind-driven dust, local lighting from fires and contact shadows. Check the same street at sunrise, in rain and during a blackout. Unit silhouettes and selection rings must stay legible.
3. [ ] **Give damage consequences.** Prototype deterministic road closures, alternate evacuation routes and clearance orders. Preview the affected route on the planning map. Compare replay hashes across machines and verify every district still has a usable exit.
4. [ ] **Carry choices into the next operation.** Track rescued residents, working infrastructure and available reserves. Show the cost or benefit at the next briefing. Test two different outcomes, reload a save and verify that a new campaign starts clean.
5. [ ] **Expand the art library.** Add civilian buses, trams, street markets and district-specific rooflines. Give each map a distinctive skyline at command zoom. Check model scale against pedestrians and entrances.
6. [ ] **Retest the opening and the endgame.** Run every operation with idle, defensive and aggressive play. Record first contact, time to the first contested front, casualties, evacuation outcomes and victory cause. Investigate any control win with no combat.
7. [ ] **Profile and ship.** Record frame times, memory and draw calls during three simultaneous collapses on integrated graphics and mobile hardware. Test WebGPU, WebGL fallback, touch controls and the offline file. Verify the release link from a separate device before sharing.

## Reproduction

From the repository root, use `blender -b --factory-startup -t 2 --python art/landmarks.py` to regenerate both the Blender file and the compact geometry in `src/client/landmarks.json`. Save hand edits separately before regenerating.

Run `npx vitest run tests/landmarks.test.ts` for placement, geometry, timing and debris tests. Run `npm test` for the full suite. Use `npm run build` followed by `node tools/standalone.mjs` for the single-file game.
