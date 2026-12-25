// Somebody new at the Velna, for the tools that try a level or the campaign: gives one order at a time
// and slowly, builds what the tips say, leaves soldiers standing at every place he takes, and sends
// what is left over the river when it looks like enough. Uses no houses, mortars, drones or bridges.
import type { Field } from '../../src/sim/company/field';
import type { Armies } from '../../src/sim/front/armies';
import type { Level } from '../../src/sim/front/commander';
import { game } from '../../src/sim/front/game';
import type { BuildingKind, UnitKind } from '../../src/sim/front/kinds';
import type { Mission } from '../../src/sim/front/missions';
import type { MapKey } from '../../src/sim/front/places';
import type { Unit } from '../../src/sim/front/war';

/** the places in the order somebody new goes for them: his own bank, then over the bridges */
const orderOf = (key: MapKey, battle = '') =>
  battle === 'home'
    ? ['station', 'junction', 'square', 'old', 'cross', 'west', 'south', 'estate', 'works']
    : battle === 'leave'
      ? ['cross', 'square', 'old', 'south', 'west', 'estate', 'works']
      : key === 'strazna'
        ? [
            'westend',
            'sawmill',
            'brewery',
            'ridge',
            'castle',
            'market',
            'lumber',
            'eastend',
            'farm',
          ]
        : ['south', 'estate', 'works', 'west', 'cross', 'old', 'junction', 'square', 'station'];

export function novice(o_: {
  field: Field;
  key: MapKey;
  level: Level;
  seed: number;
  minutes: number;
  /** seconds between two orders */
  every: number;
  /** how many make an attack */
  gather: number;
  /** buys lorries and bunkers, as the tips say */
  tips: boolean;
  mission?: Mission;
  armies?: Armies;
  tell: ((s: string) => void) | null;
}) {
  const { field, key, level, seed, minutes, every, gather, tips, mission, armies, tell } = o_;
  const ORDER = orderOf(key, mission?.battle);
  const near = ORDER.slice(0, 4);
  const g = game(field, { seed, map: key, computer: [null, level], mission, armies });
  const w = g.war;
  const { places: PLACES, bases: BASES } = w.map;
  const home = BASES[0];
  const far = BASES[1];
  const guards = new Map<string, Unit[]>();
  let force: Unit[] = [];
  let out = false;
  let firstTank = 0;
  let over = 0;
  const has = (k: BuildingKind) => w.buildings.some((b) => b.side === 0 && !b.dead && b.kind === k);
  const build = (kind: BuildingKind): boolean => {
    if (!w.afford(0, w.price(0, kind, false))) return false;
    for (let r = 20000; r < 110000; r += 6000)
      for (let a = 0; a < 16; a++) {
        const x = Math.round(home.x + Math.sin((a * Math.PI) / 8) * r);
        const z = Math.round(home.z + Math.cos((a * Math.PI) / 8) * r);
        if (w.refuse(0, kind, x, z, home.yaw, -1)) continue;
        g.give({ k: 'build', side: 0, units: [], kind, x, z, yaw: home.yaw, house: -1 });
        return true;
      }
    return false;
  };
  const train = (kind: UnitKind): boolean => {
    const b = w.buildings.find(
      (q) =>
        q.side === 0 && w.standing(q) && w.planOf(q).trains.includes(kind) && q.queue.length < 1,
    );
    const o = w.kit[0].units[kind];
    if (!b || !w.afford(0, o)) return false;
    g.give({ k: 'train', side: 0, building: b.id, kind });
    return true;
  };
  const ok = (u: Unit) => !u.dead && !u.gone;
  const go = (l: Unit[], x: number, z: number) =>
    g.give({ k: 'go', side: 0, units: l.map((u) => u.id), x, z, rush: false });
  let turn = 0;
  const spend = (t: number, n: (k: UnitKind) => number): boolean => {
    if (w.used(0) < 30 && train('rifle')) return true;
    if (t > 240 && !has('motors') && build('motors')) return true;
    if (w.kit[0].tunnels && has('barracks') && t > 200 && mouths()) return true;
    if (n('rocket') < (t > 600 ? 6 : 2) && train('rocket')) return true;
    if (has('motors') && !has('armour') && t > 480 && build('armour')) return true;
    if (t > 150 && has('barracks') && extra()) return true;
    if (has('armour') && w.store[0].supplies < 340 && w.store[0].fuel >= 100 && w.used(0) > 50) {
      // Saves for a tank.
    } else if (train(['rifle', 'gunner', 'rifle', 'ifv'][w.tick % 4] as UnitKind)) return true;
    // The Rebels have no tanks to train.
    return train(w.armies[0] === 'rebel' ? (n('flak') < 3 ? 'flak' : 'howitzer') : 'tank');
  };
  const act = () => {
    const t = w.tick / 20;
    const free = () => {
      const taken = new Set([...guards.values()].flat().concat(force));
      return w.live.filter(
        (u) =>
          u.side === 0 && ok(u) && u.kind !== 'lorry' && u.kind !== 'engineer' && !taken.has(u),
      );
    };
    for (const [k, l] of guards) guards.set(k, l.filter(ok));
    force = force.filter(ok);
    // The tips, in their order.
    if (!has('barracks') && build('barracks')) return;
    for (const q of near) {
      const i = PLACES.findIndex((p) => p.key === q);
      const there = guards.get(q) ?? [];
      const men = free().filter((u) => u.foot);
      if (there.length < 2 && men.length >= 4) {
        const l = men.slice(0, 4);
        guards.set(q, there.concat(l));
        go(l, PLACES[i].x, PLACES[i].z);
        return;
      }
    }
    const n = (k: UnitKind) => w.live.filter((u) => u.side === 0 && ok(u) && u.kind === k).length;
    // With an army at hand every other order is for that, however full the store.
    const fight = turn++ % 2 === 0 && (out || free().length >= gather);
    if (!fight && spend(t, n)) return;
    // Over the river with whoever is left, if that looks like enough.
    const l = free();
    if (!out && l.length >= gather) {
      force = l;
      out = true;
      over++;
    }
    if (out) {
      if (force.length < 5) {
        out = false;
        force = [];
        return;
      }
      if (l.length >= 6) force.push(...l);
      const key = ORDER.slice(4).find(
        (q) => w.holds[PLACES.findIndex((p) => p.key === q)].side !== 0,
      );
      const p = key ? PLACES.find((q) => q.key === key)! : null;
      if (p && w.live.some((u) => u.side === 0 && u.foot && ok(u))) {
        // What he has taken over there he mans as well.
        for (const q of ORDER.slice(4)) {
          const i = PLACES.findIndex((o) => o.key === q);
          if (w.holds[i].side !== 0 || (guards.get(q)?.length ?? 0) >= 2 || force.length < 9)
            continue;
          const at = PLACES[i];
          const men = force
            .filter((u) => u.foot)
            .sort((a, b) => w.dist(a.x - at.x, a.z - at.z) - w.dist(b.x - at.x, b.z - at.z))
            .slice(0, 4);
          guards.set(q, men);
          force = force.filter((u) => !men.includes(u));
          go(men, at.x, at.z);
          return;
        }
        // The last tip: the command post, once it has been seen and he has most of the town.
        const post = w.found[0].find((b) => b.kind === 'command');
        if (post && w.holds.filter((h) => h.side === 0).length >= 7)
          g.give({
            k: 'hit',
            side: 0,
            units: force.map((u) => u.id),
            unit: -1,
            building: post.id,
          });
        else go(force, p.x, p.z);
      } else go(force, far.x, far.z);
    }
  };
  /** What the tips tell him to put his money in: lorries, and a bunker at each place. */
  const extra = (): boolean => {
    if (!tips) return false;
    if (w.lorryRoom(0) > 0 && w.fleet[0] < 6 && train('lorry')) return true;
    for (const [i, p] of PLACES.entries()) {
      if (w.holds[i].side !== 0 || !w.afford(0, w.price(0, 'bunker', false))) continue;
      const about = (b: { x: number; z: number }) => w.dist(b.x - p.x, b.z - p.z) < 38000;
      if (w.buildings.some((b) => b.side === 0 && !b.dead && b.kind === 'bunker' && about(b)))
        continue;
      for (let k = 0; k < 40; k++) {
        const x = Math.round(p.x + Math.sin(k * 2.4) * k * 900);
        const z = Math.round(p.z + Math.cos(k * 2.4) * k * 900);
        if (w.refuse(0, 'bunker', x, z, 0, -1)) continue;
        g.give({ k: 'build', side: 0, units: [], kind: 'bunker', x, z, yaw: 0, house: -1 });
        return true;
      }
    }
    return false;
  };
  /** A tunnel by the first two places over the river, as the tips say. He gives it up after three. */
  let dug = 0;
  const mouths = (): boolean => {
    if (dug > 2) return false;
    for (const q of ORDER.slice(4, 6)) {
      const p = PLACES.find((o) => o.key === q)!;
      if (
        w.buildings.some(
          (b) =>
            b.side === 0 && !b.dead && b.kind === 'forward' && w.dist(b.x - p.x, b.z - p.z) < 90000,
        )
      )
        continue;
      if (!w.afford(0, w.price(0, 'forward', false))) return false;
      for (let k = 10; k < 90; k++) {
        const x = Math.round(p.x + Math.sin(k * 2.4) * k * 900);
        const z = Math.round(p.z + Math.cos(k * 2.4) * k * 900);
        if (w.refuse(0, 'forward', x, z, 0, -1)) continue;
        g.give({ k: 'build', side: 0, units: [], kind: 'forward', x, z, yaw: 0, house: -1 });
        dug++;
        return true;
      }
    }
    return false;
  };
  let next = 200;
  while (w.over === null && w.tick < minutes * 1200) {
    if (w.tick >= next) {
      act();
      next = w.tick + Math.round(every * 20 * (0.6 + ((w.tick * 7919) % 100) / 125));
    }
    g.step();
    for (const e of w.events) {
      if (e.t !== 'say') continue;
      if (e.side === 1 && e.key === 'up:tank' && !firstTank) firstTank = w.tick / 20;
      if (tell && !/brought|up:|contact|hit|pinned|down/.test(e.key))
        tell(`${(w.tick / 1200).toFixed(1)} ${e.side ? 'them' : 'us'} ${e.key}`);
    }
    w.events.length = 0;
    if (tell && w.tick % 2400 === 0)
      tell(
        `--- ${w.tick / 1200} min ${PLACES.map((p, i) => `${p.key}:${w.holds[i].side}`).join(' ')} | us ${w.used(0)} ${JSON.stringify(w.store[0])} | them ${w.used(1)} tanks ${w.live.filter((u) => u.side === 1 && u.kind === 'tank').length} ${JSON.stringify(w.store[1])}`,
      );
  }
  const mine = w.holds.filter((h) => h.side === 0).length;
  return {
    war: w,
    over: w.over,
    min: (w.tick / 1200).toFixed(1),
    places: mine,
    sorties: over,
    firstTank: Math.round(firstTank),
    lost: w.tally[0].lost,
    killed: w.tally[1].lost,
  };
}
