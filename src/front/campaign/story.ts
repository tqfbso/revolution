// The campaign in words: where and when, what is at stake, and what came of it.
import type { Level } from '../../sim/front/commander';
import type { UnitKind } from '../../sim/front/kinds';
import {
  type BattleKey,
  goalOf,
  type Help,
  type Mission,
  type Result,
  volunteers,
} from '../../sim/front/missions';
import { counted } from '../words';

interface Story {
  title: string;
  when: string;
  text(m: Mission): string;
  goal(level: Level): string;
  end(r: Result): [title: string, text: string];
}
const minutes = (level: Level) => {
  const g = goalOf('castle', level);
  return g ? g.seconds / 60 : 0;
};
export const STORY: Record<BattleKey, Story> = {
  leave: {
    title: 'Everyone out',
    when: 'Brodna, October',
    text: () =>
      'They came over the border at dawn, and no help is on its way. Hold the town while the lorries bring its people to your side of the river.',
    goal: (level) => {
      const g = goalOf('leave', level);
      return g?.k === 'people'
        ? `Bring ${g.need} people to your command post in ${g.seconds / 60} minutes.`
        : '';
    },
    end: (r) =>
      r.won
        ? [
            'They got out',
            `${r.people} people are safe in the hills, and some of them want to fight.`,
          ]
        : ['Too few<br>got out', `The town is theirs. ${r.people} people made it to the hills.`],
  },
  castle: {
    title: 'The voice<br>on the hill',
    when: 'Strazna, January',
    text: () =>
      'The country has heard nothing all winter. A transmitter still stands in the castle tower, and they are sitting on it. Take it, and tell everyone that Brodna has not given up.',
    goal: (level) => `Hold the castle for ${minutes(level)} minutes in all.`,
    end: (r) =>
      r.won
        ? [
            'The country<br>heard you',
            'In Brodna, people are taking rifles out of their cellars. Two parts of the town will be yours when you come.',
          ]
        : ['Silence', 'Nobody heard you. You will go home without help, but you will go.'],
  },
  home: {
    title: 'Home',
    when: 'Brodna, March',
    text: (m) =>
      m.risen
        ? 'This time you come from the far side. The town has risen: the old bridge and the west bank are held for you.'
        : 'This time you come from the far side. They have dug in where you once held out, and nobody in the town knows you are coming.',
    goal: () => 'Destroy their command post, or hold most of the town for four minutes.',
    end: (r) =>
      r.won
        ? [
            'Brodna<br>is free',
            'The people you brought out in October are walking back over the bridge.',
          ]
        : ['Not<br>this time', 'The town is still theirs. But now you know the way.'],
  },
};
export const plain = (title: string) => title.replace('<br>', ' ');

export const HELP: Record<Help, [name: string, what: string]> = {
  engineers: ['Engineers', 'Six more builders and 600 supplies, for a base that is up in no time.'],
  armour: ['Tanks', 'Two tanks with full crews, from the first minute.'],
  drones: ['Drones', 'Six drone pilots. They hit vehicles and bunkers from 420 m away.'],
  guns: ['Howitzer', 'A howitzer and six machine gunners, to stop them far out.'],
};

const LARGE: UnitKind[] = ['tank', 'howitzer', 'ifv', 'flak', 'plough'];
/** Who comes along, in a line: the vehicles first. */
export function along(m: Mission): string {
  const kinds = Object.keys(m.army) as UnitKind[];
  const l = [...LARGE.filter((k) => m.army[k]), ...kinds.filter((k) => !LARGE.includes(k))].map(
    (k) => counted(m.army[k] ?? 0, k, 'regular'),
  );
  const some = m.battle === 'castle' ? volunteers(m.people) : 0;
  if (some) l.push(`${some} volunteer${some === 1 ? '' : 's'}`);
  if (m.supplies) l.push(`${m.supplies} supplies`);
  return l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : (l[0] ?? '');
}
