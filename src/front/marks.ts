// Marks laid over the battle for the player: rings round the places, frames round houses that can be
// taken over, rings under who is picked, bars for harm. Flat paint in muted colours, nothing glows.
import * as THREE from 'three/webgpu';

export const COL = {
  ours: 0x6f9cc4,
  theirs: 0xc06a56,
  none: 0xd8d2bf,
  pick: 0xf0ead8,
  yes: 0x9cc08a,
  no: 0xc8553f,
  bar: 0x1c1d19,
};

export function marksView(height: (x: number, z: number) => number, camera: THREE.Camera) {
  const group = new THREE.Group();
  const mat = new THREE.Matrix4();
  const col = new THREE.Color();
  const make = (g: THREE.BufferGeometry, max: number, opacity: number, over: boolean) => {
    const m = new THREE.InstancedMesh(
      g,
      new THREE.MeshBasicNodeMaterial({
        transparent: true,
        opacity,
        depthWrite: false,
        depthTest: !over,
        side: THREE.DoubleSide,
      }),
      max,
    );
    m.frustumCulled = false;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < max; i++) m.setColorAt(i, col.set(0xffffff));
    m.count = 0;
    m.renderOrder = over ? 20 : 10;
    group.add(m);
    return { m, max };
  };
  const bar = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const dashes = make(bar, 2600, 0.8, false);
  const high = make(bar, 900, 0.75, true);
  const ring = make(new THREE.RingGeometry(0.93, 1, 28).rotateX(-Math.PI / 2), 3000, 0.8, false);
  const bars = make(new THREE.PlaneGeometry(1, 1), 3000, 0.92, true);
  const all = [dashes, high, ring, bars];
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const at = new THREE.Vector3();
  const size = new THREE.Vector3();
  const put = (o: (typeof all)[number], c: number) => {
    if (o.m.count >= o.max) return;
    const i = o.m.count++;
    o.m.setMatrixAt(i, mat.compose(at, q, size));
    o.m.setColorAt(i, col.set(c));
  };
  const self = {
    group,
    begin() {
      for (const o of all) o.m.count = 0;
    },
    /** A stroke on the ground. `over`: also seen through what stands in front. */
    line(x0: number, z0: number, x1: number, z1: number, wide: number, c: number, over = false) {
      const x = (x0 + x1) / 2;
      const z = (z0 + z1) / 2;
      at.set(x, Math.max(height(x, z), -0.8) + 0.22, z);
      q.setFromAxisAngle(up, Math.atan2(x1 - x0, z1 - z0));
      size.set(wide, 1, Math.hypot(x1 - x0, z1 - z0));
      put(over ? high : dashes, c);
    },
    /** A broken circle. */
    round(x: number, z: number, r: number, c: number, wide = 0.7, step = 5, over = false) {
      const n = Math.max(10, Math.round((2 * Math.PI * r) / step));
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const b = ((i + 0.6) / n) * Math.PI * 2;
        self.line(
          x + Math.sin(a) * r,
          z + Math.cos(a) * r,
          x + Math.sin(b) * r,
          z + Math.cos(b) * r,
          wide,
          c,
          over,
        );
      }
    },
    /** The outline of a turned rectangle; c, s the direction of its length. */
    frame(x: number, z: number, hl: number, hw: number, c: number, s: number, colour: number) {
      const p = (l: number, w: number): [number, number] => [x + l * c - w * s, z + l * s + w * c];
      const k = [p(-hl, -hw), p(hl, -hw), p(hl, hw), p(-hl, hw)];
      for (let i = 0; i < 4; i++) self.line(...k[i], ...k[(i + 1) % 4], 1, colour);
    },
    ring(x: number, z: number, r: number, c: number) {
      at.set(x, height(x, z) + 0.1, z);
      q.identity();
      size.set(r, 1, r);
      put(ring, c);
    },
    /** A bar turned to the eye; wide is in metres at that spot. */
    bar(x: number, y: number, z: number, wide: number, k: number, c: number) {
      q.copy(camera.quaternion);
      at.set(x, y, z);
      size.set(wide, wide * 0.12, 1);
      put(bars, COL.bar);
      const full = Math.max(0.02, Math.min(1, k)) * wide * 0.96;
      const off = new THREE.Vector3(-(wide * 0.96 - full) / 2, 0, 0.02).applyQuaternion(q);
      at.add(off);
      size.set(full, wide * 0.07, 1);
      put(bars, c);
    },
    end() {
      for (const { m } of all) {
        m.visible = m.count > 0;
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
      }
    },
  };
  return self;
}
