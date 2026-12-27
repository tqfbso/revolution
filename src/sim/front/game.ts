// One game of the Velna: the war, whoever the computer plays, and the orders of everyone, carried
// out at the start of the tick they are meant for.
import type { Field } from '../company/field';
import { FNV_OFFSET, hashArray } from '../hash';
import type { Army } from './armies';
import { commander, earnsOf, HELP, type Level, PATIENCE } from './commander';
import { type Heap, read, SAVED, type Text, write } from './keep';
import { type Mission, optionsOf } from './missions';
import { duo, optionsOf as optionsOfTwo } from './duo';
import { type MapKey, MAPS } from './places';
import {
  type Command,
  GRIP,
  type Reserves,
  RESERVES,
  type Seat,
  type Side,
  START,
  war,
} from './war';

export interface Setup {
  seed: number;
  /** where it is fought, Brodna if not said; the Field has to be of the same place */
  map?: MapKey;
  /** the army of each side, the regular one if not said */
  armies?: [Army, Army];
  /** which sides the computer plays, and how well */
  computer: [Level | null, Level | null];
  /** a battle of the campaign: what it is about, and what came of those before it. Side 0 plays it. */
  mission?: Mission;
  /** two on side 0, each with a base and an army of his own, and one goal after the other: duo.ts.
   * Side 1 is no commander then, but whoever sends the enemy their way. */
  duo?: boolean;
  /** for trying things out: what each side earns, in % of a person's */
  income?: [number, number];
  /** for measuring: so many more units for each side from the start */
  host?: number;
  /** for looking at them: what each side has besides what everybody starts with */
  bring?: [Reserves, Reserves];
}

/** What a page tells the game besides the orders of a player: who of the two is there. Where nobody
 * is, the computer leads that army. */
export interface Man {
  k: 'man';
  side: Side;
  by: Seat;
  on: boolean;
}
export type Order = Command | Man;

export type Game = ReturnType<typeof game>;

/** A battle as it stood between two ticks. */
export interface Saved {
  v: number;
  /** what the ground it was fought on adds up to: ways and houses go by its cells */
  field: number;
  setup: Setup;
  text: Text;
  /** the ways as they were, for tests; without them they are found again when it is read */
  heaps?: Heap[];
}
const sums = new WeakMap<Field, number>();
export const sumOf = (f: Field): number => {
  let h = sums.get(f);
  if (h === undefined) {
    h = hashArray(FNV_OFFSET, f.houses);
    for (const row of [f.foot, f.tracks, f.house]) h = hashArray(h, row);
    sums.set(f, h);
  }
  return h;
};

/** `from`: a battle to go on with, of the same setup. Throws if this version can not. */
export function game(f: Field, setup: Setup, from?: Saved) {
  const { seed, map, armies, computer, income, host, bring, mission } = setup;
  const earns = (side: Side) => {
    const l = computer[side];
    return l ? earnsOf(l, armies?.[side] ?? 'regular') : 100;
  };
  const begins = (side: Side) => ((income?.[side] ?? earns(side)) < 100 ? 500 : START.supplies);
  const patience = (l: Level | null) => (l ? PATIENCE[l] : GRIP.seconds);
  const help = (l: Level | null) => (l ? HELP[l] : RESERVES);
  const w = war(f, seed, {
    map: map && MAPS[map],
    armies,
    host,
    bring,
    grip: [patience(computer[0]), patience(computer[1])],
    reserves: [help(computer[0]), help(computer[1])],
    income: income ?? [earns(0), earns(1)],
    // What it starts with, the computer has less of too.
    supplies: [begins(0), begins(1)],
    ...(mission && optionsOf(mission, computer[1] ?? 'normal')),
    ...(setup.duo && optionsOfTwo(computer[1] ?? 'easy')),
  });
  const two = setup.duo ? duo(w, computer[1] ?? 'easy', seed) : null;
  const minds = computer.flatMap((l, side) =>
    l && !two ? [commander(w, side as Side, l, seed * 7 + side + 1)] : [],
  );
  const waiting: Order[] = [];
  const all = (exact: boolean) => ({
    war: w.keep(exact),
    minds: minds.map((m) => m.keep()),
    waiting,
    ...(two && { two: two.keep() }),
  });
  if (from) {
    if (from.v !== SAVED) throw new Error('saved by another version');
    if (from.field !== sumOf(f)) throw new Error('another map');
    const o = read(from.text, from.heaps) as ReturnType<typeof all>;
    w.put(o.war);
    minds.forEach((m, i) => m.put(o.minds[i]));
    waiting.push(...o.waiting);
    if (two && o.two) two.put(o.two);
  }
  return {
    war: w,
    minds,
    /** the battle for two, if this is one */
    two,
    /** To be called between two ticks. */
    save(exact = false): Saved {
      const heaps: Heap[] = [];
      const swap = (o: object) => w.ground.swap(o, exact);
      const text = write(all(exact), swap, exact ? heaps : undefined);
      return { v: SAVED, field: sumOf(f), setup, text, ...(exact && { heaps }) };
    },
    /** To be carried out next tick. */
    give(c: Order) {
      waiting.push(c);
    },
    step() {
      for (const c of waiting)
        if (c.k !== 'man') w.run(c);
        else if (two) two.man[c.by] = c.on;
      waiting.length = 0;
      for (const m of minds) for (const c of m.think().slice()) w.run(c);
      two?.step();
      w.step();
    },
  };
}

/** Whether a battle saved by an older build can be played on: it is read, and tried for some
 * seconds that nobody sees. `write` refuses anything that is not a whole number by then. */
export function goesOn(f: Field, from: Saved): boolean {
  try {
    const g = game(f, from.setup, from);
    for (let i = 0; i < 100; i++) {
      g.step();
      g.war.events.length = 0;
    }
    g.save();
    return true;
  } catch {
    return false;
  }
}
