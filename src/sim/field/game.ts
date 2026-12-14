// One battle with its AI commander: what the worker, the tests and the headless runs tick.
import { type Battle, type Command, createBattle, hashBattle, step } from './battle';
import { createFieldAi, type FieldAi, thinkEnemy } from './ai';

export interface Game {
  b: Battle;
  ai: FieldAi;
}

export function createGame(seed = 1): Game {
  return { b: createBattle(seed), ai: createFieldAi() };
}

export function tickGame(g: Game, commands: readonly Command[] = []): void {
  step(g.b, commands);
  if (g.b.phase === 1) thinkEnemy(g.b, g.ai);
}

export function hashGame(g: Game): number {
  return hashBattle(g.b);
}
