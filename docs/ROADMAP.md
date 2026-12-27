# Revolution II: roadmap

The current game is the Velna, at `/v2/front/` ([FRONT.md](FRONT.md), decision 012). Fabio reads the
same list as a page: https://claude.ai/artifact/Dhq34o8as2uNgYoSvy2Eu4. When an idea is added, built or
dropped, change both.

## Now (27 December 2026)

Fabio played co-op with a brother on 27 December: it worked, but it was slow and the brother did not
know what to do. Fabio picked two answers, and both leave what is there alone, for comparison. **A
battle for two** (decision 018) is the third choice on the start sheet: a base, an army and a side of
town each, one goal at a time, more units sooner. Built on 27 December, not yet judged by Fabio.
**Version 1 with new graphics** is being built from `main`.

## Before that (24 and 25 December 2026)

Finished and not yet judged by him: the new
UI on version 1's layout, attack drones, the anti-air gun, the howitzer, mines and the mine clearer,
large armies, co-op, and new models for the large base buildings.

Finished on 25 December and not yet judged by him: varied town buildings, which he asked for on 24
December. About 35 makes of house, landmarks, walls and roofs of different materials, and rubble that
matches what fell. They still looked the same to him, so the same day each house got windows, colours,
a ground floor and a yard unlike its neighbour's, and the ground between them allotments, greens and
market squares. And a second map, Strazna: a village round a castle hill in winter, chosen on the
start sheet, alone or with friends. And saving: a match, alone or with friends, saves itself and goes on
another evening from "Continue" on the start sheet. And a campaign of three linked battles (decision 015).
And soldiers and vehicles that move with more weight. And a second playable side, the Rebels, chosen for
oneself and for the computer on the start sheet (decision 017): no tanks, but tunnels, ambushes, petrol
bombs and captured vehicles.

## Next

Proposed by Claude, not confirmed by Fabio.

1. **A battle for two, played by Fabio and family.** Which of the three versions they want to go on
   playing decides what is built next. If it is this one: the same on Strazna, and more goals.
2. **Fabio's full match** with all of the above. What is not fun is fixed first. To watch: the black
   flash on zoom, sharpness after ten minutes, heat on his Mac.
3. **His campaign.** The three battles from start to end, alone or with friends. If they are fun, more
   battles between them; a small raid without a base is the first idea.

## Later (no order, no promise)

- **The world:** street and garden details (Fabio, 14 December); time of day and light weather, never
  heavy rain; better models for the small base posts (forward post, mortar pit, drone post, jammer,
  gun pit, bunker).
- **Units:** supply and rescue robot, heavy bomber drone, cable-guided drones that no jammer stops (all
  three offered to Fabio and not picked); air strikes on call and perhaps helicopters, with a new model.
- **Fuel:** too hard to come by for whoever builds many vehicles (Fabio, 25 December, after playing:
  leave it as it is for now, think about it). Either it is what keeps vehicles rare, or there should be
  a way to earn more of it.
- **Command:** commanders as in version 1 (Fabio, 23 December: leave out for now); more playable
  sides (the Rebels are in; Russia, China and NATO are left).
- **Playing together:** a tougher enemy for more players (Claude's idea); player against player.
- **Sound:** radio that rarely repeats (Fabio, 23 December; costs ElevenLabs credits, so a
  price first).

## Decided against

Commanding squads or companies instead of single units; a pause during a battle; unit limits;
units tinted in team colours when zoomed out; room-by-room building fights; heavy rain.

# Earlier directions

Everything below is the record of games that came before the Velna. It is not a plan: nothing in it
is to be built unless it is also listed above. The first plan was approved by Fabio on 14 December
2026 and reset the next day. The vision is in [VISION.md](VISION.md), the engine call in
[ENGINE.md](ENGINE.md), Three.js features in [THREEJS-AMBITIONS.md](THREEJS-AMBITIONS.md), the rules for
rendering code in [.claude/rules/rendering.md](../.claude/rules/rendering.md), and still older plans
under [archive/](archive/). Revolution I's roadmap is on `main`.

## Before (22 December 2026): companies on a real town

Fabio asked for a true version 2 and chose to command companies on Heartland's map. The first
scene, the bridge at Brodna, he accepted as the base ("this is it"). It is now the full battle, at
`/v2/command/`: six companies a side, an enemy commander, supply by road, reserves (decision 009,
`src/sim/company/` for the rules, `src/command/` for the picture).

In his order: no lag on his Mac, houses at least as good as Heartland's, then how soldiers and
tanks move. Then he plays the full battle. A force that carries over between battles, and co-op,
wait until he has. The squad battle below is neither cancelled nor resumed.

## The reset (15 December 2026): Axis of Advance, battle first

Fabio played the M1 and M2 work and judged it "a building breach game, not strategic
enough". Ten concepts for "Close Combat for modern times" went on a design canvas; he chose
**01 Axis of Advance** as the spine: an operational map of sectors with linked real-time
battles on 1.2 to 2 km maps and a company that carries over from one battle to the next. He
also asked for the battle itself to be reinvented, and approved this design for it:

- You command elements (squads, a weapons team, vehicles, mortars, a drone), never men.
- The battle starts paused: study the ground, deploy, set standing orders, draw the plan
  with go-codes. After Go it never pauses (as in Revolution I).
- Squads are trained: standing orders handle contact, fire discipline, drones, the
  wounded, being pinned and opening range without the player.
- Contact is a process (heard, seen) and starts at 250 to 400 m. Fire suppresses;
  casualties come from men moving in the open, flanks, high explosive and close assault.
- A side loses when its will breaks: element morale (steady, shaken, broken) and side
  morale (steady, wavering, broken), shown as states, never countdowns.
- Modern means seen: drones spot both ways, mortars land 60 to 90 s after the call.

The order of work changes to:

1. **B1 Battle-feel prototype** (now): a 1.2 km grey-box map (fields, hedges, a wood, a
   rise, a farm and three houses, no art pass); a reinforced platoon (three squads, a
   weapons team, an IFV, a mortar section, an ISR drone) against a defending AI platoon;
   the whole loop above end to end. Done when Fabio plays it three times, firefights last
   minutes, the flank wins, and he never wishes he could pause.
2. **B2 Strategic slice**: the operational map (about eight sectors), two 1.2 km maps,
   company against company, three linked battles, survivors and wounded carried over.
3. Then the earlier milestones' remaining work (combined arms, co-op seats, sides, the
   campaign) is re-planned on top of the slice. M1 and M2 below stay as the record of what
   was built; much of it is kept (determinism and CI, line of sight, suppression, wounds and
   morale, sound, co-op lockstep) and the block fight survives as `?game=block`.

### B1 Battle-feel prototype

- [x] Simulation (`src/sim/field/`, decision 007): map, sight and cover, routes, elements
      and their seven verbs (move, rush, sneak, fire, hold, assault, smoke) with queues and
      go-codes, six standing orders with three presets, spotting that takes time, suppression
      first fire, wounds and the medic, element and side morale, mortar missions, drones, the
      IFV and anti-armour, the defending commander (`ai.ts`). Headless runs
      (`npx vite-node tools/fieldrun.ts all 4`): the scripted flank wins three seeds in four
      in 21 to 43 minutes; the scripted frontal walk at the farm loses every time, with about
      twenty of the platoon's 31 men hit. CI checks both (`tests/field.test.ts`).
- [x] The battle on screen: the map in grey box, men and elements, the planning screen and
      Go, element cards, the verb menu, go-code buttons, standing orders panel, route lines with
      exposure, fire support calls, alerts, morale states, the debrief.
- [ ] Fabio's three plays, then balance from what he finds.

## How milestones work

- A milestone is done when its "done when" line is true **and Fabio has played it**.
- Every change is a pull request with all checks green: lint, types, tests, the
  cross-browser determinism check, the build.
- Every visual change carries before and after screenshots at the same fixed views.
- Every milestone ends with numbers (frame time on the benchmark views, simulation time
  per tick, draw calls, triangles, download size) and a short list of things for Fabio
  to try on his Mac.
- The live build is always deployed with its build id in the corner.
- Decisions go in `docs/DECISIONS.md` (a new log for Revolution II, numbered from 001).
- Order is fixed until Fabio changes it. New ideas go into "Later", not into the current
  milestone.

## M0 Vision and engine (this pull request)

- [x] `docs/VISION.md`, `docs/ROADMAP.md`, `docs/ENGINE.md`
- [ ] Fabio's review, and answers to the open questions in the vision

Done when: Fabio approves the three documents.

## M1 Vertical slice: two squads, one city block

The whole game in miniature, built to prove the four technical risks first. It is split
into gated spikes (M1a) and the slice itself (M1b). A spike that fails its gate stops the
milestone and triggers the fallback written in ENGINE.md.

### M1a Spikes (each a pull request, each with a pass or fail gate)

1. **Fresh start.** A clean tree for the new game on its branch: Vite and TypeScript,
   lint rules that guard the simulation, CI with the four-engine determinism job carried
   over from V1, deploy of the preview with the build id overlay, a benchmark page.
   - Gate: an empty scene deploys from a merge and its hash test runs in Node, Chromium,
     Firefox and WebKit.
2. **Rendering.** One city block in grey box with final lighting: sun with shadows,
   ambient occlusion, temporal anti-aliasing, physically based materials, sky light, a
   few hundred props. Fixed benchmark views; the WebGL2 tier runs.
   - Gate: on Fabio's Mac, 60 frames a second at the benchmark views at native or near
     native resolution with shadows and occlusion on, and a written budget per view.
3. **Deterministic simulation.** Worker simulation of 2 squads (about 20 men) with 3D
   positions, multi-storey navigation through the block, line of sight from each man's
   eyes, ballistic rays through walls and windows, and a basic suppression value.
   Ten scripted minutes.
   - Gate: identical hash on every tick in all four engines; mean tick under 2 ms and
     worst tick under 8 ms in Node for 100 men (five times the slice).
4. **Lockstep co-op.** Two browsers over the V1 WebRTC transport, each with one squad,
   orders delayed by a fixed input delay, hash compared every second.
   - Gate: Fabio and a second machine play ten minutes with no desync; orders feel
     responsive (input delay at or under 150 ms on a normal connection).
5. **Destruction.** One building as a structure graph in the simulation: breach a wall
   (mousehole), shoot out a floor slab, drop a section whose supports are gone. The
   client throws pre-fractured pieces with Rapier and settles them into rubble. Rubble
   changes cover, sight and routes in the simulation.
   - Gate: deterministic in four engines; three collapses at once stay inside the
     frame budget on Fabio's Mac; the corner of a building can fall while the rest
     stands and the men in it fight on.
   - Done in the simulation (decision 004): breaches, slabs, collapse in waves, rubble
     that changes cover, sight and routes, checked in four engines by the golden game.
     Try it: `?charges=demo` (three at once), or B then right click to place a charge.
     Frame budget on Fabio's Mac with three collapses: passed (14 December 2026).
     Frame budget measured with `?charges=demo&measure&view=ruin`.
6. **Blender pipeline.** Headless Blender (the `bpy` package) in the container and in CI
   builds from scripts: one soldier (rigged, with CC0 animations retargeted: idle,
   walk, run, crouch, prone, fire, reload, hit, wounded, carried), one building of the
   block with interior, roof and pre-fractured parts, and their levels of detail, all
   exported as compressed glTF.
   - Gate: one command rebuilds both; Fabio rates the soldier readable and believable
     at command, mid and close zoom.
   - Built: `npm run art` (art/soldier.py, art/building.py, tools/art.mjs) rebuilds the
     soldier (1,700 triangles, 17 bones, ten animations) and building A (lod0 14,700
     triangles, lod1 4,900, 1,076 wall fragments) and compresses them with meshopt
     (140 KB and 960 KB). The Art workflow runs it in CI. See them with `?viewer=soldier`
     and `?viewer=building`.

### M1b The slice

- One detailed city block (four to six buildings with interiors and roofs, a street, a
  courtyard, a few cars) in final art for the slice.
  - Built: all six buildings come from `npm run art` (art/building.py), each with its own
    facade, on the simulation's own walls and floors. Every vertex names the wall panel or
    floor cell it belongs to, so the game drops exactly what the fight destroys and shows a
    breached wall with its hole; one draw per material per building. Parked cars are a
    Blender hatchback (art/car.py) instanced per car. `?art=box` shows the grey boxes.
- Two squads: the player's rifle squad (two fireteams: team leader, rifleman, machine
  gunner, AT gunner, marksman or rifleman, medic with the squad leader) against an AI
  squad defending the block.
- Orders: move, move fast, sneak, hold, suppress an area or a window, assault, stack and
  clear a room, breach a wall, go to the roof, fall back, use smoke.
  - Built: 1, 2, 3 pick fireteam A, B or the squad; right click moves (double: fast, alt:
    sneak); H hold, F suppress, T assault, C clear room (grenade first), B breach (the AT
    gunner plants a charge and gets back), R roof, G fall back, X smoke. Combat model
    (decision 006): wounds that bleed, buddy aid and the medic, morale, magazines.
- Combat model: suppression, morale (steady, shaken, pinned, broken), wounds (walking,
  down, dead) with buddy aid and the medic, ammunition per man.
- AI squad: defends in depth, suppresses before moving, falls back room by room,
  counter-attacks a breach.
  - Built (`src/sim/ai.ts`): the building is a ladder of positions from the front windows
    back; a pressed fireteam falls back two rungs after the other opens covering fire; an
    enemy inside is counter-attacked with a grenade by the fireteam not in contact. It runs
    in the simulation and gives the same commands a player does. `?watch` plays a scripted
    assault against it.
- Readability layer: unit cards, ground marks, order lines, suppression and morale shown
  without glow.
  - Built: cards down the left (job, wounds bar, state, rounds; click a title to select
    the fireteam), a ring under each of your men coloured by state, a mark under each enemy
    in your men's sights, route lines for the selected men, fire lines to a suppressed point.
  - Built (after Fabio's playtest, 14 December 2026, "I lost the soldiers inside"): a
    building with your men inside is cut 1.4 m over their floor so you look into the
    rooms; Z or Page Down cuts every building a floor lower, shift Z or Page Up goes back
    up to the automatic cut (also the arrows at the bottom right); wall between the camera
    and your men inside is dithered away around the line of sight; any part of your men
    still behind something shows as a flat sand silhouette. Clicks pass through what is
    cut. Before and after: `m1/cutaway/` in the project files.
- Persistent rubble, bodies, scorch and wrecks.
- A start screen, one mission, a short debrief (casualties, time, rooms cleared).
  - Built: solo games open on the briefing for "Take the block" (the simulation waits
    behind it). The mission ends when no enemy can fight on (dead, down or broken) or none
    of your men can; the debrief gives time, your killed, down and treated, the enemy's
    killed, down and broken, and rooms cleared (two per floor, either side of the
    partition). Developer views (`?cam`, `?view`, `?skip`, `?charges`, `?play`) skip it.

Done when: Fabio can take the block from a defended AI squad in 15 to 25 minutes on the
live link, the fight feels like fire and manoeuvre rather than an RTS blob, the block
looks better than anything in Revolution I at close zoom, and the M1a budgets still
hold. Screenshots and a short recording come with it.

## M2 The squad fights like a squad

Fabio accepted M1 on 14 December 2026 and asked for three things first (they lead M2):

- Motion design: men respond to an order at once and move like men, not like a lagging
  game piece. Straight routes, feet that match the ground speed, quick blends and turns,
  then root motion, starts and stops, and turning on the spot.
  - Built (step 1): the whole squad's routes are planned in the tick the order arrives
    (an A\* work budget per tick instead of one man a tick), routes are pulled straight
    between corners, and each walk, run or sneak plays at the man's real speed.
  - Built (step 2): firing. A still man in a fight shoulders the rifle by arm IK (stock
    at the shoulder, barrel toward his target, left hand under the handguard), standing
    or crouched; it comes up and goes down smoothly instead of swapping clips each
    round, each shot kicks the rifle back and the muzzle up, and a crouched man stays
    down to reload. ?viewer=fire loops four men firing for judging it.
- Firefights with pace: spotting takes time, the first contact is an exchange of fire
  and suppression, men go to cover and return fire, accuracy falls under fire and over
  distance, and a fight lasts minutes, not seconds. Close Combat and Company of Heroes
  pacing, not a shooter's.
  - Built (step 1): a man has to watch an enemy before he opens fire (longer far off and
    when the enemy keeps low, shorter when the enemy fires or moves, halved when a mate
    already engages him); his first rounds go wide and his aim settles over three
    seconds; moving targets are harder to hit; rounds coming in are answered with fire
    back at where they came from; suppressed men fire less; a hit wounds more often than
    it kills; men in the open under fire get down. 100 men over ten minutes: 601 rounds
    and 67 hits before, 2,784 rounds and 99 hits after.
  - Built (step 2): fire discipline, no man fires with a mate near his line of fire (a
    quarter of all hits in an assault were on the shooter's own side; now about one in
    forty); the wounded bleed half as fast, so the fight's casualties are not still dying
    after it. A man in the open under fire, or walking into it, runs to the nearest cover he
    can reach within 6 m, low cover he can fire over first. The defending commander learns
    where incoming fire comes from and turns the fireteam not in contact to the windows on
    a threatened side.
  - Next: slower, less one-sided room clearing (the scripted assault is still decided
    inside a minute once the attackers are in the building).
- Sound: rifle and machine gun reports with distance (crack and thump, echo off the
  buildings), impacts, suppression cracks overhead, grenades and charges, callouts by the
  men (contact, reloading, man down), and a quiet city ambience. Mixed so the fight reads
  by ear.
  - Built (step 1): every shot, impact, grenade, charge and collapse is heard from where the
    camera looks, by weapon (rifle, machine gun, marksman), quieter, duller and later with
    distance (sound at 343 m/s), with a short street echo; rounds passing close crack
    overhead; men changing magazines nearby are heard; wind under it all. All built in code
    (src/client/audio.ts), no files to load; M mutes.
  - Built (step 2): the ElevenLabs takes (10 sounds, about 83 credits, one take each, raw in
    assets/audio/elevenlabs/) replace the built ones as they load, trimmed and levelled by
    tools/sfx.py: rifle, machine gun, marksman, a far report for shots past 70 m, crack,
    impact, grenade (and charges, pitched down), collapse, reload, and a looping city bed.
  - Built (step 3): a more real mix after Fabio's playtest. Each round gets its own pitch
    and tone, so a burst from one take does not repeat note for note; rounds in one tick
    go off spread over it instead of on a 20 Hz grid; a low thump under shots within 40 m
    (the weapon's body); a two-second street echo (early slaps off near walls, later duller
    echoes down the block, a wash that darkens) whose level falls far slower than the
    shot's, so a far fight is mostly echo. tools/sounddemo.mjs renders the game's own mix
    to a WAV offline.
  - Next: callouts by the men (contact, reloading, man down, grenade).

- A full round (Fabio, 14 December 2026: "we probably need to advance to a full round to
  understand the dynamics"): a 20 to 30 minute mission with objectives, a platoon of three
  squads, an enemy that reinforces and counter-attacks, a score and a debrief, and clearer
  combat feedback.
  - Built (step 1): "Hold the crossroads", judged in the simulation (src/sim/mission.ts).
    Your platoon starts out of sight in the south-west; enemy squads hold A and C, a reserve
    waits in B. A building is taken after ten seconds with your men in it and no enemy able
    to fight; the reserve sallies at the first one taken; once both are yours, two fresh
    squads counter-attack from the south and east, a third three minutes later; hold six
    minutes. Lost if the platoon is out of the fight, both buildings are retaken, or the
    assault takes over 22 minutes. The attacking enemy (src/sim/raid.ts) comes up to a start
    line, smokes, suppresses the windows, assaults the wall and clears floor by floor.
    Platoon selection (1 2 3 squads, again for fireteams, 4 platoon), folded squad cards,
    an objectives bar with time left and enemies still inside, news lines, a scored
    debrief. ?battle keeps the one-squad fight.
  - Built (step 2): readability. Tracers coloured by side; an enemy who fires at your men
    is marked for 4 s with a line to the man he shot at; tags over your men (hit, down,
    pinned, broken, under fire); news when a man goes down or a fireteam is pinned.
  - Built (step 3): first balance pass, from headless runs of a scripted platoon. The
    reserve sat in E and shot the platoon across the courtyard at 75 m before it reached
    anything, so it now waits in B looking north. A garrison down to its last two men,
    with three of yours inside, pulls out for the north edge instead of stalling the
    assault from an upper floor.
  - Next: Fabio plays it. Open questions: close-quarters lethality (scripted attackers lose
    half their men clearing a building), whether 22 minutes and a 6 minute hold feel right.
- Fireteam behaviours without orders: bounding overwatch, peeling back, covering a
  moving team, returning fire, finding the nearest cover with a line to the threat.
- Full room clearing: stacking, entry, grenades, clearing corners, holding a room.
- Platoon HQ; radio and the cost of losing it.
- Enemy platoon AI: a commander that plans with sectors, reserves and counter-attacks.
- A headless AI-versus-AI test that runs hundreds of fights in CI and reports outcomes.

Done when: a platoon against a platoon over a few blocks plays out believably with no
micro-management, and the AI test shows no degenerate tactic winning.

## M3 Combined arms in small doses

- One IFV and one tank, with crews, a turret, armour by facing, mounting and
  dismounting, and their fear of the AT gunner.
- ATGM teams; RPGs; mortar section on call with spotting.
- Drones: an ISR quadcopter that spots for mortars; FPV strike drones; jamming and
  shooting drones down.
- Vehicles and drones in the structure model: a missile through a wall, a vehicle
  pushing through a fence or a weak wall.

Done when: one vehicle changes how a fight is played, and losing it hurts.

## M4 Co-op for two to four

- Lobby from a link, each player with his own platoon or detachment, shared markers,
  pings and map.
- Join in progress is out; reconnect after a dropped connection is in.
- The AI scales with the number of players.

Done when: four players finish a mission together over the internet with no desync.

## M5 Four sides and a district

- Russia, Rebels, NATO and China: uniforms, kit, weapons, vehicles, drones and doctrine
  differences that matter.
- A district map of several blocks, with parks, a main road, a market, a canal or rail
  line.
- Time of day (dawn, day, dusk, night with night vision) and subtle weather.

Done when: each side plays differently and the district holds the frame budget.

## M6 The rebellion

- A linked campaign of missions telling the rising against the invasion. Survivors,
  wounded, kit and the state of the city carry from one mission to the next.
- Save and resume (orders list plus snapshots, possible because the simulation is
  deterministic).
- Campaign playable in co-op.

Done when: the campaign can be played over several evenings, alone or with friends.

## M7 Release polish

- Options, key binding, accessibility of text and colour, tutorial mission, audio pass.
- Performance pass on lower-end machines and the WebGL2 tier.

## Later (not scheduled)

- Competitive multiplayer.
- A mission editor.
- Larger battles than a reinforced company.
