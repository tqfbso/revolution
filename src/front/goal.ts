// The goal of the moment in a battle for two, in words: what it is, what each of the two still has to
// do for it, and how far it has come. It never leaves the screen, and is said large when it is new.
import type { Seat } from '../sim/front/war';
import { PRESENT, type StageKey, STAGES } from '../sim/front/duo';
import type { Play } from './play';
import { PLACE } from './words';

/** what it is, and what it is called when it has been done */
export const GOALS: Record<StageKey, [title: string, done: string]> = {
  banks: ['Clear your side of the river', 'Both sides are clear'],
  bridge: ['Take the bridgehead together', 'The bridgehead is yours'],
  hold: ['Hold the bridgehead together', 'You held the bridgehead'],
  wings: ['Take a side of the town each', 'Both sides of the town are yours'],
  square: ['Take the town square together', 'The square is yours'],
  station: ['Take the station together, and hold it', 'The station is yours'],
  post: ['Destroy their command post together', 'The town is yours'],
};
export interface Row {
  who: string;
  what: string;
  ok: boolean;
}
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** What one of the two has to do now. */
function part(p: Play, two: NonNullable<Play['two']>, by: Seat): [what: string, ok: boolean] {
  const g = two.goal;
  const where = PLACE[g.at[by]] ?? 'their command post';
  const n = two.near[by];
  if (g.key === 'post') return n ? ['at their base', true] : ['go to their base', false];
  if (g.together && n < PRESENT.men)
    return [`get ${PRESENT.men} soldiers to ${where}${n ? `, ${n} there` : ''}`, false];
  const o = two.target(by);
  const nest = p.war.buildings.some(
    (b) =>
      b.side !== p.me &&
      b.known &&
      !b.dead &&
      (b.kind === 'bunker' || b.kind === 'gunpit') &&
      p.war.dist(b.x - o.x, b.z - o.z) < o.r,
  );
  if (nest) return ['destroy the bunker with tanks and rockets', false];
  if (g.held[by]) return [g.together || g.key === 'hold' ? 'there' : `take ${where}`, true];
  if (g.together || (g.key === 'hold' && n >= PRESENT.men)) return ['clear out the enemy', false];
  return [`take ${where}`, false];
}

export function goalView(onLook: (x: number, z: number) => void) {
  const el = document.createElement('button');
  el.id = 'goal';
  el.innerHTML = '<i></i><small></small><b></b><p></p><p></p>';
  el.hidden = true;
  const [bar, small, title, ...rows] = el.children as unknown as HTMLElement[];
  const put = (e: HTMLElement, t: string) => {
    if (e.textContent !== t) e.textContent = t;
  };
  let said = '';
  let since = -1e9;
  let at = { x: 0, z: 0 };
  el.addEventListener('mousedown', (e) => e.preventDefault());
  el.addEventListener('click', () => onLook(at.x / 1000, at.z / 1000));
  return {
    el,
    /** `partner`: what the other one is called */
    show(p: Play, partner: string) {
      const { two } = p;
      el.hidden = !two || p.war.over !== null;
      if (!two || el.hidden) return;
      const g = two.goal;
      const by = p.by;
      at = two.target(by);
      const now = `${g.key}${g.over}`;
      if (now !== said) [said, since] = [now, performance.now()];
      el.classList.toggle('new', performance.now() - since < 6000);
      el.classList.toggle('over', g.over);
      put(small, g.over ? `Goal ${g.n + 1} done` : `Goal ${g.n + 1} of ${STAGES.length}`);
      const timed = g.seconds > 9 && !g.over;
      const left = timed ? ` ${clock(Math.max(0, g.seconds - g.done))}` : '';
      put(title, `${GOALS[g.key][g.over ? 1 : 0]}${left}`);
      bar.style.width = timed ? `${(100 * g.done) / g.seconds}%` : '0';
      const other = (1 - by) as Seat;
      const lines: Row[] = g.over
        ? [{ who: '', what: 'Supplies and new soldiers are on the way to both of you.', ok: true }]
        : [[by, 'You'] as const, [other, partner] as const].map(([b, who]) => {
            const [what, ok] = part(p, two, b);
            return { who, what, ok };
          });
      rows.forEach((e, i) => {
        const l = lines[i];
        e.hidden = !l;
        if (!l) return;
        put(e, l.who ? `${l.who}: ${l.what}` : l.what);
        e.className = `${i ? 'his' : 'mine'}${l.ok ? ' ok' : ''}`;
      });
    },
  };
}
