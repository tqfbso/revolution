// The town as it is fought over, and the bases. A building of the rules is one block with so much
// health; here it is a row of houses, and each loses its walls and comes down by itself as the part
// of the block it stands on goes.
import * as THREE from 'three/webgpu';
import { FACTION_REBEL } from '../sim/factions';
import { B_BARRACKS, B_DEPOT, B_DRONES, B_HQ, B_WORKS } from '../sim/economy';
import { type GameMap, S_BASE, S_BUILDING } from '../sim/map';
import type { Homes, StructureView } from '../client/structures';
import type { Fx } from './command/fx';
import type { Scars } from './command/ground';
import type { Houses } from './command/houses';
import { looks, stuffOf, topOf } from './command/looks';
import { GN, GRID, type House, NEAR } from './command/town';
import type { Yards } from './command/yards';
import { baseView, type Heap, type Pad, type Put } from './front/base';
import type { Army, BuildingKind } from './front/kinds';
import { toUnit, toX, UNIT, type World } from './world';

/** what stands on the plot of each kind of base building: how far across and ahead, and its turn */
type Plan = readonly (readonly [BuildingKind, number, number, number])[];
const SIDE = Math.PI / 2;
const REGULAR: Record<number, Plan> = {
  [B_HQ]: [
    ['command', -4, 1, 0],
    ['jammer', 11, -10, 0],
  ],
  [B_DEPOT]: [['depot', 0, 0, 0]],
  [B_BARRACKS]: [
    ['barracks', -8, 0, 0],
    ['barracks', 8, 0, 0],
  ],
  [B_WORKS]: [['armour', 0, 0, 0]],
  [B_DRONES]: [
    ['drones', -4.5, 1, 0],
    ['jammer', 6, -3, 0],
  ],
};
const REBEL: Record<number, Plan> = {
  [B_HQ]: [
    ['command', -3, 0, 0],
    ['forward', 10.5, 6, -SIDE],
  ],
  [B_DEPOT]: [['depot', 0, 0, 0]],
  [B_BARRACKS]: [
    ['barracks', -8, 0, 0],
    ['barracks', 8, 0, 0],
  ],
  [B_WORKS]: [['motors', 0, 0, 0]],
  [B_DRONES]: [['drones', 0, 0, 0]],
};

interface Fall {
  house: House;
  heap: Heap;
  t: number;
  long: number;
  dusty: number;
}

export interface Town extends Homes {
  group: THREE.Group;
  /** a round strikes at a point, in metres: a hole, if there is a wall */
  struck(x: number, y: number, z: number, r: number): void;
  step(structures: StructureView, dt: number): void;
  draw(camera: THREE.PerspectiveCamera): void;
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

export async function homes(
  town: World,
  map: GameMap,
  houses: Houses,
  fx: Fx,
  scars: Scars,
  yards: Yards,
  cut: (x: number, z: number, r: number, on: (x: number, z: number) => boolean) => void,
  factions: readonly number[],
): Promise<Town> {
  const armies: Army[] = factions.map((f) => (f === FACTION_REBEL ? 'rebel' : 'regular'));
  const bases = await baseView(armies);
  const look = looks(town);
  const CELL = 4;

  /** the loss of each part of a building seen so far, and what else was done to it */
  const lost = new Map<number, number[]>();
  const open = new Uint8Array(map.sKind.length);
  const hollow = new Uint8Array(map.sKind.length);
  const gone = new Uint8Array(town.houses.length);
  const heaps: Heap[] = [];
  const falls: Fall[] = [];
  const soon: { at: number; house: House }[] = [];
  const pads: Pad[] = [];
  const puts: Put[] = [];
  const laid = new Uint8Array(map.sKind.length);
  let now = 0;
  /** the first look at the town finds what fell before: no show is made of it */
  let begun = false;

  const dust = (h: House, n: number, high: number) => {
    for (let i = 0; i < n; i++) {
      const [a, b] = [rnd(-1.05, 1.05) * h.hl, rnd(-1.05, 1.05) * h.hw];
      fx.puff({
        x: h.x + a * h.c - b * h.s,
        y: h.base + rnd(0, high),
        z: h.z + a * h.s + b * h.c,
        vx: rnd(-1.5, 1.5),
        vz: rnd(-1.5, 1.5),
        size: rnd(2.4, 4.6),
        grow: 1.6,
        life: rnd(5, 10),
        alpha: 0.42,
        r: 0.33,
        g: 0.3,
        b: 0.26,
      });
    }
  };
  const fell = (h: House) => {
    if (gone[h.id]) return;
    gone[h.id] = 1;
    const k = look[h.id];
    yards.crush(h.x, h.z, Math.hypot(h.hl, h.hw) + 1.5);
    const heap: Heap = {
      x: h.x,
      y: h.base,
      z: h.z,
      c: h.c,
      s: h.s,
      hl: h.hl,
      hw: h.hw,
      high: Math.min(4.2, 1.1 + h.h * 0.22),
      up: 0,
      stuff: stuffOf(k),
      wall: k.paint,
      roof: k.tile,
    };
    heaps.push(heap);
    // Nobody stands behind it, nor fires from its windows.
    const [rx, rz] = h.c ? [h.hl, h.hw] : [h.hw, h.hl];
    const at = (v: number) => Math.min(GN - 1, Math.max(0, Math.round((v + NEAR) / GRID)));
    for (let j = at(h.z - rz - 1); j <= at(h.z + rz + 1); j++)
      for (let i = at(h.x - rx - 1); i <= at(h.x + rx + 1); i++)
        if (town.house[j * GN + i] === h.id) town.house[j * GN + i] = -1;
    if (!begun) {
      houses.fall(h, 1);
      heap.up = 1;
      return;
    }
    falls.push({ house: h, heap, t: 0, long: 2.4 + h.h * 0.12, dusty: 0 });
    dust(h, 8, 2);
  };

  /** A place on an outer wall of a house, on one of its floors, and the way it faces. */
  const wall = (h: House, high: number) => {
    const long = Math.random() < h.hl / (h.hl + h.hw) + 0.15;
    const side = Math.random() < 0.5 ? 1 : -1;
    const a = long ? rnd(-0.85, 0.85) * h.hl : side * h.hl;
    const b = long ? side * h.hw : rnd(-0.8, 0.8) * h.hw;
    const [na, nb] = long ? [0, side] : [side, 0];
    return {
      x: h.x + a * h.c - b * h.s,
      y: h.base + high,
      z: h.z + a * h.s + b * h.c,
      nx: na * h.c - nb * h.s,
      nz: na * h.s + nb * h.c,
    };
  };
  const hole = (h: House, high: number, r: number, soot: number) => {
    const p = wall(h, high);
    houses.hit(h, p.x, p.y, p.z, r, soot);
    if (!begun) return;
    fx.burst(p.x, p.y, p.z, p.nx, p.nz, r * 0.8);
  };
  const alive = (s: number): House | null => {
    const all = town.of[s];
    const n = all.length;
    if (!n) return null;
    const from = Math.floor(Math.random() * n);
    for (let k = 0; k < n; k++) if (!gone[all[(from + k) % n].id]) return all[(from + k) % n];
    return null;
  };

  /** One building of the town against what the rules now say of it. */
  const watch = (st: StructureView, s: number) => {
    const all = town.of[s];
    const floors = Math.max(1, map.sFloors[s]);
    if (st.hp[s] === 0) {
      if (hollow[s] === 2) return;
      hollow[s] = 2;
      all.forEach((h, k) => {
        if (gone[h.id]) return;
        if (begun) soon.push({ at: now + k * rnd(0.08, 0.35), house: h });
        else fell(h);
      });
      return;
    }
    // A breach: a hole a squad walks through, in the wall of that side.
    const holes = st.breached[s];
    if (holes !== open[s]) {
      const more = holes & ~open[s];
      open[s] = holes;
      for (let f = 0; f < 4; f++) {
        if (!(more & (1 << f))) continue;
        const h = alive(s);
        if (h) hole(h, 1.4, 2.4, 0.4);
      }
    }
    if (st.stage[s] === 2 && !hollow[s]) {
      hollow[s] = 1;
      for (const h of all)
        if (!gone[h.id])
          for (let k = 0; k < 3; k++) hole(h, rnd(0.4, 0.95) * h.h, rnd(1.6, 2.8), 0.9);
    }
    const ruin = st.ruins[s];
    if (!ruin) return;
    let was = lost.get(s);
    if (!was || was.length !== ruin.loss.length)
      lost.set(s, (was = new Array<number>(ruin.loss.length).fill(0)));
    for (let c = 0; c < ruin.loss.length; c++) {
      if (ruin.loss[c] <= was[c]) continue;
      const steps = Math.min(3, ruin.loss[c] - was[c]);
      was[c] = ruin.loss[c];
      const [ix, iz] = [c % ruin.gx, Math.floor(c / ruin.gx)];
      const share = ruin.loss[c] / (floors + 1);
      for (const h of all) {
        if (gone[h.id]) continue;
        const u = (toUnit(h.x) - map.sX[s] * CELL) / (map.sW[s] * CELL);
        const v = (toUnit(h.z) - map.sY[s] * CELL) / (map.sH[s] * CELL);
        if (Math.floor(u * ruin.gx) !== ix || Math.floor(v * ruin.gz) !== iz) continue;
        if (share > 0.62) {
          if (begun) soon.push({ at: now + rnd(0, 0.6), house: h });
          else fell(h);
        } else
          for (let k = 0; k < steps; k++)
            hole(h, h.h * (1 - share * rnd(0.1, 0.9)), rnd(1.7, 2.9), 0.75);
      }
    }
  };

  const planOf = (st: StructureView, s: number): Plan | null =>
    (armies[st.baseTeam[s]] === 'rebel' ? REBEL : REGULAR)[st.baseType[s]] ?? null;
  const base = (st: StructureView, s: number) => {
    const team = st.baseTeam[s];
    const plan = planOf(st, s);
    if (team < 0 || !plan || (st.hidden(s) && !laid[s])) return;
    const x = toX((map.sX[s] + map.sW[s] / 2) * CELL);
    const z = toX((map.sY[s] + map.sH[s] / 2) * CELL);
    const [hw, hl] = [(map.sW[s] * CELL) / 2 / UNIT, (map.sH[s] * CELL) / 2 / UNIT];
    let y = -1e9;
    for (const i of [-0.8, 0, 0.8])
      for (const j of [-0.8, 0, 0.8]) y = Math.max(y, town.height(x + i * hw, z + j * hl));
    if (!laid[s]) {
      laid[s] = 1;
      pads.push({ x, y: y - 0.04, z, yaw: 0, hw: hw - 1.5, hl: hl - 1.5 });
      const drives = st.baseType[s] !== B_BARRACKS && st.baseType[s] !== B_DRONES;
      scars.tread(x, z, 0, hw - 1, hl - 1, 15, drives ? 2.5 : 0);
      const on = (a: number, b: number) => Math.abs(a - x) < hw + 1 && Math.abs(b - z) < hl + 1;
      cut(x, z, Math.hypot(hw, hl) + 2, on);
    }
    const dead = st.hp[s] === 0;
    const done = dead ? 1 : st.basePct[s] / 100;
    const hurt = done < 1 || dead ? 0 : Math.max(0, 0.75 - st.hp[s] / 255);
    for (const [kind, across, ahead, yaw] of plan)
      puts.push({ kind, x: x + across, y, z: z + ahead, yaw, done, hurt, side: team, ruin: dead });
    if (done >= 1 && !dead)
      puts.push({
        kind: 'pole',
        x: x + hw - 2,
        y,
        z: z + hl - 2,
        yaw: 0,
        done: 1,
        hurt: 0,
        side: team,
      });
  };

  return {
    group: bases.group,
    top(s) {
      let top = 0;
      if (map.sKind[s] !== S_BUILDING) return null;
      for (const h of town.of[s]) if (!gone[h.id]) top = Math.max(top, h.base + topOf(look[h.id]));
      return top ? top * UNIT : null;
    },
    wall(s) {
      const h = map.sKind[s] === S_BUILDING ? alive(s) : null;
      if (!h) return null;
      const p = wall(h, (Math.floor(Math.random() * h.floors) + 0.55) * h.floorH);
      return { x: toUnit(p.x), y: p.y * UNIT, z: toUnit(p.z), nx: p.nx, nz: p.nz };
    },
    struck(x, y, z, r) {
      const i = town.houseAt(x, z);
      if (i < 0) return;
      const h = town.houses[i];
      if (y > h.base + h.h + 1) return;
      houses.hit(h, x, y, z, r, 0.35);
    },
    step(st, dt) {
      now += dt;
      puts.length = 0;
      for (let s = 0; s < map.structCount; s++) {
        if (map.sKind[s] === S_BUILDING) watch(st, s);
        else if (map.sKind[s] === S_BASE) base(st, s);
      }
      begun = begun || st.hp[0] > 0;
      for (let k = soon.length - 1; k >= 0; k--)
        if (soon[k].at <= now) {
          fell(soon[k].house);
          soon.splice(k, 1);
        }
      for (let k = falls.length - 1; k >= 0; k--) {
        const f = falls[k];
        f.t = Math.min(1, f.t + dt / f.long);
        // It sags, then goes: slow at first, all at once at the end.
        const down = 0.1 * f.t + 0.9 * f.t ** 2.6;
        houses.fall(f.house, f.t >= 1 ? 1 : down);
        f.heap.up = Math.max(0, (f.t - 0.35) / 0.65);
        f.dusty += dt * (6 + f.t * 16);
        if (f.dusty >= 1) {
          const n = Math.floor(f.dusty);
          f.dusty -= n;
          dust(f.house, Math.min(n, 4), 1 + (1 - f.t) * f.house.h * 0.6);
        }
        if (f.t >= 1) falls.splice(k, 1);
      }
    },
    draw(camera) {
      bases.draw(puts, heaps, pads, camera);
    },
  };
}
