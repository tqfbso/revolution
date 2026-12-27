import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

// The page stands at the root of its own build.
export const MODELS = './models/';
export const BASE = `${MODELS}command/`;

/** The meshes of a model file by name, moved into their file's own frame. */
export async function model(name: string, base = BASE): Promise<Map<string, THREE.BufferGeometry>> {
  const g = await new GLTFLoader()
    .setMeshoptDecoder(MeshoptDecoder)
    .loadAsync(`${base}${name}.glb`);
  g.scene.updateMatrixWorld(true);
  const out = new Map<string, THREE.BufferGeometry>();
  g.scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const geo = o.geometry as THREE.BufferGeometry;
    // Quantised positions carry their scale on the node.
    const p = geo.getAttribute('position');
    const a = new Float32Array(p.count * 3);
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++)
      v.fromBufferAttribute(p, i)
        .applyMatrix4(o.matrixWorld)
        .toArray(a, i * 3);
    geo.setAttribute('position', new THREE.BufferAttribute(a, 3));
    geo.computeBoundingSphere();
    out.set(o.name, geo);
  });
  return out;
}

export async function picture(name: string, colour: boolean, base = BASE): Promise<THREE.Texture> {
  const t = await new THREE.TextureLoader().loadAsync(`${base}${name}.webp`);
  t.flipY = false;
  t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  return t;
}
