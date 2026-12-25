// The plainest model of each soldier and vehicle, for when it is a few pixels high: made from the
// plain one (X_far.glb), whose vertices it keeps, so that every part still moves.
//   node tools/command/tiny.mjs [name ...]
/* global console, process */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';

const SHARE = {
  ours: 0.24,
  theirs: 0.24,
  rebels: 0.24,
  tank: 0.22,
  tank_e: 0.22,
  ifv: 0.22,
  ifv_e: 0.22,
  flak: 0.22,
  flak_e: 0.16,
  howitzer: 0.45,
  howitzer_e: 0.14,
  plough: 0.24,
  plough_e: 0.2,
  pickup: 0.3,
  guntruck: 0.18,
  rockets: 0.26,
  mule: 0.26,
  crawler: 0.4,
};
const want = process.argv.slice(2);
const DIR = 'public/models/command';
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

for (const [name, share] of Object.entries(SHARE)) {
  if (want.length && !want.includes(name)) continue;
  const doc = await io.read(`${DIR}/${name}_far.glb`);
  const mesh = doc.getRoot().listMeshes()[0];
  const p = mesh.listPrimitives()[0];
  const at = p.getAttribute('POSITION');
  const n = at.getCount();
  const pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) pos.set(at.getElement(i, []), i * 3);
  // Vertices that differ only in their normal or picture are one place to the simplifier.
  const first = new Map();
  const same = new Uint32Array(n);
  const part = p.getAttribute('_PART');
  for (let i = 0; i < n; i++) {
    const k = `${pos.slice(i * 3, i * 3 + 3).join()},${Math.round(part.getScalar(i))}`;
    if (!first.has(k)) first.set(k, i);
    same[i] = first.get(k);
  }
  // Each part by itself: no triangle may hang between two that move apart.
  const parts = new Map();
  const old = p.getIndices().getArray();
  for (let i = 0; i < old.length; i += 3) {
    const t = [same[old[i]], same[old[i + 1]], same[old[i + 2]]];
    if (t[0] === t[1] || t[1] === t[2] || t[0] === t[2]) continue;
    const k = Math.round(part.getScalar(t[0]));
    if (!parts.has(k)) parts.set(k, []);
    parts.get(k).push(...t);
  }
  const out = [];
  for (const l of parts.values()) {
    const want = Math.max(12, Math.round((l.length / 3) * share) * 3);
    const [few] = MeshoptSimplifier.simplify(new Uint32Array(l), pos, 3, want, 0.2, ['Prune']);
    out.push(...few);
  }
  // Only the vertices still in use.
  const to = new Map();
  for (const i of out) if (!to.has(i)) to.set(i, to.size);
  const kept = [...to.keys()];
  for (const key of p.listSemantics()) {
    const a = p.getAttribute(key);
    const size = a.getElementSize();
    const arr = new (a.getArray().constructor)(kept.length * size);
    const b = a.getArray();
    kept.forEach((i, j) => {
      for (let c = 0; c < size; c++) arr[j * size + c] = b[i * size + c];
    });
    p.setAttribute(key, a.clone().setArray(arr));
  }
  p.setIndices(
    p
      .getIndices()
      .clone()
      .setArray(new Uint16Array(out.map((i) => to.get(i)))),
  );
  await doc.transform(prune({ keepAttributes: true }));
  mesh.setName(name + '_tiny');
  for (const o of doc.getRoot().listNodes()) if (o.getMesh() === mesh) o.setName(name + '_tiny');
  await io.write(`${DIR}/${name}_tiny.glb`, doc);
  console.log(name, old.length / 3, '->', out.length / 3, 'triangles,', kept.length, 'vertices');
}
