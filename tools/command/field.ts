// Works out the ground of the company battle in whole numbers from the town's survey and writes
// public/models/command/field.bin:  npx vite-node tools/command/field.ts
/* global console */
import { readFileSync, writeFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { layStreet } from '../../src/command/street';
import { openTown, type TownFile } from '../../src/command/town';
import { cell, field, ways } from '../../src/command/ways';
import { cellX, cellZ, H, HOUSE_WORDS, N } from '../../src/sim/company/field';
import { TRIG_ONE } from '../../src/sim/fixed';

const town = openTown(
  JSON.parse(readFileSync('public/models/command/town.json', 'utf8')) as TownFile,
);
const w = ways(town);
const behind = layStreet(town, w).cover;
const n = N * N;
const height = new Int16Array(n);
const house = new Int16Array(n);
const foot = w.foot.slice();
const tracks = w.tracks.slice();
const cover = new Uint8Array(n);

// Courtyards nobody can get into are no place to send anyone.
for (const cost of [foot, tracks]) {
  const from = field(cost, -35, 82);
  for (let k = 0; k < n; k++) if (from[k] === Infinity) cost[k] = 0;
}
for (let i = 0; i < behind.length; i += 2) {
  const k = cell(behind[i], behind[i + 1]);
  for (const o of [0, 1, -1, N, -N]) if (cover[k + o] !== undefined) cover[k + o] = 60;
}
for (let k = 0; k < n; k++) {
  const x = cellX(k) / 1000;
  const z = cellZ(k) / 1000;
  height[k] = Math.round(town.height(x, z) * 100);
  house[k] = town.house[k];
  for (const o of [1, -1, N, -N]) if ((town.house[k + o] ?? -1) >= 0) cover[k] = 100;
  // Behind the parapets of a bridge.
  if (town.onBridge(x, z) && !town.onBridge(x, z, -2.2)) cover[k] = 85;
}
const houses = new Int32Array(town.houses.length * HOUSE_WORDS);
town.houses.forEach((h, i) => {
  const o = i * HOUSE_WORDS;
  const mm = (v: number) => Math.round(v * 1000);
  houses[o + H.x] = mm(h.x);
  houses[o + H.z] = mm(h.z);
  houses[o + H.hl] = mm(h.hl);
  houses[o + H.hw] = mm(h.hw);
  houses[o + H.c] = Math.round(h.c * TRIG_ONE);
  houses[o + H.s] = Math.round(h.s * TRIG_ONE);
  houses[o + H.floors] = h.floors;
  houses[o + H.floorH] = mm(h.floorH);
  houses[o + H.base] = mm(h.base);
  houses[o + H.h] = mm(h.h);
  houses[o + H.roof] = mm(h.roof);
  houses[o + H.style] = h.style;
});
const parts = [new Int32Array([town.houses.length]), houses, height, house, foot, tracks, cover];
const raw = Buffer.concat(parts.map((p) => Buffer.from(p.buffer, p.byteOffset, p.byteLength)));
const packed = deflateRawSync(raw, { level: 9 });
writeFileSync('public/models/command/field.bin', packed);
console.log(
  `field.bin ${packed.length} bytes (${raw.length} unpacked), ${town.houses.length} houses`,
);
