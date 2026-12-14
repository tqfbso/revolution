import { describe, expect, it } from 'vitest';
import {
  missionInfo,
  missionSquadMen,
  NEWS_COUNTER,
  NEWS_RESERVE,
  NEWS_TAKEN,
  NEWS_WITHDRAW,
  PHASE_ASSAULT,
  PHASE_HOLD,
  PHASE_LOST,
  PHASE_WON,
  END_ROUTED,
  END_WIPED,
  setupMission,
  thinkMission,
  type Mission,
} from '../src/sim/mission';
import {
  buildingAt,
  CMD_MOVE,
  ORDER_FALLBACK,
  createWorld,
  PACE_RUN,
  STATE_DEAD,
  STATE_OK,
  step,
  TICK_HZ,
  type Command,
  type World,
} from '../src/sim/world';

/** Run until `done` or `seconds` pass; returns every news pair seen. */
function run(
  w: World,
  m: Mission,
  seconds: number,
  orders: Command[] = [],
  done = () => false,
): number[] {
  const news: number[] = [];
  for (let t = 0; t < seconds * TICK_HZ && !done(); t++) {
    step(w, [...thinkMission(w, m), ...(t === 0 ? orders : [])]);
    news.push(...m.news);
  }
  return news;
}

const kill = (w: World, men: number[]) =>
  men.forEach((i) => {
    w.state[i] = STATE_DEAD;
    w.health[i] = 0;
  });
const enemiesIn = (w: World, building: number) =>
  Array.from({ length: w.count }, (_, i) => i).filter(
    (i) => w.team[i] === 1 && buildingAt(w, w.x[i], w.z[i]) === building,
  );
const kinds = (news: number[]) => news.filter((_, k) => k % 2 === 0);
const into = (w: World, men: number[], building: number): Command => {
  const b = w.block.buildings[building];
  return {
    type: CMD_MOVE,
    men,
    x: Math.trunc((b.x0 + b.x1) / 2),
    z: Math.trunc((b.z0 + b.z1) / 2),
    level: 0,
    pace: PACE_RUN,
  };
};

describe('the mission: take two buildings, then hold them', () => {
  it('places a platoon of three squads against three enemy squads in A, C and B', () => {
    const w = createWorld(7);
    const m = setupMission(w);
    expect(w.count).toBe(60);
    for (let s = 0; s < 3; s++) for (const i of missionSquadMen(s)) expect(w.team[i]).toBe(0);
    expect(enemiesIn(w, 0).length).toBe(10);
    expect(enemiesIn(w, 2).length).toBe(10);
    expect(enemiesIn(w, 1).length).toBe(10);
    expect(m.phase).toBe(PHASE_ASSAULT);
    const info = missionInfo(w, m);
    expect(info[0]).toBe(PHASE_ASSAULT);
    expect(info[2]).toBe(22 * 60);
  });

  it('a garrison down to its last two pulls out once your men are inside', () => {
    const w = createWorld(7);
    const m = setupMission(w);
    const garrison = enemiesIn(w, 0);
    const last = garrison.slice(0, 2);
    kill(w, garrison.slice(2));
    const news = run(w, m, 120, [into(w, missionSquadMen(1), 0)], () =>
      kinds(m.news).includes(NEWS_WITHDRAW),
    );
    expect(kinds(news)).toContain(NEWS_WITHDRAW);
    // the garrison's squad is no longer the defenders' to command, and its men run
    expect(m.ai.squads.some((s) => s.building === 0)).toBe(false);
    run(w, m, 1);
    for (const i of last) if (w.state[i] === STATE_OK) expect(w.order[i]).toBe(ORDER_FALLBACK);
  });

  it('a building is taken, the reserve comes out, both taken starts the hold and the waves', () => {
    const w = createWorld(7);
    const m = setupMission(w);
    // A's garrison gone: squad 1 walks in and takes it.
    kill(w, enemiesIn(w, 0));
    let news = run(w, m, 240, [into(w, missionSquadMen(1), 0)], () => m.objectives[0].ours);
    expect(m.objectives[0].ours).toBe(true);
    news.push(...run(w, m, 1));
    expect(kinds(news)).toContain(NEWS_TAKEN);
    expect(kinds(news)).toContain(NEWS_RESERVE);
    expect(m.raids.length).toBe(1);
    // C's garrison and the reserve gone: squad 2 walks into C; the hold begins.
    kill(w, enemiesIn(w, 2));
    kill(w, m.raids[0].men);
    news = run(w, m, 300, [into(w, missionSquadMen(2), 2)], () => m.phase !== PHASE_ASSAULT);
    expect(m.phase).toBe(PHASE_HOLD);
    expect(kinds(news)).toContain(NEWS_COUNTER);
    // Twenty seconds on, two fresh squads come at the two buildings.
    run(w, m, 21);
    expect(w.count).toBe(80);
    expect(m.raids.length).toBe(3);
    // Beat both waves (the third comes three minutes in) and the mission is won.
    const raiders = () => m.raids.flatMap((r) => r.men);
    kill(w, raiders());
    run(w, m, 200, [], () => m.waves === 2);
    expect(w.count).toBe(90);
    kill(w, raiders());
    run(w, m, 5, [], () => m.phase !== PHASE_HOLD);
    expect(m.phase).toBe(PHASE_WON);
    expect(m.end).toBe(END_ROUTED);
  });

  it('is lost when the whole platoon is out of the fight', () => {
    const w = createWorld(7);
    const m = setupMission(w);
    kill(
      w,
      [0, 1, 2].flatMap((s) => missionSquadMen(s)),
    );
    run(w, m, 2);
    expect(m.phase).toBe(PHASE_LOST);
    expect(m.end).toBe(END_WIPED);
  });

  it('the platoon starts out of the garrisons sight: nobody is hit in the first minute', () => {
    const w = createWorld(7);
    const m = setupMission(w);
    run(w, m, 60);
    const hurt = Array.from({ length: w.count }, (_, i) => i)
      .filter((i) => w.state[i] !== STATE_OK)
      .map((i) => [i, w.team[i], w.x[i], w.z[i]]);
    expect(hurt).toEqual([]);
  });
});
