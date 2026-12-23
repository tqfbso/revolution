// What the companies say on the net. Each line is a real report of something that happened. A line
// with a recording is spoken; the others are only written.
import type { Who } from './play';

export const NAMES: Record<Who, string> = {
  A: 'Alder',
  B: 'Birch',
  C: 'Anvil',
  D: 'Cedar',
  E: 'Elm',
  F: 'Flint',
  R: 'Rowan',
  S: 'Maple',
  M: 'Mortars',
  H: 'Brigade',
};
export const PLACE: Record<string, string> = {
  south: 'the south bank',
  west: 'the west bank',
  old: 'the old bridge',
  square: 'the town square',
  cross: 'the bridgehead',
  junction: 'the crossroads',
  station: 'the station',
};

/** Recorded, in public/audio/command. Written out so that tools/command/sfx.py can read them. */
export const SPOKEN: Record<string, string> = {
  'A:pinned': 'Alder, pinned down. We need smoke, or something heavy on those windows.',
  'A:rocket': 'Alder, rocket teams in the houses. Keeping the carriers back.',
  'A:lost': 'Alder, carrier hit. It is burning. Crew are out.',
  'A:roger:attack': 'Alder, going in.',
  'A:roger:support': 'Alder, moving to cover.',
  'A:roger:hold': 'Alder, holding.',
  'A:roger:back': 'Alder, coming back.',
  'B:pinned': 'Birch, heads down here. We can not move until that fire is dealt with.',
  'B:there': 'Birch, on the objective.',
  'B:rocket': 'Birch, rockets, watch the carriers.',
  'B:lost': 'Birch, we have lost a carrier.',
  'B:roger:attack': 'Birch, on our way.',
  'B:roger:support': 'Birch, will cover from there.',
  'B:roger:hold': 'Birch, holding here.',
  'B:roger:back': 'Birch, falling back.',
  'C:set': 'Anvil, set.',
  'C:rocket': 'Anvil, rocket, missed us by a metre. Traversing.',
  'C:lost': 'Anvil, tank down. Working round it.',
  'C:roger:attack': 'Anvil, rolling.',
  'C:roger:support': 'Anvil, will support from there.',
  'C:roger:hold': 'Anvil, halted.',
  'C:roger:back': 'Anvil, reversing out.',
  'C:kill': 'Anvil, target. Their tank is finished.',
  'D:contact': 'Cedar, contact at the old bridge. Returning fire.',
  'D:there': 'Cedar, we are there. Holding what we have.',
  'D:pinned': 'Cedar, pinned down. Get something heavy on those houses.',
  'D:broken': 'Cedar, one squad has had enough. They are coming back.',
  'D:cleared': 'Cedar, house is clear. We are in.',
  'D:hit': 'Cedar, carrier hit. Smoke out, backing it off.',
  'D:lost': 'Cedar, that carrier is gone.',
  'D:low': 'Cedar, running low on ammunition.',
  'D:spent': 'Cedar, there are not enough of us left. We are coming out.',
  'D:supplied': 'Cedar, lorries are here. Filling up.',
  'D:roger:attack': 'Cedar, going in.',
  'D:roger:support': 'Cedar, moving to cover.',
  'D:roger:hold': 'Cedar, holding here.',
  'D:roger:back': 'Cedar, falling back.',
  'E:contact': 'Elm, contact. Returning fire.',
  'E:there': 'Elm, we are there. Holding what we have.',
  'E:set': 'Elm, in position. We have it covered.',
  'E:pinned': 'Elm, pinned down. A bit of smoke would help.',
  'E:broken': 'Elm, one squad has had enough. Coming back.',
  'E:cleared': 'Elm, house is clear. We are in.',
  'E:low': 'Elm, running low on ammunition.',
  'E:spent': 'Elm, there are not enough of us left. We are coming out.',
  'E:supplied': 'Elm, lorries are here. Filling up.',
  'E:roger:attack': 'Elm, going in.',
  'E:roger:support': 'Elm, will cover from there.',
  'E:roger:hold': 'Elm, holding.',
  'E:roger:back': 'Elm, falling back.',
  'F:contact': 'Flint, contact. We can see them.',
  'F:set': 'Flint, in position. Good view from here.',
  'F:pinned': 'Flint, pinned down. They have found us.',
  'F:hit': 'Flint, carrier hit. Smoke out, backing it off.',
  'F:lost': 'Flint, we have lost a carrier.',
  'F:low': 'Flint, running low on ammunition.',
  'F:spent': 'Flint, there are not enough of us left. We are coming out.',
  'F:supplied': 'Flint, lorries are here. Filling up.',
  'F:roger:attack': 'Flint, going in.',
  'F:roger:support': 'Flint, moving. Will watch from there.',
  'F:roger:hold': 'Flint, holding here.',
  'F:roger:back': 'Flint, falling back.',
  'M:shot': 'Mortars, shot out. Nine rounds.',
  'M:smokeshot': 'Mortars, smoke on the way.',
  'H:took:south': 'Brigade. We have the south bank.',
  'H:took:old': 'Brigade. We have the old bridge.',
  'H:took:cross': 'Brigade. We have the bridgehead.',
  'H:took:square': 'Brigade. The town square is ours.',
  'H:took:junction': 'Brigade. We have the crossroads.',
  'H:took:station': 'Brigade. We have the station.',
  'H:gone:cross': 'Brigade. They have taken back the bridgehead.',
  'H:gone:square': 'Brigade. We have lost the town square.',
  'H:gone:old': 'Brigade. We have lost the old bridge.',
  'H:convoyhit': 'Brigade. They have hit the supply column on the road.',
  'H:fresh': 'Brigade. A fresh company is on the road to you.',
  'H:won': 'Brigade. The bridge is ours. Good work. Supply is rolling.',
  'H:lost': 'Brigade. That is enough. Pull them back over the river.',
};

/** What anyone may have to say. */
const ANY: Record<string, string> = {
  contact: 'contact. Returning fire.',
  there: 'we are there. Holding what we have.',
  set: 'in position. We have it covered.',
  pinned: 'pinned down. We need smoke, or something heavy on them.',
  broken: 'a squad has had enough. It is coming back.',
  cleared: 'house is clear. We are in.',
  lost: 'we have lost a carrier.',
  rocket: 'rockets, watch the vehicles.',
  hit: 'vehicle hit. Smoke out, backing it off.',
  kill: 'target. Their tank is finished.',
  low: 'running low on ammunition.',
  spent: 'there are not enough of us left. We are coming out.',
  supplied: 'lorries are here. We are filling up.',
  fresh: 'on the road and ready for orders.',
  'roger:attack': 'going in.',
  'roger:support': 'moving to cover.',
  'roger:hold': 'holding here.',
  'roger:back': 'falling back.',
};
const BRIGADE: Record<string, string> = {
  stood: 'They are going back over the river. The town is still ours. Good work.',
  fell: 'That is enough. Get your people out to the north.',
  convoyhit: 'They have hit the supply column on the road. That company goes without.',
};

/** The words for a report, or nothing if it is not worth the net. */
export function line(who: Who, key: string): string {
  const said = SPOKEN[`${who}:${key}`];
  if (said) return said;
  if (who === 'H') {
    const [what, of] = key.split(':');
    if (what === 'took') return `Brigade. We have ${PLACE[of]}.`;
    if (what === 'gone') return `Brigade. They have taken ${PLACE[of]}.`;
    if (what === 'convoy') return `Brigade. Lorries on the road to ${NAMES[of as Who]}.`;
    return BRIGADE[key] ? `Brigade. ${BRIGADE[key]}` : '';
  }
  return ANY[key] ? `${NAMES[who]}, ${ANY[key]}` : '';
}
