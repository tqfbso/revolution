// What friends' browsers say to each other, and the check on everything that comes in: another
// browser is never trusted to send something the rules can read.
import { BUILDINGS, UNITS } from '../../sim/front/kinds';
import type { Level } from '../../sim/front/commander';
import { BATTLES, type Mission, readMission } from '../../sim/front/missions';
import { type MapKey, MAPS } from '../../sim/front/places';
import type { Order } from '../play';

/** players on one side, the host included */
export const PLAYERS = 4;
export const NAME = 16;
/** More does not fit in one message of the line (PeerJS takes 16,300 bytes). */
const FULL = 9000;
/** A saved battle goes in pieces; a quotation mark in it takes twice the room. */
const PIECE = 7000;
/** The longest battle that was measured makes 40 of them. */
const PIECES = 400;

/** An order and the tick it is carried out on. */
export type Entry = [tick: number, o: Order];
export interface Seat {
  name: string;
  here: boolean;
}
/** Where somebody looks and what they have selected. */
export interface Look {
  x: number;
  z: number;
  units: number[];
}

export type Msg =
  /** guest: let me in. `match` and `from`: the battle it has already, and how far it knows it */
  | { t: 'hello'; build: string; name: string; id: string; match: string; from: number }
  /** host: no, because the game is another version, or there is no room */
  | { t: 'no'; why: 'build' | 'full' }
  /** host: how things stand; sent again whenever that changes */
  | {
      t: 'room';
      match: string;
      seed: number;
      map: MapKey;
      level: Level;
      live: boolean;
      /** a battle of the host's campaign */
      mission?: Mission;
      you: number;
      seats: Seat[];
      /** a battle gone on with: so many pieces of it follow, for whoever has none of it yet */
      saved: number;
    }
  | { t: 'saved'; i: number; s: string }
  /** host: every order up to tick `to`, and now and then what the war adds up to at that tick */
  | { t: 'f'; to: number; l: Entry[]; hash?: number }
  /** guest: an order */
  | { t: 'give'; o: Order }
  | ({ t: 'look'; seat: number } & Look)
  | { t: 'mark'; seat: number; x: number; z: number }
  | { t: 'alive' };

type Any = Record<string, unknown>;
const int = (v: unknown, lo: number, hi: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;
const text = (v: unknown, most: number): v is string => typeof v === 'string' && v.length <= most;
const spot = (o: Any) => int(o.x, -1e6, 1e6) && int(o.z, -1e6, 1e6);
const id = (v: unknown) => int(v, 0, 1e6);
const ids = (v: unknown): v is number[] => Array.isArray(v) && v.length <= 600 && v.every(id);
const TICKS = 2 ** 31;

export function clean(name: unknown): string {
  return typeof name === 'string' ? name.replace(/\s+/g, ' ').trim().slice(0, NAME) : '';
}

/** The order with nothing in it but what the rules read, or null if it is not one. */
export function order(v: unknown): Order | null {
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Any;
  const { k, units, building, x, z } = o;
  if (k === 'go')
    return ids(units) && spot(o) && typeof o.rush === 'boolean'
      ? ({ k, units, x, z, rush: o.rush } as Order)
      : null;
  if (k === 'hit')
    return ids(units) && int(o.unit, -1, 1e6) && int(building, -1, 1e6)
      ? { k, units, unit: o.unit, building }
      : null;
  if (k === 'house')
    return ids(units) && int(o.house, 0, 9999) ? { k, units, house: o.house } : null;
  if (k === 'stop') return ids(units) ? { k, units } : null;
  if (k === 'work') return ids(units) && id(building) ? ({ k, units, building } as Order) : null;
  if (k === 'build')
    return ids(units) &&
      spot(o) &&
      typeof o.kind === 'string' &&
      Object.hasOwn(BUILDINGS, o.kind) &&
      o.kind !== 'command' &&
      int(o.yaw, 0, 65535) &&
      int(o.house, -1, 9999)
      ? ({ k, units, kind: o.kind, x, z, yaw: o.yaw, house: o.house } as Order)
      : null;
  if (k === 'scrap' || k === 'cancel') return id(building) ? ({ k, building } as Order) : null;
  if (k === 'train')
    return id(building) && typeof o.kind === 'string' && Object.hasOwn(UNITS, o.kind)
      ? ({ k, building, kind: o.kind } as Order)
      : null;
  if (k === 'rally') return id(building) && spot(o) ? ({ k, building, x, z } as Order) : null;
  if (k === 'fire')
    return spot(o) && (o.what === 'he' || o.what === 'smoke' || o.what === 'eyes')
      ? ({ k, what: o.what, x, z } as Order)
      : null;
  return null;
}

export function parse(v: unknown): Msg | null {
  if (typeof v !== 'object' || v === null) return null;
  const m = v as Any;
  switch (m.t) {
    case 'hello':
      return text(m.build, 40) && text(m.id, 40) && text(m.match, 40) && int(m.from, 0, TICKS)
        ? {
            t: 'hello',
            build: m.build,
            id: m.id,
            match: m.match,
            from: m.from,
            name: clean(m.name),
          }
        : null;
    case 'no':
      return m.why === 'build' || m.why === 'full' ? { t: 'no', why: m.why } : null;
    case 'room': {
      const { match, seed, map, level, live, you, seats, saved } = m;
      if (!text(match, 40) || !int(seed, 0, TICKS) || typeof live !== 'boolean') return null;
      if (typeof map !== 'string' || !Object.hasOwn(MAPS, map)) return null;
      if (level !== 'easy' && level !== 'normal' && level !== 'hard') return null;
      if (!Array.isArray(seats) || seats.length > PLAYERS || !int(you, 0, seats.length - 1))
        return null;
      if (!int(saved, 0, PIECES)) return null;
      const all = seats.map((s: Any | null) => ({ name: clean(s?.name), here: s?.here === true }));
      const room = {
        match,
        seed,
        map: map as MapKey,
        level: level as Level,
        live,
        you,
        seats: all,
        saved,
      };
      if (m.mission === undefined) return { t: 'room', ...room };
      const mission = readMission(m.mission);
      return mission && BATTLES[mission.battle].map === map
        ? { t: 'room', ...room, mission }
        : null;
    }
    case 'saved':
      return int(m.i, 0, PIECES - 1) && text(m.s, PIECE) ? { t: 'saved', i: m.i, s: m.s } : null;
    case 'f': {
      if (!int(m.to, 0, TICKS) || !Array.isArray(m.l)) return null;
      const l: Entry[] = [];
      for (const e of m.l as unknown[]) {
        const o = Array.isArray(e) && int(e[0], 0, TICKS) ? order(e[1]) : null;
        // One lost order and the two wars are no longer the same.
        if (!o) return null;
        l.push([(e as number[])[0], o]);
      }
      return { t: 'f', to: m.to, l, ...(int(m.hash, -TICKS, 2 * TICKS) && { hash: m.hash }) };
    }
    case 'give': {
      const o = order(m.o);
      return o && { t: 'give', o };
    }
    case 'look':
      return spot(m) && ids(m.units) && int(m.seat, 0, PLAYERS - 1)
        ? { t: 'look', seat: m.seat, x: m.x as number, z: m.z as number, units: m.units }
        : null;
    case 'mark':
      return spot(m) && int(m.seat, 0, PLAYERS - 1)
        ? { t: 'mark', seat: m.seat, x: m.x as number, z: m.z as number }
        : null;
    case 'alive':
      return { t: 'alive' };
    default:
      return null;
  }
}

/**
 * Orders in messages small enough to send. All but the last vouch only for the ticks before the
 * next order, so no tick is played with half of its orders.
 */
export function pack(l: readonly Entry[], to: number, hash?: number): Msg[] {
  const out: Msg[] = [];
  let part: Entry[] = [];
  let size = 0;
  for (const e of l) {
    const n = JSON.stringify(e).length + 1;
    if (part.length && size + n > FULL) {
      out.push({ t: 'f', to: e[0], l: part });
      part = [];
      size = 0;
    }
    part.push(e);
    size += n;
  }
  out.push({ t: 'f', to, l: part, ...(hash !== undefined && { hash }) });
  return out;
}

export function pieces(text: string): string[] {
  const l: string[] = [];
  for (let i = 0; i < text.length; i += PIECE) l.push(text.slice(i, i + PIECE));
  if (l.length > PIECES) throw new Error('too long to send');
  return l;
}
