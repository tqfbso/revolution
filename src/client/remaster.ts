// `REMASTER=1` builds this same game to be seen and heard as The Velna is (src/remaster): its
// light, ground, houses, soldiers and guns. Its rules, maps, menus and co-op are those of every
// other build. There the world is drawn in metres from the middle of the map, and what is drawn
// over it (rings, routes, flags) stands in a group that turns units into metres.
import { positionWorld } from 'three/tsl';
import { MAP_SIZE } from '../sim/map';

declare const __REMASTER__: boolean;
export const REMASTER = typeof __REMASTER__ === 'boolean' && __REMASTER__;

/** Units to the metre there: a cell is as wide as a street with its pavements. */
export const UNIT = 0.36;

/** Where on the map the point being drawn is, in units, whatever the world is drawn in. */
export const onMap = () =>
  REMASTER ? positionWorld.xz.mul(UNIT).add(MAP_SIZE / 2) : positionWorld.xz;
