// The maps a war can be fought on, as the rules know them: the ground both armies want, and where
// each of them starts. The ground itself comes with it as a Field. Lengths in mm, x east, z south.
const M = 1000;

export interface Place {
  key: string;
  x: number;
  z: number;
  /** how far from the middle still counts */
  r: number;
  /** what it yields a minute */
  supplies: number;
  fuel: number;
}
const place = (key: string, x: number, z: number, supplies: number, fuel: number): Place => ({
  key,
  x: x * M,
  z: z * M,
  r: 42 * M,
  supplies,
  fuel,
});
/** Brodna, with the north end of the river under the main bridge in the middle. */
const BRODNA: Place[] = [
  place('south', -62, 150, 120, 0),
  place('west', -320, -20, 120, 0),
  place('works', 92, 520, 60, 60),
  place('estate', -470, 300, 120, 0),
  place('old', -268, -246, 120, 0),
  place('square', 20, -215, 160, 0),
  place('cross', 96, -92, 120, 0),
  place('junction', 165, -222, 80, 40),
  place('station', -28, -500, 60, 60),
];

export interface BattleMap {
  key: string;
  places: Place[];
  /** where each side's command post stands, and the way it faces */
  bases: { x: number; z: number; yaw: number }[];
}
export type MapKey = 'brodna';
export const MAPS: Record<MapKey, BattleMap> = {
  brodna: {
    key: 'brodna',
    places: BRODNA,
    bases: [
      { x: -196 * M, z: 236 * M, yaw: 24000 },
      { x: 92 * M, z: -462 * M, yaw: 60000 },
    ],
  },
};
