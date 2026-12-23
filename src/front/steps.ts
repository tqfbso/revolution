// The first steps of somebody new, one line at a time. A step goes when it has been done, whether
// or not it was asked for yet.
import type { Card } from './hud';
import type { Play } from './play';

interface Step {
  text: string;
  card?: Card;
  done(p: Play, did: ReadonlySet<string>): boolean;
}
const ours = (p: Play) => p.war.holds.filter((h) => h.side === p.me).length;
const up = (p: Play, kind: string, begun = false) =>
  p.war.buildings.some((b) => b.side === p.me && b.kind === kind && (begun || p.war.standing(b)));

const STEPS: Step[] = [
  {
    text: 'Move the view with W A S D and zoom with the wheel or two fingers.',
    done: (_, did) => did.has('moved'),
  },
  {
    text: 'Build a barracks. Choose the card, then click near your command post, or on a house that lights up for half the price.',
    card: { t: 'build', kind: 'barracks' },
    done: (p) => up(p, 'barracks', true),
  },
  {
    text: 'Your engineers are on their way. Meanwhile drag a box around your riflemen and right-click on the south bank, the ring to the north-east.',
    done: (p, did) => did.has('go') || ours(p) > 0,
  },
  {
    text: 'Hold a place and lorries bring its supplies home. Take the south bank.',
    done: (p) => ours(p) > 0,
  },
  {
    text: 'Raise more riflemen, and a rocket team against vehicles.',
    card: { t: 'train', kind: 'rifle' },
    done: (_, did) => did.has('train:rifle') || did.has('train:rocket'),
  },
  {
    text: 'Soldiers in houses are hard to hit. Pick some and right-click on a house to send them in.',
    done: (_, did) => did.has('house'),
  },
  {
    text: 'Take a second place. Each one earns supplies and lets you lead a bigger army.',
    done: (p) => ours(p) > 1,
  },
  {
    text: 'Build a motor pool, then a carrier. Send vehicles and soldiers with one click and they arrive together.',
    card: { t: 'build', kind: 'motors' },
    done: (p) => up(p, 'motors', true),
  },
  {
    text: 'Their command post is in the north, over the river. Bring it down to win.',
    done: (p) => p.war.buildings.some((b) => b.side !== p.me && b.kind === 'command' && b.known),
  },
];

export function steps(show: (text: string, card?: Card) => void) {
  const did = new Set<string>();
  let i = 0;
  let quiet = false;
  let wait = 0;
  return {
    did: (what: string) => void did.add(what),
    quiet() {
      quiet = true;
      show('');
    },
    step(p: Play, dt: number) {
      if (quiet || i >= STEPS.length) return;
      if (p.war.over !== null) return show('');
      if (STEPS[i].done(p, did)) {
        i++;
        wait = 1.2;
        show('');
        return;
      }
      wait -= dt;
      if (wait <= 0) show(STEPS[i].text, STEPS[i].card);
    },
  };
}
