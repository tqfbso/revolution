// Where a soldier's muzzle is in each firing posture, metres ahead of, above and to the left of his feet:
//   node tools/command/muzzles.mjs
// Copy what it prints into MUZZLE in src/command/gunfire.ts after a change to art/command/moves.py.
/* global console */
import { readFileSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';

const dir = 'public/models/command/';
const { bones, clips } = JSON.parse(readFileSync(`${dir}moves.json`, 'utf8'));
const raw = readFileSync(`${dir}moves.bin`);
const half = (i) => {
  const h = raw.readUInt16LE(i * 2);
  const [s, e, f] = [h >> 15 ? -1 : 1, (h >> 10) & 31, h & 1023];
  return e ? s * 2 ** (e - 15) * (1 + f / 1024) : s * 2 ** -14 * (f / 1024);
};
await MeshoptDecoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(`${dir}ours.glb`);
const node = doc
  .getRoot()
  .listNodes()
  .find((n) => n.getMesh());
const [sx, sy, sz] = node.getWorldScale();
const [tx, ty, tz] = node.getWorldTranslation();
const prim = node.getMesh().listPrimitives()[0];
const P = prim.getAttribute('POSITION');
const part = prim.getAttribute('_PART') ?? prim.getAttribute('_part');
const bone = prim.getAttribute('_BONES') ?? prim.getAttribute('_bones');
const put = (frame, b, p) =>
  [0, 1, 2].map((k) => {
    const o = (frame * bones * 3 + b * 3 + k) * 4;
    return half(o) * p[0] + half(o + 1) * p[1] + half(o + 2) * p[2] + half(o + 3);
  });
for (const [name, which] of [
  ['rifle', 1],
  ['gunner', 2],
  ['launcher', 3],
])
  for (const pose of ['fire', 'firek', 'firep', 'aim', 'aimk', 'prone', 'tube']) {
    const at = clips[pose].at + (pose === 'tube' ? 44 : 0);
    let best = null;
    for (let i = 0; i < P.getCount(); i++) {
      if (Math.round(part.getScalar(i)) !== which) continue;
      const p = P.getElement(i, []);
      const q = [p[0] * sx + tx, p[1] * sy + ty, p[2] * sz + tz];
      const o = put(at, Math.round(bone.getElement(i, [])[0]), q);
      if (!best || o[2] > best[2]) best = o;
    }
    console.log(name, pose, best?.map((v) => v.toFixed(2)).join(' '));
  }
