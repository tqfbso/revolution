// The detailed buildings from the Blender pipeline (art/building.py, `npm run art`), drawn
// in place of the grey boxes. Near they draw lod0, from the command view lod1. Every vertex
// carries a _part code naming the wall panel or floor cell it belongs to and whether it
// shows intact, holed or both; on each new damage state the triangles of what the fight
// destroyed are dropped from the draw, so the art falls exactly as the simulation does.
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { surfaceBuilding } from './buildingsurfaces';
import { PART_GONE, PART_HOLED, PART_INTACT, type Damage } from '../sim/pieces';

const SHOW_INTACT = 1;
const SHOW_HOLED = 2;

export interface BuildingArt {
  object: THREE.Object3D;
  /** show the building as the damage state has it */
  update(dmg: Damage): void;
}

interface Part {
  geo: THREE.BufferGeometry;
  /** the index as built, and each triangle's _part code */
  all: ArrayLike<number>;
  codes: Int32Array;
}

/** Whether a triangle with this code still stands. */
function shows(code: number, dmg: Damage): boolean {
  const variant = ((code % 4) + 4) % 4;
  const owner = (code - variant) / 4;
  if (owner === 0) return true;
  const state = owner > 0 ? dmg.panel[owner - 1] : dmg.slab[-owner - 1];
  if (state === PART_GONE) return false;
  if (variant === SHOW_INTACT) return state === PART_INTACT;
  if (variant === SHOW_HOLED) return state === PART_HOLED;
  return true;
}

export async function loadBuilding(file: string): Promise<BuildingArt> {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(new URL(`models/${file}`, document.baseURI).href);
  const near = gltf.scene.getObjectByName('lod0')!;
  const far = gltf.scene.getObjectByName('lod1')!;
  surfaceBuilding(near);
  surfaceBuilding(far);
  const parts: Part[] = [];
  for (const o of [near, far])
    o.traverse((m) => {
      const mesh = m as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      const geo = mesh.geometry;
      const code = geo.getAttribute('_part');
      if (!code) return;
      if (!geo.index) geo.setIndex([...Array(geo.getAttribute('position').count).keys()]);
      const index = geo.index!;
      const all = Array.from(index.array);
      const codes = new Int32Array(all.length / 3);
      for (let t = 0; t < codes.length; t++) codes[t] = Math.round(code.getX(all[t * 3]));
      parts.push({ geo, all, codes });
    });
  const lod = new THREE.LOD();
  near.removeFromParent();
  far.removeFromParent();
  lod.addLevel(near, 0);
  lod.addLevel(far, 110);
  lod.name = 'building';
  return {
    object: lod,
    update(dmg) {
      for (const { geo, all, codes } of parts) {
        // Standing triangles first, then draw only those: the buffer keeps its size.
        const index = geo.index!;
        const out = index.array as Uint16Array | Uint32Array;
        let n = 0;
        for (let t = 0; t < codes.length; t++) {
          if (!shows(codes[t], dmg)) continue;
          out[n++] = all[t * 3];
          out[n++] = all[t * 3 + 1];
          out[n++] = all[t * 3 + 2];
        }
        index.needsUpdate = true;
        geo.setDrawRange(0, n);
      }
    },
  };
}
