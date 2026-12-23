// Brodna: the company battle on screen. The rules are in src/sim/company; this draws what they say
// happened and hands them the player's orders. From the earlier games it takes only the real
// town's survey.
import * as THREE from 'three/webgpu';
import './style.css';
import { bench } from './bench';
import { createGovernor } from '../client/governor';
import { noiseSharpness } from '../client/noisetex';
import { eye } from './camera';
import { effects, type Source } from './fx';
import { greenery } from './greenery';
import { ground } from './ground';
import { houses } from './houses';
import { light } from './light';
import { map } from './map';
import { menView, type Figure } from './men';
import { BASE } from './models';
import { loadField, M, places, play, TICK, TURN, type Car, type Man, type Who } from './play';
import { kickHull, moveHull, moveMan, type Lean, type Told } from './motion';
import { NAMES, PLACE } from './radio';
import { sound } from './sound';
import { drawStreet, layStreet } from './street';
import { openTown, type TownFile } from './town';
import { ready, ui } from './ui';
import { machineView, type Machine } from './vehicles';
import { cell, ways } from './ways';

declare const __BUILD__: string;

const q = new URLSearchParams(location.search);
/** the most pixels worth drawing: a laptop driving a 5K screen would drown in more */
const PIXELS = 4.6e6;
/** ms a still frame may take before the fight adds smoke and men to it */
const ROOM = 10;
/** the least of the full size it may be drawn at: under this, men turn to mush. A hot laptop then
 * shows fewer frames, not a worse picture. */
const LEAST = 0.7;
type P3 = [number, number, number];
/** wrecks that smoke at once */
const BURN = 7;
const samples = Number(q.get('aa') ?? 4);
noiseSharpness(Number(q.get('sharp') ?? 8));

function fail(e: unknown) {
  const d = document.createElement('div');
  d.id = 'end';
  d.className = 'slip';
  d.textContent = `This did not start: ${e instanceof Error ? e.message : String(e)}`;
  document.body.append(d);
  throw e;
}

async function start() {
  const [file, field] = await Promise.all([
    fetch(`${BASE}town.json`).then((r) => r.json()) as Promise<TownFile>,
    loadField(),
  ]);
  const town = openTown(file);
  const w = ways(town);
  const paper = ui();
  const build = document.createElement('div');
  build.id = 'build';
  build.textContent = __BUILD__;
  const snd = sound();

  const renderer = new THREE.WebGPURenderer({
    forceWebGL: q.get('renderer') === 'webgl2',
    powerPreference: 'high-performance',
    // See-through, so a frame Safari fails to show leaves the grey of the page and not black.
    alpha: true,
  });
  document.body.prepend(renderer.domElement);
  document.body.append(build);
  const canvas = renderer.domElement;
  const view = eye(canvas, town.height);
  const size = () => {
    const most = Math.sqrt(PIXELS / (innerWidth * innerHeight));
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2, most));
    renderer.setSize(innerWidth, innerHeight);
    view.camera.aspect = innerWidth / innerHeight;
  };

  const scene = new THREE.Scene();
  let green: Awaited<ReturnType<typeof greenery>> | null = null;
  const lay = layStreet(town, w);
  const stand = greenery(town, w, samples).then((g) => (green = g));
  // Drawn afresh with each battle and each change of mind on the order sheet.
  const set = () =>
    play(field, Number(q.get('seed') ?? Date.now() % 9973), {
      ...paper.choice,
      ...(Object.fromEntries(q) as { plan?: string }),
    });
  let p = set();
  let b = p.battle;
  const plan = () => {
    // Those who defend are dug in where they stand.
    if (p.game.south) return;
    p.order(0, 'attack', 96, -92);
    p.order(1, 'attack', -62, 150);
    p.order(2, 'support', -48, 112);
    p.order(3, 'attack', -268, -246);
    p.order(4, 'support', -62, 165);
    p.order(5, 'support', 70, 190);
  };
  plan();
  const marks = { slot: -1 };
  const sheet = map(town, () => p, marks);
  document.body.insertBefore(sheet.el, paper.orders);
  paper.refresh(p);

  await renderer.init();
  size();
  addEventListener('resize', size);
  const [people, machines, fx] = await Promise.all([
    menView(),
    machineView(),
    effects(town.height),
    stand,
  ]);
  const land = ground(town, renderer);
  const build_ = houses(town);
  scene.add(await drawStreet(town, lay));
  scene.add(land.group, build_.group, green!.group, people.group, machines.group, fx.group);
  // None of these is ever moved as an object, so nobody need work out each frame where it is.
  scene.updateMatrixWorld(true);
  for (const o of scene.children) o.matrixWorldAutoUpdate = false;
  const sky = light(renderer, scene, view.camera, {
    shadow: Number(q.get('shadow') ?? 2048),
    samples,
  });

  // ---- a thin ring under each man and vehicle of the company you have picked
  const ring = new THREE.RingGeometry(0.93, 1, 40);
  ring.rotateX(-Math.PI / 2);
  const RINGS = 80;
  const rings = new THREE.InstancedMesh(
    ring,
    new THREE.MeshBasicNodeMaterial({
      color: 0xe9e4d2,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
    }),
    RINGS,
  );
  rings.frustumCulled = false;
  rings.count = 0;
  scene.add(rings);

  // ---------------------------------------------------------------- what the battle does to the world
  const figures = new Map<Man, Figure>();
  const bodies = new Map<Car, Machine & Lean & { level: THREE.Quaternion; shot: number }>();
  paper.onChoice = () => {
    if (going) return;
    p = set();
    b = p.battle;
    figures.clear();
    bodies.clear();
    plan();
    paper.choose(-1);
    marks.slot = -1;
    paper.refresh(p);
    sheet.mark();
    look(0.1);
  };
  const fires: { c: Car; x: number; z: number; from: Source[] }[] = [];
  const net: { who: Who; key: string }[] = [];
  let quiet = 0;
  const clock = () => {
    const s = 7 * 3600 + 40 * 60 + p.now;
    return `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  };
  const seen = {
    shot(m: Man, [x, y, z]: P3, [tx, ty, tz]: P3, trace: boolean) {
      const l = Math.hypot(tx - x, ty - y, tz - z) || 1;
      const [dx, dy, dz] = [(tx - x) / l, (ty - y) / l, (tz - z) / l];
      const o = m.house >= 0 ? 0.1 : 0.85;
      fx.muzzle(x + dx * o, y + dy * o, z + dz * o, dx, dy, dz, m.mg ? 0.5 : 0.36);
      if (trace) fx.tracer(x + dx, y + dy, z + dz, tx, ty, tz, 420);
      snd.play(m.mg ? 'mg' : 'rifle', x, y, z, m.mg ? 0.85 : 0.7, m.side ? 0.88 : 1);
    },
    strike([x, y, z]: P3, wall: boolean, big: number) {
      fx.strike(x, y, z, wall, big);
      if (big > 1.5 || Math.random() < 0.3) snd.play('impact', x, y, z, 0.35 * big);
    },
    gun(c: Car, [x, y, z]: P3, [tx, ty, tz]: P3) {
      const l = Math.hypot(tx - x, ty - y, tz - z) || 1;
      const d: [number, number, number] = [(tx - x) / l, (ty - y) / l, (tz - z) / l];
      const tank = c.kind === 'tank';
      fx.muzzle(x, y, z, ...d, tank ? 3 : 1);
      fx.tracer(x, y, z, tx, ty, tz, tank ? 900 : 700, true);
      if (tank) snd.tank(x, y, z);
      else snd.cannon(x, y, z);
    },
    rocket([x, y, z]: P3, [tx, ty, tz]: P3) {
      const l = Math.hypot(tx - x, ty - y, tz - z) || 1;
      const [dx, dy, dz] = [(tx - x) / l, (ty - y) / l, (tz - z) / l];
      fx.muzzle(x, y, z, dx, dy, dz, 1.1);
      fx.tracer(x, y, z, tx, ty, tz, 140, true);
      for (let i = 0; i < 16; i++)
        fx.puff({
          x: x + dx * i * 1.6,
          y: y + dy * i * 1.6,
          z: z + dz * i * 1.6,
          size: 0.5,
          grow: 0.8,
          life: 2.5 + Math.random() * 2,
          alpha: 0.35,
          r: 0.62,
          g: 0.62,
          b: 0.62,
        });
      snd.play('rocket', x, y, z, 1.3);
    },
    hole(h: number, [x, y, z]: P3, nx: number, nz: number, r: number, soot: number) {
      build_.hit(town.houses[h], x, y, z, r, soot);
      if (nx || nz) fx.burst(x, y, z, nx, nz, r);
      if (r > 1) {
        fx.blast(x + nx * 0.6, y - r, z + nz * 0.6, r * 0.62, true);
        snd.boom(x, y, z, r);
        snd.play('collapse', x, y, z, 0.8);
        if (soot > 0.6 && Math.random() < 0.55)
          fx.source({
            x,
            y,
            z,
            left: 40 + Math.random() * 50,
            every: 0.55,
            kind: 'grey',
            size: r * 0.9,
          });
      }
    },
    blast([x, y, z]: P3, r: number) {
      fx.blast(x, y, z, r);
      if (r > 0.7) land.scars.crater(x, z, r * 1.5);
      snd.boom(x, y, z, r);
    },
    smoke(x: number, z: number, seconds: number) {
      const y = town.height(x, z);
      fx.source({ x, y, z, left: seconds - 12, every: 0.42, kind: 'screen', size: 5 });
      snd.play('smoke', x, y, z, 1.1);
    },
    shell: (x: number, z: number, seconds: number) => snd.whistle(x, town.height(x, z), z, seconds),
    knocked(c: Car) {
      const [x, z] = [c.x / M, c.z / M];
      const y = town.height(x, z) + 1.4;
      fx.blast(x, y - 0.6, z, 0.9);
      snd.boom(x, y, z, 2);
      const from = [
        fx.source({
          x,
          y,
          z,
          left: 150,
          every: 0.7,
          kind: 'fire',
          size: c.kind === 'tank' ? 1.7 : 1.4,
        }),
        fx.source({ x, y: y + 1, z, left: 220, every: 0.34, kind: 'black', size: 2.3 }),
      ];
      fires.push({ c, x, z, from });
      // Only so many columns of smoke at once: the oldest burn out.
      if (fires.length > BURN) for (const s of fires.shift()!.from) s.left = Math.min(s.left, 4);
    },
  };
  const m3 = (v: readonly number[]): P3 => [v[0] / M, v[1] / M, v[2] / M];
  /** One tick of the battle, and everything it says happened. */
  const tock = () => {
    p.tick();
    for (const e of b.events) {
      if (e.t === 'shot') seen.shot(e.m, m3(e.at), m3(e.to), e.trace);
      else if (e.t === 'strike') seen.strike(m3(e.at), e.wall, e.big / 1000);
      else if (e.t === 'gun') seen.gun(e.c, m3(e.at), m3(e.to));
      else if (e.t === 'rocket') seen.rocket(m3(e.at), m3(e.to));
      else if (e.t === 'hole')
        seen.hole(e.house, m3(e.at), e.n[0] / 16384, e.n[1] / 16384, e.r / M, e.soot / 1000);
      else if (e.t === 'blast') seen.blast(m3(e.at), e.r / M);
      else if (e.t === 'smoke') seen.smoke(e.x / M, e.z / M, e.ticks * TICK);
      else if (e.t === 'shell') seen.shell(e.x / M, e.z / M, e.ticks * TICK);
      else if (e.t === 'knocked') seen.knocked(e.c);
      else hear(e.side, e.co, e.key);
    }
    b.events.length = 0;
  };
  const hear = (side: 0 | 1, co: number, key: string) => {
    if (side) return;
    let who: Who = co < 0 ? 'H' : p.who(co);
    if (key === 'shot' || key === 'smokeshot') who = 'M';
    if (key === 'convoy') [who, key] = ['H', `convoy:${p.who(co)}`];
    if (key === 'fresh') who = 'H';
    if (key === 'lost' && b.companies[co]?.kind === 'supply') return;
    // Orders are answered at once; old news is dropped.
    if (net.length > 3) net.splice(1, 1);
    net.push({ who, key });
  };

  const told: Told = {
    x: 0,
    z: 0,
    yaw: 0,
    speed: 0,
    down: false,
    onBack: false,
    tube: false,
    low: false,
    reload: false,
    shot: false,
    fight: false,
    target: false,
    tall: false,
    easy: false,
    wave: false,
  };
  const tell = (m: Man, a: number): Told => {
    p.manAt(m, a, told);
    const s = m.squad;
    told.yaw = m.yaw * TURN;
    told.speed = m.speed / M;
    told.down = m.down;
    told.onBack = m.onBack;
    told.tube = m.tube > 0;
    told.low = m.low;
    told.reload = m.reload > 0;
    told.shot = p.since(m.fired) < 0.35;
    told.fight = p.since(s.contact) < 12;
    told.target = !!m.target;
    told.tall = m.cover > 80 && m.luck > 400;
    told.easy = m.luck > 500;
    told.wave = m.spot === 0 && p.since(b.companies[m.co].told) < 1.7;
    return told;
  };
  /** The parts a man carries: 1 rifle, 2 machine gun, 3 launcher in hand, 4 pack, 5 launcher on
   * the back, 6 radio, 7 goggles, 8 pouches. */
  const kit = (m: Man): number => {
    let k = m.mg ? 1 << 2 : 1 << 1;
    if (m.spot === 0) k |= 1 << 6;
    if (m.spot % 3 === 1 || m.mg) k |= 1 << 4;
    if (m.luck % 10 < 4) k |= 1 << 7;
    if (m.luck % 7 < 4) k |= 1 << 8;
    if (m.tube > 0) return (k & ~2) | (1 << 3);
    return m.rockets > 0 ? k | (1 << 5) : k;
  };
  const list: Figure[] = [];
  const things: Machine[] = [];
  const up = new THREE.Vector3();
  const flat = new THREE.Quaternion();
  const turn = new THREE.Quaternion();
  const tilt = new THREE.Euler();
  const Y = new THREE.Vector3(0, 1, 0);
  const seenBy = (o: { side: 0 | 1; seen: number }) => o.side === 0 || p.since(o.seen) < 14;
  const spotAt = { x: 0, z: 0, yaw: 0, turned: 0 };
  /** what can be heard running */
  const engines: { x: number; z: number; speed: number; dead: number; kind: string }[] = [];

  const draw = (a: number, dt: number) => {
    list.length = 0;
    for (const m of b.men) {
      if (m.gone) continue;
      let f = figures.get(m);
      if (!f)
        figures.set(
          m,
          (f = {
            side: m.side,
            x: 0,
            y: 0,
            z: 0,
            yaw: m.yaw * TURN,
            pose: 'idle',
            at: m.luck * 0.004,
            from: 0,
            since: 9,
            kit: 0,
            seed: m.luck / 1000,
            hidden: false,
            vx: 0,
            vz: 0,
            fresh: true,
            fade: 0.2,
          }),
        );
      moveMan(f, tell(m, a), dt, people.clips, people.frame);
      f.y = town.height(f.x, f.z);
      f.kit = kit(m);
      f.hidden = m.house >= 0 || (!m.down && !seenBy(m));
      list.push(f);
    }
    people.draw(list, view.camera);
    green!.step(view.camera);

    things.length = 0;
    engines.length = 0;
    for (const c of b.cars) {
      if (c.gone) continue;
      let o = bodies.get(c);
      if (!o) {
        const make = c.kind === 'lorry' ? 'lorry' : c.side ? (`${c.kind}_e` as const) : c.kind;
        bodies.set(
          c,
          (o = {
            make,
            x: 0,
            y: 0,
            z: 0,
            q: new THREE.Quaternion(),
            turret: 0,
            lift: 0,
            kick: 0,
            runL: c.id * 3,
            runR: c.id * 2,
            burnt: 0,
            level: new THREE.Quaternion(),
            pace: c.speed / M,
            pitch: 0,
            roll: 0,
            dp: 0,
            dr: 0,
            shot: c.fired,
          }),
        );
      }
      p.carAt(c, a, spotAt);
      o.x = spotAt.x;
      o.z = spotAt.z;
      const yaw = spotAt.yaw;
      const speed = c.speed / M;
      const s = Math.sin(yaw);
      const k = Math.cos(yaw);
      const hf = town.height(o.x + s * 2.4, o.z + k * 2.4);
      const hb = town.height(o.x - s * 2.4, o.z - k * 2.4);
      const hl = town.height(o.x + k * 1.3, o.z - s * 1.3);
      const hr = town.height(o.x - k * 1.3, o.z + s * 1.3);
      const pitch = (hf - hb) / 4.8;
      const roll = (hl - hr) / 2.6;
      up.set(-pitch * s - roll * k, 1, -pitch * k + roll * s).normalize();
      flat.setFromUnitVectors(Y, up).multiply(turn.setFromAxisAngle(Y, yaw));
      if (o.y === 0) o.level.copy(flat);
      else o.level.slerp(flat, Math.min(1, dt * 7));
      if (c.fired !== o.shot) {
        o.shot = c.fired;
        kickHull(o, o.turret, c.kind === 'tank' ? 0.34 : 0.05);
      }
      moveHull(o, speed, dt, c.kind === 'tank' ? 0.8 : 1);
      o.q.copy(o.level).multiply(turn.setFromEuler(tilt.set(o.pitch, 0, o.roll)));
      const y = Math.max((hf + hb) / 2, (hl + hr) / 2 - 0.1);
      o.y = o.y === 0 ? y : o.y + (y - o.y) * Math.min(1, dt * 9);
      const spin = (spotAt.turned / TICK) * dt * 1.4;
      o.runL += speed * dt - spin;
      o.runR += speed * dt + spin;
      const off = c.turret * TURN - o.turret;
      o.turret += Math.atan2(Math.sin(off), Math.cos(off)) * Math.min(1, dt * 12);
      const at = c.dead ? null : c.target;
      const lift = at
        ? Math.atan2(
            town.height(at.x / M, at.z / M) - town.height(o.x, o.z) - 0.8,
            Math.hypot(at.x / M - o.x, at.z / M - o.z) + 1,
          )
        : 0;
      o.lift += (lift - o.lift) * Math.min(1, dt * 3);
      const kick = Math.max(0, 1 - p.since(c.fired) * 3);
      o.kick = kick * kick * (c.kind === 'tank' ? 0.42 : 0.07);
      if (c.dead) o.burnt = Math.min(1, o.burnt + dt * 0.4);
      else if (
        speed > 1.2 &&
        Math.random() < dt * 5 &&
        Math.hypot(o.x - view.look.x, o.z - view.look.z) < 400
      )
        fx.wake(o.x - s * 3, o.z - k * 3, speed, w.road[cell(o.x, o.z)] === 1);
      if (!c.dead && !seenBy(c)) continue;
      things.push(o);
      engines.push({ x: o.x, z: o.z, speed, dead: c.dead, kind: c.kind });
    }
    machines.draw(things, view.camera);

    // rings
    let n = 0;
    const co = p.mine()[paper.slot];
    if (co && !sheet.shown) {
      const put = (x: number, z: number, r: number) => {
        if (n < RINGS)
          rings.setMatrixAt(
            n++,
            mat.makeScale(r, 1, r).setPosition(x, town.height(x, z) + 0.09, z),
          );
      };
      for (const m of b.men)
        if (m.co === co.id && b.alive(m) && m.house < 0) {
          const f = figures.get(m);
          if (f) put(f.x, f.z, 0.62);
        }
      for (const c of b.cars)
        if (c.co === co.id && b.alive(c)) {
          p.carAt(c, a, spotAt);
          put(spotAt.x, spotAt.z, 4.4);
        }
      rings.instanceMatrix.needsUpdate = true;
    }
    rings.count = n;
  };
  const mat = new THREE.Matrix4();

  // ---------------------------------------------------------------- tags over the ground
  const tags = new Map<string, HTMLElement>();
  const tag = (id: string, cls: string): HTMLElement => {
    let t = tags.get(id);
    if (!t) {
      t = document.createElement('div');
      t.className = cls;
      document.body.insertBefore(t, sheet.el);
      tags.set(id, t);
    }
    return t;
  };
  const v = new THREE.Vector3();
  const pin = (
    id: string,
    cls: string,
    text: string,
    x: number,
    y: number,
    z: number,
    on: boolean,
  ) => {
    const t = tag(id, cls);
    if (t.className !== cls) t.className = cls;
    v.set(x, y, z).project(view.camera);
    const see = on && v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05;
    t.style.display = see ? '' : 'none';
    if (!see) return;
    if (t.textContent !== text) t.textContent = text;
    t.style.transform = `translate(${((v.x + 1) / 2) * innerWidth}px, ${((1 - v.y) / 2) * innerHeight}px) translate(-50%, -100%)`;
  };
  const spots = () => {
    p.mine().forEach((co, i) => {
      const on = p.ready(co) && !sheet.shown;
      const { x, z } = on ? p.middle(co.id) : { x: 0, z: 0 };
      const name = co ? NAMES[p.who(co.id)] : '';
      const up = on ? town.height(x, z) + 5 + view.dist * 0.03 : 0;
      pin(`c${i}`, `tag slip${paper.slot === i ? ' on' : ''}`, name, x, up, z, on);
      const o = co?.order;
      const [ox, oz] = o ? [o.x / M, o.z / M] : [0, 0];
      const what = o?.task === 'attack' ? 'attack' : o?.task === 'support' ? 'cover' : 'back';
      const show = on && !!o && o.task !== 'hold' && paper.slot === i;
      pin(`o${i}`, 'tag dest', `${name}: ${what} ▾`, ox, town.height(ox, oz) + 1, oz, show);
    });
    // The places, once you are high enough to need telling.
    const high = !sheet.shown && view.dist > 90;
    places.forEach((q, i) => {
      const side = p.game.holds[i].side;
      const text = PLACE[q.key].replace('the ', '');
      pin(q.key, `tag place s${side}`, text, q.x, town.height(q.x, q.z) + 24, q.z, high);
    });
    // Lorries: worth finding when they are late.
    for (const v of p.game.convoys) {
      const co = b.companies[v.co];
      if (co.side) continue;
      const m = p.middle(v.co);
      const on = !v.done && m.n > 0 && !sheet.shown && view.dist > 60;
      const to = `lorries for ${NAMES[p.who(v.to)]}`;
      pin(`v${v.co}`, 'tag slip', to, m.x, town.height(m.x, m.z) + 5, m.z, on);
    }
  };

  // ---------------------------------------------------------------- giving orders
  let going = false;
  const roger = (slot: number, task: string) => {
    const co = p.mine()[slot];
    if (going && co) net.unshift({ who: p.who(co.id), key: `roger:${task}` });
  };
  const give = (x: number, z: number) => {
    const o = paper.pick;
    if (!o) return false;
    if (o.kind === 'co') {
      const co = p.mine()[o.slot];
      if (p.ready(co)) {
        p.order(co.id, o.task, x, z);
        roger(o.slot, o.task);
      }
    } else {
      if (!going) return false;
      p.fire(o.kind, x, z);
    }
    paper.arm(null);
    paper.refresh(p);
    sheet.mark();
    return true;
  };
  paper.onHold = (slot) => {
    const co = p.mine()[slot];
    if (!p.ready(co)) return;
    p.order(co.id, 'hold');
    roger(slot, 'hold');
    paper.refresh(p);
    sheet.mark();
  };
  paper.onFind = (slot) => {
    const co = p.mine()[slot];
    if (!going || !p.ready(co)) return;
    const m = p.middle(co.id);
    view.to(m.x, m.z, Math.min(view.dist, 120));
    if (sheet.shown) flip(false);
    paper.choose(slot);
  };
  const nearest = (x: number, z: number, r: number): number => {
    let best = -1;
    let d = r;
    const all = p.mine();
    for (const o of [...b.men, ...b.cars]) {
      if (o.side || !b.alive(o) || b.companies[o.co].kind === 'supply') continue;
      const e = Math.hypot(o.x / M - x, o.z / M - z) - ('hp' in o ? 2 : 0);
      if (e < d) [best, d] = [all.findIndex((c) => c?.id === o.co), e];
    }
    return best;
  };
  sheet.sheet.addEventListener('pointerdown', (e) => {
    const s = sheet.at(e);
    if (e.button === 2 && paper.slot >= 0) {
      paper.arm({ kind: 'co', slot: paper.slot, task: 'attack' });
      give(s.x, s.z);
    } else if (!give(s.x, s.z)) {
      const on = sheet.hit(e);
      paper.choose(on >= 0 ? on : nearest(s.x, s.z, 55));
    }
    marks.slot = paper.slot;
    sheet.mark();
  });
  const ray = new THREE.Raycaster();
  const spot = (e: MouseEvent): { x: number; z: number } | null => {
    ray.setFromCamera(
      new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2),
      view.camera,
    );
    const { origin: o, direction: d } = ray.ray;
    for (let t = view.camera.near; t < 1800; t += 0.5 + t * 0.004) {
      const x = o.x + d.x * t;
      const z = o.z + d.z * t;
      if (o.y + d.y * t < Math.max(town.height(x, z), -0.8)) return { x, z };
    }
    return null;
  };
  const box = document.createElement('div');
  box.id = 'box';
  document.body.append(box);
  let drag: { x: number; y: number } | null = null;
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button === 0) {
      drag = { x: e.clientX, y: e.clientY };
      canvas.setPointerCapture(e.pointerId);
    } else if (e.button === 2 && paper.slot >= 0) {
      const s = spot(e);
      paper.arm({
        kind: 'co',
        slot: paper.slot,
        task: paper.pick?.kind === 'co' ? paper.pick.task : 'attack',
      });
      if (s) give(s.x, s.z);
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag || Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 7) return;
    Object.assign(box.style, {
      display: 'block',
      left: `${Math.min(e.clientX, drag.x)}px`,
      top: `${Math.min(e.clientY, drag.y)}px`,
      width: `${Math.abs(e.clientX - drag.x)}px`,
      height: `${Math.abs(e.clientY - drag.y)}px`,
    });
  });
  canvas.addEventListener('pointerup', (e) => {
    if (!drag) return;
    const from = drag;
    drag = null;
    box.style.display = 'none';
    if (Math.hypot(e.clientX - from.x, e.clientY - from.y) < 7) {
      const s = spot(e);
      if (s && !give(s.x, s.z)) paper.choose(nearest(s.x, s.z, 3 + view.dist * 0.03));
    } else {
      // The company with the most in the box.
      const n = [0, 0, 0, 0, 0, 0];
      const all = p.mine();
      const [x0, x1] = [from.x, e.clientX].sort((a, c) => a - c);
      const [y0, y1] = [from.y, e.clientY].sort((a, c) => a - c);
      for (const o of [...b.men, ...b.cars]) {
        const i = all.findIndex((c) => c?.id === o.co);
        if (i < 0 || !b.alive(o)) continue;
        v.set(o.x / M, town.height(o.x / M, o.z / M) + 1, o.z / M).project(view.camera);
        const x = ((v.x + 1) / 2) * innerWidth;
        const y = ((1 - v.y) / 2) * innerHeight;
        if (x > x0 && x < x1 && y > y0 && y < y1) n[i] += 'hp' in o ? 8 : 1;
      }
      const most = Math.max(...n);
      paper.choose(most ? n.indexOf(most) : -1);
    }
    marks.slot = paper.slot;
  });
  addEventListener('contextmenu', (e) => e.preventDefault());
  const flip = (on: boolean) => {
    sheet.show(on);
    view.on = !on;
  };
  paper.onMap = () => going && flip(!sheet.shown);
  sheet.el.addEventListener('wheel', (e) => {
    if (!going || !sheet.shown) return;
    if (e.deltaY < 0) {
      const s = sheet.at(e);
      view.to(s.x, s.z, 210);
      flip(false);
    }
  });
  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.repeat) return;
    if (e.code === 'KeyM' || e.code === 'Tab') {
      e.preventDefault();
      if (going) flip(!sheet.shown);
    } else if (e.code === 'KeyN') snd.mute();
    else if (e.code === 'Escape') paper.choose(-1);
    else if (/^F[1-6]$/.test(e.code)) {
      e.preventDefault();
      const slot = Number(e.code[1]) - 1;
      if (paper.slot === slot) paper.onFind(slot);
      else paper.choose(slot);
    } else if (/^Digit[1-4]$/.test(e.code) && paper.slot >= 0) {
      const task = (['attack', 'support', 'hold', 'back'] as const)[Number(e.code[5]) - 1];
      if (task === 'hold') paper.onHold(paper.slot);
      else paper.arm({ kind: 'co', slot: paper.slot, task });
    } else if (going && (e.code === 'Digit5' || e.code === 'Digit6'))
      paper.arm({ kind: e.code === 'Digit5' ? 'he' : 'smoke' });
    marks.slot = paper.slot;
    if (sheet.shown) sheet.mark();
  });

  // ---------------------------------------------------------------- the start, and every frame
  /** At the head of the column, or over the bridgehead when we are the ones who wait. */
  const look = (yaw: number) =>
    p.game.south ? view.to(70, -60, 110, yaw) : view.to(-128, 366, 85, yaw);
  look(0.1);
  view.step(10);
  const begin = () => {
    if (going) return;
    going = true;
    snd.wake();
    paper.started();
    p.game.start();
    // Down out of the map onto the head of the column.
    if (p.game.south) view.to(70, -60, 430, 0.1);
    else view.to(-128, 330, 430, 0.1);
    view.step(10);
    look(0.1);
    flip(false);
  };
  paper.onStart = begin;

  let last = performance.now();
  let spare = 0;
  let tick = 0;
  let done = false;
  let since = 0;
  let counted = 0;
  let share = 1;
  const setShare = (k: number) => {
    sky.share((share = k));
    // No finer cut left to make: shadows a frame older are the next least missed.
    sky.shadowsEvery = k > LEAST ? 2 : 3;
  };
  const governor = createGovernor(1, () => share, setShare, {
    min: LEAST,
    // A few heavy minutes must not leave the picture coarse for the rest of the battle.
    wait: 8000,
  });
  let frames = 0;
  const talk = (dt: number) => {
    quiet -= dt;
    if (quiet > 0 || !net.length) return;
    const n = net.shift()!;
    const text = paper.say(n.who, n.key, clock());
    if (text) quiet = snd.radio(`${n.who}:${n.key}`, text) + 0.5;
  };
  const advance = (dt: number) => {
    spare += dt;
    while (spare >= TICK) {
      spare -= TICK;
      tock();
    }
  };
  const frame = () => {
    const t = performance.now();
    if (sky.behind(t)) return;
    const real = (t - last) / 1000;
    last = t;
    const dt = Math.min(real, 0.1);
    if (going) advance(dt);
    view.step(dt);
    draw(Math.min(1, spare / TICK), dt);
    fx.step(dt, view.camera);
    let hot: { x: number; z: number } | null = null;
    let away = 1e9;
    for (const c of fires) {
      // The fire goes with a wreck that is shoved aside.
      const [mx, mz] = [c.c.x / M - c.x, c.c.z / M - c.z];
      if (mx || mz) {
        c.x += mx;
        c.z += mz;
        for (const f of c.from) {
          f.x += mx;
          f.z += mz;
        }
      }
      const d = Math.hypot(c.x - view.look.x, c.z - view.look.z);
      if (d < away) [hot, away] = [c, d];
    }
    snd.fire(hot);
    snd.step(view.camera, view.look, engines, dt);
    talk(dt);
    tick += dt;
    if (tick > 0.4) {
      tick = 0;
      if (going) paper.refresh(p);
      if (going && sheet.shown) sheet.mark();
      if (p.over && !done) {
        done = true;
        setTimeout(() => paper.end(p), 5000);
      }
    }
    // Nothing to draw behind an opaque map.
    if (!sheet.shown || frames < 4) sky.render();
    spots();
    frames++;
    // Too slow for a while: draw fewer pixels.
    if (going && !sheet.shown) governor.frame(t, real * 1000, performance.now() - t);
    // In the corner: what to quote when it feels slow.
    since += real;
    if (since > 1) {
      const n = Math.round((frames - counted) / since);
      build.textContent = `${__BUILD__} · ${n} fps · ${Math.round(share * 100)}%`;
      counted = frames;
      since = 0;
    }
  };

  // Every look that can turn up is drawn once before the button lights, so the first shell does not
  // stutter: also what is out of sight, or not there yet.
  const warm = async () => {
    const undo: (() => void)[] = [];
    scene.traverse((o) => {
      const { visible, frustumCulled } = o;
      undo.push(() => Object.assign(o, { visible, frustumCulled }));
      Object.assign(o, { visible: true, frustumCulled: false });
      const g = (o as THREE.Mesh).geometry as THREE.InstancedBufferGeometry | undefined;
      if (g?.isInstancedBufferGeometry && !g.instanceCount) {
        g.instanceCount = 1;
        undo.push(() => (g.instanceCount = 0));
      }
      if (o instanceof THREE.InstancedMesh && !o.count) {
        o.count = 1;
        undo.push(() => (o.count = 0));
      }
    });
    await sky.compile();
    sky.render();
    for (const f of undo) f();
  };

  if (q.has('go') || q.has('bench')) {
    sheet.el.style.transition = 'none';
    // For pictures: play this many seconds unseen, then hold still.
    begin();
    const n = Number(q.get('go') ?? 75);
    for (let t = 0; t < n; t += TICK) {
      tock();
      draw(1, TICK);
      fx.step(TICK, view.camera);
      talk(TICK);
    }
    const c = (q.get('cam') ?? '').split(',').map(Number);
    if (c.length > 3) view.to(c[0], c[1], c[2], c[3]);
    if (q.has('map')) flip(true);
    view.step(10);
  }
  if (q.has('still')) {
    sheet.el.style.transition = 'none';
    if (q.has('go')) {
      draw(1, 0.001);
      fx.step(0.001, view.camera);
    }
    for (let i = 0; i < 3; i++) await sky.timed();
    paper.refresh(p);
    spots();
    if (!going) ready();
    document.title = 'ready';
    return;
  }
  await warm();
  if (q.has('bench')) {
    await bench({
      renderer,
      build: __BUILD__,
      parts: {
        ground: land.group,
        houses: build_.group,
        trees: green!.group,
        men: people.group,
        machines: machines.group,
        smoke: fx.group,
      },
      sky,
      look(x, z, dist, yaw) {
        view.to(x, z, dist, yaw);
        view.step(10);
        draw(1, 0.001);
        fx.step(0.001, view.camera);
      },
      render: () => sky.render(),
      work: {
        rules: tock,
        figures: () => draw(1, 1 / 60),
        effects: () => fx.step(1 / 60, view.camera),
        labels: spots,
      },
    });
    return;
  }
  // Start at a size this machine can hold, rather than find it out during the first minute.
  if (!document.hidden && 'device' in renderer.backend) {
    const ms: number[] = [];
    const until = performance.now() + 700;
    while (ms.length < 24 && performance.now() < until) ms.push(await sky.timed());
    // The second half only: a graphics card at rest takes a moment to get up to speed.
    const late = ms.slice(ms.length >> 1).sort((a, c) => a - c);
    const m = late[late.length >> 1];
    setShare(Math.max(LEAST, Math.min(1, Math.sqrt(ROOM / m))));
  }
  void renderer.setAnimationLoop(frame);
  if (!going) ready();
}
start().catch(fail);
