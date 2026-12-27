# The Velna: base building on Brodna's ground

Fabio, 23 December 2026: "base building has to be part of the game", with version 1's large maps
and buildings that go up and get destroyed, under Brodna's graphics, movement and voices. The day
before he had set the condition that the new game must feel, sound and look new. This is the design
that answers both. It lives at `/front/` (`src/front/`, rules in `src/sim/front/`).

## The match in one paragraph

Two armies, one on each bank of the Velna, with a real town between them. Each starts with a command
post, a few engineers and riflemen. You take the places that matter, lorries bring in what they
yield, engineers put up a base, the base raises an army, and you cross the river and flatten the
enemy's command post before he does it to you. Twenty to forty minutes.

## What is new about the base

1. **The town is building material.** Anything you can put up on open ground you can also set up in a
   house that suits it, for half the price and half the time: a barracks in a block of flats, a
   workshop in a factory hall, a gun nest behind any window. No two bases come out alike, and when
   shells bring the house down you lose what was in it.
2. **The river is the front, and you decide where it is crossed.** Two bridges stand at the start.
   Engineers can throw a pontoon bridge over anywhere, and so can he. Pontoons can be sunk.
3. **The base walks forward.** You build near what you already hold. A forward post by the bridge
   mends vehicles, treats the wounded and opens new ground to build on.
4. **Supply is something you see.** Places you hold load lorries, which drive to your nearest depot.
   Nobody has to order them, but they can be ambushed and have to be kept safe.
5. **Every building gives a button.** Mortar pits give barrages and smoke, a drone post gives eyes
   and drone pilots.
   Lose the building, lose the button.

## Command

- You select and order single soldiers and vehicles, by click, box, or double click for all of a
  kind. No companies, no squads.
- **Move means move and fight.** People who meet an enemy on the way stop and deal with him. A
  double right click is a run that stops for nothing.
- **A mixed group arrives together.** Everybody in one order keeps the pace of whoever has furthest
  to go, and at the end tanks stand in front of the men.
- Idle soldiers take the best cover near them and shoot at whoever comes in reach, nearest first.
- No pause during a battle. No help text to read: the first match says one thing to do at a time.

## What things cost

Two stores. **Supplies** pay for everything; every place yields them. **Fuel** is for vehicles and
fire missions; only the works, the station and the crossroads yield it.

A person starts with 700 supplies and 100 fuel, and the command post alone brings 200 and 30 a
minute. A place yields 120 supplies a minute, the main square 160, the works and the station 60 of
each, the crossroads 80 and 40. What a place yields lies there until a lorry fetches it, up to 300 a
trip; a place nobody has held yet has a minute and a half's worth waiting.

**Spend now, earn more later.** Every held place has one free lorry. A bought lorry (150 supplies, at
the command post or a depot) goes by itself to the place where it earns most and makes it yield half
as much again, up to two extra lorries a place. A depot within 130 m of a place adds the same half.
Lorries take no room in the army, and a lost one is replaced free after 25 seconds.

**Places hold themselves.** An empty place is captured by walking in. A place the other side holds
takes 15 seconds alone in it, and can not be taken at all while a bunker or a gun of its holder
stands inside. The ground within 75 m of a held place is ground to build on, so a bunker can go up
there and the soldiers can go to the attack.

All soldiers come out of a barracks. The command post trains only engineers and lorries.

**An army as large as you can pay for.** There is no limit, neither to the army nor to how much a
building has waiting (Fabio, 25 December 2026; it was 500 a side and eight in a queue). Only lorries
stop at what the held places can use. One price buys six riflemen, or three gunners or rocket
soldiers. Shift trains five lots at once.

**The computer.** It earns 35% of a person's income on Easy, 65% on Normal and 100% on Hard, and
raises an army of up to 42, 170 and 420 (`room` in `kinds.ts`: a soldier is 1, a carrier 3, a tank
4). Easy is for somebody in their first match: one tank at a time and none before 20 minutes, no
raids on places, and long rests between attacks. `tools/front/novice.ts` plays a slow, clumsy person
(one order every 15 to 20 seconds) against it; after a change to the balance that person should
still not be overrun on Easy.

**How it fights** (`commander.ts`, and `attack.ts` for its attacks). On every level it plays with a
person's orders and knows only what its people have seen. Soldiers come before buildings. An attack
gathers out of sight about 150 m from what it is after, waits until most are there, and goes in. On
Normal and Hard it also

- comes from two sides at once when the ground allows, with riflemen and carriers going round;
- opens with a recon drone, mortars on whoever it knows of, and smoke before a bunker or a gun;
- sometimes has five riflemen make a noise at another place twelve seconds before;
- sends two riflemen to look at places nobody has seen for a while, who run when shot at;
- takes back at once what it has just lost, with half as many again as it knows to be there;
- sends damaged vehicles and wounded back to be mended;
- raises rockets against armour, machine guns and carriers against many on foot;
- fights on a second front from 14 minutes on Normal; on Hard on two, and from 12 minutes on three.

**What everybody does by himself**, on both sides, so that a person can look elsewhere for a while.

- A man who is badly hurt or faces far more than are with him goes back 15 to 30 m, into a house if
  one is near, and goes on after ten seconds or so. Not in the first seven seconds after an order, not
  when told to run, and not from a spot he was told to keep.
- Riflemen throw a grenade at whoever is within 30 m and in cover, now and then.
- Men in the open who are shot at, or who have a tank close by and no rocket, get into a house.
- A rocket team that lies unseen lets a tank come close and past before it shoots.
- Tanks are thick in front (75% of the harm), thin at the side (125%) and thinnest behind (190%).
  Standing still, they turn their front to whoever can hurt them most.
- Men shot at from two sides at once have half the use of their cover and lose heart much faster.

One rule for the cards: whoever can not pay the full price can not pick the card, and it says what is
missing and how long that takes to earn. The half price in a suitable house is a rebate on top.
The numbers are in `src/sim/front/kinds.ts`.

## Attack drones

Asked for by Fabio on 23 December 2026. **Drone pilots** (two for 180 supplies, from a barracks, once
a drone post stands) kneel anywhere within 420 m of a vehicle, bunker or anti-tank gun that somebody
of their side has seen, and fly a drone with a warhead into it. They need no clear view of it. About
three hits finish a tank, one or two a carrier, and the next drone takes 32 to 42 seconds. They never go for
soldiers, and up close the pilots are easy prey.

So they keep their distance (`PILOT` in `war.ts`). Told to attack something, alone or with others, they
stop 340 m from it and strike from there. Sent along with others they stay 150 m behind, as howitzers
do. They go no nearer than 250 m to an armed enemy their side sees, and move back from one who comes
within 130 m. When a mixed group is sent into a house they stay outside. Told to run, they run.

What stops them, each worth having for something else as well except the first:

- A **jammer** (140 supplies): every enemy drone within 75 m drops, recon drones too. The ring shows
  while one is placed or selected.
- An **anti-air gun** (see below): 320 m, and three bursts in four.
- **Carriers** shoot at drones within 170 m before anything else, and hit every other burst. Two
  carriers with a tank column stop nearly all.
- **Soldiers** within 60 m of its path shoot at it: a dozen riflemen bring down about one in three.
- Killing the pilot drops his drone.

The computer sends pilots from 12 minutes on Normal and 8 on Hard, never on Easy, and answers being
struck with jammers, more carriers and anti-air guns. The numbers are in `DART` in
`src/sim/front/war.ts`.

## More vehicles

Picked by Fabio on 24 December 2026 from a list of real ones. The models are in
`art/command/support.py`.

- **Anti-air gun** (220 supplies and 40 fuel, from the motor pool). Ours is after the Skyranger 30, a
  30 mm gun and flat radars on eight wheels; theirs after the Tunguska, twin guns and a dish on
  tracks. It is the only thing that shoots down recon drones, and hits attack drones twice as far
  out as a carrier does. Its rounds are about twice as deadly to people in the open as a carrier's,
  and do less than half as much to vehicles: tanks and rocket teams are its end. The computer has
  one or two on Normal from 12 minutes and on Hard from 8, up to three once drones have struck it,
  none on Easy.
- **Howitzer** (380 supplies and 120 fuel, from the tank shed). Ours is after the RCH 155, a gun in a
  tower with nobody in it on eight wheels; theirs after the 2S19. It picks what to shell by itself:
  whatever its side sees or has found between 130 and 550 m away that keeps still and has none of its
  own side near, guns that shoot back first. Houses in between do not matter. A command post it shells
  only when told to. Three rounds go up two seconds apart and come down almost together, every 20 to
  26 seconds. Each round shows the enemy where the gun stands for 13 seconds, and other howitzers and
  drones go for it before anything else: shoot and move. Told to go, it stops for a salvo on the way.
  Sent with others, it stays 150 m behind them. The computer keeps up to two on Normal from 16 minutes
  and three on Hard from 11, none on Easy. The numbers are in `HOWL` in `src/sim/front/war.ts`.
- **Mines** (20 supplies for 6 m, once there is a barracks; dragged into a belt like wire). For vehicles
  only: soldiers of both sides walk through, and so do vehicles of the side that laid them. Each length
  holds four. One takes 110 to 170 from a vehicle, so a carrier lives through one at best and a tank
  through two. The other side does not see them until one goes off, or until a mine clearer comes
  within 45 m or an engineer within 20 m. From then on its drivers go round them where they can and
  stop before them where they can not, unless told to run. Lorries wait too. Shells set mines off.
- **Mine clearer** (260 supplies and 60 fuel, from the tank shed; "mine-clearing tank" on the radio).
  Ours is after the Leopard 2R with its plough, theirs after the BMR-3 with rollers. It has no gun. It
  digs up every known belt near its way, those it is sent to, and within 100 m whatever it finds when it
  has nothing to do. Tanks behind it wait up to a minute for the way to be clear. Two engineers can do
  the same by hand, slower and in the open: right-click the mines.
- The computer lays belts of three lengths across streets ahead of its army and its places, never where
  it has just seen somebody: three on Normal from 9 minutes, six on Hard from 6, none on Easy. It builds
  a mine clearer once it knows of mines, sends engineers until then, and runs for it if it has neither.
  The numbers are in `MINES` in `src/sim/front/war.ts`.

## The two sides

Each side of a single battle, and of a match with friends, is the **Army** or the **Rebels**, chosen
on the first sheet, for oneself and for the computer. All four pairings can be played. The
campaign is the Army's story. The Army is everything described so far.

The Rebels are the people of the town with what they could find. They have no tanks, no carriers, no
howitzers, no jammer and no bridges of their own. Nobody on their side beats a tank from the front in
the open. In return:

- **They hide.** Whoever holds still is seen only from close by, lets the enemy come near and hits half
  as hard again with the first shots. Moving, they are as easy to see as anybody.
- **They tunnel.** A tunnel can be dug anywhere, 150 m or more from the enemy's command post, not only
  near what they hold. Soldiers on foot use it by themselves when it is the shorter way, and nobody
  sees them on it. Each tunnel is also the forward post. Collapse the mouth and the way is gone.
- **They come cheap.** Seven fighters for the price of six, cheap buildings, quick to train. They have
  less strength each.
- **They throw petrol bombs** at vehicles close by, so a tank in a street without its own infantry is
  in trouble.
- **They live off wrecks.** Whoever stands beside a wreck strips it, and fighters with nothing to do walk
  over to one. Sappers get enemy vehicles going again, tanks too: their only way to have one.
- **Marksmen** kill single soldiers from far off. The **pickup** is the fastest thing on the map, the
  **gun truck** tears up infantry and drones, the **rocket truck** puts twelve rockets on one stretch
  of ground, and the **crawler bomb** drives up to a tank or a bunker and goes off. None of them has
  armour. Their drones fly on a wire, which no jammer stops.
- **Easy is tamed for them.** Cheap crowds come early, so on Easy the computer's Rebels earn 26% of a
  person's income, not 35%, and send fewer at once (`TAME` in `commander.ts`).

An army is an entry in `src/sim/front/armies.ts`: its units, buildings and cards, what it starts with,
and four ways of fighting that can be switched on (`hides`, `tunnels`, `salvage`, `bottles`). Units and
buildings share the names of kinds with the other army (a `rifle` takes places, an `ifv` is the light
vehicle with a gun), so orders, saved battles and the computer player need no second version. A third
side is one more entry there, a plan in `commander.ts`, its words in `src/front/words.ts`, its models
and `MAKES` in `src/front/main.ts`, and its lines in `takes.json`.

- `ARMIES=rebel,regular npx vite-node tools/front/battle.ts` plays them against each other, and
  `tools/front/sides.ts` counts who wins over many wars.
- `/front/?army=rebel&enemy=regular` sets the first sheet; `&go=1&bring=flak2,howitzer1` starts at
  once with those vehicles beside what everybody has.
- `tests/sides.test.ts` holds what makes the sides differ.

## The maps

Brodna is a town on two banks of a river. Strazna is a village round a castle hill, in snow, on the
ground of a real place in the Czech highlands. No river and no bridge to hold: the fight is about the
castle and about who sees whom.

- Whoever holds the castle sees 340 m from its tower, 34 m up, over open ground. Men among trees stay
  hidden from it.
- A wood hides a soldier until somebody is within 60 m of him, or 110 m if he runs. Nobody sees
  through more than 38 m of trees, and drones do not see under them. A vehicle goes at half speed
  there and is seen from 170 m.
- The computer wants the castle early, and has no bridge to think about.

The first sheet offers both. Another map is another page (`?map=strazna`), so a page only ever holds
one battlefield. With friends the host chooses; a guest who opened the other map is sent over.

A map is an entry in `src/sim/front/places.ts` (places, bases, what a place sees) and one in
`src/front/maps.ts` (name, files, first view, tips, snow), a name for each place in `words.ts`, and
a miniature in `src/front/model/<map>`. Its two files are made by `tools/command/survey.py`
(the survey, with the castle's towers) and then `npx vite-node tools/command/field.ts <map>` (what
the rules know of it). `MAP=<map> npx vite-node tools/front/ways.ts` prints how far each place is from
both bases, and `MAP=<map> SWAP=1` before `battle.ts` starts each side from the other's base.

## The town's buildings

Asked for by Fabio on 24 December 2026: "it's looking like everything is the same". The survey says
where a house stands, its size, floors and sort; `src/command/looks.ts` picks one of some 35 makes for
it from those numbers and from what stands round it, and `src/command/build.ts` draws that make. Every
quarter of about 170 m has a taste of its own (villas, square houses of the 1970s, new ones with sun
panels, wooden ones), long buildings cut up by the survey share one look, and the town hall, water
tower, silos and round towers are kept apart from each other. A map names its own landmarks in
`landmarks` in its `town.json`: pairs of a building's number and a make, such as `[1126, "spire"]`.

A look also says what its walls are made of (`skin`: plaster, brick, timber frame, boards, concrete
panels, metal sheets, stone, or concrete with long rows of windows) and what covers its roof (`cover`:
plain or hollow tiles, slate, seamed or corrugated metal). `Shell` packs both into one number with the
sort of house, and `surface` in `src/command/houses.ts` draws them, all with one material and no
pictures. Fine patterns fade with distance, or they would shimmer. Timber frames keep to a few streets.

On 25 December 2026 he said they were gorgeous on snow but "they still look the same". What did it:
one window at one spacing with one pale frame on every house, colours all from cream to pink, whole
boxes, even snow on every roof, and bare ground all round. So now each house has a `face`
(`src/command/fronts.ts`): the width, height, spacing and panes of its windows, their trim, the dress
of its ground floor and a second colour. A house and a townhouse draw nine such looks each and keep
the one least like what stands within 60 m. Some have a lower wing or a gable that breaks the eaves,
and each roof keeps its own share of the snow (`kept`).

`Shell` packs the face into two whole numbers a corner and `read` in `houses.ts` takes them apart.
Read them once a material: WebGPU takes 16 values from corner to pixel, the way a face looks among
them, and WebGL2, on which the cloud draws, does not complain. One too many and there are no houses
on a Mac.

`src/command/plots.ts` lays out the ground: yards grow until they meet, with fences, sheds, gardens
and trees, and what is left over near houses becomes allotments, orchards and greens. The squares get
stalls and a monument. `src/command/yards.ts` draws it. Vehicles, blasts and falling houses flatten
what they touch, and a base building clears the ground it stands on. None of it is cover.

All of this is only for the eye. Footprints, strength and sort of house come from `field.bin` as
before, so a house may be drawn taller than the rules think but never lower.

What a house leaves behind follows its make too: `stuffOf(look)` says stone, concrete, wood or steel,
`heap()` in `src/front/base.ts` builds a pile of each, and every pile takes the wall and roof colours
of the house that fell, dulled by dust.

## Great armies

What keeps hundreds of units fast; look here before adding to what each one does.

- **Rules.** `npx vite-node tools/front/host.ts 400 260` puts that many more units on each side and
  has them fight; about 2 ms a tick at 400 a side, 4 ms at 800 (a tick lasts 50 ms). Who stands next
  to whom is looked up in squares of 8 m, soldiers and vehicles apart; who is in sight in squares of
  48 m, nearest first. Asking every unit about every other is what breaks first.
- **Traffic.** Whoever is further along the way has right of way, parked vehicles make room, and no
  two get the same spot at the end. `tests/front.test.ts` sends 210 over the river in one order.
- **Weight.** The rules start, stop and turn everybody dead from one tick to the next. The picture
  follows a fifth of a second behind on a spring: men in `src/command/motion.ts` (they lean into
  every change of pace), vehicles in `src/command/hull.ts` (dip, lean out of bends, rock over rough
  ground, steer their front wheels). Hulls that got into one another are eased apart by `apart` in
  `war.ts`. `tools/front/film.mjs` films it a tick at a time, for a machine with no graphics card.
- **Drawing.** Each soldier and vehicle has three models; the plainest (`X_tiny.glb`, from
  `tools/command/tiny.mjs`) serves beyond 170 and 320 m and throws the shadow of the middle one.
  With `&host=400` the page has that many more a side from the start. 400 a side in view add about a
  third to the triangles of the empty town.
- **Friends.** An order names its units as steps from one to the next (`wrap` in `coop/wire.ts`), so
  that one to 6,000 units still fits in one message.
- **Without a limit.** 2,000 men and vehicles in one order against 300 take 11 ms a tick in the cloud,
  2,000 against 2,000 about 37. Room to draw ends at about 4,500 soldiers and 730 vehicles of one make
  a side; whoever comes after that is there but not seen.

## How it ends

There are two ways to win, so that a battle that is decided comes to an end, and one that is not has a
moment when it is.

- **The grip on the town.** Whoever holds seven of the nine places (three in four on another map) has
  the town in his grip, from eight minutes on. A clock under the top bar runs down for both sides to
  see, and at nought the battle is won. When the grip is broken the clock runs back at half the speed. A person needs four minutes; the computer eight on Easy, five on Normal and four on Hard.
- **The command post.** Whoever has none left has lost.

**The last reserves** come once to each side, when the enemy has had the town in his grip for twelve
seconds or the last command post is below half: a column from behind the base. A person gets two tanks,
two carriers and eighteen soldiers; the computer a carrier and nine soldiers on Easy, the same as a
person on Normal, half as much again on Hard. When its last hour comes the computer throws in
everything it has, on one front more, wherever a place is weakest. The numbers are in `GRIP` and
`RESERVES` in `src/sim/front/war.ts` and in `PATIENCE` and `HELP` in `commander.ts`.

## The campaign

Three battles that link up. Each is an ordinary battle with a goal of its own, and what comes of it
goes into the next. Nobody has to win to go on: whoever loses goes on with less.

1. **Everyone out** (Brodna). We hold the town and cannot keep it. People wait at the square, the old
   bridge and the bridgehead; the lorries that serve a place take ten of them at a time to the command
   post. Enough of them within 18 minutes is a win. When a lorry is hit its passengers walk back, so
   nobody is lost, only time.
2. **The voice on the hill** (Strazna, winter). The enemy has the castle. Hold it for five minutes in
   all, on Easy, while its transmitter calls the country. Losing it stops the clock, it does not turn back.
3. **Home** (Brodna). Our base is where theirs was, and theirs where ours was. An ordinary battle, but
   the enemy has dug in.

What is handed on: up to `COMES` of those still standing (half of that after a defeat) and what is left
in store; one volunteer for every 20 people brought out; the houses that fell in the first battle, which
lie in ruins in the third, with more that fell in the winter; and if the call went out, two places of
the town rise and are ours when the third begins. Before each battle one of three helpers may come along.

`src/sim/front/missions.ts` holds all of it. A `Mission` is plain data in the `Setup` of a game; it can
be saved and sent, and `optionsOf` turns it into the options of `war`. `Goal` in `war.ts` knows two sorts
of goal. In a battle with a goal only the enemy can win by the grip on the town. Try it with
`npx vite-node tools/front/campaign.ts easy 1`, or one battle: `... easy 1 castle`.

The page is `src/front/campaign/`: `store.ts` how far this browser has come (localStorage
`velna.campaign`, written once a battle is over), `story.ts` every word of the story, `sheets.ts` the
sheets. `?campaign` plays the next battle; `?mission=leave|castle|home` opens any of them for a look, as
if those before had gone well, and counts for nothing. With friends the campaign is the host's: the
mission goes out with the room, guests follow to the next battle with one button, and theirs is not
touched. `node tools/front/campaigncheck.mjs` plays host and guest from the first battle into the second.

## What is on the screen

Direction "The model", which Fabio picked on 24 December 2026 over two others: minimal, light, and small.
Everything has one fixed size in points whatever the screen (14 px text), so a larger screen shows more
battle and not a larger interface. Code: `src/front/hud.ts`, `glyphs.ts`, `mini.ts` and `style.css`.

- **Top middle**: supplies and fuel with what comes in per minute, the army, idle engineers when there
  are any, the clock and the menu (sound, tips, controls, new battle). The tip of the moment is below it,
  with the card it is about. **Top right** the friends in co-op.
- **Bottom left** the radio (Space goes to its latest report), **bottom right** the round map; the
  pointer on a place there says who holds it and what it yields.
- **At a building that is selected**: its name, what it is making, a cross that cancels the last one, a
  bin that asks once more, and round it what it can train or fire. The fan follows the building and
  stays inside the window. Seven choices fit; more need another form.
- **Bottom middle**: who is selected, with stop and save as a group; above it the groups that exist.
  With nobody selected, "Build" and "Train" open all cards, as does Tab. Engineers open the buildings.
  The cards go away while a spot is being picked.
- Groups are saved with Alt and a number, with the plus, or with a right-click on an old one. Ctrl and
  Command with a number belong to the browser, or to the Mac.
- **First and last sheet** (`src/front/model/`): a block of the town as a miniature. It is one picture
  with the height of every point, put back in relief by a small WebGL thread of its own, so it turns a
  little and follows the pointer while the page loads. Starting flies into it and comes out over the
  base. It turns at most 7 degrees: the picture has no backs. Made by `tools/front/model`.
  Where pictures come slowly it stands still, so that the battlefield gets the computer to itself.
- Card pictures are cut out of the running game by `tools/front/icons.mjs`, which photographs the same
  ground with the model and without it. Run it when a model changes, and look at the result.

## Words on screen

- Say what a thing does, what it beats and what beats it, in plain words a new player knows. Numbers
  come from the rules, never typed into a sentence.
- One word for one thing: a **place** is captured and held, **units** are trained, buildings are
  built, repaired and demolished, a card **requires** a building, **armour** is tanks and carriers.
- Names match what the recorded voices call them (`src/front/lines.ts`). One is shorter on its card,
  where the full name does not fit: the mine-clearing tank is a "Mine clearer".
- No em dashes.

## Co-op

Two to four people share one side: one base, one store, everybody may order anything. The host picks
"Play with friends" on the first sheet and sends the link; it stays the same for his browser, so
friends can keep it. They type a name and join, before the start or in the middle of the battle.

- Every machine works out the same battle; only orders are sent (`Command` in `src/sim/front/war.ts`,
  without the side). The host's war is the clock: he says which orders went in on which tick, and a
  guest plays those ticks (`src/front/coop/team.ts`). Every five seconds the wars are compared.
- The host keeps every order. Whoever comes late, reloads or loses the line gets what they miss and
  plays it through, unseen and unheard but with the same ruins at the end.
- The battle lives in the host's page. It goes on when he looks at another tab, and ends when he
  closes it; the others may then play on alone.
- Browsers talk directly (WebRTC). They find each other through the free public PeerJS server, as
  Revolution I does: no account, no cost, no server of ours, and no promise that it is up.
- Everything another browser sends is checked in `src/front/coop/wire.ts`. A new kind of order, or a
  new field in one, has to be added there.
- Each sees where the others look (small map) and what they have selected (rings in their colour), and
  Alt-click points out a spot.

## A battle for two

A third choice on the first sheet, next to the single battle and the campaign (decision 018). Asked for
by Fabio on 27 December 2026, after a first evening with a brother: the shared base worked but was
slow, and the brother did not know what to do. The rules are in `src/sim/front/duo.ts`, with every
number at the top; the words of the goals in `src/front/goal.ts`.

- **Each has a base, an army and a purse**, one on the south bank and one on the north-east bank of
  Brodna, about as far from the bridgehead. A `Seat` (`by`, 0 or 1) says whose a unit, a building or an
  order is. Income goes to both in full, so nobody waits for the other. Either may repair the other's
  buildings, and what a building asks for may be the other one's.
- **One goal at a time**, seven in all: clear both banks, take the bridgehead together, hold it for two
  minutes, take a side of the town each, the square together, the station together, their command post.
  "Together" means at least three soldiers of each are there. Each goal brings supplies and new units.
- **The enemy is no commander.** He holds the places and sends waves at the goal of the moment, from
  where nobody looks. The level sets their size and how many guard. He never goes for the bases, so
  whoever only builds for a while loses nothing.
- **Fast from the start**: a barracks and a motor pool stand already, training takes half the time,
  income is doubled. Units move and fight as everywhere else. The computer, playing both armies with up
  to 160 each, has 150 units a side after four minutes and wins on Easy after about 15, on Normal
  after 21. On Hard it had not won after 30.
- **Nobody has to look for the last man in hiding**: where the two are five to one in a place, he does
  not hold it. A bunker still has to be destroyed.
- **Whoever is missing is played by the computer**, which keeps to 80 units and goes where the goal is.
  A friend takes over when they join, and it takes over when they leave. The host tells the war with a
  `man` order. A third and a fourth player share the first and the second army.
- `npx vite-node tools/front/duo.ts 1 25 easy both quiet` plays one without a screen;
  `DUO=1 node tools/front/coopcheck.mjs` plays it in browsers. `/v2/front/?two` opens the sheet on it.

## Saving a battle

A battle can be left and gone on with another evening. What is saved is the war itself and not the
orders, because the live page changes often and old orders would play out differently under new rules.

- `Game.save()` writes down everything the rules carry from one tick to the next, through a `keep`
  in each of `war.ts`, `ground.ts`, `commander.ts` and `attack.ts`. **A new variable of that sort has
  to be added to the `keep` of its file.** `tests/saves.test.ts` goes on from a complete copy and fails
  if a single number differs.
- Only the ways to places are left out, because they would be a hundred times the rest. They are
  found again when it is read, the same on every machine.
- A new field of a soldier or a building starts, in an old battle, as it does for somebody new. When
  a field goes or changes its meaning, raise `SAVED` in `keep.ts`: older battles are then turned down
  politely. The battles in `tests/saves/` were written down by earlier versions and have to go on.

On the page (`src/front/saves.ts`):

- The battle is saved every 30 seconds of play, when the page is hidden and as it is closed, once it
  is a minute old. Nothing has to be pressed; the menu says "Save and leave". A battle that is over is
  deleted before the last sheet shows.
- The first sheet opens on the map of the latest battle and offers "Continue"; up to three older ones
  stand small under it. They live in this browser only: IndexedDB `velna`, and the one that was being
  closed also in `localStorage`, because that is written before the page is gone.
- What the battle did to the town is a short list of its own (`past.ts`). It happens once more, unseen,
  when the battle is gone on with, so whatever leaves something behind has to be in `LASTS` there.
- A battle of another build is tried for five seconds that nobody sees (`goesOn`). If it does not work,
  the sheet says so in one line and takes it off the list.
- With friends the host keeps the battle. "Continue" opens the same invitation link, and pressed again
  sends the saved battle to everybody in pieces, then the orders since. Friends whose page is still
  open come back by themselves. A guest's page saves only once it plays on alone.
- `node tools/front/savecheck.mjs` tries all of it in a browser, `coopcheck.mjs` the part with friends.

## Models of the base

Built by scripts in `art/front/`, in the way of `art/command/` (same `lib.py`, same true scale, same
worn paint), and shipped in `public/models/front/`. For each kind, `<kind>.glb` with its pictures
`<kind>.webp` and `<kind>_n.webp`, a `<kind>_far.glb` with about a seventh of the triangles, and
`<kind>_ruin.glb`, which uses the same pictures. In Blender's axes the front is toward -y, as with
the vehicles, and the origin is on the ground in the middle.

| kind       | is                                                                    | across x deep, m | high, m |
| ---------- | --------------------------------------------------------------------- | ---------------- | ------- |
| `command`  | Command post: concrete house of two floors, earth walls, mast, dishes | 16 x 24          | 7 (17)  |
| `depot`    | Depot: stacked containers, crates, fuel bladders, a forklift          | 18 x 16          | 6       |
| `barracks` | Barracks: living containers on two floors, a mess tent, a cook        | 12 x 18          | 8       |
| `motors`   | Motor pool: open steel shed with a rusty roof, office, ramp, tyres    | 18 x 20          | 6       |
| `armour`   | Tank workshop: sheet steel hall with a gantry crane, door in front    | 20 x 26          | 8       |
| `forward`  | Forward post: tent with a white cross on green, generator, tool racks | 10 x 10          | 3       |
| `mortars`  | Mortar pit: two tubes in a ring of earth walls, ready ammunition      | 10 x 10          | 2       |
| `drones`   | Drone post: container with aerials, launch pads, a net                | 8 x 8            | 5       |
| `jammer`   | Jammer: mast with panel aerials, cabinets, a generator, sandbags      | 6 x 6            | 8       |
| `bunker`   | Bunker: logs, earth and sandbags, a slot to the front                 | 6 x 6            | 2.4     |
| `gunpit`   | Gun pit: a towed anti-tank gun in a sandbag ring                      | 8 x 8            | 2       |
| `sandbags` | A length of sandbag wall                                              | 2 x 0.8          | 1       |
| `wire`     | A length of coiled wire on stakes                                     | 2 x 1            | 1       |
| `mines`    | Two metres of a mine belt: plates in turned earth, tape on stakes     | 2 x 4.6          | 1       |
| `pontoon`  | One bay of a ribbon bridge, afloat; roadway along y                   | 6 x 8            | 1.2     |

The Rebels have six models of their own, from `art/front/village.py`: `rebel_command` (a farmhouse with
an earth cellar and a yard), `rebel_depot` (a barn with straw and sacks), `rebel_barracks` (a town house
with boarded windows), `rebel_motors` (a workshop with cars taken apart), `rebel_forward` (the mouth of
a tunnel) and `rebel_bunker` (a gun nest). Their mortar pit, drone post, sandbags and mines are the
Army's. Their vehicles are in `art/command/rebels.py` and the soldier is the third in `soldier.py`.
Jackets, trousers and car paint are grey in the picture and marked by a roughness nothing else has;
the game dyes them (`men.ts`, `vehicles.ts`), so no two fighters or trucks match. Only the models of the armies that fight are loaded.

Every vertex carries `_part` (as on the vehicles: 1 turret or gun shield, 2 barrel; everything else
0; the bare ground a building stands on has 9, which the game paints like the ground round it),
`_rm` (as on the vehicles) and **`_step`**, 0 to 1: when in the building of it that piece
appears. A piece has one value throughout. Ground sheets and earth walls come first, then frames,
then skins and roofs, then aerials, nets and stores. The game lowers each piece into place when its
time comes, so a half-built workshop is a frame without sheets.

A building stands on a low bank of earth with a ragged foot, and the ground round it is worn bare:
`tread` in `src/command/ground.ts` paints a yard and the way out of it, wheel tracks for the motor
pool, the tank workshop and the depot, a footpath for the rest. What the other side builds leaves
no mark until it has been seen. Stoves and generators smoke a little (`STOVES` in `main.ts`).

Up to 33,000 triangles for the large ones, 8,000 for the small, 1,500 for a length of wall. No glow,
no bright colours, nothing that looks like science fiction.

## Speed

The battle is drawn with at most 4.6 million pixels and then enlarged to the screen's own, with a
little sharpening (`enlarge` in `src/command/light.ts`). `src/command/steady.ts` picks how many of
those pixels are used from the time the graphics card needed, so a slow script never costs
sharpness.

- A click on the small grey numbers in the corner copies a report of the battle so far, half minute
  by half minute: pictures a second, how many came late (over 34 ms), the longest wait, ms of the
  graphics card and of the script, the size it was drawn at, and the number of units.
- `/front/?bench&host=300` times four views at 5K, each with one part left out.
- `?pixels=` sets the most pixels, `?shadow=` the size of the shadow picture, `?aa=1` turns edge
  smoothing off.
- A push to a `claude/` branch whose message holds `[mac]` and lines such as
  `mac:name=front/?bench` opens those pages in Chrome on GitHub's Mac. Its graphics chip is shared,
  so its times jump by several ms from run to run. Safari shows nothing at all there, not even a
  page of plain words, so the game has never been seen in Safari: that takes a real Mac.
- Memory, 25 December 2026: 830 MB of pictures on the graphics card and 364 MB in the page
  (`renderer.info.memory`, and `performance.memory` after a clean-up). Most of the pictures are the
  2048-pixel ones of vehicles and base buildings.
