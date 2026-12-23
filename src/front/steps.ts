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
    text: 'Look around: move with W A S D, zoom with the mouse wheel or two fingers.',
    done: (_, did) => did.has('moved'),
  },
  {
    text: 'Build a barracks. Pick its card, then click near your command post. In a highlighted house it costs half.',
    card: { t: 'build', kind: 'barracks' },
    done: (p) => up(p, 'barracks', true),
  },
  {
    text: 'Your engineers are on it. Now drag a box around your riflemen and right-click the south bank, the ring north-east of your base.',
    done: (p, did) => did.has('go') || ours(p) > 0,
  },
  {
    text: 'Capture the south bank: get two soldiers there and clear out any enemies. Lorries will then bring its supplies to your base.',
    done: (p) => ours(p) > 0,
  },
  {
    text: 'Train more riflemen, and a rocket team to stop vehicles.',
    card: { t: 'train', kind: 'rifle' },
    done: (_, did) => did.has('train:rifle') || did.has('train:rocket'),
  },
  {
    text: 'Soldiers in houses are harder to hit. Select some and right-click a house to send them in.',
    done: (_, did) => did.has('house'),
  },
  {
    text: 'Capture a second place. Every place you hold brings in supplies and raises your army limit.',
    done: (p) => ours(p) > 1,
  },
  {
    text: 'Build a motor pool, then a carrier. Vehicles and soldiers sent with one order arrive together.',
    card: { t: 'build', kind: 'motors' },
    done: (p) => up(p, 'motors', true),
  },
  {
    text: 'Now go for the win. Cross the river, find the enemy command post in the north and destroy it.',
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
