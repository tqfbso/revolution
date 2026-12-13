// First step of `npm run art`: the block's structure as JSON for the Blender scripts, so the
// detailed building is built on exactly the walls, floors and stairs the simulation uses.
import { mkdirSync, writeFileSync } from 'node:fs';
import { createBlock } from '../src/sim/block';

const b = createBlock();
mkdirSync('art/out', { recursive: true });
writeFileSync(
  'art/out/block.json',
  JSON.stringify({
    buildings: b.buildings,
    panels: b.panels.map((p, index) => ({ index, ...p })),
    slabs: b.slabs.map((s, index) => ({ index, ...s })),
  }),
);
