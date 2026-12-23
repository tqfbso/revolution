// One game of the Velna: the war, whoever the computer plays, and the orders of everyone, carried
// out at the start of the tick they are meant for.
import type { Field } from '../company/field';
import { commander, EARNS, type Level } from './commander';
import { type Command, type Side, war } from './war';

export interface Setup {
  seed: number;
  /** which sides the computer plays, and how well */
  computer: [Level | null, Level | null];
}

export type Game = ReturnType<typeof game>;

export function game(f: Field, { seed, computer }: Setup) {
  const earns = (l: Level | null) => (l ? EARNS[l] : 100);
  const w = war(f, seed, { income: [earns(computer[0]), earns(computer[1])] });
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
