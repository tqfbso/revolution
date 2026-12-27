// What our side sees: the rest of the land lies in shade. Taken into the air of the scene, so that
// it falls once on everything, whatever it is made of.
import type * as THREE from 'three/webgpu';
import { float, texture } from 'three/tsl';

/** the map of what is seen, and half the width of the land it covers, in metres */
export const sight: { map: THREE.Texture | null; half: number } = { map: null, half: 1 };

export function seenAt(xz: THREE.Node<'vec2'>): THREE.Node<'float'> {
  if (!sight.map) return float(1);
  return texture(sight.map, xz.div(2 * sight.half).add(0.5)).r;
}
