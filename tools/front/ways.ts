// How far each place of a map is from both bases, on foot and on wheels, along the way itself, to
// set out places and bases evenly:   MAP=<key> npx vite-node tools/front/ways.ts
/* global console */
import { field, key, map } from './place';
import { openGround } from '../../src/sim/front/ground';

const g = openGround(field, map.places[0]);
console.log(`${key}: metres, side 0 / side 1`);
for (const p of [...map.places, { key: 'base 1', ...map.bases[1] }]) {
  const line = [false, true].map((wheels) => {
    const r = g.road(wheels, p.x, p.z);
    while (!r.now) g.work(1 << 24);
    const far = map.bases.map((b) => Math.round(g.along(r, b.x, b.z) / 1000));
    g.drop(r);
    return far.map((v) => String(v).padStart(5)).join(' /');
  });
  g.place(p.x, p.z, g.tracks);
  const { x, z } = g.at;
  console.log(
    p.key.padEnd(10),
    'foot',
    line[0],
    '  wheels',
    line[1],
    '  open to wheels',
    Math.round(Math.hypot(x - p.x, z - p.z) / 1000),
    'm off',
  );
}
