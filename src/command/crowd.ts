// Draws many copies of one model from a list of numbers per copy. Everything a copy needs comes
// in one buffer, because WebGPU allows only eight buffers to a mesh.
import * as THREE from 'three/webgpu';
import { instancedDynamicBufferAttribute } from 'three/tsl';

export class Crowd {
  readonly mesh: THREE.Mesh;
  readonly data: Float32Array;
  readonly slots: THREE.Node<'vec4'>[] = [];
  count = 0;
  private buffer: THREE.InstancedInterleavedBuffer;
  private geo: THREE.InstancedBufferGeometry;

  constructor(
    from: THREE.BufferGeometry,
    material: (slots: THREE.Node<'vec4'>[]) => THREE.Material,
    readonly max: number,
    readonly vecs: number,
  ) {
    const g = new THREE.InstancedBufferGeometry();
    g.index = from.index;
    for (const n of ['position', 'normal', 'uv', 'extra']) {
      const a = from.getAttribute(n);
      if (a) g.setAttribute(n, a);
    }
    this.data = new Float32Array(max * vecs * 4);
    this.buffer = new THREE.InstancedInterleavedBuffer(this.data, vecs * 4, 1);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < vecs; i++)
      this.slots.push(
        instancedDynamicBufferAttribute(
          this.buffer as unknown as THREE.BufferAttribute,
          'vec4',
          vecs * 4,
          i * 4,
        ) as unknown as THREE.Node<'vec4'>,
      );
    g.instanceCount = 0;
    this.geo = g;
    this.mesh = new THREE.Mesh(g, material(this.slots));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }
  begin() {
    this.count = 0;
  }
  /** Where the next copy's numbers go, or -1 when full. */
  next(): number {
    return this.count >= this.max ? -1 : this.count++ * this.vecs * 4;
  }
  end() {
    this.geo.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    this.buffer.clearUpdateRanges();
    this.buffer.addUpdateRange(0, this.count * this.vecs * 4);
    this.buffer.needsUpdate = true;
  }
}

/** Puts a model's own numbers (one per vertex each) into a single attribute. */
export function pack(g: THREE.BufferGeometry, names: string[]): THREE.BufferGeometry {
  const n = g.attributes.position.count;
  const out = new Float32Array(n * 4);
  let k = 0;
  for (const name of names) {
    const a = g.getAttribute(name);
    if (!a) throw new Error(`model has no ${name}`);
    for (let i = 0; i < n; i++)
      for (let c = 0; c < a.itemSize; c++) out[i * 4 + k + c] = a.getComponent(i, c);
    k += a.itemSize;
  }
  g.setAttribute('extra', new THREE.BufferAttribute(out, 4));
  return g;
}
