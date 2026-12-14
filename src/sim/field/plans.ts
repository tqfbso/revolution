// Scripted plans for the attacker: the headless balance runs, the tests and ?watch use them.
// "frontal" walks the platoon at the farm across the open fields; "flank" fixes the outpost
// and the farm from the hedge and the rise, shells the outpost, takes it from the east wood
// and then the farm. The second should win, and the first should cost far more.
import {
  type Battle,
  type Command,
  PRESETS,
  V_ASSAULT,
  V_FIRE,
  V_HOLD,
  V_MOVE,
  V_RUSH,
  V_SMOKE,
  V_SNEAK,
} from './battle';

const m = (v: number) => v * 1000;
const S1 = 0;
const S2 = 1;
const S3 = 2;
const WPN = 3;
const IFV = 4;
const MOR = 5;
const DRN = 6;

function o(el: number, verb: number, x: number, y: number, code = 0, queue = true): Command {
  return { t: 'order', el, verb, x: m(x), y: m(y), code, queue };
}
const code = (c: number): Command => ({ t: 'code', code: c });

export interface Plan {
  /** given while the battle is paused, before Go */
  setup: Command[];
  /** each trigger fires once, the first tick its test is true; `at` is the tick it fired */
  when: { test: (b: Battle, at: number[]) => boolean; cmds: Command[] }[];
}

/** the element has finished its steps up to (not including) step k */
const reached = (b: Battle, el: number, k: number) => b.elements[el].stepAt >= k;

export const PLANS: Record<string, Plan> = {
  frontal: {
    setup: [
      o(S1, V_MOVE, -150, -100, 0, false),
      o(S2, V_MOVE, 0, -85, 0, false),
      o(S3, V_MOVE, 120, -75, 0, false),
      o(WPN, V_MOVE, -40, -105, 0, false),
      o(IFV, V_MOVE, 40, -130, 0, false),
      o(S1, V_ASSAULT, 60, 240, 1),
      o(S2, V_ASSAULT, 95, 240, 1),
      o(S3, V_ASSAULT, 130, 240, 1),
      o(WPN, V_FIRE, 60, 155, 1),
      o(IFV, V_FIRE, 95, 255, 1),
      o(DRN, V_MOVE, 80, 200, 0, false),
    ],
    when: [{ test: (b) => b.tick >= 3000, cmds: [code(1)] }],
  },
  flank: {
    setup: [
      { t: 'rules', el: S3, rules: [0, 2, 0, 0, 0, 2] },
      { t: 'rules', el: S1, rules: [...PRESETS.assault] },
      { t: 'rules', el: S2, rules: [...PRESETS.assault] },
      o(WPN, V_MOVE, -205, -160, 0, false),
      o(WPN, V_FIRE, 60, 155, 1),
      o(S1, V_MOVE, -150, -100, 0, false),
      o(S1, V_FIRE, 60, 155, 1),
      o(S2, V_MOVE, 40, -80, 0, false),
      o(S2, V_FIRE, 95, 250, 1),
      o(S3, V_SNEAK, 300, -300, 0, false),
      o(S3, V_SNEAK, 300, 0),
      o(S3, V_SNEAK, 315, 125),
      o(S3, V_HOLD, 150, 160),
      o(S3, V_SMOKE, 230, 150, 2),
      o(S3, V_ASSAULT, 165, 158, 2),
      o(S3, V_HOLD, 120, 260),
      o(S3, V_ASSAULT, 150, 250, 3),
      o(S1, V_RUSH, 0, 150, 3),
      o(S1, V_ASSAULT, 60, 245),
      o(IFV, V_MOVE, -60, -135, 0, false),
      o(IFV, V_FIRE, 95, 255, 1),
      o(MOR, V_FIRE, 70, 155, 1, false),
      o(DRN, V_MOVE, 100, 200, 0, false),
    ],
    when: [
      // the flanking squad is in the wood's north-west corner: fix and shell the outpost
      { test: (b) => reached(b, S3, 4), cmds: [code(1)] },
      // the mortar has landed: assault the outpost from the east under smoke
      { test: (b, at) => at[0] >= 0 && b.tick > at[0] + 1000, cmds: [code(2)] },
      // the outpost is taken: shell the farm
      { test: (b) => reached(b, S3, 7), cmds: [o(MOR, V_FIRE, 100, 260, 0, false)] },
      // and go in once it lands
      { test: (b, at) => at[2] >= 0 && b.tick > at[2] + 950, cmds: [code(3)] },
    ],
  },
};
