# Revolution II decisions

Choices that would be expensive to reverse. Newest last. To change one, add an entry that
supersedes it. Revolution I's log is kept in [archive/rev1/DECISIONS.md](archive/rev1/DECISIONS.md).

## 001 A clean tree for the new game (M1 spike 1, 14 December 2026)

The earlier RTS-based Revolution II code is kept on the branch `archive/v2-rts`; `v2` starts
again from an empty scene. Carried over from Revolution I, adapted: integer square root,
the seeded xorshift generator, the golden hash and four-engine check, the lint rules that
guard the simulation, CI, the Pages deploy and the content security policy.

## 002 Millimetres and 1/65536 turns

Simulation lengths are integer millimetres (V1 used Q22.10 on a 2D grid). Inside buildings
and for ballistics a millimetre is fine enough, and on a 500 m map a squared 3D distance
stays below 2^53, so plain number arithmetic stays exact. Angles are 1/65536 of a turn;
sine and cosine come from an integer table built from a Taylor series in integers, so no
engine's `Math.sin` is ever used. The simulation ticks at 20 Hz.

## 003 Defaults for the open vision questions

Fabio left the five open questions in VISION.md to their written defaults: the player
commands the Rebels' NATO-advised platoon first, single player has a tactical pause, the
camera goes from a high command view down to about ten metres behind a man, and missions
are standalone battles first. Country and city names stay placeholders until he names them.

## 004 Destruction is a masonry support model in the simulation, debris is cosmetic

Buildings are wall panels (a bay wide, a storey high) and slab cells (a bay square). A panel
stands on the panel below it; a slab cell stands on a wall under one of its edges, or
cantilevers one bay from a neighbour that does. Charges damage parts by distance; a panel
at half strength is holed (a man-sized breach that still carries load), at none it is gone.
Whatever loses support falls in waves four ticks apart, and a falling slab can break the
one below. Fallen mass becomes rubble on the ground, a height per 1 m cell: it is cover
and blocks sight in the voxels, and blocks the way above 1.3 m. All of it is integer and in
the hash. The client breaks each fallen part into chunks with Rapier, which settle on the
floors still standing; they are only the picture, so co-op players may see chunks land
differently but never a different fight. Rapier loads on the first collapse (1.7 MB
gzipped), and the content security policy allows WebAssembly to compile for it
(`wasm-unsafe-eval`, which does not allow `eval`).

## 005 Art is built by scripts in headless Blender, compressed with meshopt

Models are Python scripts run in Blender as a module (`bpy` 5.3.1 on Python 3.13), not
hand-edited .blend files: `npm run art` rebuilds them all. Buildings are built from the
simulation's own structure (exported as JSON), so the art and the fight cannot disagree.
The bpy wheel has no Draco, so glTF-Transform quantises and meshopt-compresses the output
(three's MeshoptDecoder reads it). The soldier is rigidly skinned (each part to one bone)
and his animations are keyed from poses written in the script; CC0 motion capture can be
retargeted onto the same skeleton later.

## 006 The combat model: wounds that bleed, morale that wears down, magazines

Health 100. Below 70 a man is walking wounded: he moves at three fifths speed and aims
half as well again worse. Below 50 he is down and bleeds a point a second until treated.
Each second the free medic within 40 m, or else the nearest free buddy within 10 m, is
sent to him. A buddy takes 5 s to stop the bleeding. The medic takes 11 s and gets him
back on his feet at 55, shaken. Morale runs 0 to 1000: heavy suppression wears it down,
quiet builds it back, and quiet with a leader within 15 m builds it faster. A man going
down or dying knocks 150 off his friends within 20 m, and 220 if he was a leader. Under
550 a man is shaken: he will not run and aims worse. Under 200 he breaks: he stops
shooting, ignores orders and hugs the ground until he is back to 400. Weapons have
magazines and a reload time; nobody shoots at a man who is already down.

## 007 The battle-feel prototype is a separate simulation at element scale

The block fight's simulation (world.ts) models every man inside a 120 m block of voxels and
structure. The new battle is 1.2 km of open country commanded by elements, so it gets its own
simulation in `src/sim/field/` under the same rules (integers, millimetres, a seeded
generator, no floating maths, hashed every tick) rather than a stretched world.ts. The
ground is a height per 10 m post and a type per 5 m cell (grass, crops, road, hedge, wood,
building, wall, orchard). A sight line is sampled every 2.5 m: ground, hedges, walls and
buildings block it (a man lining a hedge sees over it, a man in a building sees out), woods,
the orchard and smoke thin it. Cover is directional: what lies within 10 m of a man toward
the shooter, plus the cell he is in, and a dug-in man's hole faces one way, so the same hedge
or trench that protects from the front does not from the flank. Spotting accumulates per
side per enemy man (heard at a quarter, seen at half) from every watcher with a line,
faster for men standing, moving or firing, slower for men prone in crops or cover; a shot is
always heard. A round's chance to hit falls with the square of range (aimed fire) or
linearly (machine guns), and every round suppresses every enemy near where it lands, so
fire pins long before it kills. Hits wound three times in four. Element cohesion drops with
casualties, being flanked and shelling; side morale with casualties and broken elements.
The player's and the AI's orders are the same commands. The client draws the exposure of
a planned route with the same sight function.

## 008 The company-scale battle starts as a scene of its own

On 22 December 2026 Fabio chose to command companies on Heartland's map, with one condition: it
"can't feel like the same game" as Revolution I. So the look and sound are judged before the rules
are built. `/command/` is a page of its own (`command/index.html`, `src/command/`) with one fight:
two rifle companies, a tank company and mortars take a bridge into the town.

- Only the town comes from the earlier game: its survey data, drawn afresh. Soldiers, vehicles,
  smoke, light, interface and most sounds are new. A few of Revolution II's own recordings stay.
- The battle (`battle.ts`) is seeded but uses ordinary floating maths in the page, not the integer
  simulation co-op needs. It exists to be looked at. If Fabio accepts the scene, the full rules go
  into `src/sim` and this file goes.
- The player orders companies, not squads: attack, cover, hold, fall back, and mortar missions.
  Commanders report over the radio, recorded one take a line.

## 009 The company battle has a simulation of its own, in whole numbers

`src/sim/company/` replaces the floating scene battle of decision 008 and follows the same rules as
the other simulations: millimetres, 1/65536 turns, 20 ticks a second, chances out of 10000, a seeded
generator, orders by tick. It shares nothing with the block fight or the element battle, because it
plans for a company, not a man: the player gives six companies a task and a place.

- The ground is baked (`tools/command/`, `public/models/command/field.bin`): 2 m cells with what it
  costs to walk or drive there, cover, height and which house stands on it.
- Ways are worked out backwards from the goal, once for a whole company, in a counted number of
  cells a tick. A tick has the same cost on every machine and no order stops the game.
- Supply is the economy: lorries drive the road to the company that needs them most. Lorries that
  burn are not replaced at once. Replacements and reserves are finite, so a battle ends.
- It is won by holding five of seven places, square and bridgehead among them, for three minutes,
  within 45 minutes. Without the limit two careful sides never finish.
- Vehicles hit hard back out behind smoke and are mended out of sight or by the lorries. In the
  first version half the carriers burned in ninety seconds; Fabio wants long fights.
- An order comes first: everyone in the company sets off at once and runs the first twelve seconds,
  under fire too, and squads that ran are got back if nobody is shooting at them. In Fabio's second
  play men took five seconds to turn and whole companies ignored him, so he won with mortars.
- `src/command/play.ts` is the only door between the rules and the picture.

## 010 A skirmish is chosen on the order sheet, and the enemy draws a plan

On 23 December 2026 Fabio put skirmish before a campaign. Three choices are made before a battle
(`Choice` in `src/sim/company/game.ts`): attack or defend, easy, normal or hard, 20 or 45 minutes.

- The player is always side 0. When he defends, the sides swap ends of the map, not colours.
- Difficulty changes how fast the enemy commander thinks, the odds he wants, his mortars, spare men
  and reserve companies. It never changes how well men shoot or how much they take.
- The enemy's plan (`plans.ts`) comes from the seed: where his companies stand, timed moves, and what
  each place is worth to him. The general rules of `commander.ts` run under it. On normal and hard he
  takes up another plan after six to nine minutes. The end of the battle says what he had in mind.
- In a short battle three places win it instead of five, held for half as long.
- Computer against computer the attacker wins more often, so an attacking enemy has one reserve
  company and a third of his spare men less. A defender who gives no order at all held out in all
  three easy battles tried, four of six normal ones and one of three hard ones.

## 011 Men stop for an enemy they meet, wait for tanks, and wrecks give way

Fabio's fourth play, 23 December 2026: soldiers reached the enemy long before the tanks and died,
men of both sides walked past each other, and tanks stood still for minutes past the river.

- A man looks at the nearest man of every enemy squad and then takes the likeliest, not at seven
  squads drawn by lot. He looks while he runs too, out to 110 m. A squad that sees an enemy in the
  open within 70 m stops for five seconds at a time and fights, unless it was told to go back.
- Infantry attacking a place that tanks are attacking too waits when it is 20 m nearer to it than
  they are, for 75 seconds in all.
- Tanks and carriers shove burnt-out vehicles aside. Four or five of them had closed the bridge.
- A direct order moves a damaged vehicle at once, and it does not back out again for 30 seconds. It
  used to stand and mend for two or three minutes, whatever it was told. Mending is three times as
  fast.

## 012 The base-building game is a page and a simulation of its own, and the town is its building kit

On 23 December 2026 Fabio said that companies and squads do not work well and that base building has
to be part of the game. `/front/` is that game ([FRONT.md](FRONT.md)); `/command/` stays as it is.

- `src/sim/front/` commands single men and vehicles, not companies. It keeps the ground (`field.bin`),
  the ways and the rules for the simulation of decision 009, and has its own fighting, building and
  supply. The ground can change here: houses fall, walls and bridges go up.
- The page draws with Brodna's own code (`src/command/`), so a repair there reaches both.
- Heartland had put version 1's base on a real map and Fabio called it "version 1.2". So the base is
  new in kind: most of it can be set up in the houses of the town, the river can be bridged anywhere,
  and supplies come on lorries that can be ambushed.

## 013 Friends share one side of the Velna, in lockstep, with the host's page as the clock

- Only orders travel, as in Revolution I and the block battle, but in code of its own
  (`src/front/coop/`): the older one knows other orders, and its host kept no record.
- The host keeps every order of the battle. That one record serves whoever joins late, reloads or
  loses the line, so there is a single way in. Ten minutes of battle take some seconds to play through.
- One base, one store, one army, and nobody owns a unit. Friends see each other's selection instead.
- The meeting point is the public PeerJS server. If it proves unreliable, only `link.ts` changes.
- CI plays a war in Node, Chromium, Firefox and WebKit, and three browsers in one battle.

## 014 The Velna is also won by holding the town

Fabio asked on 25 December 2026 for amazing gameplay; whole matches played without a screen were decided
at 15 minutes and then dragged on for ten more until somebody found the last command post.

- Holding three places in four for some minutes wins too, with a clock both sides see. It makes the
  places worth fighting for to the end, and gives whoever is losing one clear thing to do: take one back.
- Each side gets one column of reserves when it is about to lose. That is the climax, and a chance.
- Destroying the command post still wins at once. The computer needs longer than a person to win by the
  clock on Easy and Normal.

## 014 A map is data, and choosing another one opens another page

On 25 December 2026 Fabio asked for the game to be pushed as far as it goes; a second map was next.

- What the rules know of a map is one entry in `src/sim/front/places.ts` and one packed ground file;
  what the picture knows is one entry in `src/front/maps.ts`. Rules never ask which map it is, only
  what it has: water, woods, a place that sees far. A new idea for a map becomes such a property.
- The season is set before anything is drawn, so the shaders of one map never carry another's.
- Changing the map loads the page again. It costs a second, and saves clearing a battlefield away.
- A campaign can later link battles by handing `war` its options (map, supplies, reserves) and reading
  its tally. Nothing for that is built.

## 015 The campaign is three battles, each a mission in the setup of an ordinary one

Fabio's roadmap asked for battles that link up, so that what is won or lost changes the next. Started on
25 December 2026, when he asked for the game to be finished as far as it goes.

- A mission is plain data in `Setup`. Saving, friends and the tools need to know nothing else about it.
- Defeat never ends the campaign. It is played with family, and half an army and an empty town that did
  not rise are punishment enough.
- What one battle leaves is seen in the next and not only counted: the same people stand at the base,
  the same houses lie in ruins.
- Three battles on two maps. A battle differs by its goal and by who holds what at the start.
- The progress belongs to the browser of whoever hosts.

## 016 A saved battle is its state, and lives in the browser

On 25 December 2026 the coordinator of Fabio's project asked for long matches that can be left and gone
on with, alone or with friends.

- The state is saved and not the orders. Orders would be smaller, but the live page changes several
  times a day, and every change of a rule would turn an old list of orders into another battle.
- Only the browser keeps it. There is no server and no account, so a battle does not follow a player to
  another computer, and clearing the browser's data deletes it.
- With friends the host has the only copy. Two copies could go on separately and never meet again.
- An older battle goes on whenever it can be read: new fields get their first value. That holds only
  while `keep` in each file of the rules is looked after; the saved battles in `tests/saves/` watch it.

## 017 A side is data over shared kinds, and the Rebels came first

Fabio's first brief has Russia, China, NATO and Rebels, each with its own units and way of fighting. On
25 December 2026 the coordinator of his project asked for one more playable side, built so that others
can follow.

- The Rebels first: they are the only one of the four that must fight differently. The other three are
  armies with tanks, and the first of them would have been a repaint.
- The sides share the names of kinds. A kind says what somebody does, an army says who does it and how
  well. Orders, co-op messages, saved battles and the computer player go by kinds and did not change.
- Ways of fighting are switches of an army (hiding, tunnels, wrecks, petrol bombs), not exceptions
  for one unit, so a later side can have any of them.
- Two regular armies fight exactly as before: the same seed gives the same battle to the last soldier.
- Which armies fight is fixed when the page loads, like the map: only their models are loaded, and
  the choice opens the page again.
- The campaign stays the Army's. Its battles are tuned for it.

## 018 Co-op with a base each is a mode of its own, led by goals

On 27 December 2026 Fabio played The Velna with a brother for the first time. It worked, but it was
slow, and the brother did not know what to do. From several options Fabio picked "a battle for two":
a base, an army and a side of town each, and always one clear goal on the screen. Nothing that was
there may change, so that the versions can be compared.

- It is a mode (`Setup.duo`) and not a change to co-op. The single battle, the campaign and the shared
  base play as before, to the last soldier.
- A second owner inside side 0, not a third side. Sight, places, lorries and who shoots at whom stay as
  they are, and only what is commanded and paid is divided.
- The enemy follows a script of waves instead of the commander. A goal needs an enemy who is where the
  goal is, and Easy has to stay easy however large the armies get.
- More units and a faster pace come from money, training time and what stands at the start. Speed on the
  ground is the same, as Fabio asked.
- Only Brodna and two regular armies for now: both bases and the goals are placed by hand.
