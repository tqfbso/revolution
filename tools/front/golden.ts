// A war of the Velna with orders from both sides, for tools/front/engines.mjs: what it adds up to
// at the end of every minute must be the same in every browser, or friends could not play together.
import { openField } from '../../src/sim/company/field';
import { game } from '../../src/sim/front/game';
import type { MapKey } from '../../src/sim/front/places';

async function golden(packed: string, minutes: number, map: MapKey): Promise<string[]> {
  const bytes = Uint8Array.from(atob(packed), (c) => c.charCodeAt(0));
  const raw = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const field = openField(await new Response(raw).arrayBuffer());
  const g = game(field, { seed: 11, map, computer: ['hard', 'hard'] });
  const out: string[] = [];
  for (let i = 1; i <= minutes * 1200; i++) {
    g.step();
    g.war.events.length = 0;
    if (i % 1200 === 0) out.push((g.war.hash() >>> 0).toString(16));
  }
  return out;
}
(globalThis as unknown as { golden: typeof golden }).golden = golden;
