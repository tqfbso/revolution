import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Clip, Figure, Pose } from '../src/command/men';
import { moveHull, moveMan, type Told } from '../src/command/motion';

const { clips } = JSON.parse(readFileSync('public/models/command/moves.json', 'utf8')) as {
  clips: Record<Pose, Clip>;
};
const DT = 1 / 60;
const man = (): Figure => ({
  side: 0,
  x: 0,
  y: 0,
  z: 0,
  yaw: 0,
  vx: 0,
  vz: 0,
  fresh: true,
  pose: 'idle',
  at: 0,
  from: 0,
  since: 9,
  fade: 0.2,
  kit: 0,
  seed: 0.3,
  hidden: false,
});
const told = (t: Partial<Told> = {}): Told => ({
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
  ...t,
});
const play = (f: Figure, seconds: number, at: (t: number) => Told) => {
  const seen: Pose[] = [];
  for (let t = 0; t < seconds; t += DT) {
    moveMan(f, at(t), DT, clips, () => 0);
    if (seen.at(-1) !== f.pose) seen.push(f.pose);
  }
  return seen;
};

describe('how a man moves on screen', () => {
  it('gathers way into a run and stops without running past', () => {
    const f = man();
    const seen = play(f, 4, (t) => told({ z: Math.min(t, 2) * 3.3 }));
    expect(seen).toEqual(['idle', 'walk', 'jog', 'run', 'jog', 'walk', 'idle']);
    expect(f.z).toBeLessThanOrEqual(6.6001);
    expect(f.z).toBeCloseTo(6.6, 2);
  });
  it('goes to ground and gets up by way of his knees, not at a snap', () => {
    const f = man();
    expect(play(f, 5, (t) => told({ low: t > 1 && t < 3 }))).toEqual([
      'idle',
      'drop',
      'prone',
      'getup',
      'idle',
    ]);
  });
  it('falls at once, whatever he was doing', () => {
    const f = man();
    expect(play(f, 1.4, (t) => told({ low: t > 1, down: t > 1.2 }))).toEqual([
      'idle',
      'drop',
      'fall',
    ]);
  });
});

it('a hull dips when it brakes and comes to rest level', () => {
  const o = { pace: 6, pitch: 0, roll: 0, dp: 0, dr: 0, back: 0, db: 0 };
  let dip = 0;
  for (let t = 0; t < 8; t += DT) {
    moveHull(o, Math.max(0, 6 - t * 4), DT, 1);
    dip = Math.max(dip, o.pitch);
  }
  expect(dip).toBeGreaterThan(0.02);
  expect(dip).toBeLessThan(0.12);
  expect(Math.abs(o.pitch)).toBeLessThan(0.002);
});
