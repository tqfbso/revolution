// The place a tool plays on: MAP=<key> before the command, Brodna if not said.
/* global process */
import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { SCENES } from '../../src/front/maps';
import { openField } from '../../src/sim/company/field';
import { type MapKey, MAPS } from '../../src/sim/front/places';

export const key = (process.env.MAP ?? 'brodna') as MapKey;
export const map = MAPS[key];
// SWAP=1: each side starts from the other's base, to tell an uneven map from an uneven side.
if (process.env.SWAP) map.bases.reverse();
const raw = inflateRawSync(readFileSync(`public/models/command/${SCENES[key].field}`));
export const field = openField(
  raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer,
);
