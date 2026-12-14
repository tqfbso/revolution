// The defending platoon's commander. It runs inside the simulation and gives its elements the
// same steps a player gives his: hold the outposts, fall back to the farm under smoke when an
// outpost is flanked, worn down or the platoon wavers, counter-attack with the IFV when the
// attackers close on the farm, put the mortars on bunched attackers, fly the drone over the
// fields, and run for the north edge once the platoon breaks.
import {
  type Battle,
  type Element,
  bearing,
  HEARD,
  K_DRONE,
  K_IFV,
  K_MORTAR,
  K_SQUAD,
  K_WEAPONS,
  MORALE_BROKEN,
  MORALE_WAVERING,
  R_AT,
  R_ATGM,
  SEEN,
  SIDE_ENEMY,
  SIDE_PLAYER,
  ST_LIGHT,
  type Step,
  V_FIRE,
  V_HOLD,
  V_MOVE,
  V_RUSH,
  V_SMOKE,
  apply,
} from './battle';
import { dist, HALF } from './map';

export interface FieldAi {
  mortarNext: number;
  droneLeg: number;
  droneNext: number;
  ifvNext: number;
  routed: boolean;
}

export function createFieldAi(): FieldAi {
  return { mortarNext: 1500, droneLeg: 0, droneNext: 0, ifvNext: 0, routed: false };
}

const m = (v: number) => v * 1000;
const FARM = { x: m(95), y: m(262) };

/** Where each defending element falls back to, by name. */
const FALLBACK: Record<string, { x: number; y: number; face: [number, number] }> = {
  Outpost: { x: m(85), y: m(226), face: [m(85), m(0)] },
  Hamlet: { x: m(-20), y: m(255), face: [m(-200), m(100)] },
  'MG nest': { x: m(128), y: m(286), face: [m(100), m(0)] },
};

const DRONE_LEGS: [number, number][] = [
  [m(-250), m(-280)],
  [m(0), m(-380)],
  [m(260), m(-260)],
  [m(-60), m(-120)],
  [m(150), m(-60)],
];

function order(b: Battle, e: Element, steps: Step[]): void {
  steps.forEach((s, k) =>
    apply(
      b,
      { t: 'order', el: e.id, verb: s.verb, x: s.x, y: s.y, code: 0, queue: k > 0 },
      SIDE_ENEMY,
    ),
  );
}

/** Player men the defenders know about (seen), as indices. */
function knownAttackers(b: Battle): number[] {
  const out: number[] = [];
  for (let i = 0; i < b.count; i++)
    if (
      b.side[i] === SIDE_PLAYER &&
      b.state[i] <= ST_LIGHT &&
      b.know[SIDE_ENEMY * b.count + i] >= SEEN
    )
      out.push(i);
  return out;
}

export function thinkEnemy(b: Battle, ai: FieldAi): void {
  if (b.tick % 10 !== 0) return;
  const mine = b.elements.filter((e) => e.side === SIDE_ENEMY);
  const known = knownAttackers(b);
  const n = b.count;

  if (b.moraleState[SIDE_ENEMY] === MORALE_BROKEN) {
    if (!ai.routed) {
      ai.routed = true;
      for (const e of mine) {
        if (e.kind === K_MORTAR || e.kind === K_DRONE || e.broken) continue;
        order(b, e, [{ verb: V_RUSH, x: e.ax, y: HALF - 20_000, code: 0 }]);
      }
    }
    return;
  }
  const wavering = b.moraleState[SIDE_ENEMY] === MORALE_WAVERING;

  for (const e of mine) {
    if (e.broken) continue;
    if (e.kind === K_SQUAD || e.kind === K_WEAPONS) {
      // a squad that ran and rallied goes back to the farm
      if (
        e.aiStage !== 3 &&
        e.lost < e.men.length &&
        dist(e.ax, e.ay, FARM.x, FARM.y) > 90_000 &&
        e.pace < 0 &&
        e.ay > FARM.y &&
        !e.broken
      ) {
        e.aiStage = 3;
        order(b, e, [
          {
            verb: V_MOVE,
            x: FARM.x + ((e.id * 17_000) % 50_000) - 25_000,
            y: FARM.y + 20_000,
            code: 0,
          },
          { verb: V_HOLD, x: FARM.x, y: 0, code: 0 },
        ]);
        continue;
      }
      const fb = FALLBACK[e.name];
      if (!fb || e.aiStage !== 0) continue;
      // threatened from the flank: attackers within 150 m off to the side of the way it faces
      let flanked = false;
      for (const i of known) {
        const d = dist(b.x[i], b.y[i], e.ax, e.ay);
        if (d > 150_000) continue;
        const off = Math.abs(
          ((bearing(b.x[i] - e.ax, b.y[i] - e.ay) - e.facing + 98_304) % 65_536) - 32_768,
        );
        if (off > 13_000 || d < 60_000) flanked = true;
      }
      const worn = e.cohesion < 620 || e.lost >= 3 || e.shaken;
      if (flanked || worn || wavering) {
        e.aiStage = 1;
        const steps: Step[] = [];
        // smoke toward the nearest known attacker, then go
        let near = -1;
        let nd = 0x7fffffff;
        for (const i of known) {
          const d = dist(b.x[i], b.y[i], e.ax, e.ay);
          if (d < nd) {
            nd = d;
            near = i;
          }
        }
        if (near >= 0 && e.smoke > 0)
          steps.push({ verb: V_SMOKE, x: b.x[near], y: b.y[near], code: 0 });
        steps.push({ verb: V_RUSH, x: fb.x, y: fb.y, code: 0 });
        steps.push({ verb: V_HOLD, x: fb.face[0], y: fb.face[1], code: 0 });
        order(b, e, steps);
      }
    } else if (e.kind === K_IFV) {
      thinkIfv(b, ai, e, known);
    } else if (e.kind === K_MORTAR) {
      if (b.tick < ai.mortarNext || e.he <= 0 || b.missions.some((mi) => mi.el === e.id)) continue;
      // the attackers bunched the most, far enough from his own men
      let best = -1;
      let bestN = 2;
      for (const i of known) {
        let c = 0;
        for (const j of known) if (dist(b.x[i], b.y[i], b.x[j], b.y[j]) < 35_000) c++;
        let safe = true;
        for (let k = 0; k < n && safe; k++)
          if (
            b.side[k] === SIDE_ENEMY &&
            b.state[k] <= ST_LIGHT &&
            dist(b.x[k], b.y[k], b.x[i], b.y[i]) < 90_000
          )
            safe = false;
        if (safe && c > bestN) {
          bestN = c;
          best = i;
        }
      }
      if (best >= 0) {
        order(b, e, [
          {
            verb: V_FIRE,
            x: b.lastX[SIDE_ENEMY * n + best],
            y: b.lastY[SIDE_ENEMY * n + best],
            code: 0,
          },
        ]);
        ai.mortarNext = b.tick + 1200;
      }
    } else if (e.kind === K_DRONE) {
      if (b.tick >= ai.droneNext) {
        const [x, y] = DRONE_LEGS[ai.droneLeg % DRONE_LEGS.length];
        ai.droneLeg++;
        ai.droneNext = b.tick + 450;
        order(b, e, [{ verb: V_MOVE, x, y, code: 0 }]);
      }
    }
  }
}

function thinkIfv(b: Battle, ai: FieldAi, e: Element, known: number[]): void {
  const v = e.men[0];
  if (b.state[v] > ST_LIGHT) return;
  const n = b.count;
  // anti-armour the defenders know of, close enough to matter
  const atNear = known.some(
    (i) =>
      (b.role[i] === R_AT || b.role[i] === R_ATGM) &&
      dist(b.x[i], b.y[i], b.x[v], b.y[v]) < 220_000,
  );
  if (e.aiStage === 1 && (b.health[v] < 100 || atNear)) {
    e.aiStage = 2;
    ai.ifvNext = b.tick + 900;
    order(b, e, [
      { verb: V_SMOKE, x: e.ax, y: e.ay - 30_000, code: 0 },
      { verb: V_RUSH, x: m(110), y: m(362), code: 0 },
      { verb: V_HOLD, x: m(100), y: m(0), code: 0 },
    ]);
    return;
  }
  if (e.aiStage === 1 || b.tick < ai.ifvNext) return;
  // attackers closing on the farm, or any heard ones there once the outposts have gone
  let cx = 0;
  let cy = 0;
  let c = 0;
  for (const i of known)
    if (dist(b.x[i], b.y[i], FARM.x, FARM.y) < 300_000) {
      cx += b.x[i];
      cy += b.y[i];
      c++;
    }
  if (c === 0) {
    for (let i = 0; i < n; i++)
      if (
        b.side[i] === SIDE_PLAYER &&
        b.know[SIDE_ENEMY * n + i] >= HEARD &&
        dist(b.x[i], b.y[i], FARM.x, FARM.y) < 200_000
      ) {
        cx += b.lastX[SIDE_ENEMY * n + i];
        cy += b.lastY[SIDE_ENEMY * n + i];
        c++;
      }
  }
  if (c < 2) return;
  cx = Math.trunc(cx / c);
  cy = Math.trunc(cy / c);
  const d = dist(FARM.x, FARM.y, cx, cy);
  const px = FARM.x + Math.trunc(((cx - FARM.x) * 75_000) / Math.max(1, d));
  const py = FARM.y + Math.trunc(((cy - FARM.y) * 75_000) / Math.max(1, d));
  e.aiStage = 1;
  order(b, e, [
    { verb: V_MOVE, x: px, y: py, code: 0 },
    { verb: V_HOLD, x: cx, y: cy, code: 0 },
  ]);
}
