// The parked cars as the Blender hatchback (art/car.py, `npm run art`): each of its meshes
// instanced once per car on the block, the paint tinted per car from a muted range. About a
// third of them, and the wreck across the junction, are burnt out: charred and rusting
// shells with the glass and tyres gone, sitting low on their rims.
import * as THREE from 'three/webgpu';
import { color, mix, positionWorld, smoothstep, vec2 } from 'three/tsl';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { PROP_CAR, type Block } from '../sim/block';
import { fbm, noise } from './noisetex';

const PAINT = [0x6b6e70, 0x2b2f33, 0x8c8a84, 0x4a2a26, 0x2f3b45, 0x9a9890, 0x3d4434, 0x1e1f21];
/** what burns away: nothing of these is drawn on a wreck */
const BURNT_AWAY = new Set(['glass', 'tyre', 'lamp', 'taillamp']);

let charred: THREE.MeshStandardNodeMaterial | null = null;
/** Burnt steel: rust where the paint went, soot streaks, a little bare grey left. */
function charredMaterial(): THREE.MeshStandardNodeMaterial {
  if (charred) return charred;
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0.3 });
  const p = vec2(positionWorld.x.add(positionWorld.y), positionWorld.z.add(positionWorld.y));
  // Burnt paint goes to grey ash first, rust comes through in patches, soot where it smoked.
  const ash = mix(color(0x4d4945), color(0x6a655e), noise(p.mul(5)).add(0.5));
  const rust = mix(color(0x3b2417), color(0x55321d), noise(p.mul(6).add(3)).add(0.5));
  const rusty = smoothstep(0.0, 0.35, fbm(p.mul(1.7).add(9)));
  const soot = smoothstep(0.0, 0.45, fbm(p.mul(1.3)));
  mat.colorNode = mix(mix(ash, rust, rusty), color(0x141312), soot.mul(0.7));
  charred = mat;
  return mat;
}

/** Whether car i of the block is a burnt-out wreck. */
function burnt(i: number, heading: number): boolean {
  return heading % 16384 !== 0 || (i * 7 + 2) % 3 === 0;
}

export async function loadCars(block: Block): Promise<THREE.Group> {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(new URL('models/car.glb', document.baseURI).href);
  gltf.scene.updateMatrixWorld(true);
  const cars = block.props.filter((p) => p.kind === PROP_CAR);
  const sets = [
    cars.filter((p, i) => !burnt(i, p.heading)),
    cars.filter((p, i) => burnt(i, p.heading)),
  ];
  const group = new THREE.Group();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const place = new THREE.Matrix4();
  const m = new THREE.Matrix4();
  const tint = new THREE.Color();
  gltf.scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const name = (mesh.material as THREE.Material).name;
    sets.forEach((list, wreck) => {
      if (list.length === 0 || (wreck && BURNT_AWAY.has(name))) return;
      const mat = wreck ? charredMaterial() : mesh.material;
      const inst = new THREE.InstancedMesh(mesh.geometry, mat, list.length);
      const paint = !wreck && name === 'paint';
      list.forEach((p, i) => {
        q.setFromAxisAngle(up, -(p.heading / 65536) * Math.PI * 2);
        place.makeRotationFromQuaternion(q).setPosition(p.x / 1000, wreck ? -0.12 : 0, p.z / 1000);
        inst.setMatrixAt(i, m.multiplyMatrices(place, mesh.matrixWorld));
        if (paint) inst.setColorAt(i, tint.setHex(PAINT[(i * 5 + 3) % PAINT.length]));
      });
      inst.castShadow = true;
      inst.receiveShadow = true;
      inst.computeBoundingSphere();
      group.add(inst);
    });
  });
  return group;
}
