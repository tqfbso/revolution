# ElevenLabs SFX batch 1 (raw files)

Ten sound effects generated in ElevenLabs Sound Effects and downloaded unchanged. Nothing here was re-generated, trimmed or re-encoded.

Source: ElevenLabs `eleven_text_to_sound_v3`, generated 2026-12-14 for Fabio's account. Flow: "Revolution 2 SFX batch 1" (flow `9tnmW51IuHPMi6YDV3sb`).

| File         | Prompt                                                                                                              | Generation ID        | Duration (s) |
| ------------ | ------------------------------------------------------------------------------------------------------------------- | -------------------- | ------------ |
| rifle.mp3    | Single assault rifle gunshot outdoors in a city street, sharp crack, short echo off buildings                       | hFsmitIAjAgmVVFmFUC1 | 3.03         |
| mg.mp3       | Single heavy machine gun shot, deep powerful boom, outdoors, short urban echo                                       | nNHs0qzVwaOHJGQYh5rw | 3.03         |
| marksman.mp3 | Single sniper rifle shot, loud thunderous report rolling between buildings                                          | QE2qaGrZoc5LaMIeapSE | 4.05         |
| distant.mp3  | Single distant rifle shot far away across a city, muffled dull pop with long echo tail                              | I3yIGG2vhTWJgbQzo6jH | 5.04         |
| crack.mp3    | Supersonic bullet passing close overhead, sharp snap crack and quick whiz, no gunshot                               | JL7LWNtnbUwPR2xZe4nB | 2.04         |
| impact.mp3   | Bullet impact hitting a concrete wall, sharp chip and small debris spray, close                                     | VjfBnvRkPiJD5aCStXhR | 2.04         |
| grenade.mp3  | Hand grenade explosion in a city street, deep blast, shrapnel and debris falling, echo                              | LK9Nv9BwaDh7vRCEqIsW | 10.03        |
| collapse.mp3 | Brick building wall collapsing, heavy masonry crumbling and rubble pouring down, dust                               | R1gZQ9LWHrznExiukRfR | 12.04        |
| reload.mp3   | Rifle magazine change, magazine released, new magazine inserted, bolt charged, close                                | 0YhwD7Tkcd5q1BBYrbeP | 5.04         |
| ambience.mp3 | Abandoned war-torn city ambience, cold wind through empty streets, distant sporadic gunfire, far dog bark, no music | jvs2See2ria3SGtdKuYb | 30.04        |

All files: MP3, 44.1 kHz, stereo. Durations from ffprobe.

# Batch 2: the bridge battle (`command/`)

Generated 2026-12-22 for Fabio, who approved up to 3,000 credits; about 2,830 were used. One take
each, nothing re-generated. Flow: "Revolution 2 command battle: radio and sounds"
(`7W94vbTaW483G7XigMqG`). `tools/command/sfx.py` cuts these into `public/audio/command/`.

The `voice-*.mp3` files are `eleven_v4`. Each holds the lines of one speaker with a pause between
them; `takes.json` says which, in order, and for the later ones where each begins. Changing a line
means a new take of that speaker.

| File              | Speaker                     | Voice ID             | Credits |
| ----------------- | --------------------------- | -------------------- | ------- |
| voice-alder.mp3   | Alder, first rifle company  | 7rQX8r6PVq3gfJ8rZzyE | 440     |
| voice-birch.mp3   | Birch, second rifle company | qQ6yw8h6WDUGtFoZPHRq | 344     |
| voice-anvil.mp3   | Anvil, tanks                | kVBPcEMsUF1nsAO1oNWw | 461     |
| voice-hq.mp3      | Mortars, then Brigade       | GLSWsaquVBsIPLPPRi2s | 180     |
| voice-cedar.mp3   | Cedar, third rifle company  | wa4sQVgbDDzUDEzJwch3 | 380     |
| voice-elm.mp3     | Elm, company on foot        | XbmZFeVTM7a3KdhpUyBi | 323     |
| voice-flint.mp3   | Flint, scouts               | rjKtzJx9xv9eARrF8yjv | 310     |
| voice-brigade.mp3 | Brigade, places and supply  | GLSWsaquVBsIPLPPRi2s | 306     |

The rest are `eleven_text_to_sound_v3`, 89 credits together.

| File           | Prompt                                                                                                                                                           |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| tank-gun.mp3   | Main battle tank firing its 120mm cannon outdoors in a town, one shot, violent crack and deep concussive boom, rolling echo off buildings, no music              |
| autocannon.mp3 | One single 30mm autocannon shot from an infantry fighting vehicle, heavy metallic thump, outdoors, short echo                                                    |
| mortar.mp3     | One 120mm mortar shell exploding on wet ground among houses, heavy dull blast, earth and roof tiles raining down after                                           |
| tracks.mp3     | Tank diesel engine and steel tracks rolling steadily on asphalt, constant speed, close, continuous, seamless loop                                                |
| fire.mp3       | Burning armoured vehicle, deep roaring fuel fire with crackling and small pops, continuous, seamless loop                                                        |
| rocket.mp3     | Shoulder fired anti-tank rocket launch in a street, sharp bang and fast whoosh away                                                                              |
| smoke.mp3      | Artillery smoke shell bursting, soft hollow pop then long hiss of smoke pouring out                                                                              |
| morning.mp3    | Cold November morning by a wide river at the edge of a small town, low wind, water, a few crows, very faint artillery rumbling far away, no music, seamless loop |

# Batch 3: The Velna (`front/`)

Generated 2026-12-23 for Fabio, who approved up to 3,000 credits for the whole of this version; 1,995
were used by the account's own count. One take each, nothing re-generated. Flow
`f35xU7qadOCDCcRRXVSr`. `tools/front/sfx.py` cuts these into `public/audio/front/` and writes the
words to `src/front/lines.ts`. Built like batch 2: `eleven_v4`, one speaker a take, `takes.json` says
which lines and where each begins.

| File                | Speaker                    | Voice ID             |
| ------------------- | -------------------------- | -------------------- |
| voice-engineers.mp3 | The engineers              | XbmZFeVTM7a3KdhpUyBi |
| voice-brigade.mp3   | Brigade                    | GLSWsaquVBsIPLPPRi2s |
| voice-first.mp3     | One soldier in three       | 7rQX8r6PVq3gfJ8rZzyE |
| voice-second.mp3    | The next                   | qQ6yw8h6WDUGtFoZPHRq |
| voice-third.mp3     | The third                  | wa4sQVgbDDzUDEzJwch3 |
| voice-tank.mp3      | Tank crews                 | kVBPcEMsUF1nsAO1oNWw |
| voice-carrier.mp3   | Crews of infantry carriers | rjKtzJx9xv9eARrF8yjv |

Added on 25 December 2026, when Fabio approved more credits from a new month: `voice-brigade-climax`,
`voice-brigade-places` (Brigade), `voice-first-more`, `voice-second-more`, `voice-third-more` and
`voice-tank-more`, by the same voices, 1,290 credits together. For the second map: `voice-brigade-strazna` and
`voice-brigade-strazna-losing` (Brigade, flow `tgMe4S7OSiz1XsULwwel`), 598 credits.
For the campaign: `voice-brigade-campaign` (Brigade, the same flow), 311 credits.

The rest are `eleven_text_to_sound_v3`.

| File         | Prompt                                                                                                                                                                                        |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| building.mp3 | Army engineers building a field base outdoors: hammering on timber and steel, a ratchet wrench, planks and metal sheets being set down, shovels in gravel, no voices, no music, seamless loop |
| placed.mp3   | Heavy steel frame lowered into place outdoors, one solid metallic thud with a short clank and settling gravel, no voices, no music                                                            |
| unload.mp3   | Military lorry arriving and stopping, air brakes hiss, tailgate drops with a bang, wooden crates slid out and dropped on gravel, no voices, no music                                          |
