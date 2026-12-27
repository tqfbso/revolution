// The Velna on screen: two armies that build bases in Brodna and fight over the river. The rules are
// in src/sim/front; this draws what they say happened and hands them the player's orders. The town,
// the soldiers, the light and the sounds are those of src/command.
import * as THREE from 'three/webgpu';
import './style.css';
import { noiseSharpness } from '../client/noisetex';
import { bench } from '../command/bench';
import { eye } from '../command/camera';
import { effects, WIND, type Source } from '../command/fx';
import { gunfire } from '../command/gunfire';
import { greenery } from '../command/greenery';
import { ground } from '../command/ground';
import { houses } from '../command/houses';
import { looks, stuffOf } from '../command/looks';
import { light } from '../command/light';
import { menView, type Figure } from '../command/men';
import { BASE } from '../command/models';
import { type Body, body, ride } from '../command/hull';
import { figure, kickBarrel, kickHull, moveMan, settleMan, type Told } from '../command/motion';
import { loadField } from '../command/play';
import { sound } from '../command/sound';
import { plots } from '../command/plots';
import { drawStreet, layStreet } from '../command/street';
import { yards } from '../command/yards';
import { openTown, type TownFile, WATER } from '../command/town';
import { machineView, type Machine, type Make } from '../command/vehicles';
import { cell, ways } from '../command/ways';
import { type Armies, type Army, isArmy } from '../sim/front/armies';
import { BUILDINGS, laid, type UnitKind, UNITS } from '../sim/front/kinds';
import { BATTLES, type Mission, resultOf } from '../sim/front/missions';
import type { MapKey } from '../sim/front/places';
import {
  type Dart,
  type Event,
  EYES,
  type Reserves,
  type Seat,
  type Side,
  TAKE,
} from '../sim/front/war';
import {
  friendsBox,
  guestSheet,
  beatWith,
  comeBack,
  type Host,
  partyPanel,
  SEAT,
  type Team,
} from './coop/party';
import { called, type Guesting, half } from './coop/team';
import { current } from './campaign/sheets';
import { finish, sample } from './campaign/store';
import { droneView } from './drones';
import { LINES } from './lines';
import { baseView, type Heap, type Pad, type Put } from './base';
import { control } from './control';
import { diary } from './diary';
import { SCENES } from './maps';
import { season } from '../command/weather';
import { gives } from './glyphs';
import { hud, type Level } from './hud';
import { COL, marksView } from './marks';
import { type Alert, miniMap } from './mini';
import { type Building, footing, M, mm, type Order, play, TICK, TURN, type Unit } from './play';
import { event, LASTS, type Row, row, shorter } from './past';
import {
  EVERY,
  forget,
  keep,
  keepNow,
  type Kept,
  type Match,
  matches,
  received,
  stay,
  WORTH,
} from './saves';
import { goesOn } from '../sim/front/game';
import { steady } from '../command/steady';
import { steps } from './steps';
import { PLACE, report, type Said } from './words';

declare const __BUILD__: string;

const q = new URLSearchParams(location.search);
/** the most pixels the scene is drawn with, before it is enlarged to the page: a laptop driving a
 * 5K screen would drown in more */
const PIXELS = Number(q.get('pixels') ?? 4.6e6);
/** ms a still frame may take before the fight adds smoke and men to it */
const ROOM = 10;
/** the least of the full size it may be drawn at: under this, men turn to mush */
const LEAST = 0.6;
/** wrecks that smoke at once */
const BURN = 7;
type P3 = [number, number, number];
const samples = Number(q.get('aa') ?? 4);
noiseSharpness(Number(q.get('sharp') ?? 8));

function fail(e: unknown) {
  const d = document.createElement('div');
  d.id = 'sheet';
  d.className = 'broken';
  if (e instanceof Error) d.dataset.why = e.stack;
  d.textContent = `The battle could not load. Reload the page to try again. Error: ${e instanceof Error ? e.message : String(e)}`;
  document.body.append(d);
  throw e;
}
/** where a building's stoves and engines smoke, in its model: metres across, up, and out in front */
const STOVES: Record<Army, Partial<Record<Building['kind'], P3[]>>> = {
  regular: {
    barracks: [
      [-2.44, 8.3, -5.6],
      [2.44, 8.3, -5.6],
      [1.1, 3.2, 1.75],
    ],
    motors: [[-8.7, 6.2, -7.2]],
    armour: [[7.85, 7.9, -10.2]],
    command: [[-5.75, 1.9, 0.5]],
  },
  rebel: {
    barracks: [
      [-1.47, 9.5, -5.8],
      [5.2, 3.1, -2.8],
    ],
    command: [[2.99, 9.9, -7.9]],
  },
};
/** the goal of the moment */
const GOLD = 0xe0a21b;
/** no groups yet */
const NONE: ReadonlyMap<number, readonly Unit[]> = new Map();
/** metres from the middle of the small map to its edge */
/** The vehicles of an army, as the first side and as the second. */
const MAKES: Record<Army, [Make[], Make[]]> = {
  regular: [
    ['tank', 'ifv', 'flak', 'howitzer', 'plough', 'lorry'],
    ['tank_e', 'ifv_e', 'flak_e', 'howitzer_e', 'plough_e', 'lorry'],
  ],
  rebel: [
    ['pickup', 'guntruck', 'rockets', 'mule', 'crawler'],
    ['pickup', 'guntruck', 'rockets', 'mule', 'crawler'],
  ],
};
const REBEL_MAKES: Partial<Record<UnitKind, Make>> = {
  ifv: 'pickup',
  flak: 'guntruck',
  howitzer: 'rockets',
  lorry: 'mule',
  crawler: 'crawler',
};
/** The model of a vehicle: by the army and the side it was made for, whoever has it now. */
const makeOf = (u: { army: Army; side: Side; make: number; kind: UnitKind }): Make => {
  const from = u.make < 0 ? u.side : u.make;
  if (u.army === 'rebel') return REBEL_MAKES[u.kind] ?? 'mule';
  const kind = u.kind as 'ifv' | 'flak' | 'tank' | 'howitzer' | 'plough' | 'lorry';
  return from && kind !== 'lorry' ? (`${kind}_e` as const) : kind;
};
/** pictures on the cards, made by tools/front/icons.mjs */
const icons = new Set<string>([
  ...Object.keys(BUILDINGS),
  'rifle',
  'gunner',
  'rocket',
  'pilot',
  'engineer',
  'ifv',
  'flak',
  'howitzer',
  'plough',
  'tank',
  'lorry',
  'fire_he',
  'fire_smoke',
  'fire_eyes',
  ...['command', 'depot', 'barracks', 'motors', 'forward', 'bunker'].map((k) => `rebel_${k}`),
  ...['rifle', 'gunner', 'rocket', 'sniper', 'pilot', 'engineer'].map((k) => `rebel_${k}`),
  ...['ifv', 'flak', 'howitzer', 'crawler'].map((k) => `rebel_${k}`),
]);

async function start() {
  const invited = q.get('join');
  const camp = q.has('campaign') && !invited ? current() : null;
  /** the battle of the campaign this is, if it is one */
  let mission: Mission | null = camp?.mission ?? sample(q.get('mission'));
  /** Nothing is saved of a battle that is only for pictures or measuring. */
  const saves = !['go', 'bench', 'auto', 'host', 'mission'].some((k) => q.has(k));
  // The briefing of a battle offers to go on with that battle, the first sheet with any.
  const kept =
    saves && !invited
      ? (await matches()).filter((m) => m.map in SCENES && (!camp || m.run === camp.mission.run))
      : [];
  // The page opens where the battle to go on with is fought, unless another place was asked for.
  const first = kept.find((m) => m.id === q.get('match')) ?? kept[0];
  const wanted = mission ? BATTLES[mission.battle].map : (q.get('map') ?? first?.map ?? '');
  const key = wanted in SCENES ? (wanted as MapKey) : 'brodna';
  const scene_ = SCENES[key];
  /** Who fights here, for the models that are loaded: as in the battle to go on with, or as the
   * address of the page says. */
  const armies = ((): Armies | undefined => {
    if (mission) return undefined;
    const [a, b] = [q.get('army'), q.get('enemy')];
    if (!a && !b && first?.map === key) return first.armies as Armies | undefined;
    const l: Armies = [isArmy(a) ? a : 'regular', isArmy(b) ? b : 'regular'];
    return l.includes('rebel') ? l : undefined;
  })();
  /** which army each side is */
  const sides: Armies = armies ?? ['regular', 'regular'];
  const ui = hud((k) => {
    const own = [`rebel_${k}`, k].slice(sides[0] === 'rebel' ? 0 : 1).find((n) => icons.has(n));
    return own ? `../models/front/icons/${own}.webp` : null;
  }, scene_.dry);
  let level = camp?.level ?? ((q.get('level') ?? 'easy') as Level);
  ui.level = level;
  ui.enlist(armies?.[0] ?? 'regular');
  let seed = Number(q.get('seed') ?? Date.now() % 9973);
  let chosen = false;
  /** a battle for two, and which of the two armies is led from here */
  let duo = !mission && q.has('two') && (q.has('go') || q.has('bench'));
  let by: Seat = 0;
  /** friends on our side, if there are any */
  let team: Team | null = null;
  const host: { it: Host | null } = { it: null };
  const loaded =
    q.has('go') || q.has('bench') || invited
      ? null
      : ui.start(
          level,
          key,
          (l) => {
            ui.level = level = l;
            chosen = true;
            begin?.();
          },
          mission
            ? {
                mission: () => mission!,
                onHelp(help) {
                  mission = { ...mission!, help };
                  if (host.it) host.it.mission = mission;
                },
              }
            : undefined,
          armies,
          (on) => {
            duo = on;
            if (host.it) host.it.duo = on;
          },
        );
  let begin: ((from?: Kept) => void) | null = null;
  /** the battle that friends go on with, for a guest */
  let theirs: Kept | undefined;
  let openToFriends = () => false;
  if (invited)
    ui.sheet = guestSheet(invited, key, armies, (g, r) => {
      ({ seed } = r);
      ui.level = level = r.level;
      mission = r.mission ?? null;
      duo = !!r.duo;
      by = duo ? half(g.you) : 0;
      team = g;
      if (r.saved)
        try {
          theirs = received(r.saved, key);
        } catch (e) {
          fail(e);
        }
      chosen = true;
      begin?.(theirs);
    });
  else if (loaded) {
    const sheet = document.getElementById('sheet')!;
    openToFriends = friendsBox(sheet, {
      seed,
      map: key,
      level,
      armies,
      mission: () => mission,
      duo: () => duo,
      again: q.has('friends'),
      kept: !!first && first.map === key && (first.friends || q.has('match')),
      onHost(h) {
        // He did not wait for it.
        if (chosen) return;
        team = host.it = h;
        h.level = ui.level;
        beatWith(h);
      },
    });
    sheet.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-l]');
      if (!b) return;
      ui.level = b.dataset.l as Level;
      if (host.it) host.it.level = ui.level;
    });
  }
  /** the battle on the page, by the name it is saved under */
  let match: { id: string; friends: boolean } = {
    id: crypto.randomUUID?.() ?? `${Date.now()}`,
    friends: false,
  };
  /** Goes on with a battle; false if this version of the game can not. */
  const resume = (m: Match): boolean | 'later' => {
    // Those he played it with find their way back by the same link.
    if (m.friends && openToFriends()) return 'later';
    try {
      const o = JSON.parse(m.data) as Kept;
      if (o.war.setup.map !== key) throw new Error('another map');
      if (String(o.war.setup.armies) !== String(armies)) throw new Error('other armies');
      // Of another build: first tried where nobody sees it.
      if (m.build !== __BUILD__ && !goesOn(field, o.war)) throw new Error('too old');
      const was = match;
      match = { id: m.id, friends: m.friends };
      try {
        begin!(o);
      } catch (e) {
        match = was;
        throw e;
      }
      return (chosen = true);
    } catch (e) {
      console.warn('not gone on with:', e);
      // One of this very build ought to have worked: it stays, for another try.
      if (m.build !== __BUILD__) void forget(m.id);
      return false;
    }
  };
  if (loaded)
    ui.offer(
      kept,
      first?.map === key && String(first.armies) === String(armies) ? first : undefined,
      resume,
      (m) => void forget(m.id),
    );

  const [file, field] = await Promise.all([
    fetch(`${BASE}${scene_.town}`).then((r) => r.json()) as Promise<TownFile>,
    loadField(scene_.field),
  ]);
  season.snow = !!scene_.snow;
  season.floor = scene_.floor ?? 0;
  const town = openTown(file);
  const roads = ways(town);
  const snd = sound({
    files: [
      ['placed', 'front/placed'],
      ['unload', 'front/unload'],
    ],
    voices: 'front',
    lines: Object.keys(LINES),
    building: 'front/building',
    dry: scene_.dry,
  });
  const build = document.createElement('div');
  build.id = 'build';
  build.textContent = __BUILD__;

  const renderer = new THREE.WebGPURenderer({
    forceWebGL: q.get('renderer') === 'webgl2',
    powerPreference: 'high-performance',
    // See-through, so a frame Safari fails to show leaves the grey of the page and not black.
    alpha: true,
    // Only a finished picture is laid on the page: that needs no depth of its own.
    depth: false,
  });
  document.body.prepend(renderer.domElement);
  document.body.append(build);
  const canvas = renderer.domElement;
  const view = eye(canvas, town.height);
  view.reach = scene_.reach;
  const size = () => {
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(innerWidth, innerHeight);
    view.camera.aspect = innerWidth / innerHeight;
  };
  const scene = new THREE.Scene();
  const lay = layStreet(town, roads);
  const own = plots(town, roads, lay.walls);
  const growing = greenery(town, roads, samples, own);
  await renderer.init();
  size();
  addEventListener('resize', size);
  const [people, machines, bases, fx, green] = await Promise.all([
    menView([sides[0] === 'rebel' ? 'rebels' : 'ours', sides[1] === 'rebel' ? 'rebels' : 'theirs']),
    machineView([...new Set([...MAKES[sides[0]][0], ...MAKES[sides[1]][1]])]),
    baseView(sides),
    effects(town.height),
    growing,
  ]);
  const land = ground(town, renderer, own);
  const plot = yards(town, own);
  const homes = houses(town, true);
  const street = await drawStreet(town, lay);
  scene.add(street);

  // ---------------------------------------------------------------- the war
  const auto = q.get('auto') as Level | null;
  /** 'flak2,tank3' */
  const some = (t: string): Reserves =>
    Object.fromEntries([...t.matchAll(/([a-z]+)(\d+)/g)].map((m) => [m[1], Number(m[2])]));
  const set = (from?: Kept) =>
    play(
      field,
      town,
      from?.war.setup ?? {
        seed,
        map: key,
        ...(armies && { armies }),
        ...(mission && { mission }),
        ...(duo && { duo }),
        computer: [auto, level],
        host: Number(q.get('host') ?? 0),
        ...(q.has('bring') && { bring: [some(q.get('bring')!), some(q.get('bring')!)] }),
      },
      from?.war,
      0,
      by,
    );
  let p = set();
  const marks = marksView((x, z) => p.height(x, z), view.camera);
  scene.add(
    land.group,
    homes.group,
    plot.group,
    green.group,
    people.group,
    machines.group,
    bases.group,
  );
  const drones = droneView((x, z) => p.height(x, z));
  scene.add(fx.group, marks.group, drones.mesh);
  // None of these is ever moved as an object, so nobody need work out each frame where it is.
  scene.updateMatrixWorld(true);
  for (const o of scene.children) o.matrixWorldAutoUpdate = false;
  const sky = light(renderer, scene, view.camera, {
    shadow: Number(q.get('shadow') ?? 2048),
    samples,
    pixels: PIXELS,
  });

  const alerts: Alert[] = [];
  const mini = miniMap(
    town,
    p.places,
    scene_.wide,
    !!field.wood,
    (x, z) => view.to(x, z),
    (x, z) => hand?.order(x, z, null),
    ui.spot,
  );
  document.body.append(mini.el);

  // ---------------------------------------------------------------- what is heard on the net
  type News = Said & { bad?: boolean; at?: { x: number; z: number } };
  const net: News[] = [];
  /** the place the last thing said was about */
  let latest: { x: number; z: number } | null = null;
  let quiet = 0;
  let answered = -9;
  /** Catching up with friends: what happens is only put where it belongs, not shown or heard. */
  let unseen = false;
  const hear = (side: Side, key: string, x: number, z: number, of: Seat | -1 = -1) => {
    if (side !== p.me || (of >= 0 && of !== p.by) || unseen) return;
    const s = report(key, armies?.[0]);
    if (!s) return;
    const bad =
      /^(gone|losing|convoyhit|lost|last|base|posthit|rocket|hit|pinned|down|fall|flank|gripped|slip|theirres)/.test(
        key,
      );
    const at = x || z ? { x: x / M, z: z / M } : undefined;
    if (at) {
      alerts.push({ ...at, until: performance.now() + 5000, bad });
      if (alerts.length > 8) alerts.shift();
    }
    // Old news is dropped.
    if (net.length > 2) net.splice(0, 1);
    net.push({ ...s, bad, at });
  };
  const talk = (dt: number) => {
    quiet -= dt;
    if (quiet > 0 || !net.length) return;
    const n = net.shift()!;
    ui.radio(n.text, n);
    latest = n.at ?? latest;
    quiet = snd.radio(n.key, n.text, n.rate) + 0.5;
  };
  /** the same ground from the other bank, in a battle that starts there */
  const stand = () => {
    const { far } = scene_;
    return far && mission && BATTLES[mission.battle].swap ? far : scene_;
  };
  let guide = steps(
    stand().tips,
    (text, card) => ui.hint(text, card),
    mission?.battle,
    armies?.[0],
  );
  ui.onTips = (on) => guide.quiet(!on);
  ui.onLook = (x, z) => view.to(x, z, Math.min(view.dist, 160));
  ui.onSound = () => snd.mute();

  // ---------------------------------------------------------------- what the war does to the world
  const figures = new Map<Unit, Figure>();
  const bodies = new Map<Unit, Body>();
  const feet = new Map<Building, number>();
  const pads: Pad[] = [];
  const heaps: Heap[] = [];
  /** what is left of buildings, where nothing new has been built */
  const ruins: Put[] = [];
  /** houses and buildings on their way down */
  const coming: { house: number; heap: Heap; t: number; long: number }[] = [];
  const fires: { x: number; z: number; from: Source[] }[] = [];
  const dust = (x: number, y: number, z: number, wide: number, n: number) => {
    for (let i = 0; i < n; i++)
      fx.puff({
        x: x + (Math.random() - 0.5) * wide,
        y: y + Math.random() * 2,
        z: z + (Math.random() - 0.5) * wide,
        size: 2 + Math.random() * 2,
        grow: 1.6,
        life: 5 + Math.random() * 5,
        alpha: 0.5,
        r: 0.5,
        g: 0.46,
        b: 0.4,
      });
  };
  /** buildings of the other side not found yet */
  const unknown = new Set<Building>();
  const shown = (b: Building) => b.side === p.me || b.known || p.war.over !== null;
  const clearFor = (b: Building) => {
    if (b.house >= 0) return;
    const room = BUILDINGS[b.kind].hw + BUILDINGS[b.kind].hl;
    for (let i = ruins.length - 1; i >= 0; i--) {
      const o = ruins[i];
      const s = BUILDINGS[o.kind as Building['kind']];
      if (Math.hypot(o.x - b.x / M, o.z - b.z / M) < (room + s.hw + s.hl) / 2 / M)
        ruins.splice(i, 1);
    }
    if (b.kind === 'pontoon' || laid(b.kind)) return;
    const s = BUILDINGS[b.kind];
    const [x, z, yaw] = [b.x / M, b.z / M, b.yaw * TURN];
    const [sn, cs] = [Math.sin(yaw), Math.cos(yaw)];
    const y = footing(town, { kind: b.kind, x, z, yaw });
    feet.set(b, y);
    // Bare ground would give away what nobody on this side has seen.
    if (!shown(b)) return void unknown.add(b);
    pads.push({ x, y: y - 0.04, z, yaw, hw: s.hw / M + 0.2, hl: s.hl / M + 0.2 });
    // Tracks where vehicles come and go, a path where people do.
    const drives = b.kind === 'motors' || b.kind === 'armour' || b.kind === 'depot';
    const out = drives || b.kind === 'command' ? 17 : b.kind === 'barracks' ? 11 : 6;
    land.scars.tread(x, z, yaw, s.hw / M + 0.6, s.hl / M + 0.6, out, drives ? 2.5 : 0);
    const under = (px: number, pz: number) => {
      const [dx, dz] = [px - x, pz - z];
      return (
        Math.abs(dx * sn + dz * cs) < s.hl / M + 1.4 && Math.abs(dx * cs - dz * sn) < s.hw / M + 1.4
      );
    };
    const all = Math.max(s.hw, s.hl) / M + 5;
    green.cut(x, z, all, under);
    plot.cut(x, z, all, under);
  };
  const footOf = (b: Building): number => {
    let y = feet.get(b);
    if (y === undefined) {
      y = b.kind === 'pontoon' ? WATER : town.height(b.x / M, b.z / M);
      feet.set(b, y);
    }
    return y;
  };
  const m3 = (v: readonly number[]): P3 => [v[0] / M, v[1] / M, v[2] / M];
  const fire = gunfire(fx, machines.shapes, town.height, (x, z) => roads.road[cell(x, z)] === 1);
  const isMan = (m: Unit | Building): m is Unit => 'foot' in m;
  const manOf = (m: Unit | Building) => (isMan(m) && m.house < 0 ? (figures.get(m) ?? null) : null);
  const shot = (m: Unit | Building, from: P3, to: P3, trace: boolean, mg: boolean) => {
    fire.small(manOf(m), from, to, mg, trace);
    snd.play(mg ? 'mg' : 'rifle', ...from, mg ? 0.85 : 0.7, m.side ? 0.88 : 1);
  };
  const gun = (c: Unit | Building, from: P3, to: P3, big: boolean) => {
    if (isMan(c)) fire.gun(bodies.get(c) ?? null, from, to, big);
    else {
      // The gun in its pit: the end of the barrel in the model, wherever it is turned.
      const [a, long] = [c.aim * TURN, 4.55];
      const at: P3 = [c.x / M + Math.sin(a) * long, footOf(c) + 1.1, c.z / M + Math.cos(a) * long];
      fire.gun(null, c.house < 0 ? at : from, to, big);
    }
    if (big) snd.tank(...from);
    else snd.cannon(...from, isMan(c) && c.kind === 'flak');
  };
  const rocket = (m: Unit, from: P3, to: P3) => {
    fire.rocket(manOf(m), from, to);
    snd.play('rocket', ...from, 1.3);
  };
  const hole = (h: number, [x, y, z]: P3, nx: number, nz: number, r: number, soot: number) => {
    homes.hit(town.houses[h], x, y, z, r, soot);
    if (unseen) return;
    if (nx || nz) fx.burst(x, y, z, nx, nz, r);
    if (r <= 1) return;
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
  };
  const smokes = (x: number, y: number, z: number, big: number) => {
    const from = [
      fx.source({ x, y, z, left: 150, every: 0.7, kind: 'fire', size: big }),
      fx.source({ x, y: y + 1, z, left: 220, every: 0.34, kind: 'black', size: big * 1.4 }),
    ];
    fires.push({ x, z, from });
    // Only so many columns of smoke at once: the oldest burn out.
    if (fires.length > BURN) for (const s of fires.shift()!.from) s.left = Math.min(s.left, 4);
  };
  const fell = (id: number) => {
    const h = town.houses[id];
    if (!h) return;
    const look = looks(town)[id];
    plot.crush(h.x, h.z, Math.hypot(h.hl, h.hw) + 1.5);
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
      stuff: stuffOf(look),
      wall: look.paint,
      roof: look.tile,
    };
    heaps.push(heap);
    if (unseen) {
      homes.fall(h, 1);
      heap.up = 1;
      return;
    }
    coming.push({ house: id, heap, t: 0, long: 2.6 + h.h * 0.12 });
    snd.play('collapse', h.x, h.base + 3, h.z, 1.7);
    snd.boom(h.x, h.base + 2, h.z, 2.2);
    dust(h.x, h.base + 1, h.z, h.hl * 1.6, 14);
  };
  const lost = (b: Building) => {
    const [x, z] = [b.x / M, b.z / M];
    if (b.house >= 0) return;
    const y = footOf(b);
    if (unseen) {
      const i = p.decks.indexOf(b);
      if (i >= 0) p.decks.splice(i, 1);
    }
    const left = { kind: b.kind, x, y, z, yaw: b.yaw * TURN, done: 1, hurt: 1, side: b.side };
    if (b.need > b.done) dust(x, y, z, 4, unseen ? 0 : 3);
    else if (b.kind !== 'pontoon') ruins.push({ ...left, ruin: true });
    if (unseen) return;
    if (laid(b.kind)) return dust(x, y, z, 4, 2);
    const i = p.decks.indexOf(b);
    if (i >= 0) p.decks.splice(i, 1);
    const s = BUILDINGS[b.kind];
    fx.blast(x, y + 1, z, 2.2);
    snd.boom(x, y, z, 2.6);
    snd.play('collapse', x, y, z, 1.5);
    dust(x, y, z, s.hl / 700, 12);
    if (b.kind === 'pontoon') return;
    smokes(x, y + 1, z, 1.9);
  };

  /** how far the noise of each site has come, in fifths of the work */
  const risen = new Map<Building, number>();
  /** The nearest place where something is going up; a thud for each part that is set down. */
  const sites = () => {
    let best: { x: number; z: number } | null = null;
    let far = 260;
    for (const b of p.war.buildings) {
      if (b.dead || b.done >= b.need || !(b.side === p.me || b.known)) continue;
      const at = { x: b.x / M, z: b.z / M };
      const n = Math.floor((b.done / b.need) * 5);
      const was = risen.get(b) ?? 0;
      if (n > was) snd.play('placed', at.x, footOf(b) + 2, at.z, 0.9, 0.9 + Math.random() * 0.2);
      risen.set(b, n);
      const d = Math.hypot(at.x - view.look.x, at.z - view.look.z);
      if (b.done > 0 && d < far) [best, far] = [at, d];
    }
    return best;
  };

  /** grenades in the air */
  const tossed: { a: P3; b: P3; t: number; long: number; fire: boolean }[] = [];
  const toss = (dt: number) => {
    for (let i = tossed.length - 1; i >= 0; i--) {
      const o = tossed[i];
      o.t += dt / o.long;
      if (o.t >= 1) {
        tossed.splice(i, 1);
        continue;
      }
      const [x, y, z] = [0, 1, 2].map((k) => o.a[k] + (o.b[k] - o.a[k]) * o.t);
      const high = 4 * o.t * (1 - o.t) * (1 + Math.hypot(o.b[0] - o.a[0], o.b[2] - o.a[2]) * 0.16);
      const small = { grow: 0, life: 0.05, alpha: 1, r: 0.07, g: 0.08, b: 0.06 };
      fx.puff({ x, y: y + high, z, size: 0.16, ...small });
      // The rag in the neck of the bottle burns.
      if (o.fire)
        fx.puff({
          x,
          y: y + high + 0.1,
          z,
          size: 0.2,
          ...small,
          life: 0.12,
          r: 1,
          g: 0.5,
          b: 0.12,
        });
    }
  };

  /** what the battle has done to the town so far */
  let past: Row[] = [];
  const happen = (e: Event) => {
    if (unseen && !LASTS.has(e.t)) return;
    if (e.t === 'shot') shot(e.m, m3(e.at), m3(e.to), e.trace, e.mg);
    else if (e.t === 'strike') {
      const [x, y, z] = m3(e.at);
      const big = e.big / 1000;
      fire.strike([x, y, z], e.wall, big);
      if (big > 1.5 || Math.random() < 0.3) snd.play('impact', x, y, z, 0.35 * big);
    } else if (e.t === 'gun') gun(e.c, m3(e.at), m3(e.to), e.big);
    else if (e.t === 'rocket') rocket(e.m, m3(e.at), m3(e.to));
    else if (e.t === 'grenade')
      tossed.push({ a: m3(e.at), b: m3(e.to), t: 0, long: e.ticks * TICK, fire: e.fire });
    else if (e.t === 'blaze') {
      const [x, z] = [e.x / M, e.z / M];
      const y = p.height(x, z);
      const left = e.ticks * TICK;
      fx.source({ x, y, z, left, every: 0.16, kind: 'fire', size: 0.8 });
      fx.source({ x, y: y + 0.8, z, left, every: 0.5, kind: 'black', size: 0.6 });
      snd.play('impact', x, y, z, 0.5, 0.7);
    } else if (e.t === 'salvaged') {
      const [x, z] = [e.u.x / M, e.u.z / M];
      if (e.side === p.me)
        gains.push({
          id: `g${++gained}`,
          text: gives(e),
          at: [x, town.height(x, z) + 4, z],
          t: p.now,
        });
    } else if (e.t === 'howl') {
      const o = bodies.get(e.c);
      if (o && p.seen(e.c)) fire[e.c.army === 'rebel' ? 'volley' : 'howl'](o);
      snd.howl(e.c.x / M, p.height(e.c.x / M, e.c.z / M) + 4, e.c.z / M);
    } else if (e.t === 'launch') {
      const [x, z] = [e.d.x / M, e.d.z / M];
      fx.skirt(x, z, 0, 1, 1.2, 0.25, 2);
    } else if (e.t === 'flak') {
      // About the drone rather than into it: the rounds of an anti-air gun burst ahead of it.
      const quick = e.c.kind === 'flak';
      const [x, y, z] = m3(e.to).map((v) => v + (quick ? Math.random() - 0.5 : 0) * 5) as P3;
      gun(e.c, m3(e.at), [x, y, z], false);
      if (quick)
        fx.puff({ x, y, z, size: 0.5, grow: 1.4, life: 1.3, alpha: 0.5, r: 0.2, g: 0.2, b: 0.2 });
    } else if (e.t === 'downed') {
      const [x, y, z] = m3(e.at);
      drones.drop(e.d, x, y, z);
      fire.strike([x, y, z], false, 1.6);
      snd.play('impact', x, y, z, 0.5);
    } else if (e.t === 'hole')
      hole(e.house, m3(e.at), e.n[0] / 16384, e.n[1] / 16384, e.r / M, e.soot / 1000);
    else if (e.t === 'blast') {
      const [x, y, z] = m3(e.at);
      const r = e.r / M;
      if (!unseen) fx.blast(x, y, z, r);
      if (r > 0.7) {
        land.scars.crater(x, z, r * 1.5);
        plot.crush(x, z, r * 1.4);
      }
      if (!unseen) snd.boom(x, y, z, r);
    } else if (e.t === 'smoke') {
      const [x, z] = [e.x / M, e.z / M];
      const y = town.height(x, z);
      fx.source({ x, y, z, left: e.ticks * TICK - 12, every: 0.42, kind: 'screen', size: 5 });
      snd.play('smoke', x, y, z, 1.1);
    } else if (e.t === 'shell')
      snd.whistle(e.x / M, town.height(e.x / M, e.z / M), e.z / M, e.ticks * TICK);
    else if (e.t === 'knocked') {
      const [x, z] = [e.c.x / M, e.c.z / M];
      const y = p.height(x, z) + 1.4;
      fx.blast(x, y - 0.6, z, 0.9);
      snd.boom(x, y, z, 2);
      smokes(x, y, z, e.c.kind === 'tank' || e.c.kind === 'howitzer' ? 1.7 : 1.4);
    } else if (e.t === 'fell') fell(e.house);
    else if (e.t === 'lost') lost(e.b);
    else if (e.t === 'begun') clearFor(e.b);
    else if (e.t === 'built') {
      if (e.b.kind === 'pontoon') p.decks.push(e.b);
    } else if (e.t === 'unloaded') {
      const [x, z] = [e.u.x / M, e.u.z / M];
      snd.play('unload', x, town.height(x, z), z, 0.8);
      if (e.u.side === p.me && e.supplies + e.fuel)
        gains.push({
          id: `g${++gained}`,
          text: gives(e),
          at: [x, town.height(x, z) + 4, z],
          t: p.now,
        });
    } else if (e.t === 'arrived') {
      const [x, z] = [e.u.x / M, e.u.z / M];
      if (e.u.side === p.me)
        gains.push({
          id: `g${++gained}`,
          text: `${e.people} people`,
          at: [x, town.height(x, z) + 9, z],
          t: p.now,
        });
    } else if (e.t === 'say') hear(e.side, e.key, e.x, e.z, e.by);
  };
  /** One tick of the war, and everything it says happened. */
  const tock = () => {
    p.tick();
    const { events } = p.war;
    for (const e of events) {
      const r = row(e);
      if (r) past.push(r);
      happen(e);
    }
    events.length = 0;
  };

  // ---------------------------------------------------------------- drawing it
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
  const spot = { x: 0, z: 0, yaw: 0, turned: 0, speed: 0 };
  const tell = (u: Unit, a: number): Told => {
    p.at(u, a, spot);
    told.x = spot.x;
    told.z = spot.z;
    told.yaw = u.yaw * TURN;
    told.speed = u.speed / M;
    told.down = u.dead > 0;
    told.onBack = u.onBack;
    told.tube = u.tube > 0 && u.kind === 'rocket';
    told.low = u.low || (u.tube > 0 && u.kind === 'pilot');
    told.reload = u.reload > 0;
    told.shot = p.since(u.fired) < 0.35;
    told.fight = p.since(u.contact) < 12;
    told.target = !!u.target;
    told.tall = u.cover > 80 && u.luck > 400;
    told.easy = u.luck > 500;
    told.wave = (u.luck % 9 === 0 && p.since(u.told) < 1.7) || p.since(u.threw) < 0.8;
    return told;
  };
  /** A rebel's: 1 rifle, 2 machine gun, 3 launcher in hand, 4 pack, 5 launcher on the back, 6 radio,
   * 7 hood, 8 chest rig, 9 long rifle, 10 scarf over the face. */
  const rebelKit = (u: Unit): number => {
    let k = 1 << (u.kind === 'gunner' ? 2 : u.kind === 'sniper' ? 9 : 1);
    if (u.kind === 'engineer' || u.kind === 'pilot' || u.kind === 'gunner') k |= 1 << 4;
    if (u.kind === 'pilot') k |= 1 << 6;
    if (u.luck % 10 < 3 || u.kind === 'sniper') k |= 1 << 7;
    if (u.luck % 7 < 5) k |= 1 << 8;
    if (u.luck % 11 < 5) k |= 1 << 10;
    if (u.kind !== 'rocket') return k;
    return u.tube > 0 ? (k & ~2) | (1 << 3) : k | (1 << 5);
  };
  /** The parts a man carries: 1 rifle, 2 machine gun, 3 launcher in hand, 4 pack, 5 launcher on
   * the back, 6 radio, 7 goggles, 8 pouches. */
  const kit = (u: Unit): number => {
    if (u.army === 'rebel') return rebelKit(u);
    let k = u.kind === 'gunner' ? 1 << 2 : 1 << 1;
    if (u.kind === 'engineer') k |= (1 << 4) | (1 << 8);
    // Pack, radio and goggles: the ground station.
    if (u.kind === 'pilot') return (1 << 1) | (1 << 4) | (1 << 6) | (1 << 7);
    if (u.kind === 'gunner') k |= 1 << 4;
    if (u.luck % 9 === 0) k |= 1 << 6;
    if (u.luck % 10 < 4) k |= 1 << 7;
    if (u.luck % 7 < 4) k |= 1 << 8;
    if (u.kind !== 'rocket') return k;
    return u.tube > 0 ? (k & ~2) | (1 << 3) : k | (1 << 5);
  };
  const men: Figure[] = [];
  const things: Machine[] = [];
  const puts: Put[] = [];
  const engines: { x: number; z: number; speed: number; dead: number; kind: string }[] = [];
  const Y = new THREE.Vector3(0, 1, 0);

  const drawMan = (u: Unit, a: number, dt: number) => {
    let f = figures.get(u);
    if (!f) figures.set(u, (f = figure(u.side, u.yaw * TURN, u.luck)));
    // Each round of a burst is felt.
    if (u.fired !== f.fired && f.pose.startsWith('fire')) f.at = 0;
    f.fired = u.fired;
    const fell = f.fresh && u.dead > 0 && p.since(u.dead) > 4;
    moveMan(f, tell(u, a), dt, people.clips, people.frame);
    // He fell before this picture began: he lies there already.
    if (fell) f.at = 99;
    settleMan(f, dt, p.height);
    f.kit = kit(u);
    f.hidden = u.house >= 0 || u.under > 0 || !p.seen(u);
    men.push(f);
  };
  const drawCar = (u: Unit, a: number, dt: number) => {
    let o = bodies.get(u);
    if (!o) {
      const burnt = u.dead && p.since(u.dead) > 4 ? 1 : 0;
      bodies.set(u, (o = body(makeOf(u), u.id, u.fired, burnt)));
      // Where both sides drive cars, one finds the pale ones and the other the dark.
      const luck = (u.luck % 97) / 97;
      o.paint = sides[0] === sides[1] ? ((u.make < 0 ? u.side : u.make) + luck) / 2 : luck;
    }
    const tank = u.kind === 'tank';
    const lobs = u.kind === 'howitzer';
    p.at(u, a, spot);
    spot.speed = u.speed / M;
    if (u.fired !== o.shot) {
      o.shot = u.fired;
      kickHull(o, o.turret, tank ? 0.34 : lobs ? 0.42 : 0.05);
    }
    const paved = roads.road[cell(spot.x, spot.z)] === 1;
    const soft = u.army === 'rebel' && u.kind === 'ifv' ? 1.35 : tank || lobs ? 0.8 : 1;
    ride(o, spot, dt, p.height, paved, soft);
    const speed = o.pace;
    const s = Math.sin(o.yaw);
    const k = Math.cos(o.yaw);
    // Fences and hedges give way.
    if (speed > 0.4 && p.seen(u)) plot.crush(o.x, o.z, 2.3);
    // The hull comes round a little late; the gun stays on what it is laid on.
    const off = u.turret * TURN + spot.yaw - o.yaw - o.turret;
    o.turret += Math.atan2(Math.sin(off), Math.cos(off)) * Math.min(1, dt * 12);
    const sky = u.sky && !u.sky.done ? u.sky : null;
    const at = u.dead ? null : (sky ?? u.target);
    // A howitzer drives with its barrel down and lifts it to shoot over the houses.
    const high = lobs && !u.dead && speed < 0.5 && (at || p.since(u.fired) < 5);
    // The plough comes down for mines, and is carried otherwise. Their rollers are always down.
    const digs =
      u.kind === 'plough' &&
      (u.side === 1 ||
        p.war.sown[u.side].some(
          (b) => b.known && !b.dead && Math.hypot(b.x / M - o.x, b.z / M - o.z) < 16,
        ));
    const lift =
      u.kind === 'plough'
        ? digs || u.dead
          ? 0
          : 0.36
        : lobs
          ? high
            ? 0.76
            : 0.03
          : at
            ? Math.atan2(
                town.height(at.x / M, at.z / M) +
                  (sky ? sky.y / M : 0) -
                  town.height(o.x, o.z) -
                  0.8,
                Math.hypot(at.x / M - o.x, at.z / M - o.z) + 1,
              )
            : 0;
    o.lift += (lift - o.lift) * Math.min(1, dt * (sky ? 8 : lobs ? 1.4 : 3));
    const big = tank || lobs;
    o.kick = kickBarrel(p.since(u.fired) + a * TICK, big) * (lobs ? 0.8 : tank ? 0.45 : 0.09);
    const see = p.seen(u);
    if (u.dead) o.burnt = Math.min(1, o.burnt + dt * 0.4);
    else if (
      see &&
      speed > 1.2 &&
      Math.random() < dt * 8 &&
      Math.hypot(o.x - view.look.x, o.z - view.look.z) < 300
    ) {
      // From under one track or the other.
      const under = Math.random() < 0.5 ? 1.3 : -1.3;
      fx.wake(o.x - s * 2.8 + k * under, o.z - k * 2.8 - s * under, speed, paved);
    }
    if (!see) return;
    // A heavy diesel coughs when it has to get all that weight moving.
    if (!u.dead && o.push > 1 && speed < 3.5 && speed > 0.1 && Math.random() < dt * 5)
      fx.wisp({
        x: o.x - s * 3.1 + k * 1.1,
        y: o.y + 1.5,
        z: o.z - k * 3.1 - s * 1.1,
        vx: -s * 1.2,
        vy: 0.9,
        vz: -k * 1.2,
        size: 0.25,
        grow: 0.7,
        life: 0.9 + Math.random() * 0.8,
        alpha: 0.13,
        r: 0.05,
        g: 0.048,
        b: 0.045,
      });
    things.push(o);
    engines.push({ x: o.x, z: o.z, speed, dead: u.dead, kind: u.kind });
  };

  const put = (b: Building, dt: number) => {
    const done = b.need ? b.done / b.need : 1;
    const hurt = done < 1 ? 0 : Math.max(0, 1 - b.hp / b.full - 0.25);
    const o = { side: b.side, done, hurt };
    const [x, z, yaw] = [b.x / M, b.z / M, b.yaw * TURN];
    if (b.house >= 0) {
      // A flag at the corner of the house, on the roof edge.
      const h = town.houses[b.house];
      const [l, w] = [h.hl * 0.86, h.hw * 0.86];
      puts.push({
        kind: 'sign',
        x: h.x + l * h.c - w * h.s,
        y: h.base + h.h + 0.4,
        z: h.z + l * h.s + w * h.c,
        yaw: 0,
        ...o,
        done: 1,
      });
      return;
    }
    if (b.kind === 'pontoon') {
      const [ex, ez] = [(b.x1 - b.x) / M, (b.z1 - b.z) / M];
      const n = Math.ceil(Math.hypot(ex, ez) / 4);
      for (let i = 0; i < n; i++) {
        const k = ((i + 0.5) / n) * 2 - 1;
        const at = { x: x + ex * k, z: z + ez * k };
        puts.push({ kind: 'pontoon', ...at, y: WATER, yaw, ...o, done: Math.min(1, done * n - i) });
      }
      return;
    }
    const y = footOf(b);
    puts.push({ kind: b.kind, x, y, z, yaw, ...o, aim: b.aim * TURN - yaw });
    if (done < 1 || laid(b.kind)) return;
    // Its flag stands at the front corner.
    const s = BUILDINGS[b.kind];
    const [i, j] = [s.hw / M - 0.5, s.hl / M - 0.4];
    const [sn, cs] = [Math.sin(yaw), Math.cos(yaw)];
    puts.push({ kind: 'pole', x: x + i * cs + j * sn, y, z: z + j * cs - i * sn, yaw: 0, ...o });
    for (const [u, h, v] of STOVES[sides[b.side]][b.kind] ?? [])
      if (Math.random() < dt * 1.5)
        fx.wisp({
          x: x + u * cs + v * sn,
          y: y + h,
          z: z + v * cs - u * sn,
          vx: WIND.x * 0.7,
          vy: 0.75,
          vz: WIND.z * 0.7,
          size: 0.35,
          grow: 0.55,
          life: 4 + Math.random() * 2.5,
          alpha: 0.2,
          r: 0.36,
          g: 0.35,
          b: 0.34,
        });
  };

  const draw = (a: number, dt: number) => {
    const w = p.war;
    men.length = things.length = engines.length = puts.length = 0;
    if (dt) toss(dt);
    // The fallen and the wrecks too.
    for (const u of w.units) {
      if (u.gone) continue;
      if (u.foot) drawMan(u, a, dt);
      else drawCar(u, a, dt);
    }
    for (let i = coming.length - 1; i >= 0; i--) {
      const c = coming[i];
      c.t = Math.min(1, c.t + dt / c.long);
      if (c.house >= 0) homes.fall(town.houses[c.house], c.t * c.t * (1.6 - 0.6 * c.t));
      c.heap.up = Math.max(0, (c.t - 0.25) / 0.75);
      if (Math.random() < dt * 14)
        dust(c.heap.x, c.heap.y, c.heap.z, (c.heap.hl + c.heap.hw) * 1.3, 1);
      if (c.t >= 1) coming.splice(i, 1);
    }
    for (const b of w.buildings) {
      if (b.dead || !shown(b)) continue;
      if (unknown.delete(b)) clearFor(b);
      put(b, dt);
    }
    if (sitting) {
      men.length = things.length = puts.length = 0;
      sitting();
    } else puts.push(...ruins);
    marks.begin();
    if (going && !plain) hand?.ghosts(puts);
    people.draw(men, view.camera);
    machines.draw(things, view.camera);
    bases.draw(puts, heaps, pads, view.camera);
    drones.draw(sitting ? [] : w.eyes, w.tick + a, view.camera.position);
    drones.strikers(sitting ? held : w.darts, w.tick, a, dt, view.camera.position, (x, y, z) => {
      fx.blast(x, y, z, 0.35);
      snd.boom(x, y, z, 0.3);
    });
    green.step(view.camera);
    plot.step(view.camera);

    if (!plain) {
      p.places.forEach((o, i) => {
        const h = w.holds[i].side;
        if (Math.hypot(o.x - view.look.x, o.z - view.look.z) < 560)
          marks.round(
            o.x,
            o.z,
            o.r,
            h < 0 ? COL.none : h === p.me ? COL.ours : COL.theirs,
            0.7,
            4.4,
          );
      });
      pair();
      // What our drones see from where they are.
      for (const d of drones.up)
        if (d.side === p.me && !d.strikes) marks.round(d.x, d.z, EYES.wide / M, COL.pick, 0.5, 6);
      const wide = Math.max(1.5, view.dist * 0.016);
      // Small and fast: a mark over each one that strikes, in the colour of its side.
      for (const d of drones.up)
        if (d.strikes)
          marks.bar(d.x, d.y + 1.2, d.z, wide * 0.8, 1, d.side === p.me ? COL.ours : COL.theirs);
      const chosenOnes = hand?.units ?? [];
      for (const u of chosenOnes) {
        const o = drawn(u);
        if (o && !u.under) marks.ring(o.x, o.z, u.foot ? 0.62 : 4.1, COL.pick);
      }
      const picked = new Set(chosenOnes);
      for (const u of w.live) {
        if (u.dead || u.gone || !p.seen(u) || u.house >= 0 || u.under) continue;
        const k = u.hp / w.specOf(u).hp;
        if (k > 0.98 || !(picked.has(u) || !u.foot)) continue;
        const o = drawn(u);
        if (o)
          marks.bar(
            o.x,
            o.y + (u.foot ? 2.3 : 3.6),
            o.z,
            wide * (u.foot ? 0.8 : 1.7),
            k,
            u.side === p.me ? COL.yes : COL.theirs,
          );
      }
      for (const b of w.buildings) {
        if (b.dead || !(b.side === p.me || b.known)) continue;
        const done = b.done / b.need;
        if (done >= 1 && b.hp >= b.full * 0.98) continue;
        if (laid(b.kind) && done >= 1) continue;
        const y =
          b.house >= 0
            ? town.houses[b.house].base + town.houses[b.house].h + 5
            : footOf(b) + (b.kind === 'command' || b.kind === 'barracks' ? 10 : 7);
        marks.bar(
          b.x / M,
          y,
          b.z / M,
          wide * 2.6,
          done < 1 ? done : b.hp / b.full,
          done < 1 ? COL.ours : b.side === p.me ? COL.yes : COL.theirs,
        );
      }
      friends();
      hand?.step(marks, dt);
    }
    marks.end();
  };
  /** For the pictures on the cards: one thing alone. */
  let sitting: (() => void) | null = null;
  let held: Dart[] = [];
  const portrait = async (kind: string, x: number, z: number, yaw: number) => {
    const y = town.height(x, z);
    // A pilot has one of his drones up beside him.
    const m = p.war.live[0];
    const near = { id: 0, side: 0 as Side, m, t: m, x: mm(x + 0.75), z: mm(z + 0.2), y: 1950 };
    held = kind === 'pilot' ? [{ ...near, from: 0, done: false }] : [];
    const of = (k: string) => p.war.live.find((u) => u.kind === k && !u.side);
    sitting = () => {
      if (kind in BUILDINGS)
        puts.push({ kind: kind as Put['kind'], x, y, z, yaw, done: 1, hurt: 0, side: 0 });
      else if (kind in UNITS && !UNITS[kind as UnitKind].foot) {
        const o = bodies.get(of('ifv')!)!;
        const q_ = new THREE.Quaternion().setFromAxisAngle(Y, yaw);
        things.push({
          ...o,
          make: makeOf({ army: sides[0], side: 0, make: -1, kind: kind as UnitKind }),
          // A pickup the colour of sand, an olive gun truck, a brick-red rocket truck.
          paint: kind === 'flak' ? 0.65 : kind === 'howitzer' ? 0.4 : 0.15,
          x,
          y,
          z,
          q: q_,
          turret: 0.25,
          lift: kind === 'howitzer' ? 0.42 : 0.03,
          kick: 0,
          burnt: 0,
        });
      } else if (kind in UNITS) {
        const f = figures.get(of('rifle')!)!;
        const [pose, kit_] = (
          {
            rifle: [sides[0] === 'rebel' ? 'aimk' : 'aim', (1 << 1) | (1 << 8)],
            sniper: ['aimk', (1 << 9) | (1 << 7)],
            gunner: ['aimk', (1 << 2) | (1 << 4)],
            rocket: ['tube', (1 << 3) | (1 << 8)],
            pilot: ['idle', (1 << 1) | (1 << 4) | (1 << 6) | (1 << 7)],
            engineer: ['idle', (1 << 1) | (1 << 4) | (1 << 8)],
          } as Record<string, [Figure['pose'], number]>
        )[kind];
        // No two Rebels on the cards in the same clothes.
        const seed =
          sides[0] === 'rebel' ? ((Object.keys(UNITS).indexOf(kind) + 1) * 0.29) % 1 : f.seed;
        men.push({ ...f, x, y, z, yaw, pose, at: 0.8, since: 9, kit: kit_, seed, hidden: false });
      }
    };
    view.step(10);
    draw(1, 0.001);
    for (let i = 0; i < 2; i++) await sky.timed();
  };
  /** Of two: where each has to go, and whose the soldiers are that do not listen to this player. */
  const pair = () => {
    const { two } = p;
    if (!two) return;
    const other = (1 - p.by) as Seat;
    if (!two.goal.over && p.war.over === null) {
      const t = performance.now() / 1000;
      const [his, own] = [two.target(other), two.target(p.by)];
      if (his.x !== own.x || his.z !== own.z)
        marks.round(his.x / M, his.z / M, his.r / M + 2.5, SEAT[other], 1.2, 5, true);
      // Rings that run in on it.
      for (const k of [0, 0.5]) {
        const f = (t * 0.35 + k) % 1;
        marks.round(
          own.x / M,
          own.z / M,
          own.r / M + 3 + 14 * (1 - f),
          GOLD,
          0.3 + 1.1 * f,
          5,
          true,
        );
      }
    }
    for (const u of p.war.live) {
      if (u.side !== p.me || u.by !== other || u.dead || u.gone || u.house >= 0 || u.under)
        continue;
      const o = drawn(u);
      if (o) marks.ring(o.x, o.z, u.foot ? 0.55 : 3.6, SEAT[other]);
    }
  };
  const drawn = (u: Unit) => (u.foot ? figures.get(u) : bodies.get(u)) ?? null;

  // ---------------------------------------------------------------- names over the ground
  const tags = new Map<string, HTMLElement>();
  const v = new THREE.Vector3();
  /** `html`: text made here, with signs in it; names of players never are */
  const pin = (
    id: string,
    cls: string,
    text: string,
    at: P3,
    on: boolean,
    html = false,
    edge = false,
  ) => {
    let t = tags.get(id);
    if (!t) {
      if (!on) return;
      t = document.createElement('div');
      document.body.insertBefore(t, mini.el);
      tags.set(id, t);
    }
    if (t.dataset.cls !== cls) t.className = t.dataset.cls = cls;
    v.set(...at).project(view.camera);
    const see = on && v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05;
    if (edge && on) {
      // Clear of what is at the edges of the screen: the bar, the cards and the round map.
      // Behind the eye everything is upside down.
      if (v.z >= 1) v.set(-v.x, -v.y, 0);
      const w = 1 - 190 / innerWidth;
      const h = 1 - (v.y > 0 ? 430 : 260) / innerHeight;
      const far = Math.max(Math.abs(v.x) / w, Math.abs(v.y) / h);
      const off = far > 1;
      if (off) {
        t.style.setProperty('--to', `${Math.atan2(v.x * innerWidth, v.y * innerHeight)}rad`);
        v.set(v.x / far, v.y / far, 0);
      }
      t.classList.toggle('off', off);
      t.style.display = '';
    } else {
      t.style.display = see ? '' : 'none';
      if (!see) return;
    }
    if (t.dataset.was !== text) {
      t.dataset.was = text;
      t[html ? 'innerHTML' : 'textContent'] = text;
    }
    t.style.transform = `translate(${((v.x + 1) / 2) * innerWidth}px, ${((1 - v.y) / 2) * innerHeight}px) translate(-50%, -100%)`;
  };
  const gains: { id: string; text: string; at: P3; t: number }[] = [];
  let gained = 0;
  /** The goals of the two and the other one's base, by name. Whoever's own is out of sight is shown
   * the way to it at the edge of the screen. */
  const aims = () => {
    const { two } = p;
    if (!two) return;
    const other = (1 - p.by) as Seat;
    const name = ui.partner();
    const on = !two.goal.over && p.war.over === null;
    const [own, his] = [two.target(p.by), two.target(other)];
    const same = own.x === his.x && own.z === his.z;
    const over = (o: { x: number; z: number }, up: number): P3 => [
      o.x / M,
      town.height(o.x / M, o.z / M) + up,
      o.z / M,
    ];
    pin(
      'goal',
      'tag aim',
      same ? 'Your goal, both of you' : 'Your goal',
      over(own, 30),
      on,
      false,
      true,
    );
    pin('his', `tag aim his b${other}`, `${name}: goal`, over(his, 30), on && !same);
    const sign = tags.get('goal');
    if (sign && !sign.onclick) {
      // It is in the air over the goal, or at the edge of the screen: a click on it means the goal.
      const to = () => p.two!.target(p.by);
      sign.onclick = () => view.to(to().x / M, to().z / M);
      sign.oncontextmenu = () => hand?.order(to().x / M, to().z / M, null);
    }
    const b = p.war.buildings.find(
      (o) => o.side === p.me && o.by === other && o.kind === 'command' && !o.dead,
    );
    pin('base', `tag aim his b${other}`, `${name}: base`, b ? over(b, 18) : [0, 0, 0], !!b);
  };
  const spots = () => {
    if (plain) return;
    aims();
    const w = p.war;
    p.places.forEach((o, i) => {
      const { side: h, taking } = w.holds[i];
      const text = PLACE[o.key].replace(/^the /, '');
      const k = (h === p.me ? w.rate(i) : 100) / 100;
      const [supplies, fuel] = [o.supplies, o.fuel].map((v) => Math.floor((v * k * w.pays) / 100));
      const what = taking
        ? `${h === p.me ? 'lost' : 'yours'} in ${TAKE - taking + 1} s`
        : gives({ supplies, fuel });
      pin(
        o.key,
        `tag s${h}${taking ? ' taking' : ''}`,
        `${text[0].toUpperCase()}${text.slice(1)} ${w.goal.waiting[i] ? `<span class="folk">${w.goal.waiting[i]} people</span>` : ''}${what}`,
        [o.x, town.height(o.x, o.z) + 14, o.z],
        view.dist > 60,
        true,
      );
    });
    // What a lorry has just brought in, rising from where it stands.
    for (let i = gains.length - 1; i >= 0; i--) {
      const { id, text, at, t } = gains[i];
      const age = p.now - t;
      pin(id, 'tag gain', text, [at[0], at[1] + age * 2.4, at[2]], age < 3, true);
      if (age < 3) continue;
      tags.get(id)?.remove();
      tags.delete(id);
      gains.splice(i, 1);
    }
    // How many of ours are in each house.
    const inside = new Map<number, number>();
    for (const u of w.live)
      if (p.mine(u) && u.house >= 0 && !u.dead) inside.set(u.house, (inside.get(u.house) ?? 0) + 1);
    for (const id of full) if (!inside.has(id)) pin(`h${id}`, 'tag s0', '', [0, 0, 0], false);
    full.clear();
    for (const [id, n] of inside) {
      const h = town.houses[id];
      full.add(id);
      pin(`h${id}`, 'tag s0', String(n), [h.x, h.base + h.h + 2, h.z], view.dist < 260);
    }
    // Who is on the way through a tunnel, over the mouth they come out of.
    if (!w.kit[p.me].tunnels) return;
    const coming_ = new Map<number, { n: number; at: number }>();
    for (const u of w.live)
      if (u.side === p.me && u.under && !u.dead && u.way) {
        const o = coming_.get(u.way.to) ?? { n: 0, at: u.under };
        coming_.set(u.way.to, { n: o.n + 1, at: Math.min(o.at, u.under) });
      }
    for (const id of mouths) if (!coming_.has(id)) pin(`t${id}`, 'tag s0', '', [0, 0, 0], false);
    mouths.clear();
    for (const [id, { n, at }] of coming_) {
      const b = w.buildings[id];
      mouths.add(id);
      const s = Math.max(1, Math.ceil((at - w.tick) * TICK));
      const [x, z] = [b.x / M, b.z / M];
      pin(`t${id}`, 'tag s0', `${n} below, out in ${s} s`, [x, footOf(b) + 6, z], true);
    }
  };
  const full = new Set<number>();
  const mouths = new Set<number>();

  // ---------------------------------------------------------------- the start, and every frame
  let going = false;
  /** pictures without anything laid over them */
  const plain = q.has('plain');
  document.body.classList.toggle('plain', plain);
  document.body.classList.toggle('before', !q.has('go') && !q.has('bench'));
  const makeHand = () =>
    control({
      play: p,
      town,
      canvas,
      view,
      ui,
      drawn,
      speak(s, idle) {
        // Not after every click of a busy hand.
        if (!s || p.now - answered < (idle ? 5 : 2)) return;
        if (idle && (net.length || quiet > 0)) return;
        answered = p.now;
        net.unshift(s);
      },
      did: (what) => guide.did(what),
    });
  /** none before the start: nobody gives orders yet */
  let hand: ReturnType<typeof makeHand> | null = q.has('go') || q.has('bench') ? makeHand() : null;
  const settle = (from?: Kept) => {
    pads.length = ruins.length = 0;
    feet.clear();
    unknown.clear();
    if (!from) for (const b of p.war.buildings) clearFor(b);
    else again(from);
    // What fell in earlier battles is down already.
    unseen = true;
    p.war.ground.fallen.forEach((down, h) => {
      if (!down || wrecked.has(h)) return;
      wrecked.add(h);
      fell(h);
    });
    unseen = false;
  };
  /** Everything that a saved battle has done to the town. */
  const again = (from: Kept) => {
    // The command posts were there from the start; everything else happens once more.
    for (const b of p.war.buildings.slice(0, p.two ? p.war.founded : 2)) clearFor(b);
    unseen = true;
    past = [];
    for (const r of from.past) {
      const e = event(r, p.war.buildings);
      if (!e) continue;
      past.push(r);
      if (e.t === 'fell') wrecked.add(e.house);
      happen(e);
    }
    unseen = false;
    // What burnt and smoked when he left does so still.
    for (const u of p.war.units) {
      const t = u.dead && !u.foot && !u.gone ? p.since(u.dead) : 1e9;
      if (t > 150) continue;
      const [x, z] = [u.x / M, u.z / M];
      smokes(x, p.height(x, z) + 1.4, z, 1.4);
      for (const s of fires.at(-1)!.from) s.left -= t;
    }
    for (const o of p.war.screens) {
      const left = (o.until - p.war.tick) * TICK - 4;
      const [x, z] = [o.x / M, o.z / M];
      if (left > 0)
        fx.source({ x, y: town.height(x, z), z, left, every: 0.42, kind: 'screen', size: 5 });
    }
  };
  const wrecked = new Set<number>();
  settle();
  view.to(...stand().base);
  view.step(10);
  /** seconds into the way down from over the town to the base, at the start; past 1 it is over */
  let down = 9;
  const DOWN = 2.6;
  /** where it leads: to the base, or to where he was looking when he left */
  let land_ = stand().base;
  /** his own command post in the middle, with the enemy's side ahead */
  const home = (): typeof land_ => {
    const b = p.war.buildings.find((o) => p.mine(o) && o.kind === 'command' && !o.dead);
    const [x, z, dist, yaw] = stand().base;
    return b ? [b.x / M, b.z / M, dist, yaw] : [x, z, dist, yaw];
  };
  const run = () => {
    if (going) return;
    ui.begin();
    // Out of the miniature and down to the ground, right above the base all the way.
    view.to(land_[0], land_[1], ...stand().over);
    view.step(10);
    down = 0;
    snd.wake();
    going = true;
  };
  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.repeat) return;
    // Only a wish to be elsewhere cuts the way down short.
    if (/^(Key[WASDQE]|Arrow|Space)/.test(e.code)) down = 9;
    if (/^(Key[WASDQE]|Arrow)/.test(e.code)) guide.did('moved');
    if (e.code === 'KeyN') ui.muted(snd.mute());
    if (e.code === 'Space') {
      e.preventDefault();
      const a = latest ?? alerts.at(-1);
      if (a) ui.onLook(a.x, a.z);
    }
  });
  canvas.addEventListener('wheel', () => {
    // A trackpad still rolling from the first sheet does not stop the way down.
    if (down >= 1) guide.did('moved');
  });
  // What is picked shows at once, not at the next round.
  for (const e of ['pointerup', 'keyup']) addEventListener(e, () => (tick = 1));

  let last = performance.now();
  let spare = 0;
  let tick = 1;
  let ended = false;
  let since = 0;
  let hush = 0;
  let counted = 0;
  let frames = 0;
  let share = 1;
  const setShare = (k: number) => {
    sky.share((share = k));
    // No finer cut left to make: shadows a frame older are the next least missed.
    sky.shadowsEvery = k > LEAST ? 2 : 3;
  };
  const runs = diary();
  build.title = 'Copy the speed report';
  build.addEventListener('click', () => {
    const c = `${canvas.width} x ${canvas.height} at ${devicePixelRatio}`;
    const kind = 'device' in renderer.backend ? 'WebGPU' : 'WebGL2';
    const head = `The Velna ${__BUILD__}, ${c}, ${kind}\n${navigator.userAgent}`;
    void navigator.clipboard.writeText(runs.text(head)).then(
      () => (build.textContent = 'Speed report copied: paste it into the chat'),
      () => (build.textContent = 'The browser did not allow copying'),
    );
    hush = performance.now() + 4000;
  });
  const pace = steady(() => share, setShare, { least: LEAST });
  const glass = () => {
    ui.refresh(p);
    ui.selected(p, hand?.units ?? [], hand?.building ?? null, hand?.groups ?? NONE);
    mini.draw(p, view.camera, view.look, alerts);
  };
  // ---------------------------------------------------------------- friends
  let party: ReturnType<typeof partyPanel> | null = null;
  ui.partner = () => {
    const i = team ? team.seats.findIndex((s, i) => s.here && half(i) !== p.by) : -1;
    return i < 0 || team!.line === 'alone' ? 'Your ally' : called(team!.seats, i);
  };
  const spotted: { x: number; z: number; seat: number; until: number; id: string }[] = [];
  let spotsMade = 0;
  const point = (x: number, z: number, seat: number) => {
    const until = performance.now() + 7000;
    spotted.push({ x: x / M, z: z / M, seat, until, id: `spot${++spotsMade}` });
    alerts.push({ x: x / M, z: z / M, until, bad: false });
    latest = { x: x / M, z: z / M };
    if (alerts.length > 8) alerts.shift();
    if (seat !== team!.you)
      ui.radio(`${called(team!.seats, seat)}: over here.`, { at: { x: x / M, z: z / M } });
  };
  /** Every order goes by way of the team, which says on which tick it is carried out. */
  const band = (t: Team) => {
    const step = p.tick;
    p.give = (o) => t.give(p.two ? ({ ...o, by: p.by } as Order) : o);
    p.tick = () => {
      for (const o of t.take(p.war.tick)) p.carry(o);
      step();
      t.ran(p.war);
    };
    t.onMark = point;
    party = partyPanel(t, mini.el, { to: (x, z) => view.to(x, z), say: (s) => ui.radio(s) });
    // Before anybody else hears of the click: it is not an order.
    addEventListener(
      'pointerdown',
      (e) => {
        if (!e.altKey || e.button !== 0 || t.line !== 'open') return;
        let at: { x: number; z: number } | null | undefined = null;
        if (e.target === canvas) at = hand?.under(e.clientX, e.clientY);
        else if (mini.el.contains(e.target as Node)) {
          const r = mini.el.getBoundingClientRect();
          at = {
            x: ((e.clientX - r.left) / r.width) * 2 * scene_.wide - scene_.wide,
            z: ((e.clientY - r.top) / r.height) * 2 * scene_.wide - scene_.wide,
          };
        }
        if (!at) return;
        e.stopImmediatePropagation();
        t.mark(mm(at.x), mm(at.z));
        point(mm(at.x), mm(at.z), t.you);
      },
      true,
    );
    addEventListener('beforeunload', (e) => {
      // The host's page is the battle: closing it ends it for everybody.
      if (t.host && p.war.over === null && t.seats.some((s, i) => i && s.here)) e.preventDefault();
    });
    const beat = new Worker(new URL('./coop/beat.worker.ts', import.meta.url), { type: 'module' });
    beat.onmessage = () => {
      const now = performance.now();
      if (!document.hidden) return;
      playFor((now - last) / 1000, true);
      last = now;
    };
    let told = '';
    setInterval(() => {
      const units = (hand?.units ?? []).slice(0, 120).map((u) => u.id);
      const l = { x: mm(view.look.x), z: mm(view.look.z), units };
      const s = JSON.stringify(l);
      if (s !== told) t.look(l);
      told = s;
    }, 300);
  };
  /** The time that has gone by, in ticks of the war. */
  const playFor = (real: number, hidden = false) => {
    if (!team) {
      spare += real;
      while (spare >= TICK) {
        spare -= TICK;
        tock();
      }
      return;
    }
    const { most, rate, far } = team.pace(p.war.tick);
    unseen = far || hidden;
    if (far) {
      // As many as fit, with the picture still moving.
      const until = performance.now() + (hidden ? 40 : 24);
      for (let i = 0; i < most && performance.now() < until; i++) tock();
      spare = 0;
    } else {
      spare += Math.min(real, 2) * rate;
      for (let i = 0; spare >= TICK; i++) {
        if (i >= most) {
          spare = TICK;
          break;
        }
        spare -= TICK;
        tock();
      }
    }
    if (team.host) (team as Host).flush();
    unseen = false;
  };
  const friends = () => {
    if (!team || plain) return;
    team.looks.forEach((l, i) => {
      if (!l || i === team!.you) return;
      for (const id of l.units.slice(0, 60)) {
        const u = p.war.units[id];
        const o = u && !u.dead && !u.gone && u.house < 0 && !u.under ? drawn(u) : null;
        if (o) marks.ring(o.x, o.z, u.foot ? 0.85 : 4.7, SEAT[i]);
      }
    });
    const t = performance.now();
    for (const s of spotted)
      marks.round(s.x, s.z, 2 + (((s.until - t) / 260) % 4), SEAT[s.seat], 0.6, 2, true);
  };
  // ---------------------------------------------------------------- saving
  /** one after the other, so that a battle that is over does not come back */
  let saving: Promise<unknown> = Promise.resolve();
  let nextSave = EVERY;
  /** The battle as it stands, or null when it is not for this page to keep: a guest's is kept by
   * the friend whose battle it is. */
  const taken = (asked: boolean): Match | null => {
    if (!saves || !going || p.war.over !== null || (p.now < WORTH && !asked)) return null;
    if (team && !team.host && team.line !== 'alone') return null;
    if (team?.host && team.seats.length > 1) match.friends = true;
    past = shorter(past);
    const data: Kept = {
      war: p.save(),
      past,
      // On the way down it is where that leads that counts.
      view: down < 1 ? land_ : [view.look.x, view.look.z, view.dist, view.yaw],
      groups: [...(hand?.groups ?? NONE)].map(([n, l]) => [n, l.map((u) => u.id)]),
      guide: guide.at,
      ...(p.two && { by: p.by }),
    };
    return {
      ...match,
      at: Date.now(),
      build: __BUILD__,
      map: key,
      level,
      ...(armies && { armies }),
      ...(mission && { run: mission.run, battle: mission.battle }),
      ...(duo && { duo }),
      played: Math.round(p.now),
      data: JSON.stringify(data),
    };
  };
  const save = (asked: boolean): Promise<boolean> => {
    nextSave = EVERY;
    try {
      const m = taken(asked);
      if (!m) return Promise.resolve(false);
      const done = saving.then(() => keep(m));
      saving = done;
      return done;
    } catch (e) {
      // The battle goes on, whatever happens to its copy.
      console.warn('not saved:', e);
      return Promise.resolve(false);
    }
  };
  ui.canSave = () =>
    saves && going && p.war.over === null && (!team || team.host || team.line === 'alone');
  addEventListener('pagehide', () => {
    try {
      const m = taken(false);
      if (m) keepNow(m);
    } catch {
      // The last half minute is lost, no more.
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) void save(false);
  });

  /** The choices of a building keep by it, wherever the eye goes. */
  const fan = () => {
    const b = hand?.building;
    if (!b || plain) return;
    const h = b.house >= 0 ? town.houses[b.house] : null;
    const [x, z] = h ? [h.x, h.z] : [b.x / M, b.z / M];
    v.set(x, h ? h.base + h.h * 0.6 : p.height(x, z) + 4, z).project(view.camera);
    ui.fanAt(
      v.z < 1 ? { x: ((v.x + 1) / 2) * innerWidth, y: ((1 - v.y) / 2) * innerHeight } : null,
    );
  };
  const spotTags = () => {
    const t = performance.now();
    for (let i = spotted.length - 1; i >= 0; i--) {
      const s = spotted[i];
      const on = s.until > t;
      const at: P3 = [s.x, p.height(s.x, s.z) + 5, s.z];
      pin(s.id, 'tag', called(team!.seats, s.seat), at, on);
      if (on) continue;
      tags.get(s.id)?.remove();
      tags.delete(s.id);
      spotted.splice(i, 1);
    }
  };
  const frame = () => {
    const t = performance.now();
    // A screen that asks for 120 pictures a second gets 60: the rest would only be heat.
    if (t - last < 9.5 || sky.behind(t)) return;
    const real = (t - last) / 1000;
    last = t;
    // Nobody sees it behind the first sheet: let the machine rest.
    if (!going && document.getElementById('sheet')) return;
    const dt = Math.min(real, 0.1);
    if (going) playFor(dt);
    if (going && (nextSave -= dt) < 0) void save(false);
    if (down < 1) {
      down += dt / DOWN;
      const k = Math.min(1, down);
      const e = k * k * (3 - 2 * k);
      const [a, b] = [[land_[0], land_[1], ...stand().over], land_];
      const to = (i: number) => a[i] + (b[i] - a[i]) * e;
      view.to(to(0), to(1), a[2] * (b[2] / a[2]) ** e, to(3));
    }
    view.step(dt);
    draw(Math.min(1, spare / TICK), dt);
    fx.step(dt, view.camera);
    let hot: { x: number; z: number } | null = null;
    let away = 1e9;
    for (const c of fires) {
      const d = Math.hypot(c.x - view.look.x, c.z - view.look.z);
      if (d < away) [hot, away] = [c, d];
    }
    snd.fire(hot);
    snd.work(sites());
    snd.drone(
      drones.up.reduce<{ x: number; z: number; strikes: boolean } | null>(
        (b, d) =>
          !b ||
          Math.hypot(d.x - view.look.x, d.z - view.look.z) <
            Math.hypot(b.x - view.look.x, b.z - view.look.z)
            ? d
            : b,
        null,
      ),
    );
    snd.step(view.camera, view.look, engines, dt);
    talk(dt);
    tick += dt;
    if (tick > 0.2) {
      if (going) guide.step(p, tick);
      tick = 0;
      glass();
      party?.step(scene_.wide);
      if (p.war.over !== null && !ended) {
        ended = true;
        const m = mission;
        const guest = !!team && !team.host;
        // The campaign is the host's.
        if (m && !guest) finish(m.run, resultOf(p.war, m.battle));
        saving = saving.then(() => forget(match.id));
        setTimeout(() => ui.end(p, m ? { mission: m, guest, rejoin: comeBack } : undefined), 6000);
      }
    }
    sky.render();
    spots();
    spotTags();
    fan();
    frames++;
    // Too slow for a while: draw fewer pixels.
    if (going) {
      const card = sky.took;
      pace.frame(t, real * 1000, card);
      runs.frame(real * 1000, performance.now() - t, card, share, p.war.units.length);
    }
    // In the corner: what to quote when it feels slow.
    since += real;
    if (since > 1) {
      const n = Math.round((frames - counted) / since);
      if (t > hush) build.textContent = `${__BUILD__} · ${n} fps · ${Math.round(share * 100)}%`;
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
  mini.base(p);

  if (q.has('go') || q.has('bench')) {
    // For pictures and tests: play this many seconds unseen, then hold still.
    going = true;
    const n = Number(q.get('go') ?? 60);
    for (let t = 0; t < n; t += TICK) {
      tock();
      draw(1, TICK);
      fx.step(TICK, view.camera);
      talk(TICK);
    }
    const c = (q.get('cam') ?? '').split(',').map(Number);
    if (c.length > 3) view.to(c[0], c[1], c[2], c[3]);
    view.step(10);
  }
  // For tests: the running war and its parts.
  if (q.has('test') || q.has('still'))
    Object.assign(window, {
      front: {
        /** the drones as they are drawn */
        up: drones.up,
        get p() {
          return p;
        },
        get hand() {
          return hand;
        },
        get team() {
          return team;
        },
        view,
        ui,
        tock,
        give: (o: Order) => p.give(o),
        /** plays on for so many seconds and draws the last of it */
        async run(seconds: number) {
          for (let t = 0; t < seconds; t += TICK) {
            tock();
            view.step(TICK);
            draw(1, TICK);
            fx.step(TICK, view.camera);
            talk(TICK);
            if (going) guide.step(p, TICK);
          }
          await sky.timed();
          glass();
          spots();
          fan();
        },
        mm,
        portrait,
        sky,
        renderer,
        fx,
        fire,
        /** one frame of the picture, with the war held still */
        async frame(dt: number) {
          this.soft(dt);
          await sky.timed();
        },
        /** the same without the graphics card */
        soft(dt: number) {
          draw(1, dt);
          fx.step(dt, view.camera);
        },
        /** forgets what was drawn, for a unit that was changed by hand */
        afresh() {
          figures.clear();
          bodies.clear();
        },
      },
    });
  if (q.has('still')) {
    await warm();
    for (let i = 0; i < 3; i++) {
      draw(1, 0.001);
      await sky.timed();
    }
    if (going) guide.step(p, 9);
    glass();
    mini.base(p);
    spots();
    fan();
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
        houses: homes.group,
        trees: green.group,
        street,
        men: people.group,
        machines: machines.group,
        bases: bases.group,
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
      views: [
        ['base', ...stand().base],
        ['bridge', 0, 20, 160, 0.4],
        ['among the men', -20, 20, 24, 0.4],
        ['from high', 0, -40, 400, 0.1],
      ],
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
  begin = (from) => {
    if (from) {
      duo = !!from.war.setup.duo;
      if (host.it) host.it.duo = duo;
      if (!team) by = from.by ?? 0;
    }
    if (team?.host) by = 0;
    // The level is chosen on the first sheet: the war begins afresh with it.
    p = set(from);
    // Whoever goes on alone leads the army he led, and the computer the other.
    if (duo && !team) for (const i of [0, 1] as Seat[]) p.carry({ k: 'man', by: i, on: i === by });
    if (from) {
      const { computer, mission: m = null } = from.war.setup;
      ui.level = level = computer[1] ?? level;
      mission = m;
      if (host.it) host.it.mission = m;
    }
    guide = steps(
      stand().tips,
      (text, card) => ui.hint(text, card),
      mission?.battle,
      armies?.[0],
      duo,
    );
    land_ = stand().base;
    if (team) {
      band(team);
      if (team.host) {
        const text = from && JSON.stringify({ war: from.war, past: from.past, view: from.view });
        (team as Host).start(text, p.war.tick);
      } else {
        (team as Guesting).begin();
        (team as Guesting).onOther = () => p.war.over === null && comeBack();
        ui.leave();
      }
    }
    figures.clear();
    bodies.clear();
    settle(from);
    hand = makeHand();
    if (from) {
      hand.regroup(from.groups);
      guide.from(from.guide);
      land_ = from.view;
    } else land_ = home();
    run();
    // What the battle is about, said once at its start.
    if (!from)
      hear(
        p.me,
        duo ? 'goal:banks' : mission ? `open:${mission.risen ? 'risen' : mission.battle}` : 'open',
        0,
        0,
      );
    ui.onSave = () => save(true);
    if (saves) stay();
  };
  if (chosen) begin(theirs);
  loaded?.();
  void renderer.setAnimationLoop(frame);
  document.title = 'The Velna';
  setInterval(() => mini.base(p), 9000);
}
start().catch(fail);
