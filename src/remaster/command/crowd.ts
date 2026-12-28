// Draws many copies of one model from a list of numbers per copy. Everything a copy needs comes
// in one buffer, because WebGPU allows only eight buffers to a mesh.
import * as THREE from 'three/webgpu';
import { instancedBufferAttribute } from 'three/tsl';

/** What is only there to throw a shadow is on this layer, which the eye does not see. */
export const SHADOW_ONLY = 1;

const copies = (from: THREE.BufferGeometry) => {
  const g = new THREE.InstancedBufferGeometry();
  g.index = from.index;
  for (const n of ['position', 'normal', 'uv', 'color', 'extra', '_part']) {
    const a = from.getAttribute(n);
    if (a) g.setAttribute(n, a);
  }
  g.instanceCount = 0;
  return g;
};

export class Crowd {
  readonly mesh: THREE.Mesh;
  readonly data: Float32Array;
  readonly slots: THREE.Node<'vec4'>[] = [];
  count = 0;
  private buffer: THREE.InstancedInterleavedBuffer;
  private geo: THREE.InstancedBufferGeometry;
  private stand: THREE.Mesh | null = null;

  constructor(
    from: THREE.BufferGeometry,
    material: (slots: THREE.Node<'vec4'>[]) => THREE.Material,
    readonly max: number,
    readonly vecs: number,
  ) {
    const g = copies(from);
    this.data = new Float32Array(max * vecs * 4);
    this.buffer = new THREE.InstancedInterleavedBuffer(this.data, vecs * 4, 1);
    // Not marked as dynamic: three would then send the whole of it again for every mesh and every
    // pass that draws from it, many times a frame, instead of the part in use once.
    for (let i = 0; i < vecs; i++)
      this.slots.push(
        instancedBufferAttribute(
          this.buffer as unknown as THREE.BufferAttribute,
          'vec4',
          vecs * 4,
          i * 4,
        ) as unknown as THREE.Node<'vec4'>,
      );
    this.geo = g;
    this.mesh = new THREE.Mesh(g, material(this.slots));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }
  /** Lets a plainer model throw the shadow of each copy; add the mesh it gives to the scene. */
  shadeWith(
    plain: THREE.BufferGeometry,
    material: (slots: THREE.Node<'vec4'>[]) => THREE.Material,
  ): THREE.Mesh {
    const s = new THREE.Mesh(copies(plain), material(this.slots));
    s.frustumCulled = false;
    s.visible = false;
    s.castShadow = true;
    s.layers.set(SHADOW_ONLY);
    this.mesh.castShadow = false;
    return (this.stand = s);
  }
  begin() {
    this.count = 0;
  }
  /** Where the next copy's numbers go, or -1 when full. */
  next(): number {
    return this.count >= this.max ? -1 : this.count++ * this.vecs * 4;
  }
  /** Takes a run of copies already in this crowd's own layout. */
  add(run: Float32Array) {
    const size = this.vecs * 4;
    if (this.count + run.length / size > this.max) return;
    this.data.set(run, this.count * size);
    this.count += run.length / size;
  }
  end() {
    this.geo.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    if (this.stand) {
      (this.stand.geometry as THREE.InstancedBufferGeometry).instanceCount = this.count;
      this.stand.visible = this.count > 0;
    }
    this.buffer.clearUpdateRanges();
    this.buffer.addUpdateRange(0, this.count * this.vecs * 4);
    this.buffer.needsUpdate = true;
  }
}

/** How far off the full model of something is still drawn: `far` as a rule, and nearer where many
 * stand close by, so that not many more than `room` are ever drawn in full. */
export class Edge {
  at: number;
  private away: number[] = [];
  constructor(
    readonly far: number,
    readonly room: number,
    readonly least: number,
  ) {
    this.at = far;
  }
  see(away: number) {
    if (away < this.far) this.away.push(away);
  }
  /** After each has been seen. It moves slowly, for no model may change back and forth. */
  settle() {
    const { away, room, far, least } = this;
    let want = far;
    if (away.length > room) want = Math.max(least, away.sort((a, b) => a - b)[room]);
    this.at += (want - this.at) * 0.12;
    away.length = 0;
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
