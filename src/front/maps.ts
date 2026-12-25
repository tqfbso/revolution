// The maps as the screen knows them; what the rules know of each is in src/sim/front/places.ts.
import type { MapKey } from '../sim/front/places';

type Look = [x: number, z: number, dist: number, yaw: number];
export interface Scene {
  /** what the first sheet calls it, and what sort of fight it is */
  name: string;
  what: string;
  /** what somebody new is told, where it depends on the place: see steps.ts */
  tips: { near: string; where: string; tanks: string; more?: string };
  /** the survey and the ground, in public/models/command */
  town: string;
  field: string;
  /** the base from above, and how high over it the way down starts, turned which way */
  base: Look;
  over: [dist: number, yaw: number];
  /** the same for whoever starts from the other base, and what the tips call the ground there */
  far?: { base: Look; over: Scene['over']; tips: Scene['tips'] };
  /** no river: nothing to bridge */
  dry?: boolean;
  /** from the middle to the edge of the small map, and how far the eye goes west, east, north and
   * south, in metres */
  wide: number;
  reach: [number, number, number, number];
  /** snow lies; and the height of its low ground, in metres */
  snow?: boolean;
  floor?: number;
}
export const SCENES: Record<MapKey, Scene> = {
  brodna: {
    name: 'Brodna',
    what: 'A river town. Win the bridges, or build your own.',
    tips: {
      near: 'the south bank',
      where: 'north-east',
      tanks: 'by the bridge',
    },
    wide: 640,
    reach: [-560, 500, -640, 600],
    town: 'town.json',
    field: 'field.bin',
    base: [-186, 226, 125, 0.05],
    over: [430, -0.5],
    far: {
      base: [92, -440, 125, 3.1],
      over: [430, 2.6],
      tips: { near: 'the station', where: 'north-west', tanks: 'by the crossroads' },
    },
  },
  strazna: {
    name: 'Strazna',
    what: 'A castle on a hill, and woods to hide in.',
    tips: {
      near: 'the west end',
      where: 'south',
      tanks: 'by the road',
      more: 'Take the castle. From its tower you see everything in the open, a long way round. Soldiers in the woods stay hidden, yours too.',
    },
    dry: true,
    wide: 710,
    reach: [-640, 600, -620, 640],
    town: 'strazna.json',
    field: 'strazna.bin',
    snow: true,
    floor: 85,
    base: [-455, -160, 125, -1.2],
    over: [430, -1.7],
  },
};
