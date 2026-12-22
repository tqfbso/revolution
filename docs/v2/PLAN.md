# Revolution II: milestones

> Superseded on 14 December 2026. Revolution II is now a separate squad-scale game on the branch
> `v2`, with its own plan. What was built from this one is part of Revolution on `main`. Kept as
> a record: don't plan work from it.

Kept in build order. A milestone is done when its "done when" line is true and Fabio has
tried it. `docs/ROADMAP.md` remains the record of Revolution I.

## How this relates to the Revolution I roadmap

Still open there: units only one faction has (M10), save and replay (M11), human
free-for-all, lockstep lobbies ("Later"). Revolution II **deviates on purpose**: Fabio's
must-haves of 12 December 2026 (demolition, graphics, performance, a next level) come
first. Save and resume is taken up in V2-4 because a campaign needs it. Faction-only units,
replays (Fabio, 28 November: leave off for now) and human free-for-all stay parked.

## The rebuild of 12 December 2026

The first preview looked like Revolution I. Fabio asked for the step from Age of Empires
to Age of Empires II, so the order below was set aside for one pass over everything on
screen in the first minute (decision 168): light, streets, building faces, trees, open
country, the camp round each headquarters, battle smoke, the interface. Demolition part
by part (V2-2) went in first. What follows that pass, in order:

- [ ] Fabio's performance test on his Mac (Menu, Performance test) against the v1 numbers
- [ ] Units that read in a fight without glow (dust, tracers, flashes by day)
- [ ] Campaign rules inside the simulation (V2-0), then the rebellion campaign (V2-4)

The milestones below stay as the record of scope; their checkboxes show what is done.

## V2-0 Foundation (in progress)

- [x] Vision and this plan
- [x] City of Ash (three solo operations, reserves, plan map, rewind) and the three landmark
      buildings with their gallery brought in from the prototype branch; the Vesper engine
      is left out
- [ ] Campaign rules moved inside the simulation's world, so they are exact to the bit,
      covered by a golden hash and ready for co-op

Done when: the campaign plays from the menu on the live build and all checks are green.

## V2-1 Performance first

Before anything heavier is drawn, find out where the time goes and take it back.

- [ ] A fixed benchmark: the same five views (city zoomed out, street fight, three
      collapses at once, night with fires, 6,000-unit clash) reporting triangles, draw
      calls and CPU time per frame, plus simulation time per tick in Node
- [ ] The three worst offenders fixed, each with its number before and after
- [ ] A budget written into the benchmark so later milestones fail loudly when they
      overspend

Baseline, 12 December 2026 (main at 437bf9f; software rendering, so triangles and CPU time
count and frame time does not):

- Simulation, 25 minutes of hard computers (`tools/simbench.ts`): city mean 0.82 ms a tick,
  worst 25.5; Kowloon 0.45 and 27.6; four armies 1.35 and 54.3. The mean is cheap; the
  worst ticks are the stutter to remove.
- Drawing, 3,048 units on the ridge (`tools/perfprobe.mjs`): 3.8 to 5.4 million triangles
  close, 4.0 to 5.3 at battle zoom, 2.4 to 3.4 zoomed out. At battle zoom the units are 3.2
  million of that, and one shape alone, the 486-triangle still soldier, is 1.5 million.

Log:

- [x] Still soldiers (80 m and beyond) baked from lean pieces: 222 triangles a man instead
      of 486. Battle zoom 4.05 to 2.88 million triangles (least), 5.31 to 4.37 (with the
      shadow pass); units 3.19 to 2.24 million. Pictures before and after in the project
      files (`revolution-ii/perf/`): no visible change at that distance.

Done when: the benchmark shows a clear gain and Fabio's Mac agrees (frame rate at 3,000 and
4,000 units against his earlier 60 and low 40s).

## V2-2 Demolition

What Revolution I already does (checked in the code on 12 December 2026, and wrongly listed
as missing in the first draft of this plan): a building has one health and a ground floor,
four states, fire that climbs, a pancake when the ground floor goes, a record of where it
was hit that shapes how the ruin is drawn (decision 157), and a block of four floors or more
that falls throws rubble at random into the ring of streets round it, which stops vehicles
until engineers clear it (`spillRubble`).

What is new here. Toughness is not touched: the same damage brings the same building down
in the same time; what changes is which part goes, and what that does.

- [x] Sections in the simulation: the record of where a building was hit is part of the
      game itself (in the world hash). The same lost health is handed out to the up to
      sixteen sections by where the hits landed (`src/sim/sections.ts`), and the client
      draws what the simulation says, so the game and the picture always agree
- [x] Support, first rule: a broken section with nothing left standing beside it follows.
      A building can lose a corner or a whole face and stand
- [ ] Support, second rule: what stands on a section that has gone comes down with it
      (needs storeys the picture can drop one by one; with The look)
- [x] Consequences, first cut: each section that falls takes its share of the squads
      inside (the quarter lost at gutted is now paid part by part), hurts whoever stands in
      the street under it (a quarter of a squad, an eighth of a vehicle, never a kill), and
      off a building of three storeys or more blocks street cells on that side only (35 in
      a hundred of them; the old spill of the whole ring when a block of four storeys or
      more goes down altogether is unchanged)
- [ ] Consequences, the rest: a missing face no longer shelters from that side; rubble is
      cover for men on foot; the AI reads which side of a block is open
- [ ] The look: floors that settle on what stands, open rooms, scorch, dust that drifts
      with the wind, pieces that come to rest instead of passing through each other
- [ ] The three landmarks redone to the art direction and driven by the same rules

Done when: Fabio can shoot one corner off a tall block, watch that corner alone come down
into the street on that side, and see the men in the rest of it fight on.

## V2-3 Graphics

- [ ] Places you can tell apart (Revolution I already has drawn shop fronts, street
      plates, hoardings, bus shelters and named flags): a landmark and a roofline for each
      district, markets and awnings, and orders and reports that use the names
- [ ] Light and materials: a second pass on sun, sky and wet ground; fires that light the
      street; contact shadows
- [ ] Pavement camera: drop to street level and back without losing command
- [ ] The shell: title, briefing and debrief in the glass style

Done when: before and after pictures of the same three streets at three times of day, and
the V2-1 budget still holds.

## V2-4 The rebellion

- [ ] A campaign of linked operations in the invaded country: survivors, civilians who got
      out, power, bridges and depots carry forward and change the next briefing
- [ ] Save and resume (needs the world snapshot from the architecture review)
- [ ] Squads that break and fall back when pinned for long, and rally under a commander
- [ ] Supply you can cut (waiting on Fabio's answer to the gentle two-minute version)
- [ ] The campaign in co-op, with roles

Done when: a campaign can be played over several evenings, alone or with a friend.

## V2-5 Larger battles

- [ ] Map size chosen at start instead of fixed in the code
- [ ] One map at four times today's area, with the V2-1 budget held

Done when: Fabio's Mac holds 60 at the old battle size on the larger map.
