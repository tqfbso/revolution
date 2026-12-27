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
  /** a lookout: how far whoever holds it sees over open ground, and how high the tower is */
  sees?: number;
  tower?: number;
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
/** Strazna, with the castle in the middle: the hill, the village round it, and woods to hide in. */
const STRAZNA: Place[] = [
  place('westend', -400, 60, 120, 0),
  place('sawmill', -590, -270, 60, 60),
  { ...place('castle', 0, 50, 160, 0), sees: 340 * M, tower: 34 * M },
  place('market', -30, 192, 120, 0),
  place('ridge', -180, 360, 60, 40),
  place('brewery', 60, -250, 120, 0),
  place('lumber', 110, -440, 60, 40),
  place('eastend', 270, 0, 120, 0),
  place('farm', 430, 455, 60, 60),
];

export type MapKey = 'brodna' | 'strazna';
export const MAPS: Record<MapKey, BattleMap> = {
  brodna: {
    key: 'brodna',
    places: BRODNA,
    bases: [
      { x: -196 * M, z: 236 * M, yaw: 24000 },
      { x: 92 * M, z: -462 * M, yaw: 60000 },
    ],
  },
  strazna: {
    key: 'strazna',
    places: STRAZNA,
    bases: [
      { x: -455 * M, z: -160 * M, yaw: 20000 },
      { x: 494 * M, z: 192 * M, yaw: 50500 },
    ],
  },
};

/** Brodna for two against the computer: each of them has a bank of the river, a base there and a
 * place on the way to the main bridge, where they meet. */
export const PAIR = {
  map: {
    key: 'brodna',
    places: [...BRODNA, place('riverside', 305, -28, 120, 0)],
    bases: MAPS.brodna.bases,
  } satisfies BattleMap,
  base: { x: 420 * M, z: 110 * M, yaw: 45000 },
};
