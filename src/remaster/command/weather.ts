// The season a map is fought in. Set once, before anything that is drawn is made: what lies on
// roofs, trees and ground is part of their look from then on, and costs nothing where there is none.
import type * as THREE from 'three/webgpu';
import { color, float, mix, normalWorldGeometry, positionWorld, smoothstep } from 'three/tsl';
import { fbm } from '../client/noisetex';

export const season = {
  /** snow lies: some days old, trodden and driven to slush where people are */
  snow: false,
  /** a moonlit night; and a sky with no sun in it, over rain or fog */
  night: false,
  dull: false,
  /** how many times as thick as on a clear morning the air is */
  thick: 1,
  /** the height the mist and the haze start from, in metres */
  floor: 0,
};

/** A few days old, under cloud. `shade`: -1 to 1, hollows and drifts. */
export const snow = (shade: THREE.Node<'float'>): THREE.Node<'vec3'> =>
  mix(color(0x9fabba), color(0xccd3da), shade.mul(0.5).add(0.5).clamp(0, 1));

/** Lays snow on whatever faces the sky, thinner and in patches where `much` is under 1. */
export function snowed(
  m: THREE.MeshStandardNodeMaterial,
  much: number | THREE.Node<'float'> = 1,
): void {
  if (!season.snow || !m.colorNode) return;
  const n = fbm(positionWorld.xz.mul(0.55).add(positionWorld.y.mul(0.3)));
  const lies = smoothstep(0.42, 0.62, normalWorldGeometry.y.add(n.mul(0.16))).mul(
    smoothstep(-1, -0.4, n.add((typeof much === 'number' ? float(much) : much).mul(1.2).sub(1.2))),
  );
  m.colorNode = mix(m.colorNode as THREE.Node<'vec3'>, snow(n), lies.mul(0.94));
}
