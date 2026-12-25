// Writes down a battle of the present version for tests/saves.test.ts, which has every later
// version go on with it: once whenever SAVED in src/sim/front/keep.ts goes up.
//   [MAP=key] npx vite-node tools/front/save.ts [seed] [minutes]
/* global console, process */
import { writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { game } from '../../src/sim/front/game';
import { SAVED } from '../../src/sim/front/keep';
import { field, key } from './place';

const [seed = '3', minutes = '13'] = process.argv.slice(2);
const g = game(field, { seed: Number(seed), map: key, computer: ['hard', 'normal'] });
for (let i = 0; i < Number(minutes) * 1200; i++) {
  g.step();
  g.war.events.length = 0;
}
const file = `tests/saves/${key}-${SAVED}.json.gz`;
writeFileSync(file, gzipSync(JSON.stringify(g.save()), { level: 9 }));
console.log(file, g.war.units.length, 'units', g.war.over);
