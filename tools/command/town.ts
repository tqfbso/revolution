// Takes the surveyed town from the main branch (Heartland's data) and writes it as the one file
// the battle loads. It only changes when the survey does.
//   git show origin/main:src/sim/heartland-data.ts > <dir>/sim.ts   (and heartland-view.ts > view.ts)
//   npx vite-node tools/command/town.ts <dir>
import { writeFileSync, statSync } from 'node:fs';

const dir = process.argv[2];
const s = (await import(/* @vite-ignore */ `${dir}/sim.ts`)) as Record<string, unknown>;
const v = (await import(/* @vite-ignore */ `${dir}/view.ts`)) as Record<string, unknown>;
const out = {
  note: 'Map data (c) OpenStreetMap contributors, Open Database Licence, through Overture Maps. Heights: Terrain Tiles on AWS.',
  heights: s.HL_HEIGHTS,
  cells: s.HL_CELLS,
  buildings: s.HL_BUILDINGS,
  bridges: s.HL_BRIDGES,
  land: v.HV_LAND,
  roads: v.HV_ROADS,
  rails: v.HV_RAILS,
  river: v.HV_RIVER,
  ponds: v.HV_PONDS,
  pitches: v.HV_PITCHES,
  squares: v.HV_SQUARES,
  trees: v.HV_TREES,
  sheds: v.HV_SHEDS,
  farSide: v.HV_FAR_SIDE,
  farHeights: v.HV_FAR_HEIGHTS,
};
const path = 'public/models/command/town.json';
writeFileSync(path, JSON.stringify(out));
console.log(path, Math.round(statSync(path).size / 1024), 'KB');
