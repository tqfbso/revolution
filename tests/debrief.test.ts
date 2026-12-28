// The end screen in a versus game lists each army's players apart (code audit, 2026-11-28).
import { describe, expect, it } from 'vitest';
import { Debrief } from '../src/client/debrief';
import type { Snapshot } from '../src/worker/protocol';
import { STAT_KILLS, STAT_SEAT0, STAT_STRIDE } from '../src/sim/world';

function screen(players: { name: string; role: string; army: number }[]): string {
  const el = { style: { display: '' }, innerHTML: '', addEventListener: () => {} };
  const d = new Debrief(el as unknown as HTMLElement, 0, () => players, {
    armies: 2,
    label: 'test',
    toMenu: () => {},
  } as never);
  const stats = new Int32Array(STAT_SEAT0 + STAT_STRIDE * 8 + 4);
  for (let k = 0; k < players.length; k++) stats[STAT_SEAT0 + STAT_STRIDE * k + STAT_KILLS] = k;
  d.applySnapshot({
    tick: 1200,
    stats,
    pop: new Int32Array(4),
    townOwner: new Int8Array(0),
    civStats: new Int32Array(8),
  } as unknown as Snapshot);
  d.show(true);
  return el.innerHTML;
}

describe('the end screen', () => {
  it('in versus, puts each player under his own army', () => {
    const html = screen([
      { name: 'Ann (you)', role: 'Economy', army: 0 },
      { name: 'Bob', role: 'Armour', army: 1 },
      { name: 'Cy', role: 'Drones', army: 0 },
    ]);
    const ours = html.indexOf('<b>Your army</b>');
    const blue = html.indexOf('<b>Blue army</b>');
    expect(ours).toBeGreaterThan(0);
    expect(blue).toBeGreaterThan(ours);
    expect(html.indexOf('Ann')).toBeGreaterThan(ours);
    expect(html.indexOf('Cy')).toBeLessThan(blue);
    expect(html.lastIndexOf('<b>Bob')).toBeGreaterThan(blue);
  });

  it('in co-op, one list with no army headings', () => {
    const html = screen([
      { name: 'Ann (you)', role: 'Economy', army: 0 },
      { name: 'Cy', role: 'Drones', army: 0 },
    ]);
    expect(html).not.toContain('<b>Your army</b>');
    expect(html).toContain('Cy');
  });

  it('shows a player name as text, not markup', () => {
    const html = screen([
      { name: '<img src=x>', role: 'Economy', army: 0 },
      { name: 'Cy', role: 'Drones', army: 0 },
    ]);
    expect(html).not.toContain('<img src=x>');
  });
});
