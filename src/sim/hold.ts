// The end of a battle on the large ground: the army that holds most of the country long
// enough has won it, and the other side's government asks for terms. Taking the enemy
// headquarters still ends it at once; this is the other way, and it makes the flags, not one
// building two miles behind the lines, what the battle is about.
import { NO_TEAM, TICK_RATE, type World } from './world';

/** Seconds an army has to hold the flags. */
export const HOLD_SECONDS = 420;

/** Flags it takes, of `flags` on the map: seven in ten. */
export function holdFlags(flags: number): number {
  return Math.ceil((flags * 7) / 10);
}

/** The army that holds flags enough, or -1. */
export function holder(w: World): number {
  const held = [0, 0, 0, 0];
  for (let t = 0; t < w.map.townCount; t++) {
    const owner = w.townOwner[t];
    if (owner !== NO_TEAM) held[owner]++;
  }
  const need = holdFlags(w.map.townCount);
  return w.map.townCount === 0 ? -1 : held.findIndex((n) => n >= need);
}

/** The clock. It is counted from the world alone, once a second, so every machine agrees. */
export class Hold {
  /** Whose clock runs (-1: nobody's), the seconds on it, and who has won (-1: nobody yet). */
  team = -1;
  seconds = 0;
  winner = -1;

  advance(w: World): void {
    if (this.winner >= 0 || w.tick % TICK_RATE !== 0) return;
    const now = holder(w);
    if (now >= 0 && (now === this.team || this.seconds === 0)) {
      this.team = now;
      if (++this.seconds >= HOLD_SECONDS) this.winner = now;
    } else if (this.seconds > 0) {
      // Lost his grip: the clock runs back, twice as fast when the other side has it now.
      this.seconds = Math.max(0, this.seconds - (now >= 0 ? 2 : 1));
      if (this.seconds === 0) this.team = -1;
    }
  }
}
