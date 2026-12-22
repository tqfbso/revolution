# Revolution II: vision

> Superseded on 14 December 2026. Revolution II is now a separate squad-scale game on the branch
> `v2`, with its own plan. What was built from this one is part of Revolution on `main`. Kept as
> a record: don't plan work from it.

Decided by Fabio on 12 December 2026: Revolution II is built on the Revolution I engine, by
one builder, through pull requests. A separate from-scratch engine ("Vesper Square") was
tried on the branch `revolution-ii/block` and dropped; the audit is in the project files
(`revolution-ii/audit.md`). Its good ideas are listed below and are rebuilt inside this game.

## What must be better than Revolution I

1. **Demolition.** Buildings that come down the way structures do: what holds a floor up
   decides what falls, part by part, and the men inside and the street below pay for it.
   Toughness is not touched (Fabio: "perfect now"); the look and the consequences are.
2. **Graphics.** Cities with places you can name. Light, materials and weather that read as
   a real street. Nothing that glows, no rim light, no miniature blur.
3. **Performance.** Smoother at the same battle size, and the same smoothness at a larger
   one. Measured before and after every milestone, confirmed on Fabio's Mac.
4. **The next level.** A campaign that tells the rebellion: a country invaded, a people that
   fights back, battles whose outcome carries into the next one.

## What does not change

- The pillars in `docs/ROADMAP.md`: huge battles, infantry and drones cheap, tanks scarce,
  cities as fortresses, strategic command, co-op with roles.
- Art direction: grounded realism, worn materials, muted palette, realistic proportions,
  subtle rain, bodies and wrecks that stay, no gore, no science fiction.
- One simulation, exact to the bit on every machine. Every rule that changes a battle lives
  in the simulation and is covered by the golden hashes.
- Nothing to download: models and textures are built in code or from CC0 sources.

## Ideas kept from the dropped prototype

- A street you recognise: landmark corners, lettered shop fronts, awnings, transit stops.
- Failure by support: break what carries a section and the section comes down.
- A camera that can drop to the pavement.
- A polished shell: title, briefing, debrief.
- Civilians as a stake: how many got out is part of the result.

## How the work is done

- Every change is a pull request with the full checks green (lint, types, tests, the
  cross-browser determinism check, the build).
- Every visual pull request carries before and after pictures at command zoom and close.
- Every milestone ends with numbers: simulation time per tick, triangles and draw calls in
  the fixed test views, and a short list for Fabio to try on his Mac.
