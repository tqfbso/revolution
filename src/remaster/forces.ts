// The armies as The Velna draws them: every man of a squad a figure of his own that walks, kneels
// and goes to ground, every vehicle a hull on springs. The rules know a squad as one thing at one
// place with so much health left; who stands where, who fires and who falls is made up here.
import * as THREE from 'three/webgpu';
import { FACTION_NATO, FACTION_NONE, FACTION_REBEL } from '../sim/factions';
import {
  KIND_AD,
  KIND_ARTILLERY,
  KIND_ATGM,
  KIND_DRONE,
  KIND_ENGINEER,
  KIND_HELI,
  KIND_IFV,
  KIND_INFANTRY,
  KIND_LIFT,
  KIND_MORTAR,
  KIND_PARA,
  KIND_PLANE,
  KIND_RECON,
  KIND_STRIKE,
  KIND_TANK,
  KIND_TRUCK,
} from '../sim/units';
import type { Painter, Seen, Spot } from '../client/units';
import { airView, type Craft, type Flyer } from './aircraft';
import type { Fx } from './command/fx';
import { gunfire, ROCKET } from './command/gunfire';
import { type Body, body, ride } from './command/hull';
import { type Figure, type Look, type MenView, menView } from './command/men';
import { figure, kickBarrel, kickHull, moveMan, settleMan, type Told } from './command/motion';
import { type Machine, type MachineView, machineView, type Make } from './command/vehicles';
import { FLATS, GRID, HALL, type House } from './command/town';
import { droneView } from './front/drones';
import { toX, UNIT, type World } from './world';

type P3 = [number, number, number];

const MAKES: Record<'ours' | 'theirs' | 'rebels', Partial<Record<number, Make>>> = {
  ours: {
    [KIND_TANK]: 'tank',
    [KIND_IFV]: 'ifv',
    [KIND_AD]: 'flak',
    [KIND_ARTILLERY]: 'howitzer',
    [KIND_TRUCK]: 'lorry',
  },
  theirs: {
    [KIND_TANK]: 'tank_e',
    [KIND_IFV]: 'ifv_e',
    [KIND_AD]: 'flak_e',
    [KIND_ARTILLERY]: 'howitzer_e',
    [KIND_TRUCK]: 'lorry',
  },
  rebels: {
    [KIND_TANK]: 'tank_e',
    [KIND_IFV]: 'pickup',
    [KIND_AD]: 'guntruck',
    [KIND_ARTILLERY]: 'rockets',
    [KIND_TRUCK]: 'mule',
  },
};
const FOOT = new Set([KIND_INFANTRY, KIND_ATGM, KIND_RECON, KIND_ENGINEER, KIND_PARA, KIND_MORTAR]);
const HULLS = new Set([KIND_TANK, KIND_IFV, KIND_AD, KIND_ARTILLERY, KIND_TRUCK]);
/** the most men in a squad, and the most fallen that are left lying */
const SQUAD = 8;
const FALLEN = 420;
/** how much wider apart they stand than the rules' own picture had them */
const APART = 1.25;
/** radians a second a hull comes round */
const TURN = 2.6;
/** m/s from which a shadow that is one picture old is seen to shake under its vehicle */
const FAST = 5;
/** seconds from its last shot in which a squad is still fighting */
const FIGHT = 5;

interface Squad {
  gen: number;
  kind: number;
  /** where each man stands from the middle of his squad, metres; and the last round he fired */
  dx: Float32Array;
  dz: Float32Array;
  last: Float64Array;
  men: (Figure | null)[];
  frame: number;
}
interface Car {
  gen: number;
  body: Body;
  yaw: number;
  shot: number;
  /** the last picture it was in, and from one link of its tracks to the next, 0 on wheels */
  frame: number;
  link: number;
}
interface Plane extends Flyer {
  gen: number;
  yaw: number;
  nose: number;
  bank: number;
  /** rockets it has fired, one side then the other */
  shots: number;
}
interface Air {
  gen: number;
  yaw: number;
  tip: number;
  y: number;
}

/** 0 to 1, always the same for the same man */
const luckOf = (i: number, k: number): number => {
  const s = Math.sin(i * 12.9898 + k * 78.233 + 4.1) * 43758.5453;
  return s - Math.floor(s);
};
const CRAFTS = ['gunship', 'lift', 'jet', 'plane'] as const;
/** how far each leans into a turn, and puts its nose down to go ahead */
const LEAN: Record<(typeof CRAFTS)[number], [number, number]> = {
  gunship: [0.42, 0.15],
  lift: [0.28, 0.1],
  jet: [0.6, 0],
  plane: [0.4, 0],
};
/** how one that came down lies: nose down, over to a side, how far its middle is off the ground */
const LIES = [
  [0.1, 0.42, 1.2],
  [0.2, -0.3, 0.95],
  [-0.09, 0.22, 1.1],
];

const near = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** What each army looks like. Two armies on opposite sides never look alike. */
export function dress(factions: readonly number[], mine: number): Look[] {
  const own = (f: number): Look =>
    f === FACTION_REBEL ? 'rebels' : f === FACTION_NATO || f === FACTION_NONE ? 'ours' : 'theirs';
  const first = own(factions[mine]);
  return factions.map((f, t) => {
    const l = own(f);
    if (t === mine || l !== first) return l;
    return l === 'ours' ? 'theirs' : l === 'theirs' ? 'ours' : l;
  });
}

/** A mortar on its plate and two legs, the tube up and forward. */
function mortar(): THREE.InstancedMesh {
  const parts: THREE.BufferGeometry[] = [];
  const tube = new THREE.CylinderGeometry(0.055, 0.06, 1.45, 12).translate(0, 0.72, 0);
  parts.push(tube.rotateX(0.36));
  parts.push(new THREE.CylinderGeometry(0.27, 0.3, 0.07, 14).translate(0, 0.05, 0));
  for (const s of [-1, 1]) {
    const leg = new THREE.CylinderGeometry(0.022, 0.022, 1.0, 6).translate(0, -0.5, 0);
    parts.push(
      leg
        .rotateX(-0.42)
        .rotateZ(s * 0.36)
        .translate(0, 0.93, 0.36),
    );
  }
  const n = parts.reduce((a, g) => a + g.toNonIndexed().attributes.position.count, 0);
  const [pos, nor] = [new Float32Array(n * 3), new Float32Array(n * 3)];
  let at = 0;
  for (const g of parts) {
    const f = g.toNonIndexed();
    pos.set(f.attributes.position.array, at);
    nor.set(f.attributes.normal.array, at);
    at += f.attributes.position.array.length;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  const m = new THREE.InstancedMesh(
    g,
    new THREE.MeshStandardNodeMaterial({ color: 0x33372c, roughness: 0.6 }),
    200,
  );
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  m.frustumCulled = false;
  m.castShadow = true;
  m.count = 0;
  return m;
}

export interface Forces extends Painter {
  group: THREE.Group;
  /** what is on the move, for whatever gives way to it */
  onMove: ((x: number, z: number) => void) | null;
  /** A vehicle near the camera drives so fast that its shadow must be drawn with every picture. */
  fast: boolean;
  /** what is told of a round that may have hit a wall: where, and how big a hole it makes */
  onStrike: ((x: number, y: number, z: number, r: number) => void) | null;
  draw(eye: THREE.PerspectiveCamera): void;
}

export async function forces(
  town: World,
  fx: Fx,
  onRoad: (x: number, z: number) => boolean,
  factions: readonly number[],
  mine: number,
): Promise<Forces> {
  const looks = dress(factions, mine);
  const makes = [...new Set(looks.flatMap((l) => Object.values(MAKES[l]) as Make[]))];
  const [people, machines]: [MenView, MachineView] = await Promise.all([
    menView(looks),
    machineView(makes),
  ]);
  const drones = droneView();
  const craftOf = (what: (typeof CRAFTS)[number], look: Look): Craft =>
    look === 'ours' ? what : `${what}_e`;
  const air = airView([...new Set(CRAFTS.flatMap((c) => looks.map((l) => craftOf(c, l))))]);
  const tubes = mortar();
  const group = new THREE.Group();
  group.add(people.group, machines.group, drones.group, air.group, tubes);
  const fire = gunfire(fx, machines.shapes, town.height, onRoad);

  const squads = new Map<number, Squad>();
  const cars = new Map<number, Car>();
  const airs = new Map<number, Air>();
  const planes = new Map<number, Plane>();
  const flying: Flyer[] = [];
  const fallen: Figure[] = [];
  const men: Figure[] = [];
  const things: Machine[] = [];
  /** what each unit last seen was, to know what a shot at it strikes */
  const kinds = new Map<number, number>();
  const aims = new Map<number, number>();
  const queue: { at: number; run: () => void }[] = [];
  const eye = new THREE.Vector3();
  let now = 0;
  let dt = 0;
  let frame = 0;
  const later = (s: number, run: () => void) => {
    if (queue.length < 1500) queue.push({ at: now + s, run });
  };
  const farFrom = (x: number, z: number) => Math.hypot(x - eye.x, eye.y - town.level, z - eye.z);

  const kitOf = (o: Seen, k: number): number => {
    const luck = Math.floor(luckOf(o.i, k) * 1000);
    const role = (o.i + k) % 5;
    const rebel = looks[o.team] === 'rebels';
    const rifles = o.kind === KIND_INFANTRY || o.kind === KIND_PARA;
    let bits = 1 << (rifles && role === 1 ? 2 : o.kind === KIND_RECON && k === 0 && rebel ? 9 : 1);
    if (rifles && role === 2) bits |= 1 << 5;
    if (rifles && role === 1) bits |= 1 << 4;
    if (o.kind === KIND_ENGINEER || o.kind === KIND_MORTAR) bits |= 1 << 4;
    if (o.kind === KIND_RECON) bits |= 1 << 6;
    if (o.kind === KIND_ATGM) bits = k === 1 ? 1 << 3 : (1 << 1) | (1 << 5);
    if (rebel) {
      if (luck % 10 < 3) bits |= 1 << 7;
      if (luck % 7 < 5) bits |= 1 << 8;
      if (luck % 11 < 5) bits |= 1 << 10;
      return bits;
    }
    if (k === 0 && rifles) bits |= 1 << 6;
    if (luck % 10 < 4 || o.kind === KIND_RECON) bits |= 1 << 7;
    if (luck % 7 < 4 || o.kind === KIND_ENGINEER) bits |= 1 << 8;
    return bits;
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
  const calm = () => {
    told.speed = 0;
    told.down = told.onBack = told.tube = told.low = told.reload = false;
    told.shot = told.fight = told.target = told.tall = told.easy = told.wave = false;
  };

  const flatTop = (h: House) => h.style === FLATS || h.style === HALL || h.roof < 0.5;

  const squad = (o: Seen): boolean => {
    let s = squads.get(o.i);
    if (!s || s.gen !== o.gen || s.kind !== o.kind) {
      s = {
        gen: o.gen,
        kind: o.kind,
        dx: new Float32Array(SQUAD),
        dz: new Float32Array(SQUAD),
        last: new Float64Array(SQUAD).fill(-99),
        men: new Array<Figure | null>(SQUAD).fill(null),
        frame: -9,
      };
      squads.set(o.i, s);
    }
    const anew = s.frame < frame - 1;
    s.frame = frame;
    const [x, z] = [toX(o.x), toX(o.z)];
    const [sin, cos] = [Math.sin(o.heading), Math.cos(o.heading)];
    const speed = o.speed / UNIT;
    // On a roof they are where its edge is; on a steep one nobody stands.
    let roof: ((x: number, z: number) => number) | null = null;
    if (o.onRoof) {
      const h = town.houses[town.houseAt(x, z)];
      if (!h || !flatTop(h)) return true;
      const top = h.base + h.h;
      roof = () => top;
    }
    const hang = o.fall / UNIT;
    const fighting = o.since < FIGHT || !Number.isNaN(o.aim);
    for (let k = 0; k < o.figures.length && k < SQUAD; k++) {
      const post = o.figures[k];
      if (k >= o.men) {
        s.men[k] = null;
        continue;
      }
      const luck = luckOf(o.i, k);
      const px = (post.x * APART) / UNIT;
      const pz = (post.z * APART) / UNIT - (speed > 1 ? luck * 1.6 : 0);
      const [wx, wz] = [px * cos + pz * sin, pz * cos - px * sin];
      if (post.weapon) {
        if (o.kind === KIND_MORTAR && speed < 0.5 && hang <= 0) {
          const way = Number.isNaN(o.aim) ? o.heading : o.aim;
          put(x + wx, z + wz, way);
        }
        continue;
      }
      let f = s.men[k];
      if (!f) {
        f = figure(o.team, o.heading, Math.floor(luck * 1000));
        s.men[k] = f;
      }
      if (f.fresh || anew) {
        // Out of the back of a carrier, or where he belongs.
        const out = f.fresh && o.leaving < 1.2;
        s.dx[k] = out ? (o.doorX - o.x) / UNIT + (luck - 0.5) : wx;
        s.dz[k] = out ? (o.doorZ - o.z) / UNIT + (luck * 7 - 3.5) * 0.15 : wz;
        if (anew) f.fresh = true;
      } else {
        // They walk to a new place in the squad; nobody is swung round with it.
        const [ax, az] = [wx - s.dx[k], wz - s.dz[k]];
        const far = Math.hypot(ax, az);
        const most = (2.4 + speed * 0.35) * dt;
        const go = far > 0.12 ? Math.min(1, most / far) : 0;
        s.dx[k] += ax * go;
        s.dz[k] += az * go;
      }
      calm();
      told.x = x + s.dx[k];
      told.z = z + s.dz[k];
      told.speed = speed;
      const v = Math.hypot(f.vx, f.vz);
      told.yaw =
        v > 0.8 && !f.fresh
          ? Math.atan2(f.vx, f.vz)
          : !Number.isNaN(o.aim) && o.kind !== KIND_MORTAR
            ? o.aim + (luck - 0.5) * 0.24
            : o.heading + (post.turn ?? (luck - 0.5) * 1.5);
      const role = (o.i + k) % 5;
      if (hang <= 0) {
        told.low = o.pinned || (fighting && speed < 0.3 && luck > (role === 1 ? 0.35 : 0.74));
        told.shot = now - s.last[k] < 0.3;
        told.fight = fighting;
        told.target = !Number.isNaN(o.aim);
        told.tall = luck < 0.36;
        told.easy = luck > 0.5;
        if (o.kind === KIND_ATGM && k === 1) told.tube = fighting && speed < 0.3 && !o.pinned;
        if (o.kind === KIND_MORTAR) {
          told.fight = told.target = told.shot = false;
          told.easy = true;
          told.reload = o.since < 1.6 && k === 1;
        }
        if (o.kind === KIND_RECON) told.easy = speed < 0.3;
        if (o.broken) told.low = told.fight = told.target = false;
      }
      if (told.shot && now - s.last[k] < dt * 1.5 && f.pose.startsWith('fire')) f.at = 0;
      moveMan(f, told, dt, people.clips, people.frame);
      settleMan(f, dt, roof ?? town.height);
      if (hang > 0) {
        f.y += hang;
        f.pose = 'idle';
      }
      f.kit = kitOf(o, k);
      men.push(f);
    }
    return true;
  };

  const place = new THREE.Matrix4();
  const put = (x: number, z: number, yaw: number) => {
    if (tubes.count >= 200) return;
    place.makeRotationY(yaw).setPosition(x, town.height(x, z), z);
    tubes.setMatrixAt(tubes.count++, place);
  };

  const spot = { x: 0, z: 0, yaw: 0, speed: 0 };
  const pods = new THREE.Vector3();
  const drive = (o: Seen): boolean => {
    let c = cars.get(o.i);
    if (!c || c.gen !== o.gen) {
      const make = MAKES[looks[o.team]][o.kind]!;
      c = {
        gen: o.gen,
        body: body(make, o.i % 50, 0, o.alive || o.dead < 3 ? 0 : 1),
        yaw: o.heading,
        shot: -99,
        frame,
        link: machines.shapes[make].axles.length > 4 ? machines.shapes[make].pitch : 0,
      };
      c.body.paint = luckOf(o.i, 3);
      cars.set(o.i, c);
    }
    const b = c.body;
    // It drove on while nobody looked: it is there now, and does not rush to catch up.
    if (c.frame < frame - 1) b.fresh = true;
    c.frame = frame;
    const tank = o.kind === KIND_TANK;
    const lobs = o.kind === KIND_ARTILLERY;
    const fired = now - o.since;
    if (o.since < 0.5 && fired - c.shot > 0.1) {
      c.shot = fired;
      kickHull(b, b.turret, tank ? 0.34 : lobs ? 0.42 : 0.05);
    }
    const off = near(o.heading - c.yaw);
    c.yaw += b.fresh ? off : Math.max(-TURN * dt, Math.min(TURN * dt, off));
    spot.x = toX(o.x);
    spot.z = toX(o.z);
    spot.yaw = c.yaw;
    spot.speed = o.speed / UNIT;
    const paved = onRoad(spot.x, spot.z);
    const soft = b.make === 'pickup' ? 1.35 : tank || lobs ? 0.8 : 1;
    ride(b, spot, dt, town.height, paved, soft, c.link);
    const pace = Math.abs(b.pace);
    if (pace > FAST && farFrom(b.x, b.z) < 220) view.fast = true;
    if (pace > 0.4) view.onMove?.(b.x, b.z);
    if (o.alive) {
      const aim = Number.isNaN(o.aim) ? (o.since < 4 ? null : 0) : near(o.aim - b.yaw);
      if (aim !== null) b.turret += near(aim - b.turret) * Math.min(1, dt * 7);
      const high = lobs && pace < 0.6 && (!Number.isNaN(o.aim) || o.since < 6);
      const up = o.kind === KIND_AD && !Number.isNaN(o.aim) ? 0.5 : 0;
      b.lift += ((lobs ? (high ? 0.76 : 0.03) : up) - b.lift) * Math.min(1, dt * (lobs ? 1.4 : 4));
      b.kick = kickBarrel(o.since, tank || lobs) * (lobs ? 0.8 : tank ? 0.45 : 0.09);
      const [s, k] = [Math.sin(b.yaw), Math.cos(b.yaw)];
      if (pace > 1.2 && farFrom(b.x, b.z) < 420 && Math.random() < dt * 8) {
        const under = Math.random() < 0.5 ? 1.3 : -1.3;
        fx.wake(b.x - s * 2.8 + k * under, b.z - k * 2.8 - s * under, pace, paved);
      }
      // A heavy diesel coughs when it has to get all that weight moving.
      if (b.push > 1 && pace < 5 && pace > 0.1 && Math.random() < dt * 5)
        fx.wisp({
          x: b.x - s * 3.1 + k * 1.1,
          y: b.y + 1.5,
          z: b.z - k * 3.1 - s * 1.1,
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
    } else b.burnt = Math.min(1, b.burnt + dt * 0.4);
    things.push(b);
    return true;
  };

  const fly = (o: Seen): boolean => {
    let a = airs.get(o.i);
    const y = o.y / UNIT;
    if (!a || a.gen !== o.gen) airs.set(o.i, (a = { gen: o.gen, yaw: o.heading, tip: 0, y }));
    a.yaw += near(o.heading - a.yaw) * Math.min(1, dt * 5);
    const v = o.speed / UNIT;
    const down = dt > 0 ? (a.y - y) / dt : 0;
    a.y = y;
    const tip = o.alive ? Math.min(1.1, v * 0.012 + Math.max(0, down) * 0.04) : 0.9;
    a.tip += (tip - a.tip) * Math.min(1, dt * 4);
    const yaw = o.alive ? a.yaw : a.yaw + o.dead * 7;
    const shake = o.jammed ? Math.sin(now * 23 + o.i) * 0.35 : 0;
    const spin = o.alive ? now * 45 + o.i : 0;
    drones.put(o.kind === KIND_STRIKE, toX(o.x), y, toX(o.z), yaw + shake, a.tip, spin);
    return true;
  };

  const lean = new THREE.Euler(0, 0, 0, 'YXZ');
  const cruise = (o: Seen): boolean => {
    const what = o.kind === KIND_HELI ? 'gunship' : o.kind === KIND_LIFT ? 'lift' : null;
    const sort = what ?? (o.jet ? 'jet' : 'plane');
    const craft = craftOf(sort, looks[o.team]);
    if (!air.has(craft)) return false;
    let a = planes.get(o.i);
    if (!a || a.gen !== o.gen) {
      const q = new THREE.Quaternion();
      a = {
        craft,
        x: 0,
        y: 0,
        z: 0,
        q,
        spin: 0,
        burnt: 0,
        still: false,
        ...{ gen: o.gen },
      } as Plane;
      a.yaw = o.heading;
      a.nose = a.bank = a.shots = 0;
      planes.set(o.i, a);
    }
    const [most, ahead] = LEAN[sort];
    const step = near(o.heading - a.yaw) * Math.min(1, dt * 4);
    a.yaw += step;
    // The heading grows turning to the left, and the left side goes down in that turn.
    const want = dt > 0 ? Math.max(-most, Math.min(most, (step / dt) * 0.35)) : a.bank;
    const go = o.speed > 0.2 ? ahead : 0;
    a.bank += (want - a.bank) * Math.min(1, dt * 2.5);
    a.nose += (go - a.nose) * Math.min(1, dt * 1.8);
    a.x = toX(o.x);
    a.y = o.y / UNIT;
    a.z = toX(o.z);
    a.spin = now + o.i;
    const sway = what ? 0.02 : 0;
    lean.x = a.nose + sway * Math.sin(now * 1.1 + o.i * 2.3);
    lean.y = a.yaw;
    lean.z = -a.bank + sway * Math.sin(now * 0.9 + o.i * 1.7);
    a.q.setFromEuler(lean);
    flying.push(a);
    return true;
  };

  /** From inside a house: the window nearest the way to what is shot at. */
  const window = (x: number, z: number, to: P3): P3 => {
    const l = Math.hypot(to[0] - x, to[2] - z) || 1;
    const [ux, uz] = [(to[0] - x) / l, (to[2] - z) / l];
    let h: House | null = null;
    let at = 0;
    for (let d = 0; d < 34 && d < l; d += GRID) {
      const i = town.houseAt(x + ux * d, z + uz * d);
      if (i < 0) continue;
      h = town.houses[i];
      at = d;
    }
    if (!h) return [x, town.height(x, z) + 1.4, z];
    const floor = Math.floor(Math.random() * h.floors);
    const d = at + GRID * 0.7;
    const aside = (Math.random() - 0.5) * 6;
    return [x + ux * d - uz * aside, h.base + floor * h.floorH + 1.5, z + uz * d + ux * aside];
  };

  /** Men of a squad fire for about a second, each at his own pace. */
  const volley = (i: number, kind: number, from: P3, to: P3, hard: boolean) => {
    const s = squads.get(i);
    const open = s && s.frame >= frame - 1 ? s : null;
    const far = farFrom(from[0], from[2]);
    const less = far > 700 ? 0.3 : far > 380 ? 0.55 : 1;
    const inside = !open && town.houseAt(from[0], from[2]) >= 0;
    const n = open ? SQUAD : 4;
    for (let k = 0; k < n; k++) {
      if (open && !open.men[k]) continue;
      const mg = (i + k) % 5 === 1 && kind !== KIND_ENGINEER;
      const rounds = Math.max(1, Math.round((mg ? 6 : 1 + Math.random() * 1.6) * less));
      let at = Math.random() * 0.55;
      for (let q = 0; q < rounds; q++) {
        later(at, () => {
          const f = open?.men[k] ?? null;
          if (open) open.last[k] = now;
          const a: P3 = f ? [f.x, f.y + 1.2, f.z] : inside ? window(from[0], from[2], to) : from;
          const b: P3 = [
            to[0] + (Math.random() - 0.5) * 3,
            to[1] + (Math.random() - 0.5) * 1.1,
            to[2] + (Math.random() - 0.5) * 3,
          ];
          fire.small(f, a, b, mg, Math.random() < (mg ? 0.5 : 0.34));
          if (Math.random() < 0.4 * less) {
            if (hard) fx.clang(b[0], b[1], b[2], 0.7);
            else fx.strike(b[0], Math.max(b[1] - 0.6, town.height(b[0], b[2])), b[2], false);
          }
        });
        at += mg ? 0.085 + Math.random() * 0.03 : 0.3 + Math.random() * 0.3;
      }
    }
  };

  const view: Forces = {
    group,
    onMove: null,
    fast: false,
    onStrike: null,
    begin(seconds, step) {
      now = seconds;
      dt = Math.min(step, 0.1);
      frame++;
      view.fast = false;
      men.length = things.length = flying.length = 0;
      tubes.count = 0;
      drones.begin();
      for (let i = queue.length - 1; i >= 0; i--) {
        if (queue[i].at > now) continue;
        const { run } = queue[i];
        queue[i] = queue[queue.length - 1];
        queue.pop();
        run();
      }
    },
    unit(o) {
      kinds.set(o.i, o.kind);
      aims.set(o.i, o.target);
      if (FOOT.has(o.kind)) return squad(o);
      if (HULLS.has(o.kind)) return drive(o);
      if (o.kind === KIND_DRONE || o.kind === KIND_STRIKE) return fly(o);
      if (o.kind === KIND_HELI || o.kind === KIND_LIFT || o.kind === KIND_PLANE) return cruise(o);
      return false;
    },
    wreck(team, lifter, variant, x, y, z, heading, down) {
      const craft = craftOf(lifter ? 'lift' : 'gunship', looks[team]);
      if (!air.has(craft)) return false;
      const [nose, side, up] = LIES[variant % LIES.length];
      lean.set(down ? nose : 0.25, heading, down ? side : 0.3);
      flying.push({
        craft,
        x: toX(x),
        y: y / UNIT + (down ? up : 0),
        z: toX(z),
        q: new THREE.Quaternion().setFromEuler(lean),
        spin: down ? variant : now * 0.5,
        burnt: down ? 1 : 0.3,
        still: down,
      });
      return true;
    },
    fell(i, gen, k, x, z, yaw, team) {
      const s = squads.get(i);
      let f = s && s.gen === gen ? s.men[k] : null;
      if (f && s) s.men[k] = null;
      else {
        if (s?.kind === KIND_ATGM || s?.kind === KIND_MORTAR) if (k === 0) return;
        f = figure(team, yaw + (Math.random() - 0.5) * 2, Math.floor(luckOf(i, k) * 1000));
        f.x = toX(x);
        f.z = toX(z);
        f.kit = 2;
      }
      fallen.push(f);
      if (fallen.length > FALLEN) fallen.shift();
    },
    shoot(i, kind, from, to, lob) {
      const a = toMetres(from);
      const b = toMetres(to);
      const target = kinds.get(aims.get(i) ?? -1) ?? -1;
      const hard = HULLS.has(target);
      const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      const c = cars.get(i)?.body ?? null;
      if (lob) {
        if (kind === KIND_MORTAR) {
          const y = town.height(a[0], a[2]) + 1.4;
          const [ux, uz] = [(b[0] - a[0]) / (l || 1), (b[2] - a[2]) / (l || 1)];
          fx.flame(a[0], y, a[2], ux * 0.35, 0.94, uz * 0.35, 0.5);
          fx.jet(a[0], y, a[2], ux * 0.35, 0.94, uz * 0.35, 4.5, 1.8, 0.42, 14);
          fx.skirt(a[0], a[2], ux, uz, 5, 0.3, 2);
        } else if (c?.make === 'rockets')
          for (let q = 0; q < 4; q++) later(q * 0.22, () => fire.volley(c));
        else if (c) fire.howl(c);
        return;
      }
      if (kind === KIND_TANK) {
        fire.gun(c, a, b, true);
        later(l / 900, () => {
          if (hard) return fx.clang(...b, 5);
          fx.strike(...b, false, 3);
          view.onStrike?.(...b, 1.1);
        });
      } else if (kind === KIND_IFV || kind === KIND_AD) {
        const sky = kind === KIND_AD;
        for (let q = 0; q < (sky ? 3 : 2); q++)
          later(q * (sky ? 0.09 : 0.18), () => {
            const wide = sky ? 5 : 1.4;
            const at = b.map((v) => v + (Math.random() - 0.5) * wide) as P3;
            fire.gun(c, a, at, false);
            if (sky)
              fx.puff({
                x: at[0],
                y: at[1],
                z: at[2],
                size: 0.5,
                grow: 1.4,
                life: 1.3,
                alpha: 0.5,
                r: 0.2,
                g: 0.2,
                b: 0.2,
              });
            else if (hard) fx.clang(...at, 2);
            else {
              fx.strike(...at, false, 1.7);
              view.onStrike?.(...at, 0.3);
            }
          });
      } else if (kind === KIND_ATGM || kind === KIND_HELI) {
        const s = squads.get(i);
        const f = kind === KIND_ATGM && s && s.frame >= frame - 1 ? s.men[1] : null;
        const at = kind === KIND_ATGM && !f && town.houseAt(a[0], a[2]) >= 0;
        const ship = kind === KIND_HELI ? planes.get(i) : undefined;
        // Out of the pods under its stub wings, one side and then the other.
        if (ship) {
          pods.set(ship.shots++ & 1 ? 1.9 : -1.9, -0.7, 1).applyQuaternion(ship.q);
          a[0] = ship.x + pods.x;
          a[1] = ship.y + pods.y;
          a[2] = ship.z + pods.z;
        }
        fire.rocket(f, f ? [f.x, f.y + 1.2, f.z] : at ? window(a[0], a[2], b) : a, b);
        later(l / ROCKET, () => {
          if (hard) fx.clang(...b, 6);
          else view.onStrike?.(...b, 0.9);
          fx.blast(b[0], b[1] - 0.4, b[2], 0.55);
        });
      } else if (kind === KIND_STRIKE) {
        if (hard) fx.clang(...b, 6);
        fx.blast(b[0], b[1] - 0.4, b[2], 0.8);
      } else volley(i, kind, a, b, hard);
    },
    end() {
      calm();
      told.down = true;
      for (const f of fallen) {
        told.x = f.x;
        told.z = f.z;
        told.yaw = f.yaw;
        told.onBack = f.seed > 0.5;
        // One who has come to rest costs nothing but his place in the picture.
        if (f.at < 6) {
          moveMan(f, told, dt, people.clips, people.frame);
          settleMan(f, dt, town.height);
        }
        men.push(f);
      }
    },
    draw(camera) {
      eye.copy(camera.position);
      people.draw(men, camera);
      machines.draw(things, camera);
      air.draw(flying, camera);
      drones.end();
      tubes.visible = tubes.count > 0;
      tubes.instanceMatrix.needsUpdate = true;
    },
  };
  return view;
}

/** A point of the rules, in metres. */
export const toMetres = ([x, y, z]: Spot): P3 => [toX(x), y / UNIT, toX(z)];
