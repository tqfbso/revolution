// The parked cars as the Blender hatchback (art/car.py, `npm run art`): each of its meshes
// instanced once per car on the block, the paint tinted per car from a muted range.
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { PROP_CAR, type Block } from '../sim/block';

const PAINT = [0x6b6e70, 0x2b2f33, 0x8c8a84, 0x4a2a26, 0x2f3b45, 0x9a9890, 0x3d4434, 0x1e1f21];

export async function loadCars(block: Block): Promise<THREE.Group> {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(new URL('models/car.glb', document.baseURI).href);
  gltf.scene.updateMatrixWorld(true);
  const cars = block.props.filter((p) => p.kind === PROP_CAR);
  const group = new THREE.Group();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const place = new THREE.Matrix4();
  const m = new THREE.Matrix4();
  const tint = new THREE.Color();
  gltf.scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const inst = new THREE.InstancedMesh(mesh.geometry, mesh.material, cars.length);
    const paint = (mesh.material as THREE.Material).name === 'paint';
    cars.forEach((p, i) => {
      q.setFromAxisAngle(up, -(p.heading / 65536) * Math.PI * 2);
      place.makeRotationFromQuaternion(q).setPosition(p.x / 1000, 0, p.z / 1000);
      inst.setMatrixAt(i, m.multiplyMatrices(place, mesh.matrixWorld));
      if (paint) inst.setColorAt(i, tint.setHex(PAINT[(i * 5 + 3) % PAINT.length]));
    });
    inst.castShadow = true;
    inst.receiveShadow = true;
    inst.computeBoundingSphere();
    group.add(inst);
  });
  return group;
}
