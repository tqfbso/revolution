export const chapters = [
  {
    name: 'First Light',
    place: 'Central City',
    conditions: 'Dawn · Recruit',
    map: 'city',
    options: 'seed=17&ai=recruit',
    goal: 600,
    period: 0,
    bonus: 0,
    brief: 'Spread out across nine districts. Each flag you hold earns one point per second.',
  },
  {
    name: 'Flood Tide',
    place: 'Old Town',
    conditions: 'Rain · Easy',
    map: 'euro',
    options: 'seed=41&ai=easy&weather=rain',
    goal: 950,
    period: 90,
    bonus: 3,
    brief:
      'A priority district moves every 90 seconds. Hold it for four points per second. Other flags earn one.',
  },
  {
    name: 'Blackout',
    place: 'Kowloon',
    conditions: 'Night · Normal',
    map: 'kowloon',
    options: 'seed=7&ai=normal&time=night&foe=china',
    goal: 1200,
    period: 60,
    bonus: 6,
    brief:
      'Follow the signal through Kowloon. The priority flag moves every minute and pays seven points per second. Others earn one.',
  },
];
export function chapterLink(i: number) {
  const ch = chapters[i];
  return '?play=1&chapter=' + i + '&map=' + ch.map + '&' + ch.options;
}
export function priority(i: number, second: number, count: number) {
  const { period } = chapters[i];
  return period && count ? (count - 1 + Math.floor(second / period)) % count : -1;
}
export class ControlRace {
  score = [0, 0];
  winner = -1;
  constructor(readonly chapter: number) {}
  advance(second: number, owners: Uint8Array, count: number) {
    if (this.winner !== -1) return;
    const { bonus, goal } = chapters[this.chapter];
    const target = priority(this.chapter, second - 1, count);
    for (let i = 0; i < count; i++) {
      const team = owners[i];
      if (team < 2) this.score[team] += 1 + (i === target ? bonus : 0);
    }
    const [a, b] = this.score;
    if (Math.max(a, b) >= goal && a !== b) this.winner = a > b ? 0 : 1;
  }
}
