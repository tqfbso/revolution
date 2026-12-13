// Every structural piece of the block is an axis-aligned box. Boxes are drawn as one
// instanced mesh per material, so a block of thousands of pieces costs a handful of draw
// calls, and a destroyed piece is hidden by zeroing its instance (spike 5).
import * as THREE from 'three/webgpu';

export interface Box {
  x0: number;
  y0: number;
  z0: number;
  x1: number;
  y1: number;
  z1: number;
  /** tint, multiplied with the material colour */
  tint: number;
  /** what the box belongs to, for destruction later: panel or slab index, or -1 */
  part: number;
}

const unit = new THREE.BoxGeometry(1, 1, 1);

export function boxMesh(boxes: Box[], material: THREE.Material): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(unit, material, Math.max(1, boxes.length));
  const m = new THREE.Matrix4();
  const c = new THREE.Color();
  boxes.forEach((b, i) => {
    m.makeScale(b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0);
    m.setPosition((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2);
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, c.setHex(b.tint));
  });
  mesh.count = boxes.length;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  return mesh;
}
