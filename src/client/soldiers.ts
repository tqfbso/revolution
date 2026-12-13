// The Blender soldier (art/soldier.py, built by `npm run art`) in the game: loading the
// compressed glTF, and a line-up of every animation for judging him at each zoom
// (?viewer=soldier). Men in the fight still use capsules until the slice.
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';

export interface SoldierAsset {
  scene: THREE.Group;
  clips: THREE.AnimationClip[];
}

export async function loadSoldier(): Promise<SoldierAsset> {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(new URL('models/soldier.glb', document.baseURI).href);
  gltf.scene.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
      o.frustumCulled = false; // skinned: the bind-pose bounds are wrong when prone
    }
  });
  return { scene: gltf.scene, clips: gltf.animations };
}

/** Every animation side by side in the courtyard, facing the street corner. */
export function lineUp(
  asset: SoldierAsset,
  at: THREE.Vector3,
): {
  group: THREE.Group;
  tick(dt: number): void;
} {
  const group = new THREE.Group();
  const mixers: THREE.AnimationMixer[] = [];
  asset.clips.forEach((clip, i) => {
    const man = clone(asset.scene);
    man.position.set(at.x + i * 1.6, at.y, at.z);
    man.rotation.y = 0.35; // glTF +z is his front: turned a little toward the camera
    const mixer = new THREE.AnimationMixer(man);
    mixer.clipAction(clip).play();
    mixers.push(mixer);
    group.add(man);
  });
  return {
    group,
    tick(dt) {
      for (const m of mixers) m.update(dt);
    },
  };
}
