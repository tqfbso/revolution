import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Clip, Figure, Pose } from '../src/command/men';
import { body, ride } from '../src/command/hull';
import { figure, moveHull, moveMan, settleMan, type Told } from '../src/command/motion';

const { clips } = JSON.parse(readFileSync('public/models/command/moves.json', 'utf8')) as {
  clips: Record<Pose, Clip>;
};
const DT = 1 / 60;
const man = (): Figure => figure(0, 0, 300);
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
  it('ends one change of pace before he begins the next', () => {
    const f = man();
    let was = f.since;
    play(f, 4, (t) => {
      if (f.since < was && f.pose !== 'walk') expect(was).toBeGreaterThan(0.2);
      was = f.since;
      return told({ z: Math.min(t, 2) * 4.3 });
    });
  });
  it('leans into it to set off and back to stop, and stands straight in between', () => {
    const f = man();
    let [ahead, back] = [0, 0];
    play(f, 6, (t) => {
      if (t < 1) ahead = Math.max(ahead, f.leanZ);
      else if (t < 2) expect(Math.abs(f.leanZ)).toBeLessThan(0.03);
      else back = Math.min(back, f.leanZ);
      return told({ z: Math.min(t, 2) * 3.3 });
    });
    expect(ahead).toBeGreaterThan(0.05);
    expect(back).toBeLessThan(-0.05);
    expect(Math.abs(f.leanZ)).toBeLessThan(0.001);
  });
  it('lies along the slope, and stands upright on it', () => {
    const f = man();
    const hill = (x: number) => x * 0.3;
    for (let t = 0; t < 6; t += DT) {
      moveMan(f, told({ low: t > 2 }), DT, clips, () => 0);
      settleMan(f, DT, hill);
      if (t < 2) expect(f.slopeX * f.lying).toBe(0);
    }
    expect(f.slopeX * f.lying).toBeCloseTo(0.3, 2);
    expect(f.slopeZ).toBeCloseTo(0, 6);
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

describe('how a vehicle rides', () => {
  /** drives ahead at 6 m/s, and the rules start to turn it at full rate at two seconds */
  const drive = (dt: number, each: (o: ReturnType<typeof body>, t: number) => void) => {
    const o = body('ifv', 0, 0);
    const to = { x: 0, z: 0, yaw: 0, speed: 6 };
    for (let t = 0; t < 4 - 1e-9; t += dt) {
      if (t > 2) to.yaw += 0.8 * dt;
      to.x += Math.sin(to.yaw) * 6 * dt;
      to.z += Math.cos(to.yaw) * 6 * dt;
      ride(o, to, dt, () => 0, true, 1);
      each(o, t);
    }
    return { o, to };
  };
  it('comes round into a bend without a jerk, leans out of it, and does not slide sideways', () => {
    let was = 0;
    const { o, to } = drive(DT, (o, t) => {
      expect(Math.abs(o.turning - was) / DT).toBeLessThan(4);
      was = o.turning;
      if (t > 1)
        expect(Math.abs(o.vx * Math.cos(o.yaw) - o.vz * Math.sin(o.yaw))).toBeLessThan(0.5);
    });
    expect(o.turning).toBeCloseTo(0.8, 1);
    expect(o.roll).toBeGreaterThan(0.02);
    expect(o.steer).toBeGreaterThan(0.3);
    expect(Math.hypot(o.x - to.x, o.z - to.z)).toBeLessThan(1.6);
  });
  it('ends up in the same place at thirty frames a second as at sixty', () => {
    const [a, b] = [drive(1 / 30, () => {}).o, drive(1 / 60, () => {}).o];
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThan(0.3);
  });
});
