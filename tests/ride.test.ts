import { describe, expect, it } from 'vitest';
import { body, ride } from '../src/remaster/command/hull';
import { UNIT } from '../src/remaster/world';
import { CMD_MOVE, CMD_SPAWN } from '../src/sim/commands';
import { fromFx, fx } from '../src/sim/fixed';
import { flatMap } from '../src/sim/map';
import { step } from '../src/sim/sim';
import { KIND_AD, KIND_ARTILLERY, KIND_IFV, KIND_TANK, KIND_TRUCK } from '../src/sim/units';
import { createWorld, TICK_MS, TICK_RATE } from '../src/sim/world';

const FRAME = 1000 / 60;
const LINK = 0.16;

/** A drive under the real rules, seen at 60 pictures a second. `pace` makes the vehicle faster
 * than any there is; `late` is how unevenly the rules' ticks come in, ms. */
function drive(kind: number, dx: number, dz: number, pace = 1, late = 5) {
  const w = createWorld(5, flatMap());
  const from = { x: fx(200), y: fx(200) };
  step(w, [{ type: CMD_SPAWN, count: 1, team: 0, kind, ...from, radius: 0, wander: false }]);
  step(w, [{ type: CMD_MOVE, units: [0], x: fx(200 + dx), y: fx(200 + dz) }]);
  const ticks = Array.from({ length: 600 }, (_, t) => {
    step(w, []);
    return {
      at: t * TICK_MS + ((t * 7) % 5) * (late / 4),
      x: (fromFx(w.posX[0]) * pace) / UNIT,
      z: (fromFx(w.posY[0]) * pace) / UNIT,
      yaw: Math.atan2(w.faceX[0], w.faceY[0]),
    };
  });
  const b = body('tank', 1, 0);
  const seen: { v: number; behind: number; run: number; rules: number }[] = [];
  let k = 1;
  for (let now = TICK_MS * 2; now < 590 * TICK_MS; now += FRAME) {
    while (ticks[k + 1].at <= now) k++;
    const [a, c] = [ticks[k - 1], ticks[k]];
    const part = Math.min(1, (now - c.at) / TICK_MS);
    const rules = Math.hypot(c.x - a.x, c.z - a.z) * TICK_RATE;
    const t = {
      x: a.x + (c.x - a.x) * part,
      z: a.z + (c.z - a.z) * part,
      yaw: c.yaw,
      speed: rules,
    };
    const was = { x: b.px, z: b.pz, run: b.runL, fresh: b.fresh };
    ride(b, t, FRAME / 1000, () => 0, true, 1, LINK);
    if (was.fresh) continue;
    seen.push({
      v: (Math.hypot(b.px - was.x, b.pz - was.z) * 1000) / FRAME,
      behind: Math.hypot(b.px - t.x, b.pz - t.z),
      run: b.runL - was.run,
      rules,
    });
  }
  return { seen, top: Math.max(...seen.map((s) => s.rules)) };
}

describe('a vehicle of Revolution One in the remaster', () => {
  const kinds = { KIND_TANK, KIND_IFV, KIND_ARTILLERY, KIND_AD, KIND_TRUCK };
  for (const [name, kind] of Object.entries(kinds))
    it(`${name} glides, however fast it goes and whichever way`, () => {
      for (const [dx, dz] of [
        [120, 0],
        [85, 85],
      ])
        for (const pace of [1, 2]) {
          const { seen, top } = drive(kind, dx, dz, pace);
          expect(top).toBeGreaterThan(8);
          for (let i = 1; i < seen.length; i++) {
            // Never faster than the rules drive it, and never a jolt from one picture to the next.
            expect(seen[i].v).toBeLessThan(top * 1.1);
            expect(Math.abs(seen[i].v - seen[i - 1].v)).toBeLessThan(top * 0.12);
          }
          // It stays with its own selection ring, and is there when the drive is over.
          expect(Math.max(...seen.map((s) => s.behind))).toBeLessThan(top * 0.16);
          expect(seen[seen.length - 1].behind).toBeLessThan(0.05);
        }
    });

  it('has tracks that never seem to run backwards', () => {
    const { seen } = drive(KIND_IFV, 220, 0);
    expect(seen.length).toBeGreaterThan(1000);
    for (const s of seen) {
      expect(s.run).toBeLessThan(LINK / 2);
      expect(s.run).toBeGreaterThan(-LINK / 2);
    }
  });

  it('is put where it belongs when it is truly somewhere else', () => {
    const b = body('tank', 1, 0);
    const at = (x: number) => ({ x, z: 0, yaw: 0, speed: 0 });
    ride(b, at(0), 0.016, () => 0, true, 1);
    ride(b, at(60), 0.016, () => 0, true, 1);
    expect(b.px).toBe(60);
  });
});
