// A level against somebody new (player.ts):
//   npx vite-node tools/front/novice.ts [level] [first seed] [seeds] [minutes] [seconds an order] [loud] [size of an attack] [tips]
/* global console, process */
import type { Level } from '../../src/sim/front/commander';
import { field, key } from './place';
import { novice } from './player';

const [
  level = 'easy',
  first = '1',
  seeds = '1',
  minutes = '45',
  every = '15',
  loud = '',
  gather = '26',
  tips = '',
] = process.argv.slice(2);

let won = 0;
for (let i = 0; i < Number(seeds); i++) {
  const { war, ...r } = novice({
    field,
    key,
    level: level as Level,
    seed: Number(first) + i,
    minutes: Number(minutes),
    every: Number(every),
    gather: Number(gather),
    tips: !!tips,
    tell: loud ? (s) => console.log(s) : null,
  });
  if (war.over === 0) won++;
  console.log(`seed ${Number(first) + i}`, JSON.stringify(r));
}
console.log(`${level}: won ${won} of ${seeds}`);
