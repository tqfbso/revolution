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
  'M:shot': 'Mortars, shot out. Nine rounds.',
  'M:smokeshot': 'Mortars, smoke on the way.',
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
