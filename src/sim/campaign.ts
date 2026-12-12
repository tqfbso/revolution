import { CLASS_AIR } from './map';
import { CMD_ATTACK_MOVE, CMD_SPAWN, type Command } from './commands';
import { fx } from './fixed';
import { KIND_IFV, KIND_INFANTRY, KIND_TANK, KINDS, KIND_TRUCK } from './units';
import { STATE_ALIVE, STAT_STRIDE, STAT_KILLS, TICK_RATE, type World } from './world';

export const chapters = [
  {
    name: 'First Light',
    place: 'Central City',
    conditions: 'Sunrise · Easy',
    map: 'city',
    options: 'seed=17&ai=easy',
    route: [6, 7, 8],
    goal: 90,
    interval: 56,
    brief:
      'The city centre is already under pressure. Break the deadlock, then race north to Northgate. Station decides a tie.',
  },
  {
    name: 'Flood Tide',
    place: 'Old Town',
    conditions: 'Storm · Normal',
    map: 'euro',
    options: 'seed=41&ai=normal&weather=rain',
    route: [12, 8, 5],
    goal: 105,
    interval: 40,
    brief:
      'Rotate your reserves. Repeating a group costs 40 extra. Fight for Cathedral Square, Central Station and University.',
  },
  {
    name: 'Blackout',
    place: 'Kowloon',
    conditions: 'Night · Hard',
    map: 'kowloon',
    options: 'seed=7&ai=hard&time=night&foe=china',
    route: [14, 6, 10],
    goal: 120,
    interval: 36,
    brief:
      'Power fails for 20 seconds every minute. Reserve income stops during outages unless you hold a second flag. Fight from the park to the waterfront.',
  },
];
export function chapterLink(i: number) {
  const ch = chapters[i];
  return '?play=1&chapter=' + i + '&map=' + ch.map + '&' + ch.options;
}
export const groups = [
  { name: 'Vanguard', cost: 45, units: [12, 2, 0], detail: '12 squads · 2 carriers' },
  { name: 'Armour', cost: 70, units: [4, 1, 4], detail: '4 squads · 1 carrier · 4 tanks' },
  { name: 'Column', cost: 100, units: [16, 4, 4], detail: '16 squads · 4 carriers · 4 tanks' },
];
export function price(chapter: number, g: number, last: number) {
  return groups[g].cost + (chapter === 1 && g === last ? 40 : 0);
}
export interface FrontState {
  history: number[][];
  last: number;
  outage: boolean;
  score: number[];
  winner: number;
  victories: number[];
  round: number;
  target: number;
  presence: number[];
  reserve: number;
  income: number;
  wave: number;
  delay: number;
  contact: boolean;
}
export class ControlRace {
  readonly ch;
  state: FrontState;
  private pending = -1;
  private kills = 0;
  private started = 0;
  constructor(readonly chapter: number) {
    this.ch = chapters[chapter];
    this.state = {
      history: [],
      last: -1,
      outage: false,
      score: [0, 0],
      winner: -1,
      victories: [],
      round: 0,
      target: this.ch.route[0],
      presence: [0, 0],
      reserve: 80,
      income: 1.5,
      wave: this.ch.interval,
      delay: 0,
      contact: false,
    };
  }
  request(group: number) {
    const s = this.state;
    if (
      !Number.isInteger(group) ||
      !groups[group] ||
      s.winner >= 0 ||
      s.delay ||
      this.pending !== -1 ||
      s.reserve < price(this.chapter, group, s.last)
    )
      return;
    this.pending = group;
  }
  private wave(w: World, out: Command[], team: number, pack: number, opening: boolean) {
    const m = w.map,
      t = this.state.target;
    const tx = m.townX[t],
      ty = m.townY[t];
    // Both opening columns enter from opposite edges of the active district.
    const direction = team === 0 ? -1 : 1;
    // Fixed approach vectors, scaled by one billion for repeatable rounding.
    const [vx, vy] = [
      [852524522, -522687229],
      [946042344, 324043028],
      [982004235, -188858895],
    ][this.state.round];
    const dist = opening ? 44 : team === 0 ? 82 : 100;
    const dx = direction * Math.round((fx(dist) * vx) / 1e9),
      dy = direction * Math.round((fx(dist) * vy) / 1e9);
    const kinds = [KIND_INFANTRY, KIND_IFV, KIND_TANK];
    const composition = opening && team === 0 ? [13, 3, 3] : groups[pack].units;
    composition.forEach((count, j) => {
      if (count)
        out.push({
          type: CMD_SPAWN,
          team,
          kind: kinds[j],
          count,
          x: tx + dx,
          y: ty + dy,
          radius: fx(14),
          advanceX: -dx,
          advanceY: -dy,
          wander: false,
        });
    });
  }
  orders(w: World, out: Command[]) {
    if (w.tick === 0) w.campaignCapacity = 100;
    const s = this.state;
    if (s.winner >= 0) return;
    if (w.tick === this.started) {
      this.wave(w, out, 0, 2, true);
      this.wave(w, out, 1, 2, true);
    } else if (s.wave === 0) {
      this.wave(
        w,
        out,
        1,
        s.score[0] > s.score[1]
          ? 2
          : (s.round + Math.floor(w.tick / TICK_RATE / this.ch.interval)) % 2,
        false,
      );
      s.wave = this.ch.interval;
    }
    if (w.tick % (12 * TICK_RATE) === 0 && w.tick > this.started) {
      const x = w.map.townX[s.target],
        y = w.map.townY[s.target],
        units: number[] = [];
      for (let u = 0; u < w.count; u++) {
        if (
          w.team[u] !== 1 ||
          w.state[u] !== STATE_ALIVE ||
          w.kind[u] === KIND_TRUCK ||
          KINDS[w.kind[u]].cls === CLASS_AIR ||
          w.inside[u] >= 0
        )
          continue;
        const d = (w.posX[u] - x) ** 2 + (w.posY[u] - y) ** 2;
        if (d > fx(26) ** 2 && d < fx(165) ** 2) units.push(u);
      }
      if (units.length) out.push({ type: CMD_ATTACK_MOVE, army: 1, units, x, y });
    }
    if (this.pending !== -1) {
      this.wave(w, out, 0, this.pending, false);
      s.reserve -= price(this.chapter, this.pending, s.last);
      s.last = this.pending;
      s.delay = 14;
      this.pending = -1;
    }
  }
  advance(w: World) {
    const s = this.state;
    if (s.winner >= 0 || w.tick % TICK_RATE) return;
    const m = w.map,
      t = s.target;
    const total = w.stats[STAT_KILLS] + w.stats[STAT_STRIDE + STAT_KILLS];
    s.contact = total > this.kills;
    s.presence.fill(0);
    for (let u = 0; u < w.count; u++) {
      if (
        w.state[u] !== STATE_ALIVE ||
        w.team[u] > 1 ||
        w.carrier[u] >= 0 ||
        KINDS[w.kind[u]].cls === CLASS_AIR ||
        w.kind[u] === KIND_TRUCK
      )
        continue;
      const dx = w.posX[u] - m.townX[t],
        dy = w.posY[u] - m.townY[t];
      if (dx * dx + dy * dy <= m.townR[t] ** 2) s.presence[w.team[u]]++;
    }
    let held = 0;
    for (let k = 0; k < m.townCount; k++) if (k !== t && w.townOwner[k] === 0) held++;
    s.outage = this.chapter === 2 && (w.tick / TICK_RATE) % 60 >= 40;
    s.income = s.outage && !held ? 0 : 1.5 + Math.min(2, held * 0.25);
    s.reserve = Math.min(150, s.reserve + s.income);
    s.delay = Math.max(0, s.delay - 1);
    s.wave = Math.max(0, s.wave - 1);
    // The flag remains an economic asset. The front is won only by live presence.
    const side = s.presence[0] > s.presence[1] ? 0 : 1;
    if (!s.contact || s.presence[side] === s.presence[1 - side]) return;
    if (++s.score[side] < this.ch.goal) return;
    s.history.push([...s.score]);
    s.victories.push(side);
    if (s.victories.filter((v) => v === side).length === 2) {
      s.winner = side;
      return;
    }
    s.target = this.ch.route[++s.round];
    s.score = [0, 0];
    s.presence = [0, 0];
    s.contact = false;
    s.wave = this.ch.interval;
    s.delay = 0;
    s.reserve = Math.min(150, s.reserve + 40);
    this.started = w.tick;
    this.kills = total;
  }
}
