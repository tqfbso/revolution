// A detailed building from the Blender pipeline (art/building.py, `npm run art`), shown in
// place of its grey box with ?viewer=building. Near it draws lod0, from the command view
// lod1; the fragments wait for the debris to use them in the slice.
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

export interface BuildingArt {
  object: THREE.Object3D;
  fragments: THREE.Object3D[];
}

export async function loadBuilding(file: string): Promise<BuildingArt> {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(new URL(`models/${file}`, document.baseURI).href);
  const near = gltf.scene.getObjectByName('lod0')!;
  const far = gltf.scene.getObjectByName('lod1')!;
  const frags = gltf.scene.getObjectByName('fragments')!;
  for (const o of [near, far])
    o.traverse((m) => {
      if ((m as THREE.Mesh).isMesh) {
        m.castShadow = true;
        m.receiveShadow = true;
      }
    });
  const lod = new THREE.LOD();
  near.removeFromParent();
  far.removeFromParent();
  lod.addLevel(near, 0);
  lod.addLevel(far, 110);
  lod.name = 'building';
  return { object: lod, fragments: [...frags.children] };
}
