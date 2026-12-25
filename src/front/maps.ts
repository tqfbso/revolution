// The maps as the screen knows them; what the rules know of each is in src/sim/front/places.ts.
import type { MapKey } from '../sim/front/places';

type Look = [x: number, z: number, dist: number, yaw: number];
export interface Scene {
  /** the survey and the ground, in public/models/command */
  town: string;
  field: string;
  /** the base from above, and where the way down to it starts */
  base: Look;
  over: Look;
}
export const SCENES: Record<MapKey, Scene> = {
  brodna: {
    town: 'town.json',
    field: 'field.bin',
    base: [-186, 226, 125, 0.05],
    over: [-150, 120, 430, -0.5],
  },
};
