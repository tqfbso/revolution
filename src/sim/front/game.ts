// One game of the Velna: the war, whoever the computer plays, and the orders of everyone, carried
// out at the start of the tick they are meant for.
import type { Field } from '../company/field';
import { commander, EARNS, HELP, type Level, PATIENCE } from './commander';
import { type Mission, optionsOf } from './missions';
import { type MapKey, MAPS } from './places';
import { type Command, GRIP, RESERVES, type Side, START, war } from './war';

export interface Setup {
  seed: number;
  /** where it is fought, Brodna if not said; the Field has to be of the same place */
  map?: MapKey;
  /** which sides the computer plays, and how well */
  computer: [Level | null, Level | null];
  /** a battle of the campaign: what it is about, and what came of those before it. Side 0 plays it. */
  mission?: Mission;
  /** for trying things out: what each side earns, in % of a person's */
  income?: [number, number];
  /** for measuring: so many more units for each side from the start */
  host?: number;
}

export type Game = ReturnType<typeof game>;

export function game(f: Field, { seed, map, computer, income, host, mission }: Setup) {
  const earns = (l: Level | null) => (l ? EARNS[l] : 100);
  const begins = (l: Level | null, k = earns(l)) => (k < 100 ? 500 : START.supplies);
  const patience = (l: Level | null) => (l ? PATIENCE[l] : GRIP.seconds);
  const help = (l: Level | null) => (l ? HELP[l] : RESERVES);
  const w = war(f, seed, {
    map: map && MAPS[map],
    host,
    grip: [patience(computer[0]), patience(computer[1])],
    reserves: [help(computer[0]), help(computer[1])],
    income: income ?? [earns(computer[0]), earns(computer[1])],
    // What it starts with, the computer has less of too.
    supplies: [begins(computer[0], income?.[0]), begins(computer[1], income?.[1])],
    ...(mission && optionsOf(mission, computer[1] ?? 'normal')),
  });
  const minds = computer.flatMap((l, side) =>
    l ? [commander(w, side as Side, l, seed * 7 + side + 1)] : [],
  );
  const waiting: Command[] = [];
  return {
    war: w,
    minds,
    /** To be carried out next tick. */
    give(c: Command) {
      waiting.push(c);
    },
    step() {
      for (const c of waiting) w.run(c);
      waiting.length = 0;
      for (const m of minds) for (const c of m.think().slice()) w.run(c);
      w.step();
    },
  };
}
