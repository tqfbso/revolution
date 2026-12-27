// The first steps of somebody new, one line at a time. A step goes when it has been done, whether
// or not it was asked for yet.
import type { Army } from '../sim/front/armies';
import type { Card } from './hud';
import type { BattleKey } from '../sim/front/missions';
import type { Scene } from './maps';
import type { Play } from './play';

interface Step {
  text: string | ((p: Play) => string);
  card?: Card;
  done(p: Play, did: ReadonlySet<string>): boolean;
}
const ours = (p: Play) => p.war.holds.filter((h) => h.side === p.me).length;
const up = (p: Play, kind: string, begun = false) =>
  p.war.buildings.some((b) => b.side === p.me && b.kind === kind && (begun || p.war.standing(b)));

const steps_ = (tips: Scene['tips']): Step[] => [
  {
    text: 'Look around: move with W A S D, zoom with the mouse wheel or two fingers.',
    // Whoever builds first has found the way without it.
    done: (p, did) => did.has('moved') || up(p, 'barracks', true),
  },
  {
    text: 'Build a barracks. Pick its card, then click near your command post. In a highlighted house it costs half.',
    card: { t: 'build', kind: 'barracks' },
    done: (p) => up(p, 'barracks', true),
  },
  {
    text: `Your engineers are on it. Now drag a box around your riflemen and right-click ${tips.near}, the ring ${tips.where} of your base.`,
    done: (p, did) => did.has('go') || ours(p) > 0,
  },
  {
    text: `Capture ${tips.near}: get two soldiers there and clear out any enemies. Lorries will then bring its supplies to your base.`,
    done: (p) => ours(p) > 0,
  },
  {
    text: 'Train more riflemen. You need them to capture places and hold them.',
    card: { t: 'train', kind: 'rifle' },
    done: (_, did) => did.has('train:rifle'),
  },
  {
    text: 'Soldiers in houses are harder to hit. Select some and right-click a house to send them in.',
    done: (_, did) => did.has('house'),
  },
  {
    text: 'Capture a second place. Every place you hold brings in supplies by lorry.',
    done: (p) => ours(p) > 1,
  },
  {
    text: 'Invest early: buy a lorry. It makes one of your places yield half as much again, for the rest of the battle.',
    card: { t: 'train', kind: 'lorry' },
    done: (_, did) => did.has('train:lorry'),
  },
  {
    text: "Put a bunker inside a place you hold. While it stands the enemy can't capture the place, so your soldiers are free to attack.",
    card: { t: 'build', kind: 'bunker' },
    done: (p) => up(p, 'bunker', true),
  },
  {
    text: `Get ready for enemy tanks. Train a rocket team, or build an anti-tank gun ${tips.tanks}.`,
    card: { t: 'train', kind: 'rocket' },
    done: (p, did) => did.has('train:rocket') || up(p, 'gunpit', true) || up(p, 'armour', true),
  },
  {
    text: 'Build a motor pool, then a carrier. Vehicles and soldiers sent with one order arrive together.',
    card: { t: 'build', kind: 'motors' },
    done: (p) => up(p, 'motors', true),
  },
  ...(tips.more
    ? [
        {
          text: tips.more,
          done: (p: Play) => p.places.some((o, i) => o.sees && p.war.holds[i].side === p.me),
        },
      ]
    : []),
  {
    text: (p) =>
      `Now go for the win. Hold ${p.war.grip.places} of the ${p.places.length} places for ${Math.round(p.war.grip.need[p.me] / 60)} minutes, or destroy the enemy command post.`,
    done: (p) =>
      p.war.grip.held[p.me] > 0 ||
      p.war.buildings.some((b) => b.side !== p.me && b.kind === 'command' && b.known),
  },
];

/** The same for the Rebels, with what is theirs alone in place of what they do not have. */
const rebels = (tips: Scene['tips']): Step[] => {
  const l = steps_(tips);
  const change = (kind: string, o: Partial<Step>) => {
    const s = l.find((s) => s.card?.kind === kind);
    if (s) Object.assign(s, o);
  };
  change('barracks', {
    text: 'Build a safe house. Pick its card, then click near your command post. In a highlighted house it costs half.',
  });
  change('rifle', {
    text: 'Train more fighters. While they hold still the enemy sees them only from close by, and their first shots hit hardest.',
  });
  change('bunker', {
    text: "Put a gun nest inside a place you hold. While it stands the enemy can't capture the place, so your fighters are free to attack.",
  });
  change('rocket', {
    text: `Get ready for enemy tanks. Train a rocket team, and hide it in a house or a wood ${tips.tanks}.`,
  });
  change('motors', {
    text: 'Build a workshop, then a pickup. It is fast: take the places far from the fighting.',
  });
  l.splice(6, 0, {
    text: 'Dig a tunnel near a place you want. Pick its card and click far from your base: your soldiers then walk underground to it by themselves.',
    card: { t: 'build', kind: 'forward' },
    done: (p) => up(p, 'forward', true),
  });
  l.splice(-1, 0, {
    text: 'Let two sappers stand by a wrecked enemy tank. They get it going again, and it is yours.',
    done: (p) => p.war.live.some((u) => u.side === p.me && u.make >= 0),
  });
  return l;
};

/** A battle for two says itself what to do: only how to do it is left. */
const TWO: Step[] = [
  {
    text: 'Drag a box around your soldiers. Then right-click the gold marker: your goal is there.',
    done: (_, did) => did.has('go'),
  },
  {
    text: 'Now make more soldiers. Click your barracks and pick riflemen. Shift-click trains five at once.',
    card: { t: 'train', kind: 'rifle' },
    done: (_, did) => did.has('train:rifle'),
  },
  {
    text: 'You have plenty of supplies. Build a second barracks: two train twice as fast.',
    card: { t: 'build', kind: 'barracks' },
    done: (p) =>
      p.war.buildings.filter((b) => p.mine(b) && b.kind === 'barracks' && !b.dead).length > 1,
  },
  {
    text: 'Press T to select your whole army at once, then right-click the gold marker.',
    done: (_, did) => did.has('all'),
  },
  {
    text: 'Build a tank shed. Tanks break bunkers, and nothing leads an attack better.',
    card: { t: 'build', kind: 'armour' },
    done: (p) => p.war.buildings.some((b) => p.mine(b) && b.kind === 'armour' && !b.dead),
  },
  {
    text: 'Hold Option or Alt and click to show your friend a spot on the ground.',
    done: (p) => (p.two?.state.stage ?? 9) > 2,
  },
];

/** What a battle of the campaign wants, for somebody who has played the first one or none. */
const LOOK = (tips: Scene['tips']) => steps_(tips).slice(0, 2);
const CAMPAIGN: Partial<Record<BattleKey, (tips: Scene['tips']) => Step[]>> = {
  leave: (tips) => [
    ...LOOK(tips),
    {
      text: 'People wait at the square, the old bridge and the bridgehead. Lorries bring them to you while you hold those places.',
      done: (p) => p.war.goal.done > 0,
    },
    {
      text: 'Buy a lorry. Each one more brings people out faster.',
      card: { t: 'train', kind: 'lorry' },
      done: (_, did) => did.has('train:lorry'),
    },
    {
      text: 'Train riflemen and send them over the bridge to the square. That is where the enemy comes first.',
      card: { t: 'train', kind: 'rifle' },
      done: (_, did) => did.has('train:rifle'),
    },
    {
      text: 'Soldiers in houses are harder to hit. Select some and right-click a house by the square.',
      done: (_, did) => did.has('house'),
    },
    {
      text: 'Put an anti-tank gun by the bridge. The lorries need that road.',
      card: { t: 'build', kind: 'gunpit' },
      done: (p) => up(p, 'gunpit', true),
    },
    {
      text: (p) =>
        `Hold on until ${p.war.goal.need} people are out. If a place falls, take it back.`,
      done: (p) => p.war.goal.done >= p.war.goal.need,
    },
    {
      text: 'Enough are out. Whoever still makes it may fight beside you in the winter.',
      done: () => false,
    },
  ],
  castle: (tips) => [
    ...LOOK(tips),
    {
      text: `First capture ${tips.near}, for supplies. The castle is well guarded, so gather an army.`,
      done: (p) => ours(p) > 0,
    },
    {
      text: 'A bunker guards the castle. Rocket teams, mortars and tanks break it; rifles do not.',
      card: { t: 'train', kind: 'rocket' },
      done: (p, did) => did.has('train:rocket') || up(p, 'mortars', true) || up(p, 'armour', true),
    },
    {
      text: 'Go up to the castle through the woods. Soldiers among trees stay hidden from the tower.',
      done: (p) => p.war.goal.done > 0,
    },
    {
      text: 'You are on the air. Put a bunker beside the castle and hold on: they will want it back.',
      card: { t: 'build', kind: 'bunker' },
      done: () => false,
    },
  ],
};

const danger = (p: Play) =>
  p.war.live.some((u) => u.side !== p.me && u.kind === 'tank' && !u.dead && p.seen(u)) &&
  !up(p, 'gunpit') &&
  !p.war.live.some((u) => u.side === p.me && !u.dead && (u.kind === 'rocket' || u.kind === 'tank'));

/** Drones have hit something of his, and nothing he has brings them down. */
const hunted = (p: Play) =>
  p.war.struck[p.me] > 0 &&
  !up(p, 'jammer', true) &&
  !p.war.live.some((u) => u.side === p.me && !u.dead && (u.kind === 'ifv' || u.kind === 'flak'));

export function steps(
  tips: Scene['tips'],
  show: (text: string, card?: Card) => void,
  battle?: BattleKey,
  army: Army = 'regular',
  two = false,
) {
  const STEPS = two
    ? TWO
    : ((battle && CAMPAIGN[battle]) ?? (army === 'rebel' ? rebels : steps_))(tips);
  const did = new Set<string>();
  let i = 0;
  let quiet = false;
  let wait = 0;
  /** for how long he has been told about drones, in seconds */
  let told = 0;
  return {
    /** How far somebody is with them, and to go on from there. */
    get at() {
      return { i, did: [...did] };
    },
    from(o: { i: number; did: readonly string[] }) {
      i = Math.max(0, Number(o.i) || 0);
      for (const d of o.did) did.add(String(d));
    },
    did: (what: string) => void did.add(what),
    quiet(on: boolean) {
      quiet = on;
      show('');
    },
    step(p: Play, dt: number) {
      if (quiet) return;
      if (p.war.over !== null) return show('');
      // A tank in sight and nothing against it comes before everything else.
      if (!two && danger(p)) {
        show(
          army === 'rebel'
            ? "Enemy tank! Rifles can't hurt it. Stop it with rocket teams in houses or a crawler bomb, or let it come close: fighters throw petrol bombs."
            : "Enemy tank! Rifles can't hurt it. Stop it with rocket teams in houses, an anti-tank gun or a tank of your own.",
          { t: 'train', kind: 'rocket' },
        );
        return;
      }
      if (!two && told < 40 && hunted(p)) {
        told += dt;
        if (army === 'rebel')
          show(
            'Enemy drones are hunting your vehicles. Pickups and gun trucks shoot them down. Keep one near whatever they go for.',
            { t: 'train', kind: 'flak' },
          );
        else
          show(
            'Enemy drones are hunting your vehicles and guns. A jammer drops every drone that comes near it. Anti-air guns shoot them down from far away.',
            { t: 'build', kind: 'jammer' },
          );
        return;
      }
      if (i >= STEPS.length) return show('');
      if (STEPS[i].done(p, did)) {
        i++;
        wait = 1.2;
        show('');
        return;
      }
      wait -= dt;
      const { text, card } = STEPS[i];
      if (wait <= 0) show(typeof text === 'string' ? text : text(p), card);
    },
  };
}
