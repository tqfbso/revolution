// The war as the screen sees it: turns the whole numbers and ticks of the rules (src/sim/front)
// into metres and seconds, and remembers where everything was a tick ago so that the picture runs
// smoothly between two. Nothing here changes the war except by giving orders.
import type { Field } from '../sim/company/field';
import { game, type Man, type Saved, type Setup } from '../sim/front/game';
import { BUILDINGS } from '../sim/front/kinds';
import { type Building, type Command, type Seat, TPS, type Unit } from '../sim/front/war';
import { type Town, WATER } from '../command/town';

export type { Building, Command, Unit };
export const TICK = 1 / TPS;
export const M = 1000;
export const TURN = (2 * Math.PI) / 65536;
export const mm = (v: number) => Math.round(v * M);

/** the deck of a floating bridge */
export const DECK = WATER + 0.65;

type Plain<T> = T extends unknown ? Omit<T, 'side'> : never;
/** An order without saying whose it is. */
export type Order = Plain<Command> | Omit<Man, 'side'>;

export type Play = ReturnType<typeof play>;

/** `me`: the side at this screen; `by`: which of the two on it, where they are two; `from`: a
 * battle saved before. */
export function play(
  field: Field,
  town: Town,
  setup: Setup,
  from?: Saved,
  me: 0 | 1 = 0,
  by: Seat = 0,
) {
  const g = game(field, setup, from);
  const w = g.war;
  /** x, z, yaw a tick ago, by the unit's number */
  const was: number[] = [];
  const keep = () => {
    // The fallen and the wrecks too: a wreck can be pushed.
    for (const u of w.units) {
      if (u.gone) continue;
      const i = u.id * 3;
      was[i] = u.x;
      was[i + 1] = u.z;
      was[i + 2] = u.yaw;
    }
  };
  keep();
  const decks: Building[] = [];
  return {
    me,
    by,
    /** the goals of a battle for two, or null */
    two: g.two,
    /** Whoever is at this screen commands it. */
    mine: (o: { side: 0 | 1; by: Seat }) => o.side === me && o.by === by,
    war: w,
    save: () => g.save(),
    /** the ground both sides want, in metres */
    places: w.map.places.map((o) => ({ ...o, x: o.x / M, z: o.z / M, r: o.r / M })),
    decks,
    tick() {
      keep();
      g.step();
    },
    /** An order of the player at this screen. */
    give(o: Order) {
      g.give({ ...o, side: me, ...(g.two && { by }) } as Command);
    },
    /** One that says itself whose it is. */
    carry(o: Order) {
      g.give({ ...o, side: me } as Command | Man);
    },
    /** seconds since the start */
    get now() {
      return w.tick * TICK;
    },
    since: (tick: number) => (w.tick - tick) * TICK,
    at(u: Unit, a: number, out: { x: number; z: number; yaw: number; turned: number }) {
      const i = u.id * 3;
      const far =
        was[i] === undefined || Math.abs(u.x - was[i]) + Math.abs(u.z - was[i + 1]) > 3000;
      const [px, pz, py] = far ? [u.x, u.z, u.yaw] : [was[i], was[i + 1], was[i + 2]];
      const d = ((u.yaw - py + 98304) & 65535) - 32768;
      out.x = (px + (u.x - px) * a) / M;
      out.z = (pz + (u.z - pz) * a) / M;
      out.turned = d * TURN;
      out.yaw = (py + d * a) * TURN;
    },
    /** Our own, or seen by one of ours in the last few seconds. */
    seen(u: Unit) {
      if (u.side === me || w.over !== null) return true;
      return (u.dead || w.tick) - u.seen < 5 * TPS;
    },
    height(x: number, z: number): number {
      const h = town.height(x, z);
      if (h > DECK) return h;
      for (const b of decks) {
        const [dx, dz] = [x - b.x / M, z - b.z / M];
        const [s, c] = [Math.sin(b.yaw * TURN), Math.cos(b.yaw * TURN)];
        const half = Math.hypot(b.x1 - b.x, b.z1 - b.z) / M;
        if (Math.abs(dx * s + dz * c) < half + 1 && Math.abs(dx * c - dz * s) < 3.6) return DECK;
      }
      return h;
    },
  };
}

/** The ground a building stands on: as high as the highest of its corners. */
export function footing(
  town: Town,
  b: { kind: Building['kind']; x: number; z: number; yaw: number },
) {
  const o = BUILDINGS[b.kind];
  const [s, c] = [Math.sin(b.yaw), Math.cos(b.yaw)];
  let top = -1e9;
  for (const i of [-1, 0, 1])
    for (const j of [-1, 0, 1]) {
      const [across, ahead] = [(i * o.hw) / M, (j * o.hl) / M];
      top = Math.max(top, town.height(b.x + ahead * s + across * c, b.z + ahead * c - across * s));
    }
  return top;
}
