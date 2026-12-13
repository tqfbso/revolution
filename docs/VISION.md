# Revolution II: vision

Status: draft for Fabio's review, 14 December 2026 (Melbourne). Nothing gets built until
this and [ROADMAP.md](ROADMAP.md) are approved. The engine call is in [ENGINE.md](ENGINE.md).

Revolution II is a new game, not a sequel to Revolution I's rules. Revolution I is a
browser RTS of thousands of units, an economy and base building. Revolution II is a
squad-scale tactical simulation: fewer men, each one a person with eyes, a weapon, a load
of ammunition, a state of mind and a body that can be hurt. Code from Revolution I is
reused only where it truly fits (see "What we take from Revolution I").

## The game in one paragraph

You command a platoon in a city at war. A foreign army has invaded a small country, its
government has fallen, and a rebellion is rising in the streets. Your men fight as real
fireteams: a team leader, riflemen, a machine gunner, an anti-tank gunner, a marksman, a
medic. You give intent ("take that corner building", "suppress the third floor windows",
"blow a hole through this wall"), and they carry it out the way trained soldiers do,
covering each other, bounding, ducking when the rounds come close, dragging the wounded
into cover. Buildings are real places with rooms, stairs and roofs, and they come apart
when you hit them. A drone overhead, a missile team on a rooftop and a single fighting
vehicle change everything. Up to four friends can play together against a smart enemy.

## Setting and sides (original IP)

Present day. Four sides, all original fiction built on real-world kit and doctrine:

| Side   | Role in the story                                   | Character                                                      |
| ------ | --------------------------------------------------- | -------------------------------------------------------------- |
| Russia | The invader                                         | Mass, artillery, armour, EW, drones in numbers                 |
| Rebels | The rising: soldiers who deserted, police, citizens | Few heavy weapons, know the streets, improvised kit, civilians |
| NATO   | Advisers, then intervention                         | Small, precise, superb optics and comms, ISR, scarce armour    |
| China  | Patron of one side, or a third interest             | Modern kit in volume, disciplined, strong drones               |

The invaded country, its capital and the city of the first missions get invented names
(open question 1). No real people, units, logos or insignia. No real current conflict is
depicted by name.

## Scale

- **Single player:** one platoon (three rifle squads of two fireteams, a platoon HQ with
  leader, radio operator and medic, and an attached weapons team): about 35 to 45 men,
  plus at most one or two vehicles.
- **Co-op:** each player commands a platoon or a detachment; four players together field
  a reinforced company. The enemy is the computer.
- **Battlefield:** one city block for the slice, growing to a district of a few blocks
  (roughly 300 m to 1 km across) for full missions.
- **Time:** missions of 20 to 60 minutes. Every man counts, so losses are felt.

This is roughly a tenth of Revolution I's unit count and a hundred times its detail per
man. Every technical budget follows from that trade.

## Pillars

Each pillar says what the player feels and what the simulation must do to make it true.

### 1. Real fireteams

- Every soldier is an individual with a role, a weapon, a loadout and a position in his
  team. Teams and squads hold formations that make sense (wedge, file, line, stacked at a
  door) and keep sectors of fire.
- Orders go to a squad or a team, not to one man. Men pick their own spot within the
  order: behind the low wall, at the window, prone in the rubble.
- Fire and manoeuvre is how ground is taken: one element suppresses, the other moves.
  The player can order it in one command; the squad works out who does what.

### 2. Suppression, morale, wounds and ammunition

- **Suppression:** rounds passing close (not only hits) push a man down, slow him, spoil
  his aim, and at the extreme pin him. Machine guns and volume of fire matter more than
  accuracy against men in cover. This is the heart of the combat model.
- **Morale:** a squad that loses its leader, takes casualties, is flanked or pinned too
  long can falter, fall back or break. Leaders, a radio link and a nearby friendly
  vehicle hold men together.
- **Wounds:** hits land on parts of the body and armour. Men are wounded far more often
  than killed outright: walking wounded, down and needing aid, or dead. Medics and
  buddies stabilise and drag; casualties are evacuated. No gore: wounds read through
  posture, a dressing and the man's state, never through blood and dismemberment.
- **Ammunition:** each man carries magazines, the gunner belts, the AT gunner a few
  rounds. Sustained fire costs. Resupply comes from a vehicle, a cache or the dead.

### 3. Ground and line of sight

- Line of sight is computed from each man's eyes to each target through real geometry:
  walls, windows, smoke, foliage, rubble, the curve of the ground.
- Cover is physical. A brick wall stops rifle rounds, a plaster wall does not, a car
  body only seems to. Concealment (bushes, darkness, smoke) and cover are different.
- High ground and upper floors see further and are harder to hit back at, until a
  missile comes through the window.

### 4. The city as the battlefield

- Buildings have interiors: rooms, corridors, stairs, doors, windows and a roof. Men
  move room by room, stack at doors, clear corners, and hold windows.
- **Mouseholes:** engineers or any soldier with a charge can blow a hole through a wall
  and move between houses without crossing the street.
- **Rooftops** are positions: snipers, missile teams, drone launch points, and a way
  across a block.
- Civilians are present in the slice as a stake and a constraint, not as targets.

### 5. Heavy, believable destruction

- Walls breach, floors fail, facades peel, a building with its supports gone comes
  down. What falls depends on what held it up.
- Destruction is gameplay: a breach is a new door, a collapsed floor kills and blocks,
  rubble is cover and a new route, dust blinds for a while.
- Wrecks, rubble, craters and bodies stay for the whole mission. The street at the end
  of a fight looks like a street that was fought over.

### 6. The modern battlefield in small doses

- **Drones:** small ISR drones that spot for mortars, and FPV strike drones that hunt
  vehicles and men in the open. Both can be jammed or shot down.
- **ATGM and RPG** teams that make armour cautious.
- **Mortars** on call, slow and deadly against men who stand still in the open.
- **Vehicles are rare and precious:** one IFV or tank changes a fight and is lost to one
  bad decision.

### 7. Co-op for two to four

- Friends share one battle in a browser, from a link, with no install.
- Each player owns his own men; a shared map, markers and pings make coordination easy.
- The game is fair on a normal home connection: orders, not state, cross the network.

### 8. An enemy that fights smart

- The AI uses the same rules as the player and sees only what its men see.
- It suppresses before it moves, flanks, uses smoke, falls back when it is losing,
  counter-attacks, ambushes from upper floors, and does not walk men across open ground
  under a machine gun.
- It is a player that issues orders through the same channel as a human, so it can be
  tested by playing it against itself thousands of times without a browser.

## Art direction

Grounded realism with a readability layer.

- **Look:** worn, physically based materials; a muted palette (concrete, brick, rust,
  faded paint, olive, tan); realistic proportions; believable modern kit. Daylight first,
  dusk and night later.
- **Readability without glow:** no outline glow, no rim light, no neon, no tilt-shift
  blur. The player reads the battle through unit cards, small ground marks under
  selected men, clean order lines, a restrained palette per side, and symbols that
  appear only when the camera is far out.
- **Weather:** subtle. Light rain, wet streets, haze, dust. Never heavy rain sheets or
  camera shake: Fabio found heavy rain dizzying.
- **Persistence:** bodies, wrecks, rubble, scorch and craters stay.
- **No gore, no science fiction.**
- **References:** Company of Heroes (readability, destruction feel), World in Conflict
  (drama of the strike), WARNO (sober realism and UI), Close Combat (morale and
  suppression), Men of War (per-soldier detail and inventory), Ground Branch (kit and
  room clearing).
- **Platform target:** the best picture possible in a browser on Fabio's Mac (Apple
  silicon, WebGPU). Other machines get a scaled-down tier.

## How assets are made

- Models are authored in Blender, driven by Python and run headless, so every asset can
  be rebuilt from a script in the repository. Sources live in the repository.
- Export is glTF with levels of detail, compressed geometry and compressed textures.
- Textures and animations may come from CC0 sources (for example Poly Haven, ambientCG,
  Quaternius). Every outside asset is listed in `CREDITS.md` with its licence.

## What we take from Revolution I

Revolution I proved a lot that Revolution II should not relearn. Taken forward, adapted:

- **Determinism discipline:** integer fixed-point maths, a seeded generator held in the
  world, a lint rule that bans non-deterministic maths in the simulation, golden state
  hashes, and the CI job that plays the same game in Node, Chromium, Firefox and WebKit
  and demands identical hashes (`tools/crossbrowser.mjs`). This is the hardest-won thing
  in the repository.
- **Simulation in a Web Worker** with snapshots transferred as typed arrays, and commands
  as the only input to the simulation.
- **Co-op transport:** the WebRTC star with the host's simulation as the clock and
  periodic hash checks (`src/client/net.ts`).
- **The AI as a player outside the simulation**, and headless AI-versus-AI tools to test
  balance and behaviour in seconds.
- **The frame governor and the on-device performance test**, because the cloud cannot
  measure a graphics card and Fabio's Mac is the truth.
- **The delivery pipeline:** CI on every pull request, deploy on every merge, the build
  id in the corner, the content security policy.
- **The decisions log** as the memory of why things are the way they are.

## What we leave behind, and why

- **Economy, base building, resource trucks, technology:** not this game.
- **Units as squad blobs with one health bar:** every man is now his own entity.
- **Models made of boxes and lofts in code:** they plateaued. Fabio named the soldiers
  the weakest thing on screen several times. Revolution II models are authored in
  Blender with real rigs and animation.
- **A 4 m grid for movement, a 2D heightfield world and per-cell fog:** a squad game with
  interiors needs multi-storey navigation, 3D line of sight and one visibility system
  shared by the fight and the picture.
- **Destruction as a health bar plus a picture:** Revolution I's buildings were added
  structure late (decisions 157 and V2-2). Revolution II models structure in the
  simulation from the first day.
- **Scope churn:** the first Revolution II attempts (City of Ash, Vesper Square,
  Meridian, then the reworked v2 RTS) changed direction four times in three days. This
  document exists so the direction is fixed before code is written, and the first
  milestone is one block done properly instead of a breadth of half-features.

## What this game is not

- Not an RTS with an economy. Not a battle of thousands.
- Not a first-person shooter. The camera can go low and close, but you command.
- Not competitive multiplayer at launch. Co-op against the AI comes first.
- Not mobile. Desktop browsers, best on a Mac with WebGPU.

## Open questions for Fabio

1. Names: the invaded country, its capital and the city of the first missions.
2. Which side does the player command first? Proposal: the Rebels for the story, with a
   NATO-advised unit as the first playable platoon because its kit is easiest to read.
3. A tactical pause in single player (Close Combat and Men of War style)? Proposal: yes in
   single player, and a slow-motion vote in co-op.
4. How close should the camera go? Proposal: from a high command view down to roughly
   ten metres behind a man, never first person.
5. Mission structure: standalone battles first, a linked campaign of the rebellion later
   (see ROADMAP M6).
