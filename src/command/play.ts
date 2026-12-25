// The battle as the screen sees it: the rules (src/sim/company) run in whole numbers and ticks,
// and this turns them into metres, seconds and names, and remembers where everyone stood a tick
// ago so that the picture can run smoothly between two. Nothing here changes the battle except by
// giving orders.
import { type Car, type Company, type Man, type Task, TPS } from '../sim/company/battle';
import { PLACES } from '../sim/company/brodna';
import { type Field, openField } from '../sim/company/field';
import { type Choice, game, USUAL } from '../sim/company/game';
import { dir, downhill, type Way } from '../sim/company/ways';
import { BASE } from './models';

export { USUAL };
export type { Car, Choice, Company, Man, Task };
export const TICK = 1 / TPS;
export const M = 1000;
export const TURN = (2 * Math.PI) / 65536;

/** Who speaks: the six companies by their place, two that come later, the mortars, brigade. */
export type Who = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'R' | 'S' | 'M' | 'H';
const SLOTS: Who[] = ['A', 'B', 'C', 'D', 'E', 'F'];
const LATER: Who[] = ['R', 'S'];

export interface Place {
  key: string;
  x: number;
  z: number;
  r: number;
}
export const places: Place[] = PLACES.map((p) => ({
  key: p.key,
  x: p.x / M,
  z: p.z / M,
  r: p.r / M,
}));

export async function loadField(file = 'field.bin'): Promise<Field> {
  const packed = await fetch(`${BASE}${file}`);
  if (!packed.ok || !packed.body) throw new Error('the ground did not load');
  const raw = packed.body.pipeThrough(new DecompressionStream('deflate-raw'));
  return openField(await new Response(raw).arrayBuffer());
}

export type Play = ReturnType<typeof play>;

export function play(field: Field, seed: number, choice: Choice & { plan?: string }) {
  const g = game(field, seed, choice);
  const b = g.battle;
  /** x, z of each man and x, z, yaw of each vehicle, one tick ago */
  const men: number[] = [];
  const cars: number[] = [];
  const keep = () => {
    b.men.forEach((m, i) => {
      men[i * 2] = m.x;
      men[i * 2 + 1] = m.z;
    });
    b.cars.forEach((c, i) => {
      cars[i * 3] = c.x;
      cars[i * 3 + 1] = c.z;
      cars[i * 3 + 2] = c.yaw;
    });
  };
  keep();
  const later: number[] = [];

  const mm = (v: number) => Math.round(v * M);
  const self = {
    game: g,
    battle: b,
    tick() {
      keep();
      g.step();
    },
    /** seconds since the start */
    get now() {
      return b.tick * TICK;
    },
    get over() {
      return g.over;
    },
    since: (tick: number) => (b.tick - tick) * TICK,
    /** Where a man or vehicle is, `a` of the way from the last tick to this one, in metres. */
    manAt(m: Man, a: number, out: { x: number; z: number }) {
      const i = m.id * 2;
      const [px, pz] = [men[i] ?? m.x, men[i + 1] ?? m.z];
      // Out of a door or off a lorry: no gliding there.
      const far = Math.abs(m.x - px) + Math.abs(m.z - pz) > 3000;
      out.x = (far ? m.x : px + (m.x - px) * a) / M;
      out.z = (far ? m.z : pz + (m.z - pz) * a) / M;
    },
    carAt(c: Car, a: number, out: { x: number; z: number; yaw: number; turned: number }) {
      const i = c.id * 3;
      const [px, pz, py] = [cars[i] ?? c.x, cars[i + 1] ?? c.z, cars[i + 2] ?? c.yaw];
      const d = ((c.yaw - py + 98304) & 65535) - 32768;
      out.x = (px + (c.x - px) * a) / M;
      out.z = (pz + (c.z - pz) * a) / M;
      out.turned = d * TURN;
      out.yaw = (py + d * a) * TURN;
    },
    who(co: number): Who {
      const c = b.companies[co];
      if (!c || c.side || c.kind === 'supply') return 'H';
      if (co < 6) return SLOTS[c.slot];
      if (!later.includes(co)) later.push(co);
      return LATER[later.indexOf(co)] ?? 'H';
    },
    /** The company in each of the player's six places: the last to have come there. */
    mine(): (Company | null)[] {
      const out: (Company | null)[] = [null, null, null, null, null, null];
      for (const c of b.companies) if (!c.side && c.kind !== 'supply') out[c.slot] = c;
      return out;
    },
    ready: (c: Company | null | undefined): c is Company => !!c && !c.gone && !c.spent,
    middle(co: number): { x: number; z: number; n: number } {
      const m = b.middle(co);
      return { x: m.x / M, z: m.z / M, n: m.n };
    },
    strength: (c: Company) => b.strength(c) / 1000,
    /** The way a company will take, or has still to go, as points in metres. */
    path(c: Company): [number, number][] {
      const m = b.middle(c.id);
      const out: [number, number][] = [[m.x / M, m.z / M]];
      const way: Way | null = c.foot ?? c.tracks;
      if (way) {
        let [x, z] = [m.x, m.z];
        for (let i = 0; i < 400; i++) {
          if (Math.hypot(x - c.order.x, z - c.order.z) < 8000 || !downhill(way, x, z)) break;
          x += dir.x * 6;
          z += dir.z * 6;
          if (i % 4 === 3) out.push([x / M, z / M]);
        }
      }
      out.push([c.order.x / M, c.order.z / M]);
      return out;
    },
    order(co: number, task: Task, x = 0, z = 0) {
      g.give({ k: 'order', side: 0, co, task, x: mm(x), z: mm(z) });
      // Before the start the whole way is worked out at once, to be drawn on the map.
      if (!b.live) b.ready();
    },
    fire(kind: 'he' | 'smoke', x: number, z: number) {
      g.give({ k: 'fire', side: 0, kind, x: mm(x), z: mm(z) });
    },
    /** Places held, and how much longer they have to be, in seconds; -1 when it is not enough. */
    score() {
      const held = g.holding(0);
      return {
        ours: g.holds.filter((h) => h.side === 0).length,
        left: held ? Math.max(0, (g.rules.hold - held) * TICK) : -1,
        theirs: g.holding(1) ? Math.max(0, (g.rules.hold - g.holding(1)) * TICK) : -1,
        clock: Math.max(0, (g.rules.last - b.tick) * TICK),
      };
    },
  };
  return self;
}
