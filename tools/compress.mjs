// Second half of `npm run art`: takes the glTF files Blender wrote to art/out/ and writes
// them to public/models/ smaller: duplicate data merged, animation keys thinned, vertex
// data quantised (but not the _part codes the game reads exactly) and meshopt-compressed (the game decodes it with three's MeshoptDecoder).
//   node tools/compress.mjs [from] [to]
/* global console, process */
import { readdirSync, statSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { dedup, prune, quantize, resample, weld } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';

const [from = 'art/out', to = 'public/models'] = process.argv.slice(2);
await MeshoptEncoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder });

for (const f of readdirSync(from).filter((n) => n.endsWith('.glb'))) {
  const doc = await io.read(`${from}/${f}`);
  await doc.transform(
    dedup(),
    weld(),
    resample(),
    prune({ keepAttributes: true }),
    quantize({ pattern: /^[^_]/ }),
  );
  doc
    .createExtension(EXTMeshoptCompression)
    .setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  await io.write(`${to}/${f}`, doc);
  const a = statSync(`${from}/${f}`).size;
  const b = statSync(`${to}/${f}`).size;
  console.log(`${f}: ${Math.round(a / 1024)} KB -> ${Math.round(b / 1024)} KB`);
}
