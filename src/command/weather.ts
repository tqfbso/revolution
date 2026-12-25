// The season a map is fought in. Set once, before anything that is drawn is made: what lies on
// roofs, trees and ground is part of their look from then on, and costs nothing where there is none.
import type * as THREE from 'three/webgpu';
import { color, mix, normalWorldGeometry, positionWorld, smoothstep } from 'three/tsl';
import { fbm } from '../client/noisetex';

export const season = {
  /** snow lies: some days old, trodden and driven to slush where people are */
  snow: false,
  /** the height the mist and the haze start from, in metres */
  floor: 0,
};

/** A few days old, under cloud. `shade`: -1 to 1, hollows and drifts. */
export const snow = (shade: THREE.Node<'float'>): THREE.Node<'vec3'> =>
  mix(color(0x9fabba), color(0xccd3da), shade.mul(0.5).add(0.5).clamp(0, 1));

/** Lays snow on whatever faces the sky, thinner and in patches where `much` is under 1. */
export function snowed(m: THREE.MeshStandardNodeMaterial, much = 1): void {
  if (!season.snow || !m.colorNode) return;
  const n = fbm(positionWorld.xz.mul(0.55).add(positionWorld.y.mul(0.3)));
  const lies = smoothstep(0.42, 0.62, normalWorldGeometry.y.add(n.mul(0.16))).mul(
    smoothstep(-0.75, -0.45, n.add(much * 1.2 - 1.2)),
  );
  m.colorNode = mix(m.colorNode as THREE.Node<'vec3'>, snow(n), lies.mul(0.94));
}
