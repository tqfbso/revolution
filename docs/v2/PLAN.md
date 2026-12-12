# Revolution II: milestones

Kept in build order. A milestone is done when its "done when" line is true and Fabio has
tried it. `docs/ROADMAP.md` remains the record of Revolution I.

## How this relates to the Revolution I roadmap

Still open there: units only one faction has (M10), save and replay (M11), human
free-for-all, lockstep lobbies ("Later"). Revolution II **deviates on purpose**: Fabio's
must-haves of 12 December 2026 (demolition, graphics, performance, a next level) come
first. Save and resume is taken up in V2-4 because a campaign needs it. Faction-only units,
replays (Fabio, 28 November: leave off for now) and human free-for-all stay parked.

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

- [ ] Support: every building section knows what carries it; a section with nothing under
      it or beside it comes down, in the simulation, the same on every machine
- [ ] Rubble as ground: a collapse can close a street to vehicles, slow men on foot and give
      cover; engineers clear it; every district keeps a way out (tested)
- [ ] The look: floors that settle on what stands, open rooms, scorch, dust that drifts
      with the wind, pieces that rest on the ground and on each other instead of passing
      through
- [ ] The three landmarks redone to the art direction and driven by the same rules

Done when: a tank can no longer drive through a block that came down, and a half-ruined
building looks like one. Toughness numbers unchanged.

## V2-3 Graphics

- [ ] Places with names: per-district landmarks, lettered fronts, awnings, transit stops,
      markets, rooflines; orders and reports use the names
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
