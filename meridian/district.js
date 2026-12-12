export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
export function random(seed) {
  return () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
}
export const posts = [
  { x: -23, z: 1, name: 'Station' },
  { x: 0, z: -10, name: 'Exchange' },
  { x: 23, z: 1, name: 'Market' },
];
export const bases = [
  { x: -3, z: 32 },
  { x: 3, z: -32 },
];
export const blocks = [
  [-21, -20, 'HÔTEL LUMIÈRE'],
  [21, -20, 'BANQUE CENTRALE'],
  [-21, 20, 'CAFÉ DE LA GARE'],
  [21, 20, 'LES HALLES'],
].map(([x, z, name], id) => ({ x, z, name, id, w: 24, d: 19, door: { x, z: Math.sign(z) * 9 } }));
export const props = [
  { x: -15, z: -4, w: 12, d: 2.5 },
  { x: 0, z: 1, w: 4, d: 4 },
  { x: 14, z: 5, w: 4, d: 2 },
  { x: 29, z: -6, w: 4, d: 2 },
  { x: -29, z: 6, w: 4, d: 2 },
];
export const inside = (p, b, r = 0) =>
  Math.abs(p.x - b.x) < b.w / 2 + r && Math.abs(p.z - b.z) < b.d / 2 + r;
const width = 93,
  height = 77;
const tile = (x, z) =>
  Math.round(clamp(x, -46, 46)) + 46 + width * (Math.round(clamp(z, -38, 38)) + 38);
const point = (i) => ({ x: (i % width) - 46, z: Math.floor(i / width) - 38 });
// Flood from the destination. A shared field serves squads and the evacuation queue.
class Streets {
  constructor() {
    this.cache = new Map();
    this.rebuild([]);
  }
  rebuild(rubble) {
    this.cache.clear();
    this.solid = new Uint8Array(width * height);
    const shapes = [...blocks, ...props, ...rubble];
    for (let i = 0; i < this.solid.length; i++) {
      const p = point(i);
      this.solid[i] = +shapes.some((b) => inside(p, b, 0.68));
    }
  }
  nearest(p) {
    let i = tile(p.x, p.z);
    if (!this.solid[i]) return i;
    let best = Infinity;
    for (let k = 0; k < this.solid.length; k++)
      if (!this.solid[k]) {
        let d = distance(point(k), p);
        if (d < best) {
          i = k;
          best = d;
        }
      }
    return i;
  }
  path(a, b) {
    const end = this.nearest(b);
    let field = this.cache.get(end);
    if (!field) {
      field = new Int32Array(width * height).fill(-1);
      const q = [end];
      field[end] = end;
      for (let j = 0; j < q.length; j++) {
        const i = q[j],
          x = i % width;
        for (const dx of [0, -1, 1])
          for (const dz of [-1, 1, 0]) {
            const n = i + dx + dz * width;
            if (
              x + dx < 0 ||
              x + dx >= width ||
              field[n] !== -1 ||
              this.solid[n] ||
              this.solid[i + dx] ||
              this.solid[i + dz * width]
            )
              continue;
            field[n] = i;
            q.push(n);
          }
      }
      if (this.cache.size > 65) this.cache.clear();
      this.cache.set(end, field);
    }
    let i = this.nearest(a);
    const path = [];
    if (distance(a, point(i)) > 0.78) path.push(point(i));
    while (i !== end && field[i] >= 0) {
      i = field[i];
      path.push(point(i));
    }
    // String-pull within free space, including diagonals.
    let p = a;
    for (let k = 0; k < path.length; k++) {
      let last = k;
      for (let j = k + 1; j < path.length; j++) {
        const dest = path[j],
          n = Math.ceil(distance(p, dest) * 2);
        let blocked = false;
        for (let t = 1; t < n; t++)
          if (this.solid[tile(p.x + ((dest.x - p.x) * t) / n, p.z + ((dest.z - p.z) * t) / n)]) {
            blocked = true;
            break;
          }
        if (blocked) break;
        last = j;
      }
      path.splice(k, last - k);
      p = path[k];
    }
    return path;
  }
}
export const roles = [
  'Vanguard',
  'Guard',
  'Rescue',
  'Reserve',
  'Column',
  'Union',
  'Cobalt',
  'North',
  'Blue',
  'East',
];
export class District {
  constructor(seed = 941) {
    this.rand = random(seed);
    this.time = 0;
    this.winner = -1;
    this.cash = [40, 25];
    this.score = [0, 0];
    this.saved = 0;
    this.lost = 0;
    this.events = [];
    this.squads = [];
    this.streets = new Streets();
    this.rubble = [];
    this.contacts = 0;
    this.sites = posts.map((p) => ({ ...p, owner: -1, value: 0, contested: false }));
    this.houses = blocks.map((b) => ({ ...b, integrity: b.id === 0 ? 48 : 100, fallen: false }));
    this.civilians = [];
    for (const h of this.houses)
      for (let i = 0; i < 5; i++) {
        this.civilians.push({
          id: this.civilians.length,
          x: h.x + i * 1.15 - 2,
          z: h.door.z * 0.94,
          home: h.id,
          wait: i * 1.7 + this.rand() * 4,
          path: [],
          yaw: 0,
          speed: 0,
          hidden: false,
        });
      }
    for (let side = 0; side < 2; side++) {
      const sign = side ? -1 : 1;
      for (const [k, x, z] of [
        [0, -24, 5],
        [1, -4, 9],
        [2, 15, 7],
      ]) {
        const s = this.add(side, x * sign, z * sign);
        this.order(s, this.sites[side ? 2 - k : k]);
      }
    }
    this.nextAI = 1;
    this.nextEvent = 6;
    this.nextReserve = 30;
  }
  add(side, x, z) {
    const id = this.squads.length,
      rank = this.squads.filter((s) => s.side === side).length;
    const s = {
      id,
      name: rank < 5 ? roles[rank + 5 * side] : (side ? 'Blue ' : 'Red ') + (rank + 1),
      rank,
      side,
      x,
      z,
      yaw: side ? 0 : Math.PI,
      hp: 100,
      morale: 1,
      speed: 0,
      fighting: false,
      hidden: false,
      path: [],
      target: null,
      post: -1,
      house: -1,
      inside: -1,
      retreat: false,
      cool: this.rand() * 0.45,
    };
    this.squads.push(s);
    return s;
  }
  event(type, p, extra = {}) {
    this.events.push({ type, x: p.x, z: p.z, ...extra });
  }
  deploy(side = 0) {
    const alive = this.squads.filter((s) => s.side === side && s.hp > 0);
    if (this.cash[side] < 55 || alive.length >= 5 || this.winner >= 0) return;
    this.cash[side] -= 55;
    const b = bases[side],
      s = this.add(side, b.x, b.z);
    this.event('notice', s, {
      text: side ? 'Blue reinforcements arrived' : 'Reserve ready at South Gate',
    });
    return s;
  }
  order(s, p, house = -1) {
    if (s.hp <= 0 || this.winner >= 0 || (house >= 0 && this.houses[house]?.fallen)) return;
    s.inside = -1;
    s.hidden = false;
    s.retreat = false;
    s.house = house;
    s.post = this.sites.indexOf(p);
    s.target =
      house >= 0
        ? this.houses[house].door
        : s.post < 0
          ? p
          : {
              x: p.x + ((s.rank % 3) - 1) * 2,
              z: p.z + (s.side ? -1 : 1) * (s.post === 1 ? 4 : 3),
            };
    s.path = this.streets.path(s, s.target);
  }
  move(s, dt, rate) {
    const p = s.path[0];
    s.speed = 0;
    if (!p) return;
    const d = distance(s, p),
      frac = Math.min(1, (rate * dt) / Math.max(0.001, d));
    s.speed = rate;
    s.yaw = Math.atan2(p.x - s.x, p.z - s.z);
    s.x += (p.x - s.x) * frac;
    s.z += (p.z - s.z) * frac;
    if (d <= rate * dt + 0.02) s.path.shift();
  }
  stabilise(h) {
    if (!h || h.fallen || h.integrity > 75 || this.cash[0] < 25 || this.winner >= 0) return false;
    this.cash[0] -= 25;
    h.integrity = Math.min(100, h.integrity + 48);
    this.event('notice', h.door, { text: h.name + ' secured · 25 supply spent' });
    return true;
  }
  damage(h, d) {
    if (h.fallen) return;
    h.integrity = Math.max(0, h.integrity - d);
    this.event('impact', h.door, {
      id: h.id,
      text:
        h.integrity <= 27 && h.integrity > 0 ? h.name + ' at risk · Stabilise for 25' : undefined,
    });
    if (h.integrity > 0) return;
    h.fallen = true;
    this.event('fall', h.door, { id: h.id, text: h.name + ' collapsed · routes changed' });
    const r = { x: h.x, z: Math.sign(h.z) * 8.2, w: 15, d: 5 };
    this.rubble.push(r);
    this.streets.rebuild(this.rubble);
    for (const a of [...this.squads, ...this.civilians]) {
      if (a.hidden && a.inside !== h.id) continue;
      if (a.inside === h.id || inside(a, r, 0.7)) {
        if (a.side === undefined) {
          a.hidden = true;
          this.lost++;
          continue;
        }
        a.hp = Math.max(1, a.hp - 30);
        a.morale = 0.21;
        a.hidden = false;
        a.inside = -1;
        Object.assign(a, point(this.streets.nearest(a)));
      }
      if (a.house === h.id) {
        a.house = -1;
        a.target = this.sites[h.x < 0 ? 0 : 2];
      }
      if (a.target) a.path = this.streets.path(a, a.target);
    }
  }
  decide() {
    const blue = this.squads.filter((s) => s.side === 1 && s.hp > 0 && !s.retreat);
    let count = [0, 0, 0];
    for (const s of blue) {
      let best = -Infinity,
        goal;
      for (const [i, p] of this.sites.entries()) {
        const reds = this.squads.filter(
          (t) => t.side === 0 && t.hp > 0 && distance(p, t) < 9,
        ).length;
        const value =
          (p.owner === 1 ? 0 : 4) +
          Math.min(2, reds) * 1.6 -
          count[i] * 5 -
          distance(p, s) * 0.16 +
          (s.post === i ? 1 : 0) +
          (i === 1 ? 1 : 0);
        if (value > best) {
          best = value;
          goal = i;
        }
      }
      count[goal]++;
      if (s.post !== goal || (!s.path.length && distance(s, this.sites[goal]) > 7))
        this.order(s, this.sites[goal]);
    }
  }
  tick(dt) {
    if (this.winner !== -1) return;
    this.time += dt;
    if (this.time >= this.nextReserve) {
      this.deploy(1);
      this.nextReserve = this.time + 26;
    }
    if (this.time >= this.nextAI) {
      this.decide();
      this.nextAI += 4;
    }
    const active = this.squads.filter((s) => s.hp > 0);
    for (const c of this.civilians) {
      if (c.hidden) continue;
      const escort = active.find((s) => !s.side && distance(s, c) < 9);
      if (!c.target && (this.time >= c.wait || escort)) {
        c.target = { x: Math.sign(c.x) * 45, z: Math.sign(c.z) * 5 };
        c.path = this.streets.path(c, c.target);
      }
      this.move(c, dt, escort ? (escort.rank === 2 ? 4.6 : 3.6) : 2.3);
      if (c.target && distance(c, c.target) < 0.7) {
        this.saved++;
        c.hidden = true;
        this.cash[0] += 2;
        this.event('safe', c);
      }
    }
    for (const s of active) {
      if (s.hp <= 0) continue;
      const atBase = distance(s, bases[s.side]) < 5;
      if (atBase) {
        s.hp = Math.min(100, s.hp + dt * 9);
        s.morale = Math.min(1, s.morale + dt * 0.28);
      }
      if (s.retreat && atBase && s.morale > 0.85 && s.hp > 80) {
        s.retreat = false;
        if (s.side) this.decide();
      }
      if (s.morale < 0.14 && !s.retreat && !atBase) {
        this.order(s, bases[s.side]);
        s.retreat = true;
        this.event('notice', s, { text: s.name + ' falling back' });
      }
      this.move(s, dt, s.retreat ? 4.1 : s.fighting ? 1.8 : 3.4);
      if (
        s.house >= 0 &&
        !s.path.length &&
        !this.houses[s.house].fallen &&
        distance(s, this.houses[s.house].door) < 1.6
      ) {
        s.inside = s.house;
        s.hidden = true;
      }
      let foe,
        range = 17;
      for (const t of active)
        if (t.side !== s.side && t.hp > 0) {
          const d = distance(s, t);
          if (
            d < range &&
            !blocks.some((b) =>
              [0.2, 0.4, 0.6, 0.8].some((k) =>
                inside({ x: s.x + (t.x - s.x) * k, z: s.z + (t.z - s.z) * k }, b),
              ),
            )
          ) {
            range = d;
            foe = t;
          }
        }
      s.fighting = !!foe && !s.retreat;
      if (!s.fighting) {
        s.morale = Math.min(1, s.morale + 0.06 * dt);
        continue;
      }
      if (!s.path.length) s.yaw = Math.atan2(foe.x - s.x, foe.z - s.z);
      s.cool -= dt;
      if (s.cool < 0) {
        s.cool = 0.47 + 0.35 * this.rand();
        this.contacts++;
        const cover = foe.inside >= 0 ? 0.45 : props.some((b) => inside(foe, b, 2.8)) ? 0.69 : 1;
        const power =
          (0.7 + this.rand() * 0.7) * (s.hp / 180 + 0.6) * (s.morale * 0.6 + 0.65) * cover;
        foe.hp = Math.max(0, foe.hp - power * 2.75);
        foe.morale = Math.max(0, foe.morale - power * 0.031);
        this.event('clash', s, { tx: foe.x, tz: foe.z, side: s.side });
        if (foe.hp <= 0) {
          foe.hidden = true;
          foe.inside = -1;
          foe.fighting = false;
          this.event('notice', foe, { text: foe.name + ' out of action' });
        }
      }
    }
    if (this.time >= this.nextEvent) {
      const vulnerable = this.houses
        .filter((h) => !h.fallen && active.some((s) => s.fighting && distance(s, h.door) < 18))
        .sort((a, b) => a.integrity - b.integrity);
      if (vulnerable.length) this.damage(vulnerable[0], 27);
      this.nextEvent += 5;
    }
    for (const p of this.sites) {
      const weights = [0, 0];
      for (const s of active)
        if (s.hp > 0 && !s.retreat) {
          const inZone = distance(s, p) < 7.6 || (s.inside >= 0 && distance(s, p) < 11);
          if (inZone) weights[s.side] += (0.5 + (0.5 * s.hp) / 100) * (s.inside >= 0 ? 1.3 : 1);
        }
      p.contested = weights.every((w) => w > 0);
      const delta = weights[0] - weights[1];
      if (Math.abs(delta) > 0.12) p.value = clamp(p.value + dt * delta * 0.26, -1, 1);
      if ((p.owner === 0 && p.value <= 0) || (p.owner === 1 && p.value >= 0)) p.owner = -1;
      if (Math.abs(p.value) === 1 && p.owner !== +(p.value < 0)) {
        p.owner = +(p.value < 0);
        this.event('capture', p, {
          text: p.name + (p.owner ? ' · Blue control' : ' · Red control'),
        });
      }
      if (this.contacts && p.owner >= 0 && !p.contested) {
        this.score[p.owner] += dt;
        this.cash[p.owner] += 0.42 * dt;
      }
    }
    for (let k = 0; k < 2; k++) {
      this.cash[k] += 0.82 * dt;
      if (this.score[k] >= 120) this.winner = k;
    }
    if (this.time >= 180 && this.winner < 0)
      this.winner = this.score[0] === this.score[1] ? 2 : +(this.score[1] > this.score[0]);
  }
}
