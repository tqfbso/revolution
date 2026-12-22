// The bridge at Brodna: a one-minute scene for the new battle. Everything here is new; from the
// earlier games it takes only the real town's survey.
import * as THREE from 'three/webgpu';
import './style.css';
import { bench } from './bench';
import { createGovernor } from '../client/governor';
import { noiseSharpness } from '../client/noisetex';
import { battle, HEAD, SQUARE, TICK, type Car, type Company, type Man, type Out } from './battle';
import { eye } from './camera';
import { effects, type Source } from './fx';
import { greenery } from './greenery';
import { ground } from './ground';
import { houses } from './houses';
import { light } from './light';
import { map } from './map';
import { menView, type Figure, type Pose } from './men';
import { BASE } from './models';
import { NAMES, type Who } from './radio';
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
  const town = openTown((await (await fetch(`${BASE}town.json`)).json()) as TownFile);
  const w = ways(town);
  const paper = ui();
  const build = document.createElement('div');
  build.id = 'build';
  build.textContent = __BUILD__;
  const snd = sound();

  const renderer = new THREE.WebGPURenderer({
    forceWebGL: q.get('renderer') === 'webgl2',
    powerPreference: 'high-performance',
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
  // eslint-disable-next-line prefer-const
  let out: Out;
  let green: Awaited<ReturnType<typeof greenery>> | null = null;
  const relay = new Proxy({} as Out, {
    get: (_, k) => (out as unknown as Record<string | symbol, unknown>)[k],
  });
  const lay = layStreet(town, w);
  const stand = greenery(town, w, samples).then((g) => (green = g));
  const b = battle(town, w, lay.cover, relay, Number(q.get('seed') ?? Date.now() % 9973));
  const plan = () => {
    b.order('A', { task: 'attack', x: SQUARE.x, z: SQUARE.z });
    b.order('B', { task: 'support', x: -112, z: 40 });
    b.order('C', { task: 'support', x: -62, z: 78, then: { x: 50, z: -120 } });
  };
  plan();
  const marks = { pick: null as Company | null };
  const sheet = map(town, () => b, marks);
  document.body.insertBefore(sheet.el, paper.orders);
  paper.refresh(b);

  await renderer.init();
  size();
  addEventListener('resize', size);
  const [people, machines, fx] = await Promise.all([
    menView(),
    machineView(),
    effects(town.height),
    stand,
  ]);
  const land = ground(town);
  const build_ = houses(town);
  scene.add(await drawStreet(town, lay));
  scene.add(land.group, build_.group, green!.group, people.group, machines.group, fx.group);
  const sky = light(renderer, scene, view.camera, {
    shadow: Number(q.get('shadow') ?? 2048),
    samples,
  });

  // ---- a thin ring under each man and vehicle of the company you have picked
  const ring = new THREE.RingGeometry(0.93, 1, 40);
  ring.rotateX(-Math.PI / 2);
  const rings = new THREE.InstancedMesh(
    ring,
    new THREE.MeshBasicNodeMaterial({
      color: 0xe9e4d2,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
    }),
    64,
  );
  rings.frustumCulled = false;
  rings.count = 0;
  scene.add(rings);

  // ---------------------------------------------------------------- what the battle does to the world
  const figures = new Map<Man, Figure>();
  const bodies = new Map<Car, Machine>();
  const fires = new Map<Car, Source[]>();
  const net: { who: Who; key: string }[] = [];
  let quiet = 0;
  const clock = () => {
    const s = 7 * 3600 + 40 * 60 + b.now;
    return `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  };
  out = {
    shot(m, x, y, z, tx, ty, tz, trace) {
      const l = Math.hypot(tx - x, ty - y, tz - z) || 1;
      const [dx, dy, dz] = [(tx - x) / l, (ty - y) / l, (tz - z) / l];
      const o = m.house ? 0.1 : 0.85;
      fx.muzzle(x + dx * o, y + dy * o, z + dz * o, dx, dy, dz, m.mg ? 0.5 : 0.36);
      if (trace) fx.tracer(x + dx, y + dy, z + dz, tx, ty, tz, 420);
      snd.play(m.mg ? 'mg' : 'rifle', x, y, z, m.mg ? 0.85 : 0.7, m.side ? 0.88 : 1);
    },
    strike(x, y, z, wall, big) {
      fx.strike(x, y, z, wall, big);
      if (big > 1.5 || Math.random() < 0.3) snd.play('impact', x, y, z, 0.35 * big);
    },
    gun(c, x, y, z, tx, ty, tz) {
      const l = Math.hypot(tx - x, ty - y, tz - z) || 1;
      const d: [number, number, number] = [(tx - x) / l, (ty - y) / l, (tz - z) / l];
      const tank = c.kind === 'tank';
      fx.muzzle(x, y, z, ...d, tank ? 3 : 1);
      fx.tracer(x, y, z, tx, ty, tz, tank ? 900 : 700, true);
      if (tank) snd.tank(x, y, z);
      else snd.cannon(x, y, z);
    },
    rocket(_, x, y, z, tx, ty, tz) {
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
    hole(h, x, y, z, nx, nz, r, soot) {
      build_.hit(h, x, y, z, r, soot);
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
    blast(x, y, z, r) {
      fx.blast(x, y, z, r);
      if (r > 0.7) land.scars.crater(x, z, r * 1.5);
      snd.boom(x, y, z, r);
    },
    smoke(x, z, seconds) {
      const y = town.height(x, z);
      fx.source({ x, y, z, left: seconds - 12, every: 0.42, kind: 'screen', size: 5 });
      snd.play('smoke', x, y, z, 1.1);
    },
    shell: (x, z, seconds) => snd.whistle(x, town.height(x, z), z, seconds),
    knocked(c) {
      const y = town.height(c.x, c.z) + 1.4;
      fx.blast(c.x, y - 0.6, c.z, 0.9);
      snd.boom(c.x, y, c.z, 2);
      fires.set(c, [
        fx.source({
          x: c.x,
          y,
          z: c.z,
          left: 260,
          every: 0.7,
          kind: 'fire',
          size: c.kind === 'tank' ? 1.7 : 1.4,
        }),
        fx.source({ x: c.x, y: y + 1, z: c.z, left: 400, every: 0.34, kind: 'black', size: 2.3 }),
      ]);
    },
    fell() {},
    say(who, key) {
      // Orders are answered at once; old news is dropped.
      if (net.length > 3) net.splice(1, 1);
      net.push({ who, key });
    },
  };

  const pose = (m: Man): Pose => {
    if (m.down) return m.back ? 'back' : 'fall';
    if (m.tube > 0) return 'tube';
    const v = m.speed;
    if (m.low) return v > 0.12 ? 'crawl' : b.now - m.fired < 0.35 ? 'firep' : 'prone';
    if (v > 2.45) return 'run';
    if (v > 1.55) return b.now - m.squad.contact < 12 ? 'stalk' : 'walk';
    if (v > 0.3) return 'walk';
    if (m.reload > 0) return 'reload';
    const fight = b.now - m.squad.contact < 12;
    const up = m.cover > 0.8 && m.seed > 0.4;
    if (b.now - m.fired < 0.35) return up ? 'fire' : 'firek';
    if (fight || m.target) return up ? 'aim' : 'aimk';
    return m.seed > 0.5 ? 'kneel' : 'idle';
  };
  const list: Figure[] = [];
  const things: Machine[] = [];
  const up = new THREE.Vector3();
  const flat = new THREE.Quaternion();
  const turn = new THREE.Quaternion();
  const Y = new THREE.Vector3(0, 1, 0);
  const seenBy = (o: { side: 0 | 1; seen: number }) => o.side === 0 || b.now - o.seen < 14;

  const draw = (a: number, dt: number) => {
    list.length = 0;
    for (const m of b.men) {
      let f = figures.get(m);
      if (!f)
        figures.set(
          m,
          (f = {
            side: m.side,
            x: 0,
            y: 0,
            z: 0,
            yaw: m.yaw,
            pose: 'idle',
            at: m.seed * 4,
            from: 0,
            since: 9,
            kit: m.kit,
            seed: m.seed,
            hidden: false,
          }),
        );
      f.x = m.px + (m.x - m.px) * a;
      f.z = m.pz + (m.z - m.pz) * a;
      f.y = town.height(f.x, f.z);
      const dy = Math.atan2(Math.sin(m.yaw - f.yaw), Math.cos(m.yaw - f.yaw));
      f.yaw += dy * Math.min(1, dt * 11);
      const p = pose(m);
      const c = people.clips[f.pose];
      if (p !== f.pose) {
        f.from = people.frame(f);
        f.since = 0;
        const n = people.clips[p];
        // Feet carry on from where they were.
        f.at =
          n.loop && c.loop && n.speed && c.speed
            ? ((f.at * c.fps) / c.n / n.fps) * n.n
            : n.loop
              ? m.seed * 2
              : 0;
        f.pose = p;
      }
      const n = people.clips[p];
      const rate = n.speed ? Math.max(0.5, Math.min(1.35, m.speed / n.speed)) : 1;
      f.at += dt * rate;
      if (p.startsWith('fire') && f.at > n.n / n.fps) f.at = 0;
      f.since += dt;
      f.kit = m.tube > 0 ? (m.kit & ~34) | 8 : m.rockets > 0 || !(m.kit & 32) ? m.kit : m.kit & ~32;
      f.hidden = !!m.house || (!m.down && !seenBy(m));
      list.push(f);
    }
    people.draw(list, view.camera);
    green!.step(view.camera);

    things.length = 0;
    for (const c of b.cars) {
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
          }),
        );
      }
      o.x = c.px + (c.x - c.px) * a;
      o.z = c.pz + (c.z - c.pz) * a;
      const yaw = c.pyaw + Math.atan2(Math.sin(c.yaw - c.pyaw), Math.cos(c.yaw - c.pyaw)) * a;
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
      if (o.y === 0) o.q.copy(flat);
      else o.q.slerp(flat, Math.min(1, dt * 7));
      const y = Math.max((hf + hb) / 2, (hl + hr) / 2 - 0.1);
      o.y = o.y === 0 ? y : o.y + (y - o.y) * Math.min(1, dt * 9);
      const spin =
        (Math.atan2(Math.sin(c.yaw - c.pyaw), Math.cos(c.yaw - c.pyaw)) / TICK) * dt * 1.4;
      if (b.now > 0.02) {
        o.runL += c.speed * dt - spin;
        o.runR += c.speed * dt + spin;
      }
      const dt_ = Math.atan2(Math.sin(c.turret - o.turret), Math.cos(c.turret - o.turret));
      o.turret += dt_ * Math.min(1, dt * 12);
      o.lift += (c.lift - o.lift) * Math.min(1, dt * 8);
      o.kick = c.kick * c.kick * (c.kind === 'tank' ? 0.42 : 0.07);
      if (c.dead) o.burnt = Math.min(1, o.burnt + dt * 0.4);
      else if (c.speed > 1.2 && Math.random() < dt * 5)
        fx.wake(o.x - s * 3, o.z - k * 3, c.speed, w.road[cell(o.x, o.z)] === 1);
      if (c.dead || seenBy(c)) things.push(o);
    }
    machines.draw(things, view.camera);

    // rings
    let n = 0;
    const co = paper.company;
    if (co && !sheet.shown) {
      const put = (x: number, z: number, r: number) => {
        if (n < 64)
          rings.setMatrixAt(
            n++,
            mat.makeScale(r, 1, r).setPosition(x, town.height(x, z) + 0.09, z),
          );
      };
      for (const m of b.men)
        if (m.squad.company === co && !m.down)
          put(m.px + (m.x - m.px) * a, m.pz + (m.z - m.pz) * a, 0.62);
      for (const c of b.cars)
        if (c.company === co && !c.dead && c.kind !== 'lorry')
          put(c.px + (c.x - c.px) * a, c.pz + (c.z - c.pz) * a, 4.4);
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
    v.set(x, y, z).project(view.camera);
    const see = on && v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05;
    t.style.display = see ? '' : 'none';
    if (!see) return;
    t.textContent = text;
    t.style.transform = `translate(${((v.x + 1) / 2) * innerWidth}px, ${((1 - v.y) / 2) * innerHeight}px) translate(-50%, -100%)`;
  };
  const spots = () => {
    for (const co of ['A', 'B', 'C'] as Company[]) {
      let [x, z, n] = [0, 0, 0];
      for (const m of b.men)
        if (m.squad.company === co && !m.down) [x, z, n] = [x + m.x, z + m.z, n + 1];
      if (co === 'C')
        for (const c of b.cars)
          if (c.company === co && !c.dead && c.kind === 'tank')
            [x, z, n] = [x + c.x, z + c.z, n + 1];
      pin(
        co,
        'tag slip',
        NAMES[co],
        x / n,
        town.height(x / n, z / n) + 5 + view.dist * 0.03,
        z / n,
        n > 0 && !sheet.shown,
      );
      const o = b.orders.get(co);
      pin(
        `${co}!`,
        'tag dest',
        o
          ? `${NAMES[co]}: ${o.task === 'attack' ? 'attack' : o.task === 'support' ? 'cover' : 'back'} ▾`
          : '',
        o?.x ?? 0,
        town.height(o?.x ?? 0, o?.z ?? 0) + 1,
        o?.z ?? 0,
        !!o && o.task !== 'hold' && !sheet.shown && paper.company === co,
      );
    }
  };

  // ---------------------------------------------------------------- giving orders
  let going = false;
  const give = (x: number, z: number) => {
    const p = paper.pick;
    if (!p) return false;
    if (p.kind === 'co') {
      b.order(p.co, { task: p.task, x, z });
      if (going) net.unshift({ who: p.co, key: `roger:${p.task}` });
      paper.arm(null);
    } else {
      if (!going) return false;
      b.mortar(p.kind, x, z);
      paper.arm(null);
    }
    paper.refresh(b);
    sheet.mark();
    return true;
  };
  paper.onHold = (co) => {
    b.order(co, { task: 'hold', x: 0, z: 0 });
    if (going) net.unshift({ who: co, key: 'roger:hold' });
    paper.refresh(b);
    sheet.mark();
  };
  const nearest = (x: number, z: number, r: number): Company | null => {
    let best: Company | null = null;
    let d = r;
    for (const m of b.men)
      if (m.side === 0 && !m.down && Math.hypot(m.x - x, m.z - z) < d) {
        d = Math.hypot(m.x - x, m.z - z);
        best = m.squad.company as Company;
      }
    for (const c of b.cars)
      if (c.side === 0 && !c.dead && c.company !== 'E' && Math.hypot(c.x - x, c.z - z) - 2 < d) {
        d = Math.hypot(c.x - x, c.z - z) - 2;
        best = c.company;
      }
    return best;
  };
  sheet.sheet.addEventListener('pointerdown', (e) => {
    const p = sheet.at(e);
    if (e.button === 2 && paper.company) {
      paper.arm({ kind: 'co', co: paper.company, task: 'attack' });
      give(p.x, p.z);
    } else if (!give(p.x, p.z)) paper.choose(nearest(p.x, p.z, 45));
    marks.pick = paper.company;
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
    } else if (e.button === 2 && paper.company) {
      const p = spot(e);
      paper.arm({
        kind: 'co',
        co: paper.company,
        task: paper.pick?.kind === 'co' ? paper.pick.task : 'attack',
      });
      if (p) give(p.x, p.z);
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
      const p = spot(e);
      if (p && !give(p.x, p.z)) paper.choose(nearest(p.x, p.z, 3 + view.dist * 0.03));
    } else {
      // The company with the most in the box.
      const n: Record<string, number> = {};
      const [x0, x1] = [from.x, e.clientX].sort((a, c) => a - c);
      const [y0, y1] = [from.y, e.clientY].sort((a, c) => a - c);
      for (const o of [...b.men, ...b.cars]) {
        if (o.side || ('down' in o ? o.down : o.dead)) continue;
        v.set(o.x, town.height(o.x, o.z) + 1, o.z).project(view.camera);
        const x = ((v.x + 1) / 2) * innerWidth;
        const y = ((1 - v.y) / 2) * innerHeight;
        const co = 'squad' in o ? o.squad.company : o.company;
        if (x > x0 && x < x1 && y > y0 && y < y1) n[co] = (n[co] ?? 0) + ('squad' in o ? 1 : 8);
      }
      paper.choose((Object.entries(n).sort((a, c) => c[1] - a[1])[0]?.[0] as Company) ?? null);
    }
    marks.pick = paper.company;
  });
  addEventListener('contextmenu', (e) => e.preventDefault());
  const flip = (on: boolean) => {
    sheet.show(on);
    view.on = !on;
  };
  view.onTop = () => going && flip(true);
  sheet.el.addEventListener('wheel', (e) => {
    if (!going || !sheet.shown) return;
    if (e.deltaY < 0) {
      const p = sheet.at(e);
      view.to(p.x, p.z, 210);
      flip(false);
    }
  });
  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.repeat) return;
    if (e.code === 'KeyM' || e.code === 'Tab') {
      e.preventDefault();
      if (going) flip(!sheet.shown);
    } else if (e.code === 'KeyN') snd.mute();
    else if (e.code === 'Escape') paper.choose(null);
    else if (/^F[123]$/.test(e.code)) {
      e.preventDefault();
      paper.choose((['A', 'B', 'C'] as Company[])[Number(e.code[1]) - 1]);
    } else if (/^Digit[1-4]$/.test(e.code) && paper.company) {
      const task = (['attack', 'support', 'hold', 'back'] as const)[Number(e.code[5]) - 1];
      if (task === 'hold') paper.onHold(paper.company);
      else paper.arm({ kind: 'co', co: paper.company, task });
    } else if (going && (e.code === 'Digit5' || e.code === 'Digit6'))
      paper.arm({ kind: e.code === 'Digit5' ? 'he' : 'smoke' });
    marks.pick = paper.company;
    if (sheet.shown) sheet.mark();
  });

  // ---------------------------------------------------------------- the start, and every frame
  view.to(-58, 96, 62, 0.42);
  view.step(10);
  const begin = () => {
    if (going) return;
    going = true;
    snd.wake();
    paper.started();
    b.start();
    b.mortar('smoke', HEAD.x + 8, HEAD.z - 30);
    // Down out of the map onto the head of the column.
    view.to(-40, 78, 430, 0.1);
    view.step(10);
    view.to(-22, 58, 78, 0.5);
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
  const setShare = (k: number) => sky.share((share = k));
  const governor = createGovernor(1, () => share, setShare);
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
      b.tick();
    }
  };
  const frame = () => {
    const t = performance.now();
    const real = (t - last) / 1000;
    last = t;
    const dt = Math.min(real, 0.1);
    if (going) advance(dt);
    view.step(dt);
    draw(Math.min(1, spare / TICK), dt);
    fx.step(dt, view.camera);
    let hot: Car | null = null;
    let away = 1e9;
    for (const c of fires.keys()) {
      const d = Math.hypot(c.x - view.look.x, c.z - view.look.z);
      if (d < away) [hot, away] = [c, d];
    }
    snd.fire(hot);
    snd.step(view.camera, view.look, b.cars, dt);
    talk(dt);
    tick += dt;
    if (tick > 0.4) {
      tick = 0;
      if (going) paper.refresh(b);
      if (going && sheet.shown) sheet.mark();
      if (b.over && !done) {
        done = true;
        setTimeout(() => paper.end(b), 5000);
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
      b.tick();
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
    paper.refresh(b);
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
        rules: () => b.tick(),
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
    setShare(Math.max(0.5, Math.min(1, Math.sqrt(ROOM / m))));
  }
  void renderer.setAnimationLoop(frame);
  if (!going) ready();
}
start().catch(fail);
