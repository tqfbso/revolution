// Second half of `npm run art`: takes the glTF files Blender wrote to art/out/ and writes
// them to public/models/ smaller: duplicate data merged, animation keys thinned, vertex
// data quantised (but not the _part codes the game reads exactly) and meshopt-compressed (the game decodes it with three's MeshoptDecoder).
/* global console */
import { readdirSync, statSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { dedup, prune, quantize, resample, weld } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';

await MeshoptEncoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder });

for (const f of readdirSync('art/out').filter((n) => n.endsWith('.glb'))) {
  const doc = await io.read(`art/out/${f}`);
  await doc.transform(dedup(), weld(), resample(), prune(), quantize({ pattern: /^[^_]/ }));
  doc
    .createExtension(EXTMeshoptCompression)
    .setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  await io.write(`public/models/${f}`, doc);
  const a = statSync(`art/out/${f}`).size;
  const b = statSync(`public/models/${f}`).size;
  console.log(`${f}: ${Math.round(a / 1024)} KB -> ${Math.round(b / 1024)} KB`);
}
