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
  /** snow lies; and the height of its low ground, in metres */
  snow?: boolean;
  floor?: number;
}
export const SCENES: Record<MapKey, Scene> = {
  brodna: {
    town: 'town.json',
    field: 'field.bin',
    base: [-186, 226, 125, 0.05],
    over: [-150, 120, 430, -0.5],
  },
  strazna: {
    town: 'strazna.json',
    field: 'strazna.bin',
    snow: true,
    floor: 85,
    base: [-440, -165, 125, -1.2],
    over: [-300, -120, 430, -1.7],
  },
};
