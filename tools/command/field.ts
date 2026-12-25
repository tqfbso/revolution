// Works out the ground of the company battle in whole numbers from the town's survey and writes
// the file next to it that the rules load:  npx vite-node tools/command/field.ts [map]
/* global console, process */
import { readFileSync, writeFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { layStreet } from '../../src/command/street';
import { LAND, openTown, type TownFile } from '../../src/command/town';
import { cell, field, ways } from '../../src/command/ways';
import { cellX, cellZ, H, HOUSE_WORDS, N } from '../../src/sim/company/field';
import { SCENES } from '../../src/front/maps';
import { TRIG_ONE } from '../../src/sim/fixed';
import { type MapKey, MAPS } from '../../src/sim/front/places';

const key = (process.argv[2] ?? 'brodna') as MapKey;
const DIR = 'public/models/command';

const town = openTown(JSON.parse(readFileSync(`${DIR}/${SCENES[key].town}`, 'utf8')) as TownFile);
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
  const { x, z } = MAPS[key].places[0];
  const from = key === 'brodna' ? field(cost, -35, 82) : field(cost, x / 1000, z / 1000);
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
// Places other than Brodna have woods to hide in and slopes that count.
const wood = new Uint8Array(n);
if (key !== 'brodna')
  for (let k = 0; k < n; k++) {
    const x = cellX(k) / 1000;
    const z = cellZ(k) / 1000;
    const kind = town.kind(x, z);
    const rise = Math.hypot(
      (town.ground(x + 4, z) - town.ground(x - 4, z)) / 8,
      (town.ground(x, z + 4) - town.ground(x, z - 4)) / 8,
    );
    if (kind === LAND.pond) foot[k] = tracks[k] = 0;
    if (!foot[k]) continue;
    if (!w.road[k] && (kind === LAND.wood || kind === LAND.grove)) {
      wood[k] = 1;
      foot[k] = 15;
      if (tracks[k]) tracks[k] = Math.max(tracks[k], 44);
      cover[k] = Math.max(cover[k], 58);
    }
    // Hard going for vehicles, and past a certain steepness none at all.
    if (tracks[k] && !w.road[k])
      tracks[k] = rise > 0.62 ? 0 : Math.min(120, tracks[k] + Math.round(rise * 60));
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
if (key !== 'brodna') parts.push(wood);
const raw = Buffer.concat(parts.map((p) => Buffer.from(p.buffer, p.byteOffset, p.byteLength)));
const packed = deflateRawSync(raw, { level: 9 });
writeFileSync(`${DIR}/${SCENES[key].field}`, packed);
console.log(
  `${SCENES[key].field} ${packed.length} bytes (${raw.length} unpacked), ${town.houses.length} houses`,
);
