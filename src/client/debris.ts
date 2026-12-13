import * as THREE from 'three/webgpu';

type Shard = {
  pos: THREE.Vector3;
  velocity: THREE.Vector3;
  spin: THREE.Vector3;
  size: THREE.Vector3;
  time: number;
  stone: number;
  rest: boolean;
};
// One shared bounded pool across the city. No debris enters the pathfinding grid.
export class Debris {
  readonly mesh: THREE.InstancedMesh;
  private list: Shard[] = [];
  private cursor = 0;
  private pose = new THREE.Object3D();
  private color = new THREE.Color();
  constructor(
    readonly capacity: number,
    private height: (x: number, z: number) => number,
    private impact: (x: number, y: number, z: number) => void,
  ) {
    this.mesh = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(1, 0),
      new THREE.MeshStandardMaterial({ roughness: 0.96, flatShading: true }),
      capacity,
    );
    this.mesh.setColorAt(0, this.color);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
  }
  burst(x: number, y: number, z: number, dx: number, dz: number, count: number) {
    for (let j = 0; j < count; j++) {
      const r = Math.random(),
        w = 0.07 + r * r * 0.46;
      const shard = {
        pos: new THREE.Vector3(x + Math.random() - 0.5, y, z + Math.random() - 0.5),
        velocity: new THREE.Vector3(
          dx + (Math.random() - 0.5) * 5,
          1 + Math.random() * 4,
          dz + (Math.random() - 0.5) * 5,
        ),
        spin: new THREE.Vector3(Math.random() * 7, Math.random() * 4, Math.random() * 5),
        size: new THREE.Vector3(w, w * 0.5, w * 0.8),
        time: 0,
        stone: [0x695951, 0x908377, 0x574941, 0xb1a89a, 0x884d38][j % 5],
        rest: false,
      };
      if (this.list.length === this.capacity) this.list[this.cursor++ % this.capacity] = shard;
      else this.list.push(shard);
    }
  }
  update(dt: number) {
    if (dt <= 0 || !this.list.length) return;
    let n = 0;
    for (const p of this.list) {
      p.time += dt;
      if (p.time >= 18) continue;
      if (!p.rest) {
        // Substep so a slow frame still catches the first impact.
        const steps = Math.ceil(dt * 60);
        for (let k = 0; k < steps && !p.rest; k++) {
          const h = dt / steps;
          p.velocity.y -= 9.81 * h;
          p.pos.addScaledVector(p.velocity, h);
          const ground = this.height(p.pos.x, p.pos.z) + p.size.y;
          if (p.pos.y < ground) {
            if (p.velocity.y < -6 && p.size.x > 0.32) this.impact(p.pos.x, ground, p.pos.z);
            p.pos.y = ground;
            p.velocity.y = Math.abs(p.velocity.y) * 0.27;
            p.velocity.x *= 0.58;
            p.velocity.z *= 0.58;
            if (p.velocity.y < 0.65) p.rest = true;
          }
        }
      }
      const o = this.pose;
      o.position.copy(p.pos);
      o.scale.copy(p.size).multiplyScalar(Math.min(1, (18 - p.time) / 2));
      o.rotation.set(p.rest ? 0 : p.time * p.spin.x, p.spin.y, p.rest ? 0 : p.time * p.spin.z);
      o.updateMatrix();
      this.mesh.setMatrixAt(n, o.matrix);
      this.mesh.setColorAt(n, this.color.setHex(p.stone));
      this.list[n++] = p;
    }
    this.list.length = this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
