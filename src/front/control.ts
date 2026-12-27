// The mouse and the keys: who is picked, what a click means, and where a building would go.
import * as THREE from 'three/webgpu';
import { isqrt } from '../sim/fixed';
import type { BuildingKind } from '../sim/front/kinds';
import { DART, GROUND } from '../sim/front/war';
import type { Eye } from '../command/camera';
import { type House, type Town, WATER } from '../command/town';
import type { Put } from './base';
import type { Card, hud } from './hud';
import { COL, type marksView } from './marks';
import { type Building, footing, M, mm, type Play, TURN, type Unit } from './play';
import { answer, report, requires, type Said, type Task } from './words';

type Hud = ReturnType<typeof hud>;
type Marks = ReturnType<typeof marksView>;
const WALL: BuildingKind[] = ['sandbags', 'wire', 'mines'];
/** an eighth of a turn, in the rules' measure */
const EIGHTH = 8192;
const WHY: Record<string, string> = {
  poor: "You can't afford this yet",
  river: 'Place it on the river',
  far: 'Outside your build area',
  ground: 'Needs flat, open ground',
  house: "Won't fit here. Use a highlighted house",
  enemy: 'Enemies too close',
  post: 'Too close to the enemy command post',
};

export function control(o: {
  play: Play;
  town: Town;
  canvas: HTMLElement;
  view: Eye;
  ui: Hud;
  /** where a unit is drawn, in metres */
  drawn(u: Unit): { x: number; y: number; z: number } | null;
  /** `idle`: only said when nobody else has anything to say */
  speak(s: Said | null, idle?: boolean): void;
  /** the player has done something, for the first steps */
  did(what: string): void;
}) {
  const { play: p, town, canvas, view, ui } = o;
  const w = p.war;
  const { me, by, mine } = p;
  const { units: UNITS, buildings: BUILDINGS } = w.kit[me];
  const army = w.armies[me];
  let units: Unit[] = [];
  let building: Building | null = null;
  const groups = new Map<number, Unit[]>();
  const mouse = { x: innerWidth / 2, y: innerHeight / 2, on: false };
  let turn = 0;
  let turned = false;
  /** the first end of a line of sandbags */
  let from: { x: number; z: number } | null = null;
  const flashes: { x: number; z: number; until: number; c: number }[] = [];

  const v = new THREE.Vector3();
  const onScreen = (x: number, y: number, z: number) => {
    v.set(x, y, z).project(view.camera);
    return v.z < 1 ? { x: ((v.x + 1) / 2) * innerWidth, y: ((1 - v.y) / 2) * innerHeight } : null;
  };
  const ray = new THREE.Raycaster();
  /** What is under the pointer: the ground there, and the house or building in front of it. */
  const under = (sx: number, sy: number) => {
    ray.setFromCamera(
      new THREE.Vector2((sx / innerWidth) * 2 - 1, 1 - (sy / innerHeight) * 2),
      view.camera,
    );
    const { origin: a, direction: d } = ray.ray;
    let house: House | null = null;
    let own: Building | null = null;
    const near = w.buildings.filter((b) => !b.dead && b.house < 0 && (b.side === me || b.known));
    for (let t = view.camera.near; t < 1800; t += 0.5 + t * 0.003) {
      const x = a.x + d.x * t;
      const y = a.y + d.y * t;
      const z = a.z + d.z * t;
      const h = town.houseAt(x, z);
      if (h >= 0 && !house && !own && !w.ground.fallen[h]) {
        const q = town.houses[h];
        if (y < q.base + q.h + q.roof * 0.4) house = q;
      }
      if (!house && !own)
        for (const b of near) {
          const dx = x - b.x / M;
          const dz = z - b.z / M;
          const s = w.planOf(b);
          const r = Math.max(s.hw, s.hl) / M;
          if (Math.abs(dx) > r || Math.abs(dz) > r) continue;
          const [sn, cs] = [Math.sin(b.yaw * TURN), Math.cos(b.yaw * TURN)];
          if (
            Math.abs(dx * sn + dz * cs) < s.hl / M &&
            Math.abs(dx * cs - dz * sn) < s.hw / M &&
            y < p.height(x, z) + (b.kind === 'pontoon' ? 0.5 : WALL.includes(b.kind) ? 1 : 3.5)
          )
            own = b;
        }
      if (y < Math.max(p.height(x, z), -0.8)) return { x, z, house, building: own };
    }
    return null;
  };
  const nearest = (sx: number, sy: number, want: (u: Unit) => boolean): Unit | null => {
    let best: Unit | null = null;
    let d = 1;
    for (const u of w.live) {
      if (u.dead || u.gone || u.under || !want(u)) continue;
      const at = o.drawn(u);
      if (!at) continue;
      const s = onScreen(at.x, at.y + (u.foot ? 0.9 : 1.2), at.z);
      if (!s) continue;
      const scale = innerHeight / (2 * Math.tan(Math.PI / 12) * view.dist);
      const e =
        Math.hypot(s.x - sx, s.y - sy) / Math.max(u.foot ? 13 : 20, (u.foot ? 0.9 : 3) * scale);
      if (e < d) [best, d] = [u, e];
    }
    return best;
  };
  const fights = (u: Unit) => u.kind !== 'lorry';
  const pick = (list: Unit[], b: Building | null = null) => {
    units = list;
    building = b;
  };
  /** One of those chosen answers for all. */
  const roger = (task: Task) => {
    const l = units.filter((u) => fights(u) && !u.dead);
    if (l.length) o.speak(answer(task, l[Math.floor(Math.random() * l.length)]), task === 'pick');
  };
  const ids = () => units.map((u) => u.id);

  // ---------------------------------------------------------------- placing
  const armed = (): BuildingKind | null => (ui.armed?.t === 'build' ? ui.armed.kind : null);
  interface Plan {
    kind: BuildingKind;
    x: number;
    z: number;
    yaw: number;
    house: number;
    why: string;
  }
  const facing = (): number => {
    if (turned) return turn;
    // To the river until told otherwise.
    return me ? 0 : 32768;
  };
  const judge = (kind: BuildingKind, x: number, z: number, yaw: number, house: number): Plan => ({
    kind,
    x: mm(x),
    z: mm(z),
    yaw: yaw & 65535,
    house,
    why: w.refuse(me, kind, mm(x), mm(z), yaw & 65535, house, by),
  });
  /** What a click would build now. */
  const plans = (): Plan[] => {
    const kind = armed();
    if (!kind || !mouse.on) return [];
    const s = under(mouse.x, mouse.y);
    if (!s) return [];
    if (WALL.includes(kind)) {
      const a = from ?? s;
      const l = Math.hypot(s.x - a.x, s.z - a.z);
      if (l < 3) return [judge(kind, s.x, s.z, facing(), -1)];
      const n = Math.min(14, Math.max(1, Math.round(l / 6)));
      // The front looks across the line.
      const yaw = Math.round(Math.atan2(-(s.z - a.z), s.x - a.x) / TURN) & 65535;
      const [dx, dz] = [(s.x - a.x) / l, (s.z - a.z) / l];
      return Array.from({ length: n }, (_, i) =>
        judge(kind, a.x + dx * (3 + i * 6), a.z + dz * (3 + i * 6), yaw, -1),
      );
    }
    if (s.house && BUILDINGS[kind].inside.length)
      return [judge(kind, s.house.x, s.house.z, 0, s.house.id)];
    return [judge(kind, s.x, s.z, facing(), -1)];
  };
  let ghosts: Plan[] = [];
  const build = (again: boolean) => {
    const good = ghosts.filter((g) => !g.why);
    const kind = armed();
    if (!good.length || !kind) return;
    const engineers = units.filter((u) => u.kind === 'engineer').map((u) => u.id);
    for (const g of good)
      p.give({ k: 'build', units: engineers, kind, x: g.x, z: g.z, yaw: g.yaw, house: g.house });
    o.did(`build:${kind}`);
    if (!again && !WALL.includes(kind)) ui.armed = null;
  };

  // ---------------------------------------------------------------- orders
  let clicked = { t: -1e9, x: 0, y: 0 };
  const order = (x: number, z: number, s: ReturnType<typeof under>, sx = -1, sy = -1) => {
    if (building && BUILDINGS[building.kind].trains.length) {
      p.give({ k: 'rally', building: building.id, x: mm(x), z: mm(z) });
      flashes.push({ x, z, until: performance.now() + 900, c: COL.ours });
      return;
    }
    units = units.filter((u) => !u.dead && !u.gone);
    if (!units.length) return;
    const t = performance.now();
    const twice = t - clicked.t < 380 && Math.hypot(sx - clicked.x, sy - clicked.y) < 14;
    clicked = { t, x: sx, y: sy };
    const foe = sx < 0 ? null : nearest(sx, sy, (u) => u.side !== me && p.seen(u));
    const b = s?.building ?? (s?.house ? owner(s.house) : null);
    let c: number = COL.pick;
    if (foe) {
      p.give({ k: 'hit', units: ids(), unit: foe.id, building: -1 });
      c = COL.theirs;
      if (!twice) roger('fight');
    } else if (b && b.side !== me && (b.kind !== 'mines' || units.some(clears))) {
      p.give({ k: 'hit', units: ids(), unit: -1, building: b.id });
      c = COL.theirs;
      if (!twice) roger('fight');
    } else if (b && mends(b)) {
      const e = units.filter((u) => u.kind === 'engineer');
      p.give({ k: 'work', units: e.map((u) => u.id), building: b.id });
      c = COL.yes;
      roger('mend');
    } else if (s?.house && units.some((u) => u.foot)) {
      p.give({ k: 'house', units: ids(), house: s.house.id });
      c = COL.yes;
      if (!twice) roger('house');
      o.did('house');
    } else {
      p.give({ k: 'go', units: ids(), x: mm(x), z: mm(z), rush: twice });
      roger(twice ? 'run' : 'go');
      o.did('go');
    }
    flashes.push({ x, z, until: t + 700, c });
  };
  /** Can take up mines; for the others they are only a place to go to. */
  const clears = (u: Unit) => u.kind === 'plough' || u.kind === 'engineer';
  const owner = (h: House): Building | null => {
    const id = w.setUp[h.id];
    const b = id >= 0 ? w.buildings[id] : null;
    return b && !b.dead && (b.side === me || b.known) ? b : null;
  };
  const mends = (b: Building) =>
    b.side === me && (b.done < b.need || b.hp < b.full) && units.some((u) => u.kind === 'engineer');

  // ---------------------------------------------------------------- the mouse
  let drag: { x: number; y: number; add: boolean } | null = null;
  let last = { t: -1e9, kind: '' };
  canvas.addEventListener('pointerdown', (e) => {
    mouse.x = e.clientX;
    mouse.y = e.clientY;
    mouse.on = true;
    const s = under(e.clientX, e.clientY);
    if (e.button === 2) {
      if (ui.armed) {
        ui.armed = null;
        from = null;
      } else if (s) order(s.x, s.z, s, e.clientX, e.clientY);
      return;
    }
    if (e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    const kind = armed();
    if (kind) {
      if (WALL.includes(kind)) from = s;
      else {
        ghosts = plans();
        build(e.shiftKey);
      }
      return;
    }
    if (ui.armed?.t === 'fire') {
      if (s) {
        p.give({ k: 'fire', what: ui.armed.kind, x: mm(s.x), z: mm(s.z) });
        flashes.push({ x: s.x, z: s.z, until: performance.now() + 5000, c: COL.no });
      }
      if (!e.shiftKey) ui.armed = null;
      return;
    }
    drag = { x: e.clientX, y: e.clientY, add: e.shiftKey };
  });
  canvas.addEventListener('pointermove', (e) => {
    mouse.x = e.clientX;
    mouse.y = e.clientY;
    mouse.on = true;
    if (!drag || Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 7) return;
    Object.assign(ui.box.style, {
      display: 'block',
      left: `${Math.min(e.clientX, drag.x)}px`,
      top: `${Math.min(e.clientY, drag.y)}px`,
      width: `${Math.abs(e.clientX - drag.x)}px`,
      height: `${Math.abs(e.clientY - drag.y)}px`,
    });
  });
  canvas.addEventListener('pointerleave', () => (mouse.on = false));
  canvas.addEventListener('pointerup', (e) => {
    if (e.button !== 0) return;
    if (from) {
      ghosts = plans();
      build(true);
      from = null;
      return;
    }
    if (!drag) return;
    const d = drag;
    drag = null;
    ui.box.style.display = 'none';
    const add = (l: Unit[]) => {
      if (!d.add) return pick(l);
      // Shift on someone already picked lets them go.
      const all = l.every((u) => units.includes(u));
      pick(all ? units.filter((u) => !l.includes(u)) : [...new Set([...units, ...l])]);
    };
    const before = units.length;
    choose(e, d, add);
    if (units.length && (units.length !== before || !d.add)) roger('pick');
  });
  const choose = (
    e: PointerEvent,
    d: { x: number; y: number; add: boolean },
    add: (l: Unit[]) => void,
  ) => {
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) >= 7) {
      const [x0, x1] = [d.x, e.clientX].sort((a, b) => a - b);
      const [y0, y1] = [d.y, e.clientY].sort((a, b) => a - b);
      const l = w.live.filter((u) => {
        if (!mine(u) || u.dead || u.gone || u.under || !fights(u)) return false;
        const at = o.drawn(u);
        const s = at && onScreen(at.x, at.y + 0.8, at.z);
        return !!s && s.x > x0 && s.x < x1 && s.y > y0 && s.y < y1;
      });
      // Builders stay at their work, unless they are all there is in the box.
      const army = l.filter((u) => u.kind !== 'engineer');
      add(army.length ? army : l);
      if (units.length > 1) o.did('box');
      return;
    }
    const u = nearest(e.clientX, e.clientY, (q) => mine(q) && fights(q) && q.house < 0);
    const t = performance.now();
    if (u) {
      const same = t - last.t < 380 && last.kind === u.kind;
      last = { t, kind: u.kind };
      add(same ? inSight((q) => q.kind === u.kind) : [u]);
      return;
    }
    const s = under(e.clientX, e.clientY);
    const h = s?.house;
    if (h) {
      const b = owner(h);
      if (b && mine(b)) return pick([], b);
      const l = w.live.filter((q) => mine(q) && !q.dead && q.house === h.id);
      if (l.length) return add(l);
    }
    if (s?.building && mine(s.building)) return pick([], s.building);
    if (!d.add) pick([]);
  };
  const inSight = (want: (u: Unit) => boolean) =>
    w.live.filter((u) => {
      if (!mine(u) || u.dead || u.gone || u.under || !fights(u) || !want(u)) return false;
      const at = o.drawn(u);
      const s = at && onScreen(at.x, at.y, at.z);
      return !!s && s.x > 0 && s.x < innerWidth && s.y > 0 && s.y < innerHeight;
    });
  addEventListener('contextmenu', (e) => e.preventDefault());

  // ---------------------------------------------------------------- the cards and the keys
  /** `many`: as many times as there is money for, up to five, shared out among the buildings. */
  const train = (c: Card & { t: 'train' }, back: boolean, many = false) => {
    const l = w.buildings.filter(
      (b) => mine(b) && w.standing(b) && BUILDINGS[b.kind].trains.includes(c.kind),
    );
    if (back) {
      const b = l.filter((q) => q.queue.at(-1)?.kind === c.kind).at(-1);
      if (b) p.give({ k: 'cancel', building: b.id });
      return;
    }
    // The one picked, else the one with the least to do.
    const given = new Map<Building, number>();
    const busy = (b: Building) => b.queue.length + (given.get(b) ?? 0);
    const { supplies, fuel } = UNITS[c.kind];
    const st = w.purse(me, by);
    for (let i = 1; i <= (many ? 5 : 1); i++) {
      if (st.supplies < supplies * i || st.fuel < fuel * i) break;
      const b =
        building && l.includes(building)
          ? building
          : l.sort(
              (a, q) =>
                // Soldiers come out of a barracks wherever there is one.
                Number(a.kind === 'command') - Number(q.kind === 'command') ||
                busy(a) - busy(q) ||
                a.id - q.id,
            )[0];
      if (!b) break;
      given.set(b, (given.get(b) ?? 0) + 1);
      p.give({ k: 'train', building: b.id, kind: c.kind });
      o.did(`train:${c.kind}`);
    }
  };
  ui.onCard = (c, back, many) => {
    const no = back ? '' : ui.blocked(c);
    if (no) {
      ui.refuse(c);
      if (no === 'poor') o.speak(report('short', army), true);
      return;
    }
    if (c.t === 'train') return train(c, back, many);
    from = null;
    ui.armed = back || (ui.armed?.t === c.t && ui.armed.kind === c.kind) ? null : c;
  };
  ui.onScrap = () => {
    if (building) p.give({ k: 'scrap', building: building.id });
    building = null;
  };
  ui.onCancel = () => {
    if (building) p.give({ k: 'cancel', building: building.id });
  };
  ui.onKind = (kind, drop) => pick(units.filter((u) => (u.kind === kind) !== drop));
  ui.onStop = () => {
    p.give({ k: 'stop', units: ids() });
  };
  ui.onGroup = (n, how) => {
    if (how === 'save') {
      if (units.length) groups.set(n, units.slice());
      return;
    }
    const l = groups.get(n)?.filter((u) => !u.dead && !u.gone);
    if (!l?.length) return;
    pick(l);
    if (how === 'go') go(l);
  };
  ui.onIdle = () => {
    const idle = w.live.filter(
      (u) => mine(u) && !u.dead && u.kind === 'engineer' && u.task !== 'work',
    );
    if (!idle.length) return;
    pick(idle);
    go(idle);
  };
  let called = { t: -1e9, n: -1 };
  addEventListener('keydown', (e) => {
    const n = /^Digit[1-9]$/.test(e.code) ? Number(e.code[5]) : 0;
    if (n) {
      e.preventDefault();
      const t = performance.now();
      if (e.ctrlKey || e.metaKey || e.altKey) ui.onGroup(n, 'save');
      else ui.onGroup(n, called.n === n && t - called.t < 400 ? 'go' : 'call');
      called = { t, n };
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
    const card = ui.keys[e.code];
    if (card) ui.onCard(card, false, e.shiftKey);
    else if (e.code === 'Escape') {
      if (ui.armed) ui.armed = null;
      else pick([]);
      from = null;
    } else if (e.code === 'KeyR') {
      turn = (facing() + EIGHTH) & 65535;
      turned = true;
    } else if (e.code === 'KeyT') {
      // Everyone who fights.
      pick(w.live.filter((u) => mine(u) && !u.dead && u.kind !== 'engineer' && fights(u)));
      o.did('all');
    } else if (e.code === 'KeyB') ui.onIdle();
  });
  const go = (l: Unit[]) => {
    const x = l.reduce((a, u) => a + u.x, 0) / l.length / M;
    const z = l.reduce((a, u) => a + u.z, 0) / l.length / M;
    view.to(x, z, Math.min(view.dist, 130));
  };

  // ---------------------------------------------------------------- every frame
  const words = (): [string, boolean] => {
    if (!mouse.on || drag) return ['', false];
    const g = ghosts[0];
    if (armed()) {
      if (!g) return ['', false];
      const bad = ghosts.find((q) => q.why);
      if (bad && ghosts.every((q) => q.why)) {
        const [k, of] = g.why.split(':');
        if (k === 'river' && town.height(g.x / M, g.z / M) < -0.5)
          return ['No landing here. Try further along the river', true];
        if (k === 'ground' && g.kind === 'pontoon') return ['Too close to another bridge', true];
        return [k === 'needs' ? requires(of as BuildingKind, army) : WHY[k], true];
      }
      const n = ghosts.filter((q) => !q.why).length;
      const { supplies, fuel } = w.price(me, g.kind, g.house >= 0);
      const cost = `${supplies * n} supplies${fuel ? `, ${fuel * n} fuel` : ''}`;
      if (g.house >= 0) return [`Set up here for half price: ${cost}`, false];
      if (WALL.includes(g.kind)) return [`${cost}${from ? '' : '. Drag to build a line'}`, false];
      return [`${cost}${g.kind === 'pontoon' ? '' : '. R to rotate'}`, false];
    }
    if (!units.length) return ['', false];
    if (nearest(mouse.x, mouse.y, (u) => u.side !== me && p.seen(u))) return ['Attack', false];
    const s = under(mouse.x, mouse.y);
    if (!s) return ['', false];
    const b = s.building ?? (s.house ? owner(s.house) : null);
    if (b && b.side !== me) return ['Attack', false];
    if (b && mends(b)) return [b.done < b.need ? 'Help build' : 'Repair', false];
    const men = units.filter((u) => u.foot).length;
    if (s.house && men) {
      const h = s.house.id;
      if (w.live.some((u) => u.side !== me && u.house === h && !u.dead && p.seen(u)))
        return ['Storm the house', false];
      const free = w.holdsMen(h) - w.inN[h];
      return [free > 0 ? `Enter house, room for ${free}` : 'House full', free <= 0];
    }
    return ['', false];
  };
  /** the mouth of a tunnel of ours that can be used */
  const ours = (b: Building) => b.side === me && w.standing(b) && w.isMouth(b);
  /** The way underground from one mouth to another, in dashes on the ground above it. */
  const way = (marks: Marks, a: { x: number; z: number }, b: { x: number; z: number }) => {
    const [x, z] = [a.x / M, a.z / M];
    const [dx, dz] = [b.x / M - x, b.z / M - z];
    const n = Math.floor(Math.hypot(dx, dz) / 14);
    for (let i = 1; i < n; i++) {
      const [k, j] = [i / n, (i + 0.45) / n];
      marks.line(x + dx * k, z + dz * k, x + dx * j, z + dz * j, 0.55, COL.ours);
    }
  };
  let slow = 0;
  return {
    get units() {
      return units;
    },
    get building() {
      return building;
    },
    groups: groups as ReadonlyMap<number, readonly Unit[]>,
    /** The groups of a battle that is gone on with. */
    regroup(l: readonly (readonly [number, readonly number[]])[]) {
      for (const [n, ids_] of l) {
        const g = ids_.map((i) => w.units[i]).filter((u) => u && mine(u) && !u.dead);
        if (g.length) groups.set(n, g);
      }
    },
    pick,
    order,
    under,
    /** A ghost of what is to be built, for the drawing of the base. */
    ghosts(out: Put[]) {
      ghosts = plans();
      for (const g of ghosts) {
        if (g.house >= 0) continue;
        const ghost = g.why ? 2 : 1;
        const yaw = g.yaw * TURN;
        if (g.kind === 'pontoon') {
          const c = w.ground.crossing(g.x, g.z);
          if (!c) continue;
          const l = isqrt((c.x1 - c.x0) ** 2 + (c.z1 - c.z0) ** 2) / M;
          const n = Math.ceil(l / 8);
          for (let i = 0; i < n; i++) {
            const k = (i + 0.5) / n;
            out.push({
              kind: 'pontoon',
              x: (c.x0 + (c.x1 - c.x0) * k) / M,
              y: WATER,
              z: (c.z0 + (c.z1 - c.z0) * k) / M,
              yaw: c.yaw * TURN,
              done: 1,
              hurt: 0,
              side: me,
              ghost,
            });
          }
          continue;
        }
        const at = { kind: g.kind, x: g.x / M, z: g.z / M, yaw };
        out.push({ ...at, y: footing(town, at), done: 1, hurt: 0, side: me, ghost });
      }
    },
    step(marks: Marks, dt: number) {
      const t = performance.now();
      if (building?.dead) building = null;
      if (units.some((u) => u.dead || u.gone)) units = units.filter((u) => !u.dead && !u.gone);
      // The same list, shorter: a new one would mean the group was saved again.
      for (const l of groups.values())
        if (l.some((u) => u.dead || u.gone))
          l.splice(0, l.length, ...l.filter((u) => !u.dead && !u.gone));
      for (let i = flashes.length - 1; i >= 0; i--) {
        const f = flashes[i];
        if (f.until < t) flashes.splice(i, 1);
        else marks.round(f.x, f.z, 1.2 + (((f.until - t) / 350) % 2.2), f.c, 0.28, 1.2);
      }
      const kind = armed();
      if (kind) {
        const o_ = BUILDINGS[kind];
        // A tunnel may be dug anywhere: there is no edge to show, only the other mouths.
        const free = kind === 'forward' && w.kit[me].tunnels;
        for (const b of w.buildings)
          if (free) {
            if (ghosts[0] && !ghosts[0].why && ours(b)) way(marks, b, ghosts[0]);
          } else if (b.side === me && w.standing(b) && BUILDINGS[b.kind].zone)
            marks.round(b.x / M, b.z / M, BUILDINGS[b.kind].zone / M, COL.pick, 0.8, 9);
        w.holds.forEach((h, i) => {
          if (h.side === me && !free)
            marks.round(p.places[i].x, p.places[i].z, GROUND / M, COL.pick, 0.8, 9);
        });
        // What this jammer would cover, and what the others do.
        if (kind === 'jammer') {
          for (const g of ghosts) marks.round(g.x / M, g.z / M, DART.jam / M, COL.ours, 0.6, 4);
          for (const b of w.buildings)
            if (b.side === me && b.kind === 'jammer' && !b.dead)
              marks.round(b.x / M, b.z / M, DART.jam / M, COL.ours, 0.4, 4);
        }
        if (o_.inside.length)
          for (const h of town.houses)
            if (
              h.id < w.ground.nHouses &&
              w.suits(me, kind, h.id) &&
              w.mayBuild(me, mm(h.x), mm(h.z)) &&
              Math.hypot(h.x - view.look.x, h.z - view.look.z) < 420
            )
              marks.frame(
                h.x,
                h.z,
                h.hl + 0.7,
                h.hw + 0.7,
                h.c,
                h.s,
                ghosts[0]?.house === h.id ? (ghosts[0].why ? COL.no : COL.yes) : COL.pick,
              );
      } else if (ui.armed?.t === 'fire' && mouse.on) {
        const s = under(mouse.x, mouse.y);
        const r = { he: 17, smoke: 22, eyes: 130 }[ui.armed.kind];
        if (s) {
          const ok = w.ready(me, ui.armed.kind, mm(s.x), mm(s.z), by);
          marks.round(s.x, s.z, r, ok ? COL.pick : COL.no, 0.6, 3);
        }
      }
      if (building) {
        const b = building;
        if (b.kind === 'jammer') marks.round(b.x / M, b.z / M, DART.jam / M, COL.ours, 0.6, 4);
        if (ours(b)) for (const o_ of w.buildings) if (o_ !== b && ours(o_)) way(marks, b, o_);
        const s = BUILDINGS[b.kind];
        if (b.house >= 0) {
          const h = town.houses[b.house];
          marks.frame(h.x, h.z, h.hl + 0.7, h.hw + 0.7, h.c, h.s, COL.pick);
        } else {
          const y = b.yaw * TURN;
          marks.frame(
            b.x / M,
            b.z / M,
            s.hl / M + 0.8,
            s.hw / M + 0.8,
            Math.sin(y),
            Math.cos(y),
            COL.pick,
          );
        }
        if (b.rally) {
          const [x, z] = [b.rally.x / M, b.rally.z / M];
          marks.round(x, z, 2, COL.ours, 0.35, 1.6);
          marks.line(b.x / M, b.z / M, x, z, 0.25, COL.ours);
        }
      }
      slow += dt;
      if (slow > 0.07) {
        slow = 0;
        const [text, no] = words();
        ui.say(text, mouse.x, mouse.y, no);
        canvas.style.cursor = ui.armed ? 'crosshair' : text === 'Attack' ? 'crosshair' : 'default';
      }
    },
  };
}
