import { describe, expect, it } from 'vitest';
import { type Campaign, readCampaign, withResult } from '../src/front/campaign/store';
import { along, STORY } from '../src/front/campaign/story';
import { parse } from '../src/front/coop/wire';
import { received } from '../src/front/saves';
import { mission, nextMission, ORDER, type Result } from '../src/sim/front/missions';

const fought = (battle: Result['battle'], won = true): Result => ({
  battle,
  won,
  seconds: 1080,
  lost: 12,
  supplies: 300,
  people: 140,
  ruins: [4, 9],
  army: { rifle: 9, tank: 1 },
});
const begun: Campaign = { id: 'abc', level: 'easy', done: [] };
const text = (c: object, v = 1) => JSON.stringify({ v, ...c });

describe('the campaign as this browser keeps it', () => {
  it('counts every battle once, in its order, and only for its own campaign', () => {
    const one = withResult(begun, 'abc/0', fought('leave'))!;
    expect(one.done).toHaveLength(1);
    expect(withResult(one, 'abc/0', fought('leave'))).toBeNull();
    expect(withResult(one, 'xyz/1', fought('castle'))).toBeNull();
    expect(withResult(one, 'abc/1', fought('home'))).toBeNull();
    expect(withResult(null, 'abc/0', fought('leave'))).toBeNull();
    expect(readCampaign(text(one))).toEqual(one);
  });

  it('starts anew from what it cannot read, and keeps what came before a broken battle', () => {
    for (const t of [null, '', '{', '7', text(begun, 2), text({ ...begun, level: 'mad' })])
      expect(readCampaign(t)).toBeNull();
    const c = { ...begun, done: [fought('leave'), { ...fought('castle'), army: { tank: -3 } }] };
    expect(readCampaign(text(c))?.done).toHaveLength(1);
    const many = { ...begun, done: [{ ...fought('leave'), army: { tank: 9999 } }] };
    expect(readCampaign(text(many))?.done).toHaveLength(0);
  });

  it('has words for every battle, won or lost', () => {
    const done: Result[] = [];
    for (const b of ORDER) {
      const m = nextMission('abc', done, null)!;
      expect(m.battle).toBe(b);
      for (const level of ['easy', 'normal', 'hard'] as const)
        expect(STORY[b].goal(level)).toMatch(/\w+\.$/);
      expect(STORY[b].text(m).length).toBeGreaterThan(40);
      for (const won of [true, false])
        for (const s of STORY[b].end(fought(b, won))) expect(s).toBeTruthy();
      done.push(fought(b));
    }
    expect(along(nextMission('abc', [fought('leave')], null)!)).toMatch(/^1 tank, .* supplies$/);
    expect(nextMission('abc', done, null)).toBeNull();
  });
});

describe('a battle of the campaign with friends', () => {
  const room = { t: 'room', match: 'm', seed: 7, map: 'brodna', level: 'easy', live: false };
  const full = {
    ...room,
    seats: ['Ana', 'Bo'].map((name) => ({ name, here: true })),
    you: 1,
    saved: 0,
  };
  it('comes with the room, if it is one that could be', () => {
    const m = mission('abc/0');
    expect(parse(full)).toMatchObject({ t: 'room', seed: 7 });
    expect(parse({ ...full, mission: m })).toMatchObject({ mission: m });
    expect(parse({ ...full, map: 'strazna', mission: m })).toBeNull();
    expect(parse({ ...full, mission: { ...m, battle: 'toString' } })).toBeNull();
    expect(parse({ ...full, mission: { ...m, army: { tank: 1e6 } } })).toBeNull();
    expect(parse({ ...full, mission: null })).toBeNull();
  });

  it('comes with a saved battle too, and is looked at as closely', () => {
    const m = mission('abc/0');
    const text = (o: object) =>
      JSON.stringify({
        war: { setup: { seed: 7, map: 'brodna', computer: [null, 'easy'], ...o } },
        past: [],
        view: [0, 0, 100, 0],
      });
    expect(received(text({}), 'brodna').war.setup.mission).toBeUndefined();
    expect(received(text({ mission: m }), 'brodna').war.setup.mission).toEqual(m);
    expect(() => received(text({ mission: { ...m, battle: 'castle' } }), 'brodna')).toThrow();
    expect(() => received(text({ mission: { ...m, army: { tank: 1e6 } } }), 'brodna')).toThrow();
  });
});
